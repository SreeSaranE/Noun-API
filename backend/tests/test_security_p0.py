from contextlib import asynccontextmanager

import httpx
import respx
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.crypto import encrypt_api_key, generate_client_api_key, hash_client_api_key
from app.db.base import utc_now
from app.db.models import (
    Application,
    ApplicationKey,
    Model,
    Provider,
    ProviderKey,
    RoutingPolicy,
)
from app.gateway import warmup as warmup_mod
from app.gateway.cache import (
    TTLCache,
    auth_cache,
    auth_negative_cache,
    clear_all_gateway_caches,
    daily_quota_cache,
    is_cache_hit,
    models_cache,
    provider_keys_cache,
)
from app.gateway.rate_limit import increment_daily_quota_cache
from app.management.auth import auth_rate_limiter


async def test_warmup_skips_soft_deleted_entities(db_session: AsyncSession, monkeypatch):
    now = utc_now()

    active_prov = Provider(
        name="ActiveProv",
        adapter_type="nvidia_nim",
        base_url="https://integrate.api.nvidia.com/v1",
        is_enabled=True,
    )
    deleted_prov = Provider(
        name="DeletedProv",
        adapter_type="nvidia_nim",
        base_url="https://integrate.api.nvidia.com/v1",
        is_enabled=True,
        deleted_at=now,
    )
    db_session.add_all([active_prov, deleted_prov])
    await db_session.flush()

    active_key = ProviderKey(
        provider_id=active_prov.id,
        label="ActiveKey",
        encrypted_key=encrypt_api_key("nvapi-active"),
        key_hint="nvapi-...tive",
        status="active",
    )
    deleted_key = ProviderKey(
        provider_id=active_prov.id,
        label="DeletedKey",
        encrypted_key=encrypt_api_key("nvapi-deleted"),
        key_hint="nvapi-...eted",
        status="active",
        deleted_at=now,
    )
    deleted_prov_key = ProviderKey(
        provider_id=deleted_prov.id,
        label="KeyOnDeletedProv",
        encrypted_key=encrypt_api_key("nvapi-delprov"),
        key_hint="nvapi-...prov",
        status="active",
    )
    db_session.add_all([active_key, deleted_key, deleted_prov_key])

    active_model = Model(
        provider_id=active_prov.id,
        upstream_name="meta/llama-3.1-8b-instruct",
        alias="active-model",
        is_enabled=True,
    )
    deleted_model = Model(
        provider_id=active_prov.id,
        upstream_name="meta/llama-3.1-8b-instruct",
        alias="deleted-model",
        is_enabled=True,
        deleted_at=now,
    )
    deleted_prov_model = Model(
        provider_id=deleted_prov.id,
        upstream_name="meta/llama-3.1-8b-instruct",
        alias="model-on-deleted-prov",
        is_enabled=True,
    )
    db_session.add_all([active_model, deleted_model, deleted_prov_model])

    active_app = Application(name="ActiveApp", is_active=True)
    deleted_app = Application(name="DeletedApp", is_active=True, deleted_at=now)
    db_session.add_all([active_app, deleted_app])
    await db_session.flush()

    raw_active, prefix_active = generate_client_api_key()
    raw_deleted, prefix_deleted = generate_client_api_key()
    hash_active = hash_client_api_key(raw_active)
    hash_deleted = hash_client_api_key(raw_deleted)
    db_session.add_all(
        [
            ApplicationKey(
                application_id=active_app.id,
                label="k1",
                key_prefix=prefix_active,
                key_hash=hash_active,
                is_active=True,
            ),
            ApplicationKey(
                application_id=deleted_app.id,
                label="k2",
                key_prefix=prefix_deleted,
                key_hash=hash_deleted,
                is_active=True,
            ),
        ]
    )
    await db_session.commit()

    clear_all_gateway_caches()

    @asynccontextmanager
    async def _fake_session_local():
        yield db_session

    monkeypatch.setattr(warmup_mod, "AsyncSessionLocal", _fake_session_local)
    await warmup_mod.warmup_gateway()

    assert is_cache_hit(auth_cache.get(hash_active))
    assert not is_cache_hit(auth_cache.get(hash_deleted))

    cached_models = models_cache.get("enabled_models")
    assert is_cache_hit(cached_models)
    aliases = {m["alias"] for m in cached_models}
    assert aliases == {"active-model"}

    active_prov_keys = provider_keys_cache.get(active_prov.id)
    assert is_cache_hit(active_prov_keys)
    assert [k.id for k in active_prov_keys] == [active_key.id]
    assert not is_cache_hit(provider_keys_cache.get(deleted_prov.id))


async def test_auth_rate_limiter_ignores_spoofed_x_forwarded_for(client: AsyncClient):
    auth_rate_limiter.clear()
    setup_res = await client.post(
        "/api/admin/auth/setup",
        json={"email": "admin@example.com", "password": "strongpassword123"},
    )
    assert setup_res.status_code == 201

    # 10 failed login attempts each with a different spoofed X-Forwarded-For
    for i in range(10):
        res = await client.post(
            "/api/admin/auth/login",
            headers={"X-Forwarded-For": f"203.0.113.{i + 1}"},
            json={"email": "admin@example.com", "password": "wrongpassword"},
        )
        assert res.status_code == 401

    # 11th attempt with yet another spoofed X-Forwarded-For must be rate-limited
    blocked = await client.post(
        "/api/admin/auth/login",
        headers={"X-Forwarded-For": "198.51.100.99"},
        json={"email": "admin@example.com", "password": "wrongpassword"},
    )
    assert blocked.status_code == 429


async def test_routing_failover_enforces_app_allowed_providers(
    client: AsyncClient, db_session: AsyncSession
):
    clear_all_gateway_caches()

    primary = Provider(
        name="PrimaryProv",
        adapter_type="nvidia_nim",
        base_url="https://primary.example.com/v1",
        is_enabled=True,
    )
    fallback = Provider(
        name="FallbackProv",
        adapter_type="nvidia_nim",
        base_url="https://fallback.example.com/v1",
        is_enabled=True,
    )
    db_session.add_all([primary, fallback])
    await db_session.flush()

    db_session.add_all(
        [
            ProviderKey(
                provider_id=primary.id,
                label="p-key",
                encrypted_key=encrypt_api_key("nvapi-primary"),
                key_hint="nvapi-...mary",
                status="active",
            ),
            ProviderKey(
                provider_id=fallback.id,
                label="f-key",
                encrypted_key=encrypt_api_key("nvapi-fallback"),
                key_hint="nvapi-...back",
                status="active",
            ),
            Model(
                provider_id=primary.id,
                upstream_name="meta/llama-3.1-8b-instruct",
                alias="shared-fast",
                is_enabled=True,
            ),
            Model(
                provider_id=fallback.id,
                upstream_name="meta/llama-3.1-8b-instruct",
                alias=None,
                is_enabled=True,
            ),
            RoutingPolicy(
                name="PrimaryToFallback",
                model_pattern="shared-*",
                primary_provider_id=primary.id,
                fallback_provider_ids=[fallback.id],
                max_retries=2,
                is_enabled=True,
            ),
        ]
    )

    restricted_app = Application(
        name="RestrictedApp",
        is_active=True,
        allowed_providers=[primary.id],
    )
    open_app = Application(
        name="OpenApp",
        is_active=True,
        allowed_providers=None,
    )
    db_session.add_all([restricted_app, open_app])
    await db_session.flush()

    raw_restricted, pfx_r = generate_client_api_key()
    raw_open, pfx_o = generate_client_api_key()
    db_session.add_all(
        [
            ApplicationKey(
                application_id=restricted_app.id,
                label="r-key",
                key_prefix=pfx_r,
                key_hash=hash_client_api_key(raw_restricted),
                is_active=True,
            ),
            ApplicationKey(
                application_id=open_app.id,
                label="o-key",
                key_prefix=pfx_o,
                key_hash=hash_client_api_key(raw_open),
                is_active=True,
            ),
        ]
    )
    await db_session.commit()

    with respx.mock() as mock:
        mock.post("https://primary.example.com/v1/chat/completions").mock(
            return_value=httpx.Response(503, json={"error": {"message": "primary down"}})
        )
        fb_route = mock.post("https://fallback.example.com/v1/chat/completions").mock(
            return_value=httpx.Response(
                200,
                json={
                    "id": "chatcmpl-fb",
                    "object": "chat.completion",
                    "choices": [{"index": 0, "message": {"role": "assistant", "content": "from fb"}}],
                    "usage": {"prompt_tokens": 5, "completion_tokens": 5, "total_tokens": 10},
                },
            )
        )

        # RestrictedApp must NOT fail over to FallbackProv
        r_res = await client.post(
            "/v1/chat/completions",
            headers={"Authorization": f"Bearer {raw_restricted}"},
            json={"model": "shared-fast", "messages": [{"role": "user", "content": "hi"}]},
        )
        assert r_res.status_code == 503
        assert len(fb_route.calls) == 0

        # OpenApp (hitting the same cached route!) MUST still fail over to FallbackProv
        o_res = await client.post(
            "/v1/chat/completions",
            headers={"Authorization": f"Bearer {raw_open}"},
            json={"model": "shared-fast", "messages": [{"role": "user", "content": "hi"}]},
        )
        assert o_res.status_code == 200
        assert len(fb_route.calls) == 1


def test_ttl_cache_bounds_size_with_lru_eviction():
    cache: TTLCache[int] = TTLCache(default_ttl=60.0, maxsize=3)
    cache.set("a", 1)
    cache.set("b", 2)
    cache.set("c", 3)
    # Touch "a" so "b" becomes least recently used
    assert cache.get("a") == 1
    cache.set("d", 4)

    assert len(cache._store) == 3
    assert is_cache_hit(cache.get("a"))
    assert not is_cache_hit(cache.get("b"))
    assert is_cache_hit(cache.get("c"))
    assert is_cache_hit(cache.get("d"))


async def test_invalid_api_key_flood_is_isolated_from_valid_auth_cache(client: AsyncClient):
    clear_all_gateway_caches()
    auth_cache.set("valid-hash", object())

    for i in range(5):
        res = await client.get(
            "/v1/models",
            headers={"Authorization": f"Bearer am_invalid_token_{i}"},
        )
        assert res.status_code == 401

    assert is_cache_hit(auth_cache.get("valid-hash"))
    assert len(auth_cache._store) == 1
    assert len(auth_negative_cache._store) == 5


def test_increment_daily_quota_cache_preserves_original_ttl():
    clear_all_gateway_caches()
    daily_quota_cache.set("app-1", (10, 500), ttl=60.0)
    original_expires_at = daily_quota_cache._store["app-1"][0]

    increment_daily_quota_cache("app-1", 250)

    new_expires_at, (reqs, tokens) = daily_quota_cache._store["app-1"]
    assert new_expires_at == original_expires_at
    assert reqs == 11
    assert tokens == 750


async def test_corrupted_encrypted_key_fails_over_to_healthy_key(
    client: AsyncClient, db_session: AsyncSession
):
    clear_all_gateway_caches()

    prov = Provider(
        name="DecryptProv",
        adapter_type="nvidia_nim",
        base_url="https://decrypt.example.com/v1",
        key_selection_strategy="priority",
        is_enabled=True,
    )
    db_session.add(prov)
    await db_session.flush()

    bad_key = ProviderKey(
        provider_id=prov.id,
        label="CorruptedKey",
        encrypted_key="not-valid-base64-ciphertext!!!",
        key_hint="nvapi-...bad",
        status="active",
        priority=1,
    )
    good_key = ProviderKey(
        provider_id=prov.id,
        label="GoodKey",
        encrypted_key=encrypt_api_key("nvapi-good-secret"),
        key_hint="nvapi-...good",
        status="active",
        priority=2,
    )
    model = Model(
        provider_id=prov.id,
        upstream_name="meta/llama-3.1-8b-instruct",
        alias="decrypt-test-model",
        is_enabled=True,
    )
    app = Application(name="DecryptApp", is_active=True)
    db_session.add_all([bad_key, good_key, model, app])
    await db_session.flush()

    raw_key, pfx = generate_client_api_key()
    db_session.add(
        ApplicationKey(
            application_id=app.id,
            label="k",
            key_prefix=pfx,
            key_hash=hash_client_api_key(raw_key),
            is_active=True,
        )
    )
    await db_session.commit()

    with respx.mock() as mock:
        mock.post("https://decrypt.example.com/v1/chat/completions").mock(
            return_value=httpx.Response(
                200,
                json={
                    "id": "chatcmpl-ok",
                    "object": "chat.completion",
                    "choices": [{"index": 0, "message": {"role": "assistant", "content": "ok"}}],
                    "usage": {"prompt_tokens": 3, "completion_tokens": 2, "total_tokens": 5},
                },
            )
        )
        res = await client.post(
            "/v1/chat/completions",
            headers={"Authorization": f"Bearer {raw_key}"},
            json={"model": "decrypt-test-model", "messages": [{"role": "user", "content": "hi"}]},
        )
        assert res.status_code == 200

    await db_session.refresh(bad_key)
    assert bad_key.status == "invalid"


async def test_routing_policy_picks_most_specific_pattern(db_session: AsyncSession):
    from app.gateway.resolver import resolve_route

    clear_all_gateway_caches()

    p_catchall = Provider(
        name="CatchAllProv",
        adapter_type="nvidia_nim",
        base_url="https://catchall.example.com/v1",
        is_enabled=True,
    )
    p_specific = Provider(
        name="SpecificProv",
        adapter_type="gemini",
        base_url="https://specific.example.com/v1",
        is_enabled=True,
    )
    app = Application(name="PolicyApp", is_active=True)
    db_session.add_all([p_catchall, p_specific, app])
    await db_session.flush()

    # Catch-all created first, more specific pattern created second
    db_session.add(
        RoutingPolicy(
            name="CatchAll",
            model_pattern="*",
            primary_provider_id=p_catchall.id,
            is_enabled=True,
        )
    )
    await db_session.flush()
    db_session.add(
        RoutingPolicy(
            name="GeminiSpecific",
            model_pattern="gemini-*",
            primary_provider_id=p_specific.id,
            is_enabled=True,
        )
    )
    await db_session.commit()

    route = await resolve_route("gemini-2.5-flash", app, db_session)
    assert route.provider.id == p_specific.id


async def test_cross_adapter_fallback_enforces_allowed_models(db_session: AsyncSession):
    from app.gateway.resolver import resolve_route

    clear_all_gateway_caches()

    p_primary = Provider(
        name="PrimaryNim",
        adapter_type="nvidia_nim",
        base_url="https://nim.example.com/v1",
        is_enabled=True,
    )
    p_fallback = Provider(
        name="FallbackGemini",
        adapter_type="gemini",
        base_url="https://gem.example.com/v1",
        is_enabled=True,
    )
    db_session.add_all([p_primary, p_fallback])
    await db_session.flush()

    db_session.add_all(
        [
            Model(
                provider_id=p_primary.id,
                upstream_name="meta/llama-3.1-8b-instruct",
                alias="allowed-fast",
                is_enabled=True,
            ),
            Model(
                provider_id=p_fallback.id,
                upstream_name="gemini-2.5-pro",
                alias="disallowed-pro",
                is_enabled=True,
            ),
            RoutingPolicy(
                name="CrossAdapter",
                model_pattern="allowed-*",
                primary_provider_id=p_primary.id,
                fallback_provider_ids=[p_fallback.id],
                is_enabled=True,
            ),
        ]
    )
    restricted_app = Application(
        name="ModelRestrictedApp",
        is_active=True,
        allowed_models=["allowed-fast"],
    )
    db_session.add(restricted_app)
    await db_session.commit()

    route = await resolve_route("allowed-fast", restricted_app, db_session)
    assert route.provider.id == p_primary.id
    # Substituted fallback model "gemini-2.5-pro" is not in allowed_models -> must be excluded
    assert route.fallback_targets == []



