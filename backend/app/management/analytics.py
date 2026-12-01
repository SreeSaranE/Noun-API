import asyncio
from datetime import timedelta

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.label_maps import get_label_maps
from app.core.security import get_current_admin
from app.db.base import utc_now
from app.db.models import Application, Provider, ProviderKey, RequestLog, User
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
        .where(Application.is_active.is_(True))
        .scalar_subquery()
        .label("active_apps"),
        select(func.count(Provider.id))
        .where(Provider.is_enabled.is_(True))
        .scalar_subquery()
        .label("active_providers"),
        select(func.count(ProviderKey.id))
        .where(ProviderKey.status == "active")
        .scalar_subquery()
        .label("active_keys"),
        select(func.coalesce(func.sum(ProviderKey.rate_limit_events), 0))
        .scalar_subquery()
        .label("rate_limits"),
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
) -> list[BreakdownItem]:
    stmt = (
        select(
            group_col.label("group_id"),
            func.count(RequestLog.id).label("requests"),
            func.coalesce(func.sum(err_expr), 0).label("errors"),
            func.coalesce(func.sum(RequestLog.total_tokens), 0).label("tokens"),
            func.coalesce(func.sum(RequestLog.estimated_cost), 0.0).label("cost"),
        )
        .where(*filters)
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


@router.get("/usage", response_model=UsageAnalyticsResponse)
async def get_usage_analytics(
    days: int = Query(default=7, ge=1, le=90),
    application_id: str | None = None,
    provider_id: str | None = None,
    provider_key_id: str | None = None,
    model: str | None = None,
    status: str | None = None,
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
    apps, providers, keys = await get_label_maps(db)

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
                return await _query_breakdown(s, col, filters, err_expr, default_id, lookup)

        timeseries, by_provider, by_application, by_model, by_key = await asyncio.gather(
            _run_ts(),
            _run_bd(RequestLog.provider_id, "unknown", providers),
            _run_bd(RequestLog.application_id, "unknown", apps),
            _run_bd(RequestLog.model_requested, "unknown"),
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
            db, RequestLog.provider_id, filters, err_expr, "unknown", providers
        ),
        by_application=await _query_breakdown(
            db, RequestLog.application_id, filters, err_expr, "unknown", apps
        ),
        by_model=await _query_breakdown(
            db, RequestLog.model_requested, filters, err_expr, "unknown"
        ),
        by_key=await _query_breakdown(
            db, RequestLog.provider_key_id, filters, err_expr, "none", keys
        ),
    )
