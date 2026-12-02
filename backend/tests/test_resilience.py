import asyncio
from datetime import timedelta

import httpx
import respx
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.crypto import encrypt_api_key
from app.db.base import utc_now
from app.db.models import Provider, ProviderKey, RoutingPolicy
from app.gateway.key_selector import get_eligible_keys, select_key
from app.gateway.rate_limit import InMemoryRateLimiter
from tests.test_gateway import _seed_gateway_data


async def test_key_selection_strategies(db_session: AsyncSession):
    provider = Provider(
        name="Test",
        adapter_type="nvidia_nim",
        base_url="https://integrate.api.nvidia.com/v1",
    )
    db_session.add(provider)
    await db_session.flush()

    now = utc_now()
    k1 = ProviderKey(
        provider_id=provider.id,
        label="K1",
        encrypted_key=encrypt_api_key("nvapi-111111111111"),
        key_hint="nvap...1111",
        status="active",
        priority=50,
        estimated_tokens=500,
        last_used_at=now - timedelta(minutes=1),
    )
    k2 = ProviderKey(
        provider_id=provider.id,
        label="K2",
        encrypted_key=encrypt_api_key("nvapi-222222222222"),
        key_hint="nvap...2222",
        status="active",
        priority=10,
        estimated_tokens=100,
        last_used_at=now - timedelta(minutes=10),
    )
    k3_expired_cooldown = ProviderKey(
        provider_id=provider.id,
        label="K3",
        encrypted_key=encrypt_api_key("nvapi-333333333333"),
        key_hint="nvap...3333",
        status="rate_limited",
        cooldown_until=now - timedelta(seconds=5),
        priority=100,
        estimated_tokens=0,
    )
    db_session.add_all([k1, k2, k3_expired_cooldown])
    await db_session.commit()

    eligible = await get_eligible_keys(provider.id, db_session)
    assert len(eligible) == 3  # k3 auto-recovered
    assert k3_expired_cooldown.status == "active"

    assert select_key(eligible, "priority", provider.id).id == k2.id
    assert select_key(eligible, "lowest_usage", provider.id).id == k3_expired_cooldown.id
    assert select_key(eligible, "least_recently_used", provider.id).id == k3_expired_cooldown.id


async def test_provider_outage_fallback_and_key_preservation(
    client: AsyncClient, db_session: AsyncSession
):
    raw_key, primary, primary_keys, _ = await _seed_gateway_data(db_session)

    # Add fallback Gemini provider
    fallback = Provider(
        name="Google AI",
        adapter_type="gemini",
        base_url="https://generativelanguage.googleapis.com/v1beta",
        is_enabled=True,
    )
    db_session.add(fallback)
    await db_session.flush()
    db_session.add(
        ProviderKey(
            provider_id=fallback.id,
            label="Gemini FB Key",
            encrypted_key=encrypt_api_key("AIzaFallbackKey123456"),
            key_hint="AIza...3456",
            status="active",
        )
    )
    db_session.add(
        RoutingPolicy(
            name="Fallback Policy",
            model_pattern="fast-llama",
            primary_provider_id=primary.id,
            fallback_provider_ids=[fallback.id],
            max_retries=2,
        )
    )
    await db_session.commit()

    with respx.mock(assert_all_called=True) as mock:
        mock.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
            return_value=httpx.Response(503, text="service unavailable")
        )
        mock.post(
            "https://generativelanguage.googleapis.com/v1beta/models/meta/llama-3.1-8b-instruct:generateContent"
        ).mock(
            return_value=httpx.Response(
                200,
                json={
                    "candidates": [{"content": {"parts": [{"text": "from fallback"}]}, "finishReason": "STOP"}],
                    "usageMetadata": {"promptTokenCount": 3, "candidatesTokenCount": 4, "totalTokenCount": 7},
                },
            )
        )

        res = await client.post(
            "/v1/chat/completions",
            headers={"Authorization": f"Bearer {raw_key}"},
            json={"model": "fast-llama", "messages": [{"role": "user", "content": "hi"}]},
        )

    assert res.status_code == 200
    assert res.json()["choices"][0]["message"]["content"] == "from fallback"

    # Primary key must remain active (503 is provider-wide, not key-specific)
    await db_session.refresh(primary_keys[0])
    assert primary_keys[0].status == "active"


async def test_concurrent_requests_and_rpm_limit(client: AsyncClient, db_session: AsyncSession):
    raw_key, _, _, _ = await _seed_gateway_data(db_session, rpm_limit=2)

    with respx.mock() as mock:
        mock.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
            return_value=httpx.Response(
                200,
                json={
                    "id": "c-conc",
                    "object": "chat.completion",
                    "choices": [{"index": 0, "message": {"role": "assistant", "content": "ok"}}],
                    "usage": {"prompt_tokens": 1, "completion_tokens": 1, "total_tokens": 2},
                },
            )
        )

        statuses = []
        for _ in range(3):
            res = await client.post(
                "/v1/chat/completions",
                headers={"Authorization": f"Bearer {raw_key}"},
                json={"model": "fast-llama", "messages": [{"role": "user", "content": "hi"}]},
            )
            statuses.append(res.status_code)

    assert statuses == [200, 200, 429]

    # Verify concurrency slot limiter rejects excess concurrent requests
    limiter = InMemoryRateLimiter()
    acquired = 0
    rejected = 0

    async def _hold_slot():
        nonlocal acquired, rejected
        try:
            async with limiter.concurrency_slot("app-1", max_concurrent=2):
                acquired += 1
                await asyncio.sleep(0.05)
        except Exception:
            rejected += 1

    await asyncio.gather(_hold_slot(), _hold_slot(), _hold_slot())
    assert acquired == 2
    assert rejected == 1


async def test_streaming_respects_max_concurrent_until_stream_ends(
    client: AsyncClient, db_session: AsyncSession
):
    from fastapi import BackgroundTasks

    from app.db.models import Application
    from app.gateway.router import ChatCompletionRequest, chat_completions

    raw_key, _, _, app = await _seed_gateway_data(db_session)
    db_app = await db_session.get(Application, app.id)
    assert db_app is not None
    db_app.max_concurrent = 1
    await db_session.commit()

    sse_payload = (
        'data: {"id":"c1","object":"chat.completion.chunk","choices":[{"delta":{"content":"Hi"}}]}\n\n'
        "data: [DONE]\n\n"
    )

    with respx.mock() as mock:
        mock.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
            return_value=httpx.Response(200, text=sse_payload)
        )

        stream_resp = await chat_completions(
            ChatCompletionRequest(
                model="fast-llama",
                messages=[{"role": "user", "content": "hi"}],
                stream=True,
            ),
            background_tasks=BackgroundTasks(),
            app=db_app,
            db=db_session,
        )

        # Pull first chunk (stream is now open and holding concurrency slot)
        first = await stream_resp.body_iterator.__anext__()
        assert "Hi" in first

        # While stream is active, a second request must be rejected with 429
        blocked = await client.post(
            "/v1/chat/completions",
            headers={"Authorization": f"Bearer {raw_key}"},
            json={"model": "fast-llama", "messages": [{"role": "user", "content": "hi"}]},
        )
        assert blocked.status_code == 429

        # Drain remaining chunks so stream closes and releases slot
        async for _ in stream_resp.body_iterator:
            pass

    # After stream closes, slot is released and new requests succeed
    with respx.mock() as mock:
        mock.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
            return_value=httpx.Response(
                200,
                json={
                    "id": "c-after",
                    "object": "chat.completion",
                    "choices": [{"index": 0, "message": {"role": "assistant", "content": "ok"}}],
                    "usage": {"prompt_tokens": 1, "completion_tokens": 1, "total_tokens": 2},
                },
            )
        )
        ok_res = await client.post(
            "/v1/chat/completions",
            headers={"Authorization": f"Bearer {raw_key}"},
            json={"model": "fast-llama", "messages": [{"role": "user", "content": "hi"}]},
        )
        assert ok_res.status_code == 200


async def test_streaming_cross_provider_fallback_uses_target_model(
    client: AsyncClient, db_session: AsyncSession
):
    from app.db.models import Model

    raw_key, primary, _, _ = await _seed_gateway_data(db_session)

    fallback = Provider(
        name="Google Stream FB",
        adapter_type="gemini",
        base_url="https://generativelanguage.googleapis.com/v1beta",
        is_enabled=True,
    )
    db_session.add(fallback)
    await db_session.flush()
    db_session.add(
        ProviderKey(
            provider_id=fallback.id,
            label="Gemini Stream Key",
            encrypted_key=encrypt_api_key("AIzaStreamFallbackKey123"),
            key_hint="AIza...k123",
            status="active",
        )
    )
    db_session.add(
        Model(
            provider_id=fallback.id,
            upstream_name="gemini-2.0-flash",
            is_enabled=True,
        )
    )
    db_session.add(
        RoutingPolicy(
            name="Stream Fallback Policy",
            model_pattern="fast-llama",
            primary_provider_id=primary.id,
            fallback_provider_ids=[fallback.id],
            max_retries=2,
        )
    )
    await db_session.commit()

    sse_body = (
        'data: {"candidates":[{"content":{"parts":[{"text":"stream fallback"}]},'
        '"finishReason":"STOP"}]}\n\n'
    )
    with respx.mock(assert_all_called=True) as mock:
        mock.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
            return_value=httpx.Response(503, text="service unavailable")
        )
        fb_route = mock.post(
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:streamGenerateContent?alt=sse"
        ).mock(
            return_value=httpx.Response(
                200,
                headers={"content-type": "text/event-stream"},
                content=sse_body.encode(),
            )
        )
        res = await client.post(
            "/v1/chat/completions",
            headers={"Authorization": f"Bearer {raw_key}"},
            json={
                "model": "fast-llama",
                "messages": [{"role": "user", "content": "hi"}],
                "stream": True,
            },
        )

    assert res.status_code == 200
    assert len(fb_route.calls) == 1
    assert "stream fallback" in res.text
