import httpx
import respx
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from tests.test_gateway import _seed_gateway_data


async def _admin_headers(client: AsyncClient) -> dict[str, str]:
    res = await client.post(
        "/api/admin/auth/setup",
        json={"email": "admin@example.com", "password": "strongpassword123"},
    )
    assert res.status_code == 201
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


async def test_analytics_logs_and_settings(client: AsyncClient, db_session: AsyncSession):
    headers = await _admin_headers(client)
    raw_key, _, _, _ = await _seed_gateway_data(db_session)

    # Execute a gateway request so logs & analytics have data
    with respx.mock(assert_all_called=True) as mock:
        mock.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
            return_value=httpx.Response(
                200,
                json={
                    "id": "chatcmpl-mon",
                    "object": "chat.completion",
                    "choices": [{"index": 0, "message": {"role": "assistant", "content": "hi"}}],
                    "usage": {"prompt_tokens": 100, "completion_tokens": 50, "total_tokens": 150},
                },
            )
        )
        gw_res = await client.post(
            "/v1/chat/completions",
            headers={"Authorization": f"Bearer {raw_key}"},
            json={"model": "fast-llama", "messages": [{"role": "user", "content": "hi"}]},
        )
        assert gw_res.status_code == 200

    # Overview
    ov = await client.get("/api/admin/analytics/overview", headers=headers)
    assert ov.status_code == 200
    assert ov.json()["total_requests"] == 1
    assert ov.json()["total_tokens"] == 150

    # Usage breakdown
    usage = await client.get("/api/admin/analytics/usage?days=7", headers=headers)
    assert usage.status_code == 200
    assert len(usage.json()["timeseries"]) == 1
    assert usage.json()["by_model"][0]["id"] == "fast-llama"

    # Logs list & detail
    logs_res = await client.get("/api/admin/logs", headers=headers)
    assert logs_res.status_code == 200
    assert logs_res.json()["total"] == 1
    req_id = logs_res.json()["items"][0]["id"]

    detail_res = await client.get(f"/api/admin/logs/{req_id}", headers=headers)
    assert detail_res.status_code == 200
    assert detail_res.json()["request_payload"] is None  # Off by default
    assert len(detail_res.json()["attempts"]) == 1

    # Settings
    s_get = await client.get("/api/admin/settings", headers=headers)
    assert s_get.status_code == 200
    assert s_get.json()["log_request_content"] is False

    s_put = await client.put(
        "/api/admin/settings",
        headers=headers,
        json={"log_request_content": True, "gateway_max_retries": 5},
    )
    assert s_put.status_code == 200
    assert s_put.json()["log_request_content"] is True
    assert s_put.json()["gateway_max_retries"] == 5


async def test_gateway_applies_db_settings(client: AsyncClient, db_session: AsyncSession):
    headers = await _admin_headers(client)
    raw_key, _, keys, _ = await _seed_gateway_data(db_session)

    # Set max_retries=0 and cooldown=120 in DB settings
    s_put = await client.put(
        "/api/admin/settings",
        headers=headers,
        json={"gateway_max_retries": 0, "gateway_default_cooldown_seconds": 120},
    )
    assert s_put.status_code == 200

    with respx.mock(assert_all_called=True) as mock:
        route = mock.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
            return_value=httpx.Response(429, text="rate limited")
        )
        gw_res = await client.post(
            "/v1/chat/completions",
            headers={"Authorization": f"Bearer {raw_key}"},
            json={"model": "fast-llama", "messages": [{"role": "user", "content": "hi"}]},
        )

    # With max_retries=0, only 1 upstream call should be attempted
    assert gw_res.status_code == 429
    assert len(route.calls) == 1
    await db_session.refresh(keys[0])
    assert keys[0].cooldown_until is not None
