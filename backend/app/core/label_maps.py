from sqlalchemy import and_, false, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Application, Model, Provider, ProviderKey, RequestLog
from app.gateway.cache import is_cache_hit, label_maps_cache


async def build_active_request_filters(db: AsyncSession) -> list:
    """Return WHERE clauses selecting requests tied only to active (non-deleted) entities."""
    active_app_ids = select(Application.id).where(Application.deleted_at.is_(None))
    active_provider_ids = select(Provider.id).where(Provider.deleted_at.is_(None))
    active_key_ids = select(ProviderKey.id).where(ProviderKey.deleted_at.is_(None))

    active_models = (
        await db.execute(select(Model).where(Model.deleted_at.is_(None)))
    ).scalars().all()
    active_model_ids = [m.id for m in active_models]
    active_model_names = {
        name
        for m in active_models
        for name in (m.alias, m.upstream_name)
        if name
    }

    model_clauses = []
    if active_model_ids:
        model_clauses.append(RequestLog.model_id.in_(active_model_ids))
    if active_model_names:
        model_clauses.append(
            and_(
                RequestLog.model_id.is_(None),
                or_(
                    RequestLog.model_requested.in_(active_model_names),
                    RequestLog.model_resolved.in_(active_model_names),
                ),
            )
        )
    model_filter = or_(*model_clauses) if model_clauses else false()

    return [
        RequestLog.application_id.in_(active_app_ids),
        RequestLog.provider_id.in_(active_provider_ids),
        or_(
            RequestLog.provider_key_id.is_(None),
            RequestLog.provider_key_id.in_(active_key_ids),
        ),
        model_filter,
    ]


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
