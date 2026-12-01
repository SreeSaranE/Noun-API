import time
from typing import Any, Generic, TypeVar

T = TypeVar("T")
_MISSING = object()


class TTLCache(Generic[T]):
    """Lightweight in-memory TTL cache for single-process gateway hot paths."""

    def __init__(self, default_ttl: float = 30.0) -> None:
        self.default_ttl = default_ttl
        self._store: dict[str, tuple[float, T]] = {}

    def get(self, key: str) -> Any:
        entry = self._store.get(key)
        if entry is None:
            return _MISSING
        expires_at, value = entry
        if time.monotonic() >= expires_at:
            self._store.pop(key, None)
            return _MISSING
        return value

    def set(self, key: str, value: T, ttl: float | None = None) -> T:
        expires_at = time.monotonic() + (self.default_ttl if ttl is None else ttl)
        self._store[key] = (expires_at, value)
        return value

    def delete(self, key: str) -> None:
        self._store.pop(key, None)

    def clear(self) -> None:
        self._store.clear()


def is_cache_hit(value: Any) -> bool:
    return value is not _MISSING


# Shared gateway caches (invalidated immediately on /api/admin/* writes)
auth_cache: TTLCache[Any] = TTLCache(default_ttl=300.0)
admin_user_cache: TTLCache[Any] = TTLCache(default_ttl=120.0)
settings_cache: TTLCache[Any] = TTLCache(default_ttl=300.0)
route_cache: TTLCache[Any] = TTLCache(default_ttl=300.0)
models_cache: TTLCache[list[dict[str, Any]]] = TTLCache(default_ttl=300.0)
label_maps_cache: TTLCache[tuple[dict[str, str], dict[str, str], dict[str, str]]] = TTLCache(
    default_ttl=300.0
)
provider_keys_cache: TTLCache[list[Any]] = TTLCache(default_ttl=120.0)
daily_quota_cache: TTLCache[tuple[int, int]] = TTLCache(default_ttl=60.0)
app_touch_cache: TTLCache[bool] = TTLCache(default_ttl=60.0)


def clear_all_gateway_caches() -> None:
    """Clear all gateway in-memory caches (used on shutdown, test setup, or bulk admin changes)."""
    auth_cache.clear()
    admin_user_cache.clear()
    settings_cache.clear()
    route_cache.clear()
    models_cache.clear()
    label_maps_cache.clear()
    provider_keys_cache.clear()
    daily_quota_cache.clear()
    app_touch_cache.clear()
