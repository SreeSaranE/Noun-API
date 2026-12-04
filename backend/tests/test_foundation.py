from httpx import AsyncClient

from app.core.crypto import (
    decrypt_api_key,
    encrypt_api_key,
    generate_client_api_key,
    hash_client_api_key,
    mask_api_key,
    verify_client_api_key,
)
from app.core.logging import redact_secrets


def test_ssl_context_builder():
    import ssl

    from app.db.session import _build_ssl_context

    ctx = _build_ssl_context()
    assert ctx.verify_mode == ssl.CERT_REQUIRED
    assert ctx.check_hostname is True


def test_production_rejects_default_secrets():
    import pytest

    from app.core.config import Settings

    with pytest.raises(ValueError, match="master_encryption_key".upper()):
        Settings(_env_file=None, environment="production")

    with pytest.raises(ValueError, match="CLIENT_KEY_PEPPER"):
        Settings(
            _env_file=None,
            environment="staging",
            master_encryption_key="a" * 32,
            client_key_pepper="replace-with-strong-pepper-value-32chars",
            jwt_secret_key="c" * 32,
        )

    prod = Settings(
        _env_file=None,
        environment="production",
        master_encryption_key="prod-master-key-32-bytes-minimum",
        client_key_pepper="prod-pepper-secret-32-bytes-min!",
        jwt_secret_key="prod-jwt-secret-32-bytes-minimum",
    )
    assert prod.is_production is True


def test_upstream_key_encryption_roundtrip():
    secret = "AIzaSyTestKey1234567890abcdef"
    encrypted = encrypt_api_key(secret, master_key="test-master-secret")
    assert secret not in encrypted
    assert decrypt_api_key(encrypted, master_key="test-master-secret") == secret
    assert mask_api_key(secret) == "AIza...cdef"


def test_client_key_generation_and_hashing():
    raw_key, prefix = generate_client_api_key()
    assert raw_key.startswith("am_")
    assert prefix == raw_key[:11]
    hashed = hash_client_api_key(raw_key, pepper="test-pepper")
    assert verify_client_api_key(raw_key, hashed, pepper="test-pepper") is True
    assert verify_client_api_key("am_wrong_key", hashed, pepper="test-pepper") is False


def test_log_redaction():
    msg = (
        "Calling with Bearer am_secretTokenValue123 and "
        "x-goog-api-key=AIzaSyAbCdEfGhIjKlMnOpQrStUv and nvapi-1234567890abcdefghij"
    )
    scrubbed = redact_secrets(msg)
    assert "am_secretTokenValue123" not in scrubbed
    assert "AIzaSyAbCdEfGhIjKlMnOpQrStUv" not in scrubbed
    assert "nvapi-1234567890abcdefghij" not in scrubbed


async def test_health_endpoints(client: AsyncClient):
    res_live = await client.get("/health")
    assert res_live.status_code == 200
    assert res_live.json() == {"status": "ok"}

    res_ready = await client.get("/health/ready")
    assert res_ready.status_code == 200
    assert res_ready.json() == {"status": "ready", "database": "ok"}


async def test_admin_setup_login_and_me(client: AsyncClient):
    status_res = await client.get("/api/admin/auth/status")
    assert status_res.status_code == 200
    assert status_res.json() == {"setup_required": True}

    setup_res = await client.post(
        "/api/admin/auth/setup",
        json={"email": "admin@example.com", "password": "strongpassword123"},
    )
    assert setup_res.status_code == 201
    token = setup_res.json()["access_token"]
    assert setup_res.json()["user"]["email"] == "admin@example.com"

    # Second setup must be rejected
    setup_again = await client.post(
        "/api/admin/auth/setup",
        json={"email": "other@example.com", "password": "strongpassword123"},
    )
    assert setup_again.status_code == 403

    # Me endpoint requires valid token
    me_unauth = await client.get("/api/admin/auth/me")
    assert me_unauth.status_code == 401

    me_res = await client.get(
        "/api/admin/auth/me",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert me_res.status_code == 200
    assert me_res.json()["email"] == "admin@example.com"

    # Login works
    login_res = await client.post(
        "/api/admin/auth/login",
        json={"email": "admin@example.com", "password": "strongpassword123"},
    )
    assert login_res.status_code == 200
    assert "access_token" in login_res.json()


async def test_admin_login_rate_limiting(client: AsyncClient):
    setup_res = await client.post(
        "/api/admin/auth/setup",
        json={"email": "ratelimit@example.com", "password": "strongpassword123"},
    )
    assert setup_res.status_code == 201

    for _ in range(10):
        res = await client.post(
            "/api/admin/auth/login",
            json={"email": "ratelimit@example.com", "password": "wrongpassword"},
        )
        assert res.status_code == 401

    blocked = await client.post(
        "/api/admin/auth/login",
        json={"email": "ratelimit@example.com", "password": "strongpassword123"},
    )
    assert blocked.status_code == 429
