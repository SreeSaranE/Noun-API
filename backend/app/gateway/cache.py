import time
from collections import OrderedDict
from collections.abc import Callable
from typing import Any, Generic, TypeVar

T = TypeVar("T")
_MISSING = object()


class TTLCache(Generic[T]):
    """Bounded LRU in-memory TTL cache for single-process gateway hot paths."""

    def __init__(self, default_ttl: float = 30.0, maxsize: int = 2048) -> None:
        self.default_ttl = default_ttl
        self.maxsize = max(1, maxsize)
        self._store: OrderedDict[str, tuple[float, T]] = OrderedDict()

    def _prune_expired(self, now: float) -> None:
        expired = [k for k, (exp, _) in self._store.items() if now >= exp]
        for k in expired:
            self._store.pop(k, None)

    def get(self, key: str) -> Any:
        entry = self._store.get(key)
        if entry is None:
            return _MISSING
        expires_at, value = entry
        if time.monotonic() >= expires_at:
            self._store.pop(key, None)
            return _MISSING
        self._store.move_to_end(key)
        return value

    def set(self, key: str, value: T, ttl: float | None = None) -> T:
        now = time.monotonic()
        expires_at = now + (self.default_ttl if ttl is None else ttl)
        self._store[key] = (expires_at, value)
        self._store.move_to_end(key)
        if len(self._store) > self.maxsize:
            self._prune_expired(now)
            while len(self._store) > self.maxsize:
                self._store.popitem(last=False)
        return value

    def update_if_present(self, key: str, updater: Callable[[T], T]) -> bool:
        """Update an existing unexpired entry in-place without extending its TTL."""
        entry = self._store.get(key)
        if entry is None:
            return False
        expires_at, value = entry
        if time.monotonic() >= expires_at:
            self._store.pop(key, None)
            return False
        self._store[key] = (expires_at, updater(value))
        self._store.move_to_end(key)
        return True

    def delete(self, key: str) -> None:
        self._store.pop(key, None)

    def clear(self) -> None:
        self._store.clear()


def is_cache_hit(value: Any) -> bool:
    return value is not _MISSING


# Shared gateway caches (invalidated immediately on /api/admin/* writes)
auth_cache: TTLCache[Any] = TTLCache(default_ttl=300.0, maxsize=4096)
auth_negative_cache: TTLCache[bool] = TTLCache(default_ttl=10.0, maxsize=512)
admin_user_cache: TTLCache[Any] = TTLCache(default_ttl=120.0, maxsize=256)
settings_cache: TTLCache[Any] = TTLCache(default_ttl=300.0, maxsize=64)
route_cache: TTLCache[Any] = TTLCache(default_ttl=300.0, maxsize=2048)
models_cache: TTLCache[list[dict[str, Any]]] = TTLCache(default_ttl=300.0, maxsize=64)
label_maps_cache: TTLCache[tuple[dict[str, str], dict[str, str], dict[str, str]]] = TTLCache(
    default_ttl=300.0, maxsize=16
)
provider_keys_cache: TTLCache[list[Any]] = TTLCache(default_ttl=120.0, maxsize=512)
daily_quota_cache: TTLCache[tuple[int, int]] = TTLCache(default_ttl=60.0, maxsize=4096)
app_touch_cache: TTLCache[bool] = TTLCache(default_ttl=60.0, maxsize=4096)


def clear_all_gateway_caches() -> None:
    """Clear all gateway in-memory caches (used on shutdown, test setup, or bulk admin changes)."""
    auth_cache.clear()
    auth_negative_cache.clear()
    admin_user_cache.clear()
    settings_cache.clear()
    route_cache.clear()
    models_cache.clear()
    label_maps_cache.clear()
    provider_keys_cache.clear()
    daily_quota_cache.clear()
    app_touch_cache.clear()
