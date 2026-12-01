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


async def test_b1_b2_b3_atomic_counters_timestamps_and_hourly_analytics(
    client: AsyncClient, db_session: AsyncSession
):
    from sqlalchemy import select, update

    from app.db.models import Application, ApplicationKey, ProviderKey

    headers = await _admin_headers(client)
    raw_key, _, keys, app = await _seed_gateway_data(db_session)
    # Disable secondary key so both requests deterministically target keys[0]
    keys[1].status = "disabled"
    await db_session.commit()

    # First request primes caches and touches timestamps
    with respx.mock(assert_all_called=True) as mock:
        mock.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
            return_value=httpx.Response(
                200,
                json={
                    "id": "chatcmpl-1",
                    "object": "chat.completion",
                    "choices": [{"index": 0, "message": {"role": "assistant", "content": "ok"}}],
                    "usage": {"prompt_tokens": 10, "completion_tokens": 5, "total_tokens": 15},
                },
            )
        )
        res1 = await client.post(
            "/v1/chat/completions",
            headers={"Authorization": f"Bearer {raw_key}"},
            json={"model": "fast-llama", "messages": [{"role": "user", "content": "one"}]},
        )
        assert res1.status_code == 200

    # B2: Application.last_request_at and ApplicationKey.last_used_at should be populated
    app_id = app.id
    key_id = keys[0].id
    db_session.expire_all()
    refreshed_app = (
        await db_session.execute(select(Application).where(Application.id == app_id))
    ).scalar_one()
    refreshed_app_key = (
        await db_session.execute(
            select(ApplicationKey).where(ApplicationKey.application_id == app_id)
        )
    ).scalar_one()
    assert refreshed_app.last_request_at is not None
    assert refreshed_app_key.last_used_at is not None

    # B1: Simulate concurrent DB increment while provider_keys_cache still holds stale snapshot
    await db_session.execute(
        update(ProviderKey)
        .where(ProviderKey.id == key_id)
        .values(
            total_requests=ProviderKey.total_requests + 10,
            successful_requests=ProviderKey.successful_requests + 10,
            estimated_tokens=ProviderKey.estimated_tokens + 500,
        )
    )
    await db_session.commit()

    with respx.mock(assert_all_called=True) as mock:
        mock.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
            return_value=httpx.Response(
                200,
                json={
                    "id": "chatcmpl-2",
                    "object": "chat.completion",
                    "choices": [{"index": 0, "message": {"role": "assistant", "content": "ok"}}],
                    "usage": {"prompt_tokens": 20, "completion_tokens": 5, "total_tokens": 25},
                },
            )
        )
        res2 = await client.post(
            "/v1/chat/completions",
            headers={"Authorization": f"Bearer {raw_key}"},
            json={"model": "fast-llama", "messages": [{"role": "user", "content": "two"}]},
        )
        assert res2.status_code == 200

    # Atomic increment must preserve +10 / +500 from concurrent writer (1+10+1=12, 15+500+25=540)
    db_session.expire_all()
    refreshed_key = (
        await db_session.execute(select(ProviderKey).where(ProviderKey.id == key_id))
    ).scalar_one()
    assert refreshed_key.total_requests == 12
    assert refreshed_key.successful_requests == 12
    assert refreshed_key.estimated_tokens == 540

    # B3: Hourly analytics (days=1) via SQL GROUP BY
    usage_1d = await client.get("/api/admin/analytics/usage?days=1", headers=headers)
    assert usage_1d.status_code == 200
    data = usage_1d.json()
    assert len(data["timeseries"]) == 1
    assert data["timeseries"][0]["requests"] == 2
    assert data["timeseries"][0]["tokens"] == 40
    assert data["by_model"][0]["requests"] == 2
