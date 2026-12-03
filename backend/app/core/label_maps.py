from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Application, Provider, ProviderKey
from app.gateway.cache import is_cache_hit, label_maps_cache


async def get_label_maps(
    db: AsyncSession,
    *,
    include_deleted: bool = True,
) -> tuple[dict[str, str], dict[str, str], dict[str, str]]:
    """Return cached (apps, providers, keys) id->label lookup maps."""
    cache_key = "all" if include_deleted else "active"
    cached = label_maps_cache.get(cache_key)
    if is_cache_hit(cached):
        return cached

    app_stmt = select(Application.id, Application.name)
    prov_stmt = select(Provider.id, Provider.name)
    key_stmt = select(ProviderKey.id, ProviderKey.label)
    if not include_deleted:
        app_stmt = app_stmt.where(Application.deleted_at.is_(None))
        prov_stmt = prov_stmt.where(Provider.deleted_at.is_(None))
        key_stmt = key_stmt.where(ProviderKey.deleted_at.is_(None))

    apps = dict((await db.execute(app_stmt)).all())
    provs = dict((await db.execute(prov_stmt)).all())
    keys = dict((await db.execute(key_stmt)).all())
    result = (apps, provs, keys)
    label_maps_cache.set(cache_key, result)
    return result
