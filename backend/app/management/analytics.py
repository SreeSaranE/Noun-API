import asyncio
from datetime import timedelta

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.label_maps import get_label_maps
from app.core.security import get_current_admin
from app.db.base import utc_now
from app.db.models import Application, Model, Provider, ProviderKey, RequestLog, User
from app.db.session import get_db

router = APIRouter(prefix="/api/admin/analytics", tags=["admin-analytics"])


class OverviewStatsResponse(BaseModel):
    total_requests: int
    successful_requests: int
    failed_requests: int
    total_tokens: int
    estimated_cost: float
    active_applications: int
    active_providers: int
    active_keys: int
    rate_limit_events: int
    avg_latency_ms: float


class TimeSeriesPoint(BaseModel):
    bucket: str
    requests: int
    errors: int
    tokens: int
    avg_latency_ms: float


class BreakdownItem(BaseModel):
    id: str
    label: str
    requests: int
    tokens: int
    errors: int
    estimated_cost: float


class UsageAnalyticsResponse(BaseModel):
    timeseries: list[TimeSeriesPoint]
    by_provider: list[BreakdownItem]
    by_application: list[BreakdownItem]
    by_model: list[BreakdownItem]
    by_key: list[BreakdownItem]


@router.get("/overview", response_model=OverviewStatsResponse)
async def get_overview(
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> OverviewStatsResponse:
    req_agg = select(
        func.count(RequestLog.id).label("total_requests"),
        func.coalesce(
            func.sum(case((RequestLog.status == "success", 1), else_=0)), 0
        ).label("succ_requests"),
        func.coalesce(
            func.sum(case((RequestLog.status == "rate_limited", 1), else_=0)), 0
        ).label("rate_limits"),
        func.coalesce(func.sum(RequestLog.total_tokens), 0).label("total_tokens"),
        func.coalesce(func.sum(RequestLog.estimated_cost), 0.0).label("estimated_cost"),
        func.coalesce(func.avg(RequestLog.latency_ms), 0.0).label("avg_latency_ms"),
    ).subquery()

    stmt = select(
        req_agg.c.total_requests,
        req_agg.c.succ_requests,
        req_agg.c.total_tokens,
        req_agg.c.estimated_cost,
        req_agg.c.avg_latency_ms,
        select(func.count(Application.id))
        .where(Application.is_active.is_(True), Application.deleted_at.is_(None))
        .scalar_subquery()
        .label("active_apps"),
        select(func.count(Provider.id))
        .where(Provider.is_enabled.is_(True), Provider.deleted_at.is_(None))
        .scalar_subquery()
        .label("active_providers"),
        select(func.count(ProviderKey.id))
        .where(ProviderKey.status == "active", ProviderKey.deleted_at.is_(None))
        .scalar_subquery()
        .label("active_keys"),
        req_agg.c.rate_limits,
    )
    row = (await db.execute(stmt)).one()

    total_reqs = int(row.total_requests or 0)
    succ_reqs = int(row.succ_requests or 0)
    return OverviewStatsResponse(
        total_requests=total_reqs,
        successful_requests=succ_reqs,
        failed_requests=max(0, total_reqs - succ_reqs),
        total_tokens=int(row.total_tokens or 0),
        estimated_cost=round(float(row.estimated_cost or 0.0), 6),
        active_applications=int(row.active_apps or 0),
        active_providers=int(row.active_providers or 0),
        active_keys=int(row.active_keys or 0),
        rate_limit_events=int(row.rate_limits or 0),
        avg_latency_ms=round(float(row.avg_latency_ms or 0.0), 2),
    )


async def _query_breakdown(
    db: AsyncSession,
    group_col,
    filters: list,
    err_expr,
    fallback_id: str,
    label_lookup: dict[str, str] | None = None,
    *,
    only_known_ids: bool = False,
) -> list[BreakdownItem]:
    query_filters = list(filters)
    if only_known_ids:
        if not label_lookup:
            return []
        query_filters.append(group_col.in_(list(label_lookup.keys())))

    stmt = (
        select(
            group_col.label("group_id"),
            func.count(RequestLog.id).label("requests"),
            func.coalesce(func.sum(err_expr), 0).label("errors"),
            func.coalesce(func.sum(RequestLog.total_tokens), 0).label("tokens"),
            func.coalesce(func.sum(RequestLog.estimated_cost), 0.0).label("cost"),
        )
        .where(*query_filters)
        .group_by(group_col)
        .order_by(func.count(RequestLog.id).desc())
    )
    rows = (await db.execute(stmt)).all()
    items = [
        BreakdownItem(
            id=(gid := row.group_id or fallback_id),
            label=label_lookup.get(gid, gid) if label_lookup else gid,
            requests=int(row.requests or 0),
            tokens=int(row.tokens or 0),
            errors=int(row.errors or 0),
            estimated_cost=round(float(row.cost or 0.0), 6),
        )
        for row in rows
    ]
    return sorted(items, key=lambda x: x.requests, reverse=True)


async def _query_model_breakdown(
    db: AsyncSession,
    filters: list,
    err_expr,
    *,
    include_deleted: bool = False,
) -> list[BreakdownItem]:
    models_stmt = select(Model)
    if not include_deleted:
        models_stmt = models_stmt.where(Model.deleted_at.is_(None))
    all_models = (await db.execute(models_stmt.order_by(Model.created_at.asc()))).scalars().all()

    active_models = [m for m in all_models if m.deleted_at is None]
    active_by_id = {m.id: m for m in active_models}
    active_by_alias = {m.alias: m for m in active_models if m.alias}
    active_by_prov_upstream: dict[tuple[str, str], Model] = {}
    active_by_upstream: dict[str, Model] = {}
    for m in active_models:
        active_by_prov_upstream.setdefault((m.provider_id, m.upstream_name), m)
        active_by_upstream.setdefault(m.upstream_name, m)

    all_labels_by_id = {m.id: (m.alias or m.upstream_name) for m in all_models}

    stmt = (
        select(
            RequestLog.model_id,
            RequestLog.provider_id,
            RequestLog.model_requested,
            RequestLog.model_resolved,
            func.count(RequestLog.id).label("requests"),
            func.coalesce(func.sum(err_expr), 0).label("errors"),
            func.coalesce(func.sum(RequestLog.total_tokens), 0).label("tokens"),
            func.coalesce(func.sum(RequestLog.estimated_cost), 0.0).label("cost"),
        )
        .where(*filters)
        .group_by(
            RequestLog.model_id,
            RequestLog.provider_id,
            RequestLog.model_requested,
            RequestLog.model_resolved,
        )
    )
    rows = (await db.execute(stmt)).all()

    merged: dict[str, dict[str, object]] = {}
    for row in rows:
        matched: Model | None = None
        if row.model_id and row.model_id in active_by_id:
            matched = active_by_id[row.model_id]
        elif row.model_requested and row.model_requested in active_by_alias:
            matched = active_by_alias[row.model_requested]
        else:
            candidate = row.model_resolved or row.model_requested
            if row.provider_id and candidate:
                matched = active_by_prov_upstream.get((row.provider_id, candidate))
            if matched is None and candidate:
                matched = active_by_upstream.get(candidate)

        if matched is not None:
            group_key = matched.id
            item_id = matched.alias or matched.upstream_name
            label = item_id
        elif include_deleted:
            group_key = row.model_id or row.model_requested or "unknown"
            label = (
                all_labels_by_id.get(row.model_id)
                if row.model_id
                else None
            ) or row.model_requested or "unknown"
            item_id = label
        else:
            continue

        acc = merged.get(group_key)
        if acc is None:
            merged[group_key] = {
                "id": item_id,
                "label": label,
                "requests": int(row.requests or 0),
                "errors": int(row.errors or 0),
                "tokens": int(row.tokens or 0),
                "cost": float(row.cost or 0.0),
            }
        else:
            acc["requests"] = int(acc["requests"]) + int(row.requests or 0)
            acc["errors"] = int(acc["errors"]) + int(row.errors or 0)
            acc["tokens"] = int(acc["tokens"]) + int(row.tokens or 0)
            acc["cost"] = float(acc["cost"]) + float(row.cost or 0.0)

    items = [
        BreakdownItem(
            id=str(acc["id"]),
            label=str(acc["label"]),
            requests=int(acc["requests"]),
            tokens=int(acc["tokens"]),
            errors=int(acc["errors"]),
            estimated_cost=round(float(acc["cost"]), 6),
        )
        for acc in merged.values()
    ]
    return sorted(items, key=lambda x: x.requests, reverse=True)


@router.get("/usage", response_model=UsageAnalyticsResponse)
async def get_usage_analytics(
    days: int = Query(default=7, ge=1, le=90),
    application_id: str | None = None,
    provider_id: str | None = None,
    provider_key_id: str | None = None,
    model: str | None = None,
    status: str | None = None,
    include_deleted: bool = Query(default=False),
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> UsageAnalyticsResponse:
    since = utc_now() - timedelta(days=days)
    filters = [RequestLog.created_at >= since]
    if application_id:
        filters.append(RequestLog.application_id == application_id)
    if provider_id:
        filters.append(RequestLog.provider_id == provider_id)
    if provider_key_id:
        filters.append(RequestLog.provider_key_id == provider_key_id)
    if model:
        filters.append(RequestLog.model_requested == model)
    if status:
        filters.append(RequestLog.status == status)

    err_expr = case((RequestLog.status != "success", 1), else_=0)
    dialect_name = db.get_bind().dialect.name
    if dialect_name == "postgresql":
        fmt = "YYYY-MM-DD" if days > 2 else "YYYY-MM-DD HH24:00"
        bucket_expr = func.to_char(func.timezone("UTC", RequestLog.created_at), fmt)
    else:
        fmt = "%Y-%m-%d" if days > 2 else "%Y-%m-%d %H:00"
        bucket_expr = func.strftime(fmt, RequestLog.created_at)

    ts_stmt = (
        select(
            bucket_expr.label("bucket"),
            func.count(RequestLog.id).label("requests"),
            func.coalesce(func.sum(err_expr), 0).label("errors"),
            func.coalesce(func.sum(RequestLog.total_tokens), 0).label("tokens"),
            func.coalesce(func.avg(RequestLog.latency_ms), 0.0).label("avg_latency_ms"),
        )
        .where(*filters)
        .group_by(bucket_expr)
        .order_by(bucket_expr.asc())
    )
    apps, providers, keys = await get_label_maps(db, include_deleted=include_deleted)
    only_known = not include_deleted

    if dialect_name == "postgresql":
        async_bind = AsyncEngine(db.get_bind())

        async def _run_ts() -> list[TimeSeriesPoint]:
            async with AsyncSession(bind=async_bind, expire_on_commit=False) as s:
                rows = (await s.execute(ts_stmt)).all()
            return [
                TimeSeriesPoint(
                    bucket=str(row.bucket),
                    requests=int(row.requests or 0),
                    errors=int(row.errors or 0),
                    tokens=int(row.tokens or 0),
                    avg_latency_ms=round(float(row.avg_latency_ms or 0.0), 2),
                )
                for row in rows
            ]

        async def _run_bd(col, default_id: str, lookup: dict[str, str] | None = None):
            async with AsyncSession(bind=async_bind, expire_on_commit=False) as s:
                return await _query_breakdown(
                    s,
                    col,
                    filters,
                    err_expr,
                    default_id,
                    lookup,
                    only_known_ids=only_known,
                )

        async def _run_model_bd() -> list[BreakdownItem]:
            async with AsyncSession(bind=async_bind, expire_on_commit=False) as s:
                return await _query_model_breakdown(
                    s, filters, err_expr, include_deleted=include_deleted
                )

        timeseries, by_provider, by_application, by_model, by_key = await asyncio.gather(
            _run_ts(),
            _run_bd(RequestLog.provider_id, "unknown", providers),
            _run_bd(RequestLog.application_id, "unknown", apps),
            _run_model_bd(),
            _run_bd(RequestLog.provider_key_id, "none", keys),
        )
        return UsageAnalyticsResponse(
            timeseries=timeseries,
            by_provider=by_provider,
            by_application=by_application,
            by_model=by_model,
            by_key=by_key,
        )

    ts_rows = (await db.execute(ts_stmt)).all()
    timeseries = [
        TimeSeriesPoint(
            bucket=str(row.bucket),
            requests=int(row.requests or 0),
            errors=int(row.errors or 0),
            tokens=int(row.tokens or 0),
            avg_latency_ms=round(float(row.avg_latency_ms or 0.0), 2),
        )
        for row in ts_rows
    ]

    return UsageAnalyticsResponse(
        timeseries=timeseries,
        by_provider=await _query_breakdown(
            db,
            RequestLog.provider_id,
            filters,
            err_expr,
            "unknown",
            providers,
            only_known_ids=only_known,
        ),
        by_application=await _query_breakdown(
            db,
            RequestLog.application_id,
            filters,
            err_expr,
            "unknown",
            apps,
            only_known_ids=only_known,
        ),
        by_model=await _query_model_breakdown(
            db, filters, err_expr, include_deleted=include_deleted
        ),
        by_key=await _query_breakdown(
            db,
            RequestLog.provider_key_id,
            filters,
            err_expr,
            "none",
            keys,
            only_known_ids=only_known,
        ),
    )
