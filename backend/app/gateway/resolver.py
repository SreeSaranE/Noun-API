import fnmatch
from dataclasses import dataclass, field, replace

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.runtime_settings import GatewayRuntimeSettings, get_gateway_runtime_settings
from app.db.models import Application, Model, Provider, RoutingPolicy
from app.gateway.cache import is_cache_hit, route_cache


@dataclass
class ResolvedTarget:
    provider: Provider
    upstream_model: str
    model_record: Model | None = None


@dataclass
class ResolvedRoute:
    provider: Provider
    fallback_providers: list[Provider]
    upstream_model: str
    model_record: Model | None
    strategy_override: str | None
    max_retries: int
    timeout_seconds: float
    fallback_targets: list[ResolvedTarget] = field(default_factory=list)
    gw_settings: GatewayRuntimeSettings | None = None


def _snapshot_provider(p: Provider) -> Provider:
    return Provider(
        id=p.id,
        name=p.name,
        adapter_type=p.adapter_type,
        base_url=p.base_url,
        is_enabled=p.is_enabled,
        key_selection_strategy=p.key_selection_strategy,
        health_status=p.health_status,
        consecutive_failures=p.consecutive_failures,
        circuit_open_until=p.circuit_open_until,
    )


def _snapshot_model(m: Model | None) -> Model | None:
    if m is None:
        return None
    return Model(
        id=m.id,
        provider_id=m.provider_id,
        upstream_name=m.upstream_name,
        alias=m.alias,
        context_limit=m.context_limit,
        supports_streaming=m.supports_streaming,
        supports_multimodal=m.supports_multimodal,
        input_cost_per_1m=m.input_cost_per_1m,
        output_cost_per_1m=m.output_cost_per_1m,
        is_enabled=m.is_enabled,
    )


def _check_app_permissions(
    app: Application,
    provider: Provider,
    model_requested: str,
    upstream_model: str,
) -> None:
    if (
        app.allowed_providers
        and provider.id not in app.allowed_providers
        and provider.name not in app.allowed_providers
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "error": {
                    "message": f"Application is not allowed to use provider '{provider.name}'",
                    "type": "permission_error",
                }
            },
        )
    if (
        app.allowed_models
        and model_requested not in app.allowed_models
        and upstream_model not in app.allowed_models
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "error": {
                    "message": f"Application is not allowed to use model '{model_requested}'",
                    "type": "permission_error",
                }
            },
        )


def _is_target_allowed(
    app: Application,
    provider: Provider,
    model_requested: str,
    upstream_model: str,
    *,
    model_alias: str | None = None,
    is_substituted: bool = False,
) -> bool:
    if (
        app.allowed_providers
        and provider.id not in app.allowed_providers
        and provider.name not in app.allowed_providers
    ):
        return False
    if not app.allowed_models:
        return True
    if is_substituted:
        return (
            upstream_model in app.allowed_models
            or (model_alias is not None and model_alias in app.allowed_models)
        )
    return (
        model_requested in app.allowed_models
        or upstream_model in app.allowed_models
        or (model_alias is not None and model_alias in app.allowed_models)
    )


def _scope_route_for_app(
    route: ResolvedRoute,
    app: Application,
    model_requested: str,
    gw_settings: GatewayRuntimeSettings,
) -> ResolvedRoute:
    """Return a per-request ResolvedRoute with fallback targets filtered by app permissions."""
    _check_app_permissions(app, route.provider, model_requested, route.upstream_model)
    allowed_targets = [
        t
        for t in route.fallback_targets
        if _is_target_allowed(
            app,
            t.provider,
            model_requested,
            t.upstream_model,
            model_alias=t.model_record.alias if t.model_record else None,
            is_substituted=t.upstream_model != route.upstream_model,
        )
    ]
    allowed_providers = [
        p
        for p in route.fallback_providers
        if _is_target_allowed(app, p, model_requested, route.upstream_model)
    ]
    return replace(
        route,
        fallback_targets=allowed_targets,
        fallback_providers=allowed_providers,
        gw_settings=gw_settings,
    )


async def resolve_route(
    model_requested: str,
    app: Application,
    db: AsyncSession,
) -> ResolvedRoute:
    """Resolve requested model/alias into target provider, upstream model, and routing policy."""
    gw_settings = await get_gateway_runtime_settings(db)
    cached_route = route_cache.get(model_requested)
    if is_cache_hit(cached_route):
        return _scope_route_for_app(cached_route, app, model_requested, gw_settings)

    model_record: Model | None = None
    provider: Provider | None = None
    upstream_model = model_requested

    # 1. Check exact alias match (JOIN Provider in 1 query)
    alias_row = (
        await db.execute(
            select(Model, Provider)
            .join(Provider, Model.provider_id == Provider.id)
            .where(
                Model.alias == model_requested,
                Model.deleted_at.is_(None),
                Provider.deleted_at.is_(None),
            )
            .limit(1)
        )
    ).first()
    if alias_row is not None:
        model_record, matched_provider = alias_row
        if not model_record.is_enabled:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={"error": {"message": f"Model '{model_requested}' is disabled", "type": "invalid_request_error"}},
            )
        provider = matched_provider
        upstream_model = model_record.upstream_name

    # 2. Check provider_name/model_name format
    if provider is None and "/" in model_requested:
        provider_name, candidate_model = model_requested.split("/", 1)
        p_res = await db.execute(
            select(Provider).where(Provider.name == provider_name, Provider.deleted_at.is_(None))
        )
        matched_provider = p_res.scalar_one_or_none()
        if matched_provider is not None:
            provider = matched_provider
            upstream_model = candidate_model
            m_res = await db.execute(
                select(Model)
                .where(
                    Model.provider_id == provider.id,
                    Model.upstream_name == upstream_model,
                    Model.deleted_at.is_(None),
                )
                .order_by(Model.created_at.asc())
                .limit(1)
            )
            model_record = m_res.scalars().first()
            if model_record is not None and not model_record.is_enabled:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail={"error": {"message": f"Model '{model_requested}' is disabled", "type": "invalid_request_error"}},
                )

    # 3. Check exact upstream_name match in model registry (JOIN Provider in 1 query)
    if provider is None:
        m_row = (
            await db.execute(
                select(Model, Provider)
                .join(Provider, Model.provider_id == Provider.id)
                .where(
                    Model.upstream_name == model_requested,
                    Model.deleted_at.is_(None),
                    Provider.deleted_at.is_(None),
                )
                .order_by(Model.is_enabled.desc(), Model.created_at.asc())
                .limit(1)
            )
        ).first()
        if m_row is not None:
            model_record, matched_provider = m_row
            if not model_record.is_enabled:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail={"error": {"message": f"Model '{model_requested}' is disabled", "type": "invalid_request_error"}},
                )
            provider = matched_provider
            upstream_model = model_record.upstream_name

    # 4. Check routing policies (most specific pattern wins, then oldest created_at)
    policy: RoutingPolicy | None = None
    policies_res = await db.execute(
        select(RoutingPolicy)
        .where(RoutingPolicy.is_enabled.is_(True))
        .order_by(RoutingPolicy.created_at.asc())
    )
    matched_policies = [
        candidate
        for candidate in policies_res.scalars().all()
        if fnmatch.fnmatch(model_requested, candidate.model_pattern)
    ]
    if matched_policies:
        matched_policies.sort(
            key=lambda p: (
                any(ch in p.model_pattern for ch in "*?["),
                -sum(1 for ch in p.model_pattern if ch not in "*?[]"),
                p.created_at,
            )
        )
        policy = matched_policies[0]

    if provider is None and policy is not None:
        candidate_provider = await db.get(Provider, policy.primary_provider_id)
        if candidate_provider is not None and candidate_provider.deleted_at is None:
            provider = candidate_provider

    if provider is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "error": {
                    "message": f"Model or provider for '{model_requested}' not found",
                    "type": "invalid_request_error",
                }
            },
        )

    if not provider.is_enabled:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "error": {
                    "message": f"Provider '{provider.name}' is disabled",
                    "type": "service_unavailable",
                }
            },
        )

    fallback_providers: list[Provider] = []
    fallback_targets: list[ResolvedTarget] = []
    if policy and policy.fallback_provider_ids:
        fb_ids = [fb_id for fb_id in policy.fallback_provider_ids if fb_id != provider.id]
        if fb_ids:
            fb_rows = (
                await db.execute(
                    select(Provider).where(
                        Provider.id.in_(fb_ids),
                        Provider.is_enabled.is_(True),
                        Provider.deleted_at.is_(None),
                    )
                )
            ).scalars().all()
            fb_by_id = {fb.id: fb for fb in fb_rows}

            fb_models_rows = (
                await db.execute(
                    select(Model)
                    .where(
                        Model.provider_id.in_(list(fb_by_id.keys())),
                        Model.is_enabled.is_(True),
                        Model.deleted_at.is_(None),
                    )
                    .order_by(Model.created_at.asc())
                )
            ).scalars().all()
            models_by_provider: dict[str, list[Model]] = {}
            for m in fb_models_rows:
                models_by_provider.setdefault(m.provider_id, []).append(m)

            for fb_id in fb_ids:
                fb = fb_by_id.get(fb_id)
                if fb is None:
                    continue
                fb_snap = _snapshot_provider(fb)
                fallback_providers.append(fb_snap)
                fb_models = models_by_provider.get(fb.id, [])
                matched_fb_model = next(
                    (
                        m
                        for m in fb_models
                        if m.alias == model_requested or m.upstream_name == upstream_model
                    ),
                    fb_models[0] if (fb.adapter_type != provider.adapter_type and fb_models) else None,
                )
                fb_upstream = matched_fb_model.upstream_name if matched_fb_model else upstream_model
                fallback_targets.append(
                    ResolvedTarget(
                        provider=fb_snap,
                        upstream_model=fb_upstream,
                        model_record=_snapshot_model(matched_fb_model),
                    )
                )

    resolved = ResolvedRoute(
        provider=_snapshot_provider(provider),
        fallback_providers=fallback_providers,
        upstream_model=upstream_model,
        model_record=_snapshot_model(model_record),
        strategy_override=policy.strategy_override if policy else None,
        max_retries=policy.max_retries if policy else gw_settings.max_retries,
        timeout_seconds=policy.timeout_seconds if policy else gw_settings.timeout_seconds,
        fallback_targets=fallback_targets,
        gw_settings=gw_settings,
    )
    route_cache.set(model_requested, resolved)
    return _scope_route_for_app(resolved, app, model_requested, gw_settings)
