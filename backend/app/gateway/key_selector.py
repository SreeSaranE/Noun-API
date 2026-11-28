import random
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import utc_now
from app.db.models import ProviderKey

_round_robin_cursors: dict[str, int] = {}


def _is_utc_expired(dt: datetime | None, now: datetime) -> bool:
    if dt is None:
        return False
    aware_dt = dt if dt.tzinfo is not None else dt.replace(tzinfo=UTC)
    return aware_dt <= now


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
        .where(ProviderKey.provider_id == provider_id)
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
