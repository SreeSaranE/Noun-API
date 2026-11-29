import httpx
import respx
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.crypto import encrypt_api_key, generate_client_api_key, hash_client_api_key
from app.db.models import (
    Application,
    ApplicationKey,
    Model,
    Provider,
    ProviderKey,
    RequestAttempt,
    RequestLog,
)


async def _seed_gateway_data(
    db: AsyncSession,
    *,
    rpm_limit: int | None = None,
    allowed_providers: list[str] | None = None,
    allowed_models: list[str] | None = None,
) -> tuple[str, Provider, list[ProviderKey], Application]:
    provider = Provider(
        name="NVIDIA NIM",
        slug="nvidia",
        adapter_type="nvidia_nim",
        base_url="https://integrate.api.nvidia.com/v1",
        key_selection_strategy="round_robin",
        is_enabled=True,
    )
    db.add(provider)
    await db.flush()

    k1 = ProviderKey(
        provider_id=provider.id,
        label="NV Key 1",
        encrypted_key=encrypt_api_key("nvapi-first-key-1111111111"),
        key_hint="nvap...1111",
        status="active",
        priority=10,
    )
    k2 = ProviderKey(
        provider_id=provider.id,
        label="NV Key 2",
        encrypted_key=encrypt_api_key("nvapi-second-key-2222222222"),
        key_hint="nvap...2222",
        status="active",
        priority=20,
    )
    k3_disabled = ProviderKey(
        provider_id=provider.id,
        label="NV Key Disabled",
        encrypted_key=encrypt_api_key("nvapi-disabled-key-3333333333"),
        key_hint="nvap...3333",
        status="disabled",
        priority=1,
    )
    db.add_all([k1, k2, k3_disabled])

    model = Model(
        provider_id=provider.id,
        upstream_name="meta/llama-3.1-8b-instruct",
        alias="fast-llama",
        display_name="Llama 3.1 8B",
        is_enabled=True,
        input_cost_per_1m=0.5,
        output_cost_per_1m=1.0,
    )
    db.add(model)

    app = Application(
        name="Test App",
        is_active=True,
        rpm_limit=rpm_limit,
        allowed_providers=allowed_providers,
        allowed_models=allowed_models,
    )
    db.add(app)
    await db.flush()

    raw_app_key, prefix = generate_client_api_key()
    app_key = ApplicationKey(
        application_id=app.id,
        label="Primary",
        key_prefix=prefix,
        key_hash=hash_client_api_key(raw_app_key),
        is_active=True,
    )
    db.add(app_key)
    await db.commit()
    return raw_app_key, provider, [k1, k2, k3_disabled], app


async def test_gateway_auth_failures(client: AsyncClient, db_session: AsyncSession):
    # Missing key
    res = await client.post(
        "/v1/chat/completions",
        json={"model": "fast-llama", "messages": [{"role": "user", "content": "hi"}]},
    )
    assert res.status_code == 401

    # Invalid key
    res2 = await client.post(
        "/v1/chat/completions",
        headers={"Authorization": "Bearer am_invalid_key_here"},
        json={"model": "fast-llama", "messages": [{"role": "user", "content": "hi"}]},
    )
    assert res2.status_code == 401


async def test_gateway_rate_limit_failover_and_attempt_logging(
    client: AsyncClient, db_session: AsyncSession
):
    raw_key, _, keys, _ = await _seed_gateway_data(db_session)

    with respx.mock(assert_all_called=True) as mock:
        route = mock.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
            side_effect=[
                httpx.Response(429, headers={"Retry-After": "30"}, text="rate limited"),
                httpx.Response(
                    200,
                    json={
                        "id": "chatcmpl-1",
                        "object": "chat.completion",
                        "choices": [{"index": 0, "message": {"role": "assistant", "content": "ok"}}],
                        "usage": {"prompt_tokens": 10, "completion_tokens": 20, "total_tokens": 30},
                    },
                ),
            ]
        )

        res = await client.post(
            "/v1/chat/completions",
            headers={"Authorization": f"Bearer {raw_key}"},
            json={"model": "fast-llama", "messages": [{"role": "user", "content": "hello"}]},
        )

    assert res.status_code == 200
    assert res.json()["choices"][0]["message"]["content"] == "ok"
    assert len(route.calls) == 2

    # Ensure disabled key was never used, first active key was rate-limited, second succeeded
    await db_session.refresh(keys[0])
    await db_session.refresh(keys[1])
    await db_session.refresh(keys[2])
    assert keys[2].total_requests == 0
    assert keys[0].status == "rate_limited"
    assert keys[0].rate_limit_events == 1
    assert keys[1].successful_requests == 1
    assert keys[1].estimated_tokens == 30

    # Verify RequestLog and RequestAttempt
    logs = (await db_session.execute(select(RequestLog))).scalars().all()
    assert len(logs) == 1
    assert logs[0].failover_occurred is True
    assert logs[0].retry_count == 1
    assert logs[0].total_tokens == 30

    attempts = (await db_session.execute(select(RequestAttempt))).scalars().all()
    assert len(attempts) == 2


async def test_gateway_invalid_key_marks_invalid_and_fails_over(
    client: AsyncClient, db_session: AsyncSession
):
    raw_key, _, keys, _ = await _seed_gateway_data(db_session)

    with respx.mock(assert_all_called=True) as mock:
        mock.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
            side_effect=[
                httpx.Response(401, text="invalid api key"),
                httpx.Response(
                    200,
                    json={
                        "id": "chatcmpl-2",
                        "object": "chat.completion",
                        "choices": [{"index": 0, "message": {"role": "assistant", "content": "recovered"}}],
                        "usage": {"prompt_tokens": 5, "completion_tokens": 5, "total_tokens": 10},
                    },
                ),
            ]
        )
        res = await client.post(
            "/v1/chat/completions",
            headers={"Authorization": f"Bearer {raw_key}"},
            json={"model": "fast-llama", "messages": [{"role": "user", "content": "hello"}]},
        )

    assert res.status_code == 200
    assert res.json()["choices"][0]["message"]["content"] == "recovered"
    await db_session.refresh(keys[0])
    assert keys[0].status == "invalid"


async def test_gateway_streaming_sse(client: AsyncClient, db_session: AsyncSession):
    raw_key, _, _, _ = await _seed_gateway_data(db_session)
    sse_payload = (
        'data: {"id":"c1","object":"chat.completion.chunk","choices":[{"delta":{"content":"Hel"}}]}\n\n'
        'data: {"id":"c1","object":"chat.completion.chunk","choices":[{"delta":{"content":"lo"}}],"usage":{"prompt_tokens":2,"completion_tokens":3,"total_tokens":5}}\n\n'
        "data: [DONE]\n\n"
    )
    with respx.mock(assert_all_called=True) as mock:
        mock.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
            return_value=httpx.Response(200, text=sse_payload)
        )
        res = await client.post(
            "/v1/chat/completions",
            headers={"Authorization": f"Bearer {raw_key}"},
            json={"model": "fast-llama", "messages": [{"role": "user", "content": "hi"}], "stream": True},
        )
    assert res.status_code == 200
    assert "text/event-stream" in res.headers["content-type"]
    assert "data: [DONE]" in res.text

    logs = (await db_session.execute(select(RequestLog))).scalars().all()
    assert len(logs) == 1
    assert logs[0].is_streaming is True
    assert logs[0].total_tokens == 5


async def test_gateway_streaming_persists_when_request_session_closes():
    from httpx import ASGITransport
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
    from sqlalchemy.pool import StaticPool

    from app.db.base import Base
    from app.db.session import get_db
    from app.main import create_app

    engine = create_async_engine(
        "sqlite+aiosqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    session_factory = async_sessionmaker(bind=engine, expire_on_commit=False)
    async with session_factory() as seed_db:
        raw_key, _, _, _ = await _seed_gateway_data(seed_db)

    app = create_app()

    async def _closing_get_db():
        async with session_factory() as session:
            yield session

    app.dependency_overrides[get_db] = _closing_get_db
    sse_payload = (
        'data: {"id":"c2","object":"chat.completion.chunk","choices":[{"delta":{"content":"Hi"}}]}\n\n'
        "data: [DONE]\n\n"
    )
    with respx.mock(assert_all_called=True) as mock:
        mock.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
            return_value=httpx.Response(200, text=sse_payload)
        )
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
            res = await ac.post(
                "/v1/chat/completions",
                headers={"Authorization": f"Bearer {raw_key}"},
                json={"model": "fast-llama", "messages": [{"role": "user", "content": "hi"}], "stream": True},
            )
    assert res.status_code == 200

    async with session_factory() as check_db:
        logs = (await check_db.execute(select(RequestLog))).scalars().all()
        assert len(logs) == 1
        assert logs[0].is_streaming is True

    await engine.dispose()


async def test_gateway_models_and_app_restrictions(client: AsyncClient, db_session: AsyncSession):
    raw_key, _, _, _ = await _seed_gateway_data(
        db_session, allowed_models=["other-model"], rpm_limit=5
    )

    models_res = await client.get("/v1/models", headers={"Authorization": f"Bearer {raw_key}"})
    assert models_res.status_code == 200
    assert models_res.json()["data"] == []

    denied = await client.post(
        "/v1/chat/completions",
        headers={"Authorization": f"Bearer {raw_key}"},
        json={"model": "fast-llama", "messages": [{"role": "user", "content": "hi"}]},
    )
    assert denied.status_code == 403


async def test_gateway_duplicate_upstream_model_name_resolves_without_500(
    client: AsyncClient, db_session: AsyncSession
):
    raw_key, _, _, _ = await _seed_gateway_data(db_session)
    p2 = Provider(
        name="NVIDIA NIM 2",
        slug="nvidia-2",
        adapter_type="nvidia_nim",
        base_url="https://integrate.api.nvidia.com/v1",
        is_enabled=True,
    )
    db_session.add(p2)
    await db_session.flush()
    db_session.add(
        Model(
            provider_id=p2.id,
            upstream_name="meta/llama-3.1-8b-instruct",
            display_name="Duplicate Upstream",
            is_enabled=True,
        )
    )
    await db_session.commit()

    with respx.mock(assert_all_called=True) as mock:
        mock.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
            return_value=httpx.Response(
                200,
                json={
                    "id": "c-dup",
                    "object": "chat.completion",
                    "choices": [{"index": 0, "message": {"role": "assistant", "content": "ok"}}],
                    "usage": {"prompt_tokens": 1, "completion_tokens": 1, "total_tokens": 2},
                },
            )
        )
        res = await client.post(
            "/v1/chat/completions",
            headers={"Authorization": f"Bearer {raw_key}"},
            json={
                "model": "meta/llama-3.1-8b-instruct",
                "messages": [{"role": "user", "content": "hi"}],
            },
        )
    assert res.status_code == 200


async def test_chat_completion_strips_extra_fields_and_rejects_oversized_messages(
    client: AsyncClient, db_session: AsyncSession
):
    import json

    raw_key, _, _, _ = await _seed_gateway_data(db_session)

    # Extra unknown fields must be stripped before forwarding upstream
    with respx.mock(assert_all_called=True) as mock:
        route = mock.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
            return_value=httpx.Response(
                200,
                json={
                    "id": "c-strip",
                    "object": "chat.completion",
                    "choices": [{"index": 0, "message": {"role": "assistant", "content": "ok"}}],
                    "usage": {"prompt_tokens": 1, "completion_tokens": 1, "total_tokens": 2},
                },
            )
        )
        res = await client.post(
            "/v1/chat/completions",
            headers={"Authorization": f"Bearer {raw_key}"},
            json={
                "model": "fast-llama",
                "messages": [{"role": "user", "content": "hi"}],
                "temperature": 0.5,
                "injected_arbitrary_param": "evil",
            },
        )
        assert res.status_code == 200
        forwarded = json.loads(route.calls[0].request.content)
        assert forwarded["temperature"] == 0.5
        assert "injected_arbitrary_param" not in forwarded

    # Oversized messages (> 512 KB) must be rejected with 422
    huge_text = "a" * (600 * 1024)
    huge_res = await client.post(
        "/v1/chat/completions",
        headers={"Authorization": f"Bearer {raw_key}"},
        json={
            "model": "fast-llama",
            "messages": [{"role": "user", "content": huge_text}],
        },
    )
    assert huge_res.status_code == 422
