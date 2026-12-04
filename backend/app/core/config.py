import ipaddress
from functools import lru_cache
from typing import Literal

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application configuration loaded from environment variables."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    app_name: str = "Noun API"
    environment: Literal["development", "staging", "production"] = "development"
    log_level: str = "INFO"

    # Database (PostgreSQL / Supabase)
    database_url: str = "postgresql+asyncpg://postgres:postgres@localhost:5432/api_manager"
    database_ssl: bool = False
    database_ssl_ca_cert: str | None = None
    database_pooler: bool = False
    database_pool_size: int = 5
    database_max_overflow: int = 10

    # Optional Redis
    redis_url: str | None = None

    # Security & Cryptography
    master_encryption_key: str = "dev-insecure-master-key-change-in-prod-32b"
    client_key_pepper: str = "dev-insecure-pepper-change-in-prod"
    jwt_secret_key: str = "dev-insecure-jwt-secret-change-in-prod"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 1440

    # CORS & Proxy trust
    frontend_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    trusted_proxies: str = ""

    # Gateway defaults
    gateway_default_timeout_seconds: float = 60.0
    gateway_max_retries: int = 3
    gateway_default_cooldown_seconds: int = 60

    @field_validator("database_url", mode="before")
    @classmethod
    def normalize_database_url(cls, value: str) -> str:
        """Ensure PostgreSQL URLs use the asyncpg driver."""
        if value.startswith("postgres://"):
            return value.replace("postgres://", "postgresql+asyncpg://", 1)
        if value.startswith("postgresql://") and "+asyncpg" not in value:
            return value.replace("postgresql://", "postgresql+asyncpg://", 1)
        return value

    @model_validator(mode="after")
    def validate_production_secrets(self) -> "Settings":
        """Reject weak or placeholder secrets when running in staging or production."""
        if self.environment in ("production", "staging"):
            for field_name in ("master_encryption_key", "client_key_pepper", "jwt_secret_key"):
                val = (getattr(self, field_name) or "").strip()
                if len(val) < 32 or val.startswith(("dev-insecure-", "replace-with-")):
                    raise ValueError(
                        f"{self.environment.capitalize()} environment requires a strong custom "
                        f"'{field_name.upper()}' (>= 32 chars)"
                    )
        return self

    @property
    def cors_origins_list(self) -> list[str]:
        return [origin.strip() for origin in self.frontend_origins.split(",") if origin.strip()]

    @property
    def trusted_proxy_networks(
        self,
    ) -> list[ipaddress.IPv4Network | ipaddress.IPv6Network]:
        networks: list[ipaddress.IPv4Network | ipaddress.IPv6Network] = []
        for entry in self.trusted_proxies.split(","):
            raw = entry.strip()
            if not raw:
                continue
            try:
                networks.append(ipaddress.ip_network(raw, strict=False))
            except ValueError:
                continue
        return networks

    @property
    def is_production(self) -> bool:
        return self.environment == "production"


@lru_cache
def get_settings() -> Settings:
    return Settings()
