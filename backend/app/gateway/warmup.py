import logging
import time

from sqlalchemy import select

from app.core.runtime_settings import get_gateway_runtime_settings
from app.db.models import Application, ApplicationKey, Model, Provider, ProviderKey
from app.db.session import AsyncSessionLocal
from app.gateway.auth import _snapshot_application
from app.gateway.cache import auth_cache, models_cache, provider_keys_cache
from app.gateway.http_client import get_shared_http_client
from app.gateway.key_selector import _snapshot_key

logger = logging.getLogger(__name__)


async def warmup_gateway() -> None:
    """Pre-warm DB connection pool, HTTP client, and gateway caches on startup."""
    started = time.perf_counter()
    try:
        get_shared_http_client()
        async with AsyncSessionLocal() as db:
            await get_gateway_runtime_settings(db)

            # Pre-load active client API keys into auth_cache
            auth_rows = (
                await db.execute(
                    select(ApplicationKey, Application)
                    .join(Application, ApplicationKey.application_id == Application.id)
                    .where(
                        ApplicationKey.is_active.is_(True),
                        ApplicationKey.revoked_at.is_(None),
                        Application.is_active.is_(True),
                        Application.deleted_at.is_(None),
                    )
                )
            ).all()
            for app_key, app in auth_rows:
                auth_cache.set(app_key.key_hash, _snapshot_application(app, app_key.id))

            # Pre-load enabled models into models_cache
            model_rows = (
                await db.execute(
                    select(
                        Model.alias,
                        Model.upstream_name,
                        Model.context_limit,
                        Model.supports_streaming,
                        Model.supports_multimodal,
                        Provider.id.label("provider_id"),
                        Provider.name.label("provider_name"),
                    )
                    .join(Provider, Model.provider_id == Provider.id)
                    .where(
                        Model.is_enabled.is_(True),
                        Model.deleted_at.is_(None),
                        Provider.is_enabled.is_(True),
                        Provider.deleted_at.is_(None),
                    )
                )
            ).all()
            models_cache.set(
                "enabled_models",
                [
                    {
                        "alias": r.alias,
                        "upstream_name": r.upstream_name,
                        "context_limit": r.context_limit,
                        "supports_streaming": r.supports_streaming,
                        "supports_multimodal": r.supports_multimodal,
                        "provider_id": r.provider_id,
                        "provider_name": r.provider_name,
                    }
                    for r in model_rows
                ],
            )

            # Pre-load provider keys grouped by provider_id
            key_rows = (
                await db.execute(
                    select(ProviderKey)
                    .join(Provider, ProviderKey.provider_id == Provider.id)
                    .where(
                        ProviderKey.deleted_at.is_(None),
                        Provider.deleted_at.is_(None),
                    )
                    .order_by(ProviderKey.priority.asc(), ProviderKey.created_at.asc())
                )
            ).scalars().all()
            keys_by_provider: dict[str, list[ProviderKey]] = {}
            for k in key_rows:
                keys_by_provider.setdefault(k.provider_id, []).append(_snapshot_key(k))
            for prov_id, keys in keys_by_provider.items():
                provider_keys_cache.set(prov_id, keys)

        elapsed_ms = (time.perf_counter() - started) * 1000.0
        logger.info("Gateway warmup completed in %.0f ms", elapsed_ms)
    except Exception as exc:
        logger.warning("Gateway warmup skipped/failed: %s", exc)
