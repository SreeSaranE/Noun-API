from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Application, Provider, ProviderKey
from app.gateway.cache import is_cache_hit, label_maps_cache


async def get_label_maps(
    db: AsyncSession,
) -> tuple[dict[str, str], dict[str, str], dict[str, str]]:
    """Return cached (apps, providers, keys) id->label lookup maps."""
    cached = label_maps_cache.get("all")
    if is_cache_hit(cached):
        return cached

    apps = dict((await db.execute(select(Application.id, Application.name))).all())
    provs = dict((await db.execute(select(Provider.id, Provider.name))).all())
    keys = dict((await db.execute(select(ProviderKey.id, ProviderKey.label))).all())
    result = (apps, provs, keys)
    label_maps_cache.set("all", result)
    return result
