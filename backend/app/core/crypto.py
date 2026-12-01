import base64
from functools import lru_cache
import hashlib
import hmac
import os
import secrets

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.core.config import get_settings


@lru_cache(maxsize=8)
def _derive_aes_key(master_key: str) -> bytes:
    """Derive a deterministic 256-bit key from the configured master secret."""
    return hashlib.sha256(master_key.encode("utf-8")).digest()


@lru_cache(maxsize=8)
def _get_aesgcm(master_key: str) -> AESGCM:
    """Return a cached AESGCM cipher instance for the given master key."""
    return AESGCM(_derive_aes_key(master_key))


def encrypt_api_key(plaintext: str, master_key: str | None = None) -> str:
    """Encrypt an upstream provider API key using AES-256-GCM."""
    key_material = master_key if master_key is not None else get_settings().master_encryption_key
    nonce = os.urandom(12)
    ciphertext = _get_aesgcm(key_material).encrypt(nonce, plaintext.encode("utf-8"), None)
    nonce_b64 = base64.urlsafe_b64encode(nonce).decode("ascii")
    ct_b64 = base64.urlsafe_b64encode(ciphertext).decode("ascii")
    return f"v1:{nonce_b64}:{ct_b64}"


def decrypt_api_key(token: str, master_key: str | None = None) -> str:
    """Decrypt an AES-256-GCM encrypted upstream provider API key."""
    parts = token.split(":", 2)
    if len(parts) != 3 or parts[0] != "v1":
        raise ValueError("Unsupported encrypted key format")
    key_material = master_key if master_key is not None else get_settings().master_encryption_key
    nonce = base64.urlsafe_b64decode(parts[1].encode("ascii"))
    ciphertext = base64.urlsafe_b64decode(parts[2].encode("ascii"))
    plaintext = _get_aesgcm(key_material).decrypt(nonce, ciphertext, None)
    return plaintext.decode("utf-8")


def mask_api_key(plaintext: str) -> str:
    """Return a non-sensitive masked hint for display in the dashboard."""
    if len(plaintext) <= 8:
        return "****"
    return f"{plaintext[:4]}...{plaintext[-4:]}"


def generate_client_api_key() -> tuple[str, str]:
    """Generate a new client application API key and its display prefix."""
    raw_key = f"am_{secrets.token_urlsafe(32)}"
    return raw_key, raw_key[:11]


def hash_client_api_key(raw_key: str, pepper: str | None = None) -> str:
    """Hash a client application API key using HMAC-SHA256."""
    secret = pepper if pepper is not None else get_settings().client_key_pepper
    return hmac.new(
        secret.encode("utf-8"),
        raw_key.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def verify_client_api_key(raw_key: str, expected_hash: str, pepper: str | None = None) -> bool:
    """Constant-time verification of a client application API key."""
    candidate = hash_client_api_key(raw_key, pepper=pepper)
    return hmac.compare_digest(candidate, expected_hash)
