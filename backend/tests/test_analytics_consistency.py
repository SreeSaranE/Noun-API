import httpx
import respx
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import RequestLog


async def _setup_admin(client: AsyncClient) -> dict[str, str]:
    res = await client.post(
        "/api/admin/auth/setup",
        json={"email": "admin@example.com", "password": "strongpassword123"},
    )
    assert res.status_code == 201
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


async def _create_stack(
    client: AsyncClient,
    headers: dict[str, str],
    *,
    provider_name: str = "NVIDIA",
    key_label: str = "PrimaryKey",
    model_alias: str = "fast",
    app_name: str = "Benchmark1",
) -> dict[str, str]:
    p_res = await client.post(
        "/api/admin/providers",
        headers=headers,
        json={"name": provider_name, "adapter_type": "nvidia_nim"},
    )
    assert p_res.status_code == 201
    provider_id = p_res.json()["id"]

    k_res = await client.post(
        f"/api/admin/providers/{provider_id}/keys",
        headers=headers,
        json={"label": key_label, "api_key": "nvapi-test-secret-key"},
    )
    assert k_res.status_code == 201
    key_id = k_res.json()["id"]

    m_res = await client.post(
        "/api/admin/models",
        headers=headers,
        json={
            "provider_id": provider_id,
            "upstream_name": "meta/llama-3.1-8b-instruct",
            "alias": model_alias,
        },
    )
    assert m_res.status_code == 201
    model_id = m_res.json()["id"]

    a_res = await client.post(
        "/api/admin/applications",
        headers=headers,
        json={"name": app_name},
    )
    assert a_res.status_code == 201
    app_data = a_res.json()
    return {
        "provider_id": provider_id,
        "key_id": key_id,
        "model_id": model_id,
        "app_id": app_data["id"],
        "raw_key": app_data["generated_api_key"],
    }


def _mock_chat_ok(mock: respx.MockRouter) -> None:
    mock.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
        return_value=httpx.Response(
            200,
            json={
                "id": "chatcmpl-ok",
                "object": "chat.completion",
                "choices": [{"index": 0, "message": {"role": "assistant", "content": "ok"}}],
                "usage": {"prompt_tokens": 10, "completion_tokens": 5, "total_tokens": 15},
            },
        )
    )


async def test_deleted_model_hidden_from_active_analytics_and_alias_reusable(
    client: AsyncClient, db_session: AsyncSession
):
    headers = await _setup_admin(client)
    stack = await _create_stack(client, headers, model_alias="fast")

    with respx.mock() as mock:
        _mock_chat_ok(mock)
        r = await client.post(
            "/v1/chat/completions",
            headers={"Authorization": f"Bearer {stack['raw_key']}"},
            json={"model": "fast", "messages": [{"role": "user", "content": "hi"}]},
        )
        assert r.status_code == 200

    # Verify model_id was persisted on RequestLog
    logs = (await db_session.execute(select(RequestLog))).scalars().all()
    assert len(logs) == 1
    assert logs[0].model_id == stack["model_id"]

    # Soft-delete the model
    del_res = await client.delete(f"/api/admin/models/{stack['model_id']}", headers=headers)
    assert del_res.status_code == 204

    # Active usage, overview, and logs exclude deleted model
    usage = (await client.get("/api/admin/analytics/usage?days=7", headers=headers)).json()
    assert usage["by_model"] == []
    assert usage["timeseries"] == []

    ov = (await client.get("/api/admin/analytics/overview", headers=headers)).json()
    assert ov["total_requests"] == 0
    assert ov["total_tokens"] == 0

    logs_active = (await client.get("/api/admin/logs", headers=headers)).json()
    assert logs_active["total"] == 0

    # include_deleted=true preserves full historical audit trail
    ov_all = (
        await client.get("/api/admin/analytics/overview?include_deleted=true", headers=headers)
    ).json()
    assert ov_all["total_requests"] == 1
    assert ov_all["total_tokens"] == 15

    usage_all = (
        await client.get("/api/admin/analytics/usage?days=7&include_deleted=true", headers=headers)
    ).json()
    assert len(usage_all["by_model"]) == 1
    assert usage_all["by_model"][0]["label"] == "fast"
    assert sum(pt["requests"] for pt in usage_all["timeseries"]) == 1

    # Re-creating a model with the same alias succeeds (partial unique index)
    recreate = await client.post(
        "/api/admin/models",
        headers=headers,
        json={
            "provider_id": stack["provider_id"],
            "upstream_name": "meta/llama-3.1-8b-instruct",
            "alias": "fast",
        },
    )
    assert recreate.status_code == 201


async def test_renamed_model_merges_into_single_analytics_entry(client: AsyncClient):
    headers = await _setup_admin(client)
    stack = await _create_stack(client, headers, model_alias="fast")

    with respx.mock() as mock:
        _mock_chat_ok(mock)
        r1 = await client.post(
            "/v1/chat/completions",
            headers={"Authorization": f"Bearer {stack['raw_key']}"},
            json={"model": "fast", "messages": [{"role": "user", "content": "one"}]},
        )
        assert r1.status_code == 200

        # Rename alias fast -> fast-model
        patch_res = await client.patch(
            f"/api/admin/models/{stack['model_id']}",
            headers=headers,
            json={"alias": "fast-model"},
        )
        assert patch_res.status_code == 200

        r2 = await client.post(
            "/v1/chat/completions",
            headers={"Authorization": f"Bearer {stack['raw_key']}"},
            json={"model": "fast-model", "messages": [{"role": "user", "content": "two"}]},
        )
        assert r2.status_code == 200

    usage = (await client.get("/api/admin/analytics/usage?days=7", headers=headers)).json()
    assert len(usage["by_model"]) == 1
    assert usage["by_model"][0]["id"] == "fast-model"
    assert usage["by_model"][0]["label"] == "fast-model"
    assert usage["by_model"][0]["requests"] == 2
    assert usage["by_model"][0]["tokens"] == 30


async def test_deleted_entities_removed_from_breakdowns_while_logs_and_totals_preserved(
    client: AsyncClient,
):
    headers = await _setup_admin(client)
    stack = await _create_stack(client, headers, provider_name="Google", app_name="OldApp")

    with respx.mock() as mock:
        _mock_chat_ok(mock)
        r = await client.post(
            "/v1/chat/completions",
            headers={"Authorization": f"Bearer {stack['raw_key']}"},
            json={"model": "fast", "messages": [{"role": "user", "content": "hi"}]},
        )
        assert r.status_code == 200

    # Delete key, application, and provider
    assert (await client.delete(f"/api/admin/keys/{stack['key_id']}", headers=headers)).status_code == 204
    assert (
        await client.delete(f"/api/admin/applications/{stack['app_id']}", headers=headers)
    ).status_code == 204
    assert (
        await client.delete(f"/api/admin/providers/{stack['provider_id']}", headers=headers)
    ).status_code == 204

    # Active breakdowns, timeseries, overview, and logs exclude deleted entities
    usage = (await client.get("/api/admin/analytics/usage?days=7", headers=headers)).json()
    assert usage["by_provider"] == []
    assert usage["by_application"] == []
    assert usage["by_key"] == []
    assert usage["by_model"] == []
    assert usage["timeseries"] == []

    ov = (await client.get("/api/admin/analytics/overview", headers=headers)).json()
    assert ov["total_requests"] == 0
    assert ov["active_providers"] == 0
    assert ov["active_applications"] == 0
    assert ov["active_keys"] == 0

    logs_active = (await client.get("/api/admin/logs", headers=headers)).json()
    assert logs_active["total"] == 0

    # Historical logs with include_deleted=true still preserve original names
    logs_res = (
        await client.get("/api/admin/logs?include_deleted=true", headers=headers)
    ).json()
    assert logs_res["total"] == 1
    assert logs_res["items"][0]["application_name"] == "OldApp"
    assert logs_res["items"][0]["provider_name"] == "Google"
    assert logs_res["items"][0]["provider_key_label"] == "PrimaryKey"

    # Deleted application's key can no longer authenticate
    unauth = await client.post(
        "/v1/chat/completions",
        headers={"Authorization": f"Bearer {stack['raw_key']}"},
        json={"model": "fast", "messages": [{"role": "user", "content": "blocked"}]},
    )
    assert unauth.status_code == 401

    # Re-creating provider and app with same names succeeds
    p2 = await client.post(
        "/api/admin/providers",
        headers=headers,
        json={"name": "Google", "adapter_type": "nvidia_nim"},
    )
    assert p2.status_code == 201
    a2 = await client.post(
        "/api/admin/applications",
        headers=headers,
        json={"name": "OldApp"},
    )
    assert a2.status_code == 201


async def test_failed_upstream_request_attributes_key_and_rejections_omit_unknown_buckets(
    client: AsyncClient, db_session: AsyncSession
):
    headers = await _setup_admin(client)
    stack = await _create_stack(client, headers, key_label="UpstreamKeyA")

    # 1. Upstream 400 error should attribute provider_key_id to the attempted key
    with respx.mock() as mock:
        mock.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
            return_value=httpx.Response(400, json={"error": {"message": "bad payload"}})
        )
        r_err = await client.post(
            "/v1/chat/completions",
            headers={"Authorization": f"Bearer {stack['raw_key']}"},
            json={"model": "fast", "messages": [{"role": "user", "content": "bad"}]},
        )
        assert r_err.status_code == 400

    # 2. Pre-route 404 for nonexistent model
    r_404 = await client.post(
        "/v1/chat/completions",
        headers={"Authorization": f"Bearer {stack['raw_key']}"},
        json={"model": "does-not-exist", "messages": [{"role": "user", "content": "hi"}]},
    )
    assert r_404.status_code == 404

    usage = (await client.get("/api/admin/analytics/usage?days=7", headers=headers)).json()
    # Active view includes the upstream 400 on active model/provider/key, excludes unrouted 404
    assert sum(pt["requests"] for pt in usage["timeseries"]) == 1
    assert sum(pt["errors"] for pt in usage["timeseries"]) == 1

    # Key breakdown attributes the upstream 400 error to UpstreamKeyA (no 'none' bucket)
    assert len(usage["by_key"]) == 1
    assert usage["by_key"][0]["label"] == "UpstreamKeyA"
    assert usage["by_key"][0]["requests"] == 1
    assert usage["by_key"][0]["errors"] == 1

    # Provider breakdown has NVIDIA only (no 'unknown' bucket from pre-route 404)
    assert len(usage["by_provider"]) == 1
    assert usage["by_provider"][0]["label"] == "NVIDIA"
    assert usage["by_provider"][0]["errors"] == 1

    # Full audit view (include_deleted=true) still contains both requests
    usage_all = (
        await client.get("/api/admin/analytics/usage?days=7&include_deleted=true", headers=headers)
    ).json()
    assert sum(pt["requests"] for pt in usage_all["timeseries"]) == 2
