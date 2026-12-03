import random
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import utc_now
from app.db.models import ProviderKey
from app.gateway.cache import is_cache_hit, provider_keys_cache

_round_robin_cursors: dict[str, int] = {}


def _is_utc_expired(dt: datetime | None, now: datetime) -> bool:
    if dt is None:
        return False
    aware_dt = dt if dt.tzinfo is not None else dt.replace(tzinfo=UTC)
    return aware_dt <= now


def _snapshot_key(k: ProviderKey) -> ProviderKey:
    return ProviderKey(
        id=k.id,
        provider_id=k.provider_id,
        label=k.label,
        encrypted_key=k.encrypted_key,
        key_hint=k.key_hint,
        status=k.status,
        priority=k.priority,
        cooldown_until=k.cooldown_until,
        manual_quota_limit=k.manual_quota_limit,
        estimated_tokens=k.estimated_tokens,
        total_requests=k.total_requests,
        successful_requests=k.successful_requests,
        failed_requests=k.failed_requests,
        rate_limit_events=k.rate_limit_events,
        last_used_at=k.last_used_at,
        last_success_at=k.last_success_at,
        last_failure_at=k.last_failure_at,
    )


async def get_eligible_keys_cached(
    provider_id: str,
    db: AsyncSession,
    exclude_key_ids: set[str] | None = None,
) -> list[ProviderKey]:
    """Fetch eligible keys using short-TTL cache to avoid DB round-trips on the hot path."""
    now = utc_now()
    excluded = exclude_key_ids or set()
    cached = provider_keys_cache.get(provider_id)
    if is_cache_hit(cached):
        keys = cached
    else:
        res = await db.execute(
            select(ProviderKey)
            .where(ProviderKey.provider_id == provider_id, ProviderKey.deleted_at.is_(None))
            .order_by(ProviderKey.priority.asc(), ProviderKey.created_at.asc())
        )
        keys = [_snapshot_key(k) for k in res.scalars().all()]
        provider_keys_cache.set(provider_id, keys)

    eligible: list[ProviderKey] = []
    for key in keys:
        if key.id in excluded:
            continue
        if key.status in ("rate_limited", "cooldown") and _is_utc_expired(key.cooldown_until, now):
            key.status = "active"
            key.cooldown_until = None
        if key.status != "active":
            continue
        if key.manual_quota_limit is not None and key.estimated_tokens >= key.manual_quota_limit:
            continue
        eligible.append(key)
    return eligible


async def get_eligible_keys(
    provider_id: str,
    db: AsyncSession,
    exclude_key_ids: set[str] | None = None,
) -> list[ProviderKey]:
    """Fetch eligible keys for a provider, auto-recovering expired cooldowns."""
    now = utc_now()
    excluded = exclude_key_ids or set()
    res = await db.execute(
        select(ProviderKey)
        .where(ProviderKey.provider_id == provider_id, ProviderKey.deleted_at.is_(None))
        .order_by(ProviderKey.priority.asc(), ProviderKey.created_at.asc())
    )
    keys = list(res.scalars().all())
    eligible: list[ProviderKey] = []

    for key in keys:
        if key.id in excluded:
            continue
        if key.status in ("rate_limited", "cooldown") and _is_utc_expired(key.cooldown_until, now):
            key.status = "active"
            key.cooldown_until = None

        if key.status != "active":
            continue
        if key.manual_quota_limit is not None and key.estimated_tokens >= key.manual_quota_limit:
            continue
        eligible.append(key)

    return eligible


def select_key(keys: list[ProviderKey], strategy: str, provider_id: str) -> ProviderKey:
    """Select one key from eligible keys using the configured strategy."""
    if len(keys) == 1:
        return keys[0]

    if strategy == "least_recently_used":
        epoch = datetime(1970, 1, 1, tzinfo=UTC)
        return min(
            keys,
            key=lambda k: (
                k.last_used_at.replace(tzinfo=UTC)
                if k.last_used_at and k.last_used_at.tzinfo is None
                else (k.last_used_at or epoch)
            ),
        )

    if strategy == "lowest_usage":
        return min(keys, key=lambda k: (k.estimated_tokens, k.total_requests))

    if strategy == "random":
        return random.choice(keys)

    if strategy == "priority":
        return min(keys, key=lambda k: (k.priority, k.total_requests))

    # Default: round_robin (health-aware)
    cursor = _round_robin_cursors.get(provider_id, 0)
    selected = keys[cursor % len(keys)]
    _round_robin_cursors[provider_id] = (cursor + 1) % len(keys)
    return selected
