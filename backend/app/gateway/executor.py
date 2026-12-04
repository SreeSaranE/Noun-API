import asyncio
import logging
import time
import uuid
from collections.abc import AsyncIterator
from contextlib import suppress
from datetime import UTC, timedelta
from typing import Any

import httpx
from anyio import CancelScope
from fastapi import BackgroundTasks, HTTPException, status
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.crypto import decrypt_api_key
from app.core.runtime_settings import get_gateway_runtime_settings
from app.core.url_safety import validate_provider_base_url_async
from app.db.base import utc_now
from app.db.models import (
    Application,
    Model,
    Provider,
    ProviderKey,
    RequestAttempt,
    RequestLog,
)
from app.gateway.auth import touch_app_and_key_if_due
from app.gateway.cache import provider_keys_cache
from app.gateway.http_client import get_shared_http_client
from app.gateway.key_selector import get_eligible_keys_cached, select_key
from app.gateway.rate_limit import increment_daily_quota_cache
from app.gateway.resolver import ResolvedRoute, ResolvedTarget
from app.providers.base import NormalizedUsage, ProviderError
from app.providers.registry import get_provider_adapter

logger = logging.getLogger(__name__)

_CIRCUIT_FAILURE_THRESHOLD = 5
_CIRCUIT_OPEN_SECONDS = 30


def _compute_cost_from_rates(
    input_cost_per_1m: float | None,
    output_cost_per_1m: float | None,
    usage: NormalizedUsage,
) -> float | None:
    if input_cost_per_1m is None and output_cost_per_1m is None:
        return None
    in_cost = (usage.input_tokens / 1_000_000.0) * (input_cost_per_1m or 0.0)
    out_cost = (usage.output_tokens / 1_000_000.0) * (output_cost_per_1m or 0.0)
    return round(in_cost + out_cost, 8)


def _compute_cost(model_record: Model | None, usage: NormalizedUsage) -> float | None:
    if model_record is None:
        return None
    return _compute_cost_from_rates(
        model_record.input_cost_per_1m,
        model_record.output_cost_per_1m,
        usage,
    )


def _is_circuit_open(provider: Provider) -> bool:
    if provider.circuit_open_until is None:
        return False
    now = utc_now()
    until = (
        provider.circuit_open_until
        if provider.circuit_open_until.tzinfo is not None
        else provider.circuit_open_until.replace(tzinfo=UTC)
    )
    if until <= now:
        provider.circuit_open_until = None
        provider.health_status = "healthy"
        provider.consecutive_failures = 0
        return False
    return True


def _apply_key_failure(
    key: ProviderKey, err: ProviderError, default_cooldown_seconds: int = 60
) -> tuple[int, int]:
    now = utc_now()
    key.failed_requests += 1
    key.last_failure_at = now
    rate_limit_delta = 0

    if err.category == "rate_limited":
        cooldown = err.retry_after_seconds or default_cooldown_seconds
        key.status = "rate_limited"
        key.cooldown_until = now + timedelta(seconds=cooldown)
        key.rate_limit_events += 1
        rate_limit_delta = 1
    elif err.category == "quota_exhausted":
        key.status = "quota_exhausted"
        key.rate_limit_events += 1
        rate_limit_delta = 1
    elif err.category == "invalid_key":
        key.status = "invalid"

    return 1, rate_limit_delta


def _apply_provider_failure(provider: Provider, err: ProviderError) -> None:
    if err.category != "provider_unavailable":
        return
    provider.consecutive_failures += 1
    if provider.consecutive_failures >= _CIRCUIT_FAILURE_THRESHOLD:
        provider.health_status = "unavailable"
        provider.circuit_open_until = utc_now() + timedelta(seconds=_CIRCUIT_OPEN_SECONDS)
    else:
        provider.health_status = "degraded"


def _apply_success(provider: Provider, key: ProviderKey, usage: NormalizedUsage) -> None:
    now = utc_now()
    key.successful_requests += 1
    key.last_success_at = now
    key.estimated_tokens += usage.total_tokens
    provider.consecutive_failures = 0
    provider.health_status = "healthy"
    provider.circuit_open_until = None


async def _persist_provider_state(db: AsyncSession, provider: Provider) -> None:
    await db.execute(
        update(Provider)
        .where(Provider.id == provider.id)
        .values(
            health_status=provider.health_status,
            consecutive_failures=provider.consecutive_failures,
            circuit_open_until=provider.circuit_open_until,
        )
    )


async def _persist_key_state(
    db: AsyncSession,
    key: ProviderKey,
    *,
    total_delta: int = 0,
    success_delta: int = 0,
    failure_delta: int = 0,
    rate_limit_delta: int = 0,
    tokens_delta: int = 0,
    update_status: bool = True,
) -> None:
    values: dict[str, Any] = {}
    if update_status:
        values["status"] = key.status
        values["cooldown_until"] = key.cooldown_until
    if key.last_used_at is not None and total_delta:
        values["last_used_at"] = key.last_used_at
    if success_delta and key.last_success_at is not None:
        values["last_success_at"] = key.last_success_at
    if failure_delta and key.last_failure_at is not None:
        values["last_failure_at"] = key.last_failure_at
    if total_delta:
        values["total_requests"] = ProviderKey.total_requests + total_delta
    if success_delta:
        values["successful_requests"] = ProviderKey.successful_requests + success_delta
    if failure_delta:
        values["failed_requests"] = ProviderKey.failed_requests + failure_delta
    if rate_limit_delta:
        values["rate_limit_events"] = ProviderKey.rate_limit_events + rate_limit_delta
    if tokens_delta:
        values["estimated_tokens"] = ProviderKey.estimated_tokens + tokens_delta

    if not values:
        return
    await db.execute(update(ProviderKey).where(ProviderKey.id == key.id).values(**values))


async def _persist_non_stream_success(
    async_bind: AsyncEngine,
    provider: Provider,
    key: ProviderKey,
    tokens_delta: int,
    req_log_data: dict[str, Any],
    attempt_snapshots: list[dict[str, Any]],
    app_id: str,
    app_key_id: str | None,
) -> None:
    """Persist non-streaming success state and logs in a background task after response."""
    try:
        async with AsyncSession(bind=async_bind, expire_on_commit=False) as log_db:
            await _persist_provider_state(log_db, provider)
            await _persist_key_state(
                log_db,
                key,
                total_delta=1,
                success_delta=1,
                tokens_delta=tokens_delta,
            )
            log_db.add(RequestLog(**req_log_data))
            await log_db.flush()
            log_db.add_all([RequestAttempt(**snap) for snap in attempt_snapshots])
            await touch_app_and_key_if_due(log_db, app_id, app_key_id)
            await log_db.commit()
    except Exception:
        logger.exception("Failed to persist non-streaming request log %s", req_log_data.get("id"))


def _build_targets(route: ResolvedRoute) -> list[ResolvedTarget]:
    """Return primary target followed by ordered fallback targets with per-provider models."""
    return [
        ResolvedTarget(
            provider=route.provider,
            upstream_model=route.upstream_model,
            model_record=route.model_record,
        ),
        *(
            route.fallback_targets
            if route.fallback_targets
            else [
                ResolvedTarget(
                    provider=fb,
                    upstream_model=route.upstream_model,
                    model_record=route.model_record,
                )
                for fb in route.fallback_providers
            ]
        ),
    ]


async def execute_chat_completion(
    route: ResolvedRoute,
    app: Application,
    model_requested: str,
    payload: dict[str, Any],
    db: AsyncSession,
    background_tasks: BackgroundTasks | None = None,
) -> dict[str, Any]:
    """Execute a non-streaming chat completion with key rotation and automatic failover."""
    started = time.perf_counter()
    request_id = str(uuid.uuid4())
    gw_settings = route.gw_settings or await get_gateway_runtime_settings(db)
    log_content = gw_settings.log_request_content

    targets_to_try = _build_targets(route)
    tried_key_ids: set[str] = set()
    attempts: list[RequestAttempt] = []
    last_error: ProviderError | None = None
    attempt_num = 0
    max_attempts = max(1, route.max_retries + 1)

    http = get_shared_http_client(route.timeout_seconds)
    for target in targets_to_try:
        provider = target.provider
        target_model = target.upstream_model
        target_model_record = target.model_record
        if _is_circuit_open(provider):
            continue

        try:
            safe_base_url = await validate_provider_base_url_async(provider.base_url)
        except ValueError as exc:
            last_error = ProviderError(
                http_status=502,
                category="provider_unavailable",
                message=f"Provider URL blocked: {exc}",
                is_key_specific=False,
            )
            continue

        adapter = get_provider_adapter(provider.adapter_type)
        strategy = route.strategy_override or provider.key_selection_strategy

        while attempt_num < max_attempts:
            eligible = await get_eligible_keys_cached(
                provider.id, db, exclude_key_ids=tried_key_ids
            )
            if not eligible:
                break

            key = select_key(eligible, strategy, provider.id)
            tried_key_ids.add(key.id)
            attempt_num += 1
            key.total_requests += 1
            key.last_used_at = utc_now()

            attempt_start = time.perf_counter()

            try:
                try:
                    raw_key = decrypt_api_key(key.encrypted_key)
                except Exception as exc:
                    raise ProviderError(
                        http_status=502,
                        category="invalid_key",
                        message=f"Failed to decrypt upstream API key: {type(exc).__name__}",
                        is_key_specific=True,
                    ) from exc
                result = await adapter.chat_completion(
                    http,
                    safe_base_url,
                    raw_key,
                    target_model,
                    payload,
                    timeout=route.timeout_seconds,
                )
                attempt_ms = int((time.perf_counter() - attempt_start) * 1000)
                total_ms = int((time.perf_counter() - started) * 1000)

                _apply_success(provider, key, result.usage)
                increment_daily_quota_cache(app.id, result.usage.total_tokens)
                attempts.append(
                    RequestAttempt(
                        request_id=request_id,
                        attempt_number=attempt_num,
                        provider_id=provider.id,
                        provider_key_id=key.id,
                        http_status=200,
                        latency_ms=attempt_ms,
                    )
                )
                req_log_data = {
                    "id": request_id,
                    "application_id": app.id,
                    "provider_id": provider.id,
                    "provider_key_id": key.id,
                    "model_id": target_model_record.id if target_model_record else None,
                    "model_requested": model_requested,
                    "model_resolved": target_model,
                    "status": "success",
                    "http_status": 200,
                    "latency_ms": total_ms,
                    "input_tokens": result.usage.input_tokens,
                    "output_tokens": result.usage.output_tokens,
                    "total_tokens": result.usage.total_tokens,
                    "estimated_cost": _compute_cost(target_model_record, result.usage),
                    "retry_count": attempt_num - 1,
                    "failover_occurred": attempt_num > 1,
                    "is_streaming": False,
                    "request_payload": payload if log_content else None,
                    "response_payload": result.raw_response if log_content else None,
                    "completed_at": utc_now(),
                }
                if background_tasks is not None and last_error is None:
                    attempt_snapshots = [
                        {
                            "request_id": a.request_id,
                            "attempt_number": a.attempt_number,
                            "provider_id": a.provider_id,
                            "provider_key_id": a.provider_key_id,
                            "http_status": a.http_status,
                            "error_type": a.error_type,
                            "error_detail": a.error_detail,
                            "latency_ms": a.latency_ms,
                        }
                        for a in attempts
                    ]
                    background_tasks.add_task(
                        _persist_non_stream_success,
                        AsyncEngine(db.get_bind()),
                        provider,
                        key,
                        result.usage.total_tokens,
                        req_log_data,
                        attempt_snapshots,
                        app.id,
                        getattr(app, "_authenticated_key_id", None),
                    )
                    return result.raw_response

                await _persist_provider_state(db, provider)
                await _persist_key_state(
                    db,
                    key,
                    total_delta=1,
                    success_delta=1,
                    tokens_delta=result.usage.total_tokens,
                )
                db.add(RequestLog(**req_log_data))
                await db.flush()
                db.add_all(attempts)
                await touch_app_and_key_if_due(
                    db, app.id, getattr(app, "_authenticated_key_id", None)
                )
                await db.commit()
                return result.raw_response

            except ProviderError as err:
                attempt_ms = int((time.perf_counter() - attempt_start) * 1000)
                last_error = err
                fail_delta, rl_delta = _apply_key_failure(
                    key, err, gw_settings.default_cooldown_seconds
                )
                _apply_provider_failure(provider, err)
                await _persist_provider_state(db, provider)
                await _persist_key_state(
                    db,
                    key,
                    total_delta=1,
                    failure_delta=fail_delta,
                    rate_limit_delta=rl_delta,
                )
                provider_keys_cache.delete(provider.id)
                attempts.append(
                    RequestAttempt(
                        request_id=request_id,
                        attempt_number=attempt_num,
                        provider_id=provider.id,
                        provider_key_id=key.id,
                        http_status=err.http_status,
                        error_type=err.category,
                        error_detail=err.message,
                        latency_ms=attempt_ms,
                    )
                )
                if err.category == "bad_request":
                    break
                if err.category == "provider_unavailable":
                    break

            except httpx.HTTPError as exc:
                attempt_ms = int((time.perf_counter() - attempt_start) * 1000)
                err = ProviderError(
                    http_status=504 if isinstance(exc, httpx.TimeoutException) else 502,
                    category="provider_unavailable",
                    message=f"Upstream connection error: {type(exc).__name__}",
                    is_key_specific=False,
                )
                last_error = err
                _apply_provider_failure(provider, err)
                await _persist_provider_state(db, provider)
                await _persist_key_state(db, key, total_delta=1, update_status=False)
                attempts.append(
                    RequestAttempt(
                        request_id=request_id,
                        attempt_number=attempt_num,
                        provider_id=provider.id,
                        provider_key_id=key.id,
                        http_status=err.http_status,
                        error_type=err.category,
                        error_detail=err.message,
                        latency_ms=attempt_ms,
                    )
                )
                break

        if last_error and last_error.category == "bad_request":
            break

    total_ms = int((time.perf_counter() - started) * 1000)
    final_status = last_error.http_status if last_error else status.HTTP_503_SERVICE_UNAVAILABLE
    final_type = last_error.category if last_error else "no_available_keys"
    final_msg = (
        last_error.message
        if last_error
        else f"No eligible API keys available for provider '{route.provider.name}'"
    )

    last_attempt = attempts[-1] if attempts else None
    req_err_log = RequestLog(
        id=request_id,
        application_id=app.id,
        provider_id=last_attempt.provider_id if last_attempt else route.provider.id,
        provider_key_id=last_attempt.provider_key_id if last_attempt else None,
        model_id=route.model_record.id if route.model_record else None,
        model_requested=model_requested,
        model_resolved=route.upstream_model,
        status="rate_limited" if final_status == 429 else "error",
        http_status=final_status,
        error_type=final_type,
        error_message=final_msg,
        latency_ms=total_ms,
        retry_count=max(0, attempt_num - 1),
        failover_occurred=attempt_num > 1,
        is_streaming=False,
        request_payload=payload if log_content else None,
        completed_at=utc_now(),
    )
    db.add(req_err_log)
    await db.flush()
    db.add_all(attempts)
    await touch_app_and_key_if_due(db, app.id, getattr(app, "_authenticated_key_id", None))
    await db.commit()

    raise HTTPException(
        status_code=final_status,
        detail={"error": {"message": final_msg, "type": final_type}},
    )


async def prepare_stream_and_execute(
    route: ResolvedRoute,
    app: Application,
    model_requested: str,
    payload: dict[str, Any],
    db: AsyncSession,
) -> AsyncIterator[str]:
    """Select an eligible key and return an SSE stream generator with pre-stream failover."""
    started = time.perf_counter()
    request_id = str(uuid.uuid4())
    gw_settings = route.gw_settings or await get_gateway_runtime_settings(db)
    log_content = gw_settings.log_request_content

    targets_to_try = _build_targets(route)
    tried_key_ids: set[str] = set()
    attempts: list[RequestAttempt] = []
    last_error: ProviderError | None = None
    attempt_num = 0
    max_attempts = max(1, route.max_retries + 1)

    selected_target: ResolvedTarget | None = None
    selected_provider: Provider | None = None
    selected_key: ProviderKey | None = None
    first_chunk_sse: str | None = None
    latest_usage = NormalizedUsage()
    stream_gen: AsyncIterator[Any] | None = None
    http_client = get_shared_http_client(route.timeout_seconds)

    for target in targets_to_try:
        provider = target.provider
        target_model = target.upstream_model
        if _is_circuit_open(provider):
            continue

        try:
            safe_base_url = await validate_provider_base_url_async(provider.base_url)
        except ValueError as exc:
            last_error = ProviderError(
                http_status=502,
                category="provider_unavailable",
                message=f"Provider URL blocked: {exc}",
                is_key_specific=False,
            )
            continue

        adapter = get_provider_adapter(provider.adapter_type)
        strategy = route.strategy_override or provider.key_selection_strategy

        while attempt_num < max_attempts:
            eligible = await get_eligible_keys_cached(
                provider.id, db, exclude_key_ids=tried_key_ids
            )
            if not eligible:
                break

            key = select_key(eligible, strategy, provider.id)
            tried_key_ids.add(key.id)
            attempt_num += 1
            key.total_requests += 1
            key.last_used_at = utc_now()
            attempt_start = time.perf_counter()

            try:
                try:
                    raw_key = decrypt_api_key(key.encrypted_key)
                except Exception as exc:
                    raise ProviderError(
                        http_status=502,
                        category="invalid_key",
                        message=f"Failed to decrypt upstream API key: {type(exc).__name__}",
                        is_key_specific=True,
                    ) from exc
                candidate_gen = adapter.stream_chat_completion(
                    http_client,
                    safe_base_url,
                    raw_key,
                    target_model,
                    payload,
                    timeout=route.timeout_seconds,
                )
                first_chunk = await candidate_gen.__anext__()
                first_chunk_sse = first_chunk.sse_line
                if first_chunk.usage:
                    latest_usage = first_chunk.usage
                selected_target = target
                selected_provider = provider
                selected_key = key
                stream_gen = candidate_gen
                attempts.append(
                    RequestAttempt(
                        request_id=request_id,
                        attempt_number=attempt_num,
                        provider_id=provider.id,
                        provider_key_id=key.id,
                        http_status=200,
                        latency_ms=int((time.perf_counter() - attempt_start) * 1000),
                    )
                )
                break

            except StopAsyncIteration:
                selected_target = target
                selected_provider = provider
                selected_key = key
                first_chunk_sse = "data: [DONE]\n\n"
                stream_gen = None
                break

            except ProviderError as err:
                last_error = err
                fail_delta, rl_delta = _apply_key_failure(
                    key, err, gw_settings.default_cooldown_seconds
                )
                _apply_provider_failure(provider, err)
                await _persist_provider_state(db, provider)
                await _persist_key_state(
                    db,
                    key,
                    total_delta=1,
                    failure_delta=fail_delta,
                    rate_limit_delta=rl_delta,
                )
                provider_keys_cache.delete(provider.id)
                attempts.append(
                    RequestAttempt(
                        request_id=request_id,
                        attempt_number=attempt_num,
                        provider_id=provider.id,
                        provider_key_id=key.id,
                        http_status=err.http_status,
                        error_type=err.category,
                        error_detail=err.message,
                        latency_ms=int((time.perf_counter() - attempt_start) * 1000),
                    )
                )
                if err.category in ("bad_request", "provider_unavailable"):
                    break

            except httpx.HTTPError as exc:
                err = ProviderError(
                    http_status=504 if isinstance(exc, httpx.TimeoutException) else 502,
                    category="provider_unavailable",
                    message=f"Upstream stream connection error: {type(exc).__name__}",
                )
                last_error = err
                _apply_provider_failure(provider, err)
                await _persist_provider_state(db, provider)
                await _persist_key_state(db, key, total_delta=1, update_status=False)
                attempts.append(
                    RequestAttempt(
                        request_id=request_id,
                        attempt_number=attempt_num,
                        provider_id=provider.id,
                        provider_key_id=key.id,
                        http_status=err.http_status,
                        error_type=err.category,
                        error_detail=err.message,
                        latency_ms=int((time.perf_counter() - attempt_start) * 1000),
                    )
                )
                break

        if selected_provider is not None or (last_error and last_error.category == "bad_request"):
            break

    if selected_provider is None or selected_key is None or first_chunk_sse is None:
        total_ms = int((time.perf_counter() - started) * 1000)
        final_status = last_error.http_status if last_error else status.HTTP_503_SERVICE_UNAVAILABLE
        final_type = last_error.category if last_error else "no_available_keys"
        final_msg = (
            last_error.message
            if last_error
            else f"No eligible API keys available for provider '{route.provider.name}'"
        )
        last_attempt = attempts[-1] if attempts else None
        db.add(
            RequestLog(
                id=request_id,
                application_id=app.id,
                provider_id=last_attempt.provider_id if last_attempt else route.provider.id,
                provider_key_id=last_attempt.provider_key_id if last_attempt else None,
                model_id=route.model_record.id if route.model_record else None,
                model_requested=model_requested,
                model_resolved=route.upstream_model,
                status="rate_limited" if final_status == 429 else "error",
                http_status=final_status,
                error_type=final_type,
                error_message=final_msg,
                latency_ms=total_ms,
                retry_count=max(0, attempt_num - 1),
                failover_occurred=attempt_num > 1,
                is_streaming=True,
                request_payload=payload if log_content else None,
                completed_at=utc_now(),
            )
        )
        await db.flush()
        db.add_all(attempts)
        await touch_app_and_key_if_due(db, app.id, getattr(app, "_authenticated_key_id", None))
        await db.commit()
        raise HTTPException(
            status_code=final_status,
            detail={"error": {"message": final_msg, "type": final_type}},
        )

    # Snapshot scalar values before request-scoped `db` closes when StreamingResponse returns
    async_bind = AsyncEngine(db.get_bind())
    app_id = app.id
    app_key_id = getattr(app, "_authenticated_key_id", None)
    selected_provider_id = selected_provider.id
    selected_key_id = selected_key.id
    upstream_model = selected_target.upstream_model if selected_target else route.upstream_model
    resolved_model_record = (
        selected_target.model_record if selected_target else route.model_record
    )
    resolved_model_id = resolved_model_record.id if resolved_model_record else None
    input_cost_per_1m = resolved_model_record.input_cost_per_1m if resolved_model_record else None
    output_cost_per_1m = resolved_model_record.output_cost_per_1m if resolved_model_record else None
    attempt_snapshots = [
        {
            "request_id": a.request_id,
            "attempt_number": a.attempt_number,
            "provider_id": a.provider_id,
            "provider_key_id": a.provider_key_id,
            "http_status": a.http_status,
            "error_type": a.error_type,
            "error_detail": a.error_detail,
            "latency_ms": a.latency_ms,
        }
        for a in attempts
    ]
    # Persist any pre-stream key cooldowns/failures before returning the stream
    if last_error is not None:
        await db.commit()

    async def _sse_generator() -> AsyncIterator[str]:
        nonlocal latest_usage
        stream_status = "success"
        stream_http = 200
        stream_err_type = None
        stream_err_msg = None
        try:
            yield first_chunk_sse
            if stream_gen is not None:
                async for chunk in stream_gen:
                    if chunk.usage:
                        latest_usage = chunk.usage
                    yield chunk.sse_line
        except (asyncio.CancelledError, GeneratorExit):
            stream_status = "error"
            stream_http = 499
            stream_err_type = "client_disconnected"
            stream_err_msg = "Client disconnected during stream"
            raise
        except Exception as exc:
            stream_status = "error"
            stream_http = 502
            stream_err_type = "stream_interrupted"
            stream_err_msg = str(exc)[:300]
            logger.warning("Stream interrupted: %s", exc)
        finally:
            total_ms = int((time.perf_counter() - started) * 1000)
            increment_daily_quota_cache(app_id, latest_usage.total_tokens)
            with CancelScope(shield=True):
                if stream_gen is not None and hasattr(stream_gen, "aclose"):
                    with suppress(Exception):
                        await stream_gen.aclose()
                try:
                    async with AsyncSession(bind=async_bind, expire_on_commit=False) as log_db:
                        if stream_status == "success":
                            _apply_success(selected_provider, selected_key, latest_usage)
                            await _persist_provider_state(log_db, selected_provider)
                            await _persist_key_state(
                                log_db,
                                selected_key,
                                total_delta=1,
                                success_delta=1,
                                tokens_delta=latest_usage.total_tokens,
                            )
                        else:
                            selected_key.last_failure_at = utc_now()
                            await _persist_key_state(
                                log_db,
                                selected_key,
                                total_delta=1,
                                failure_delta=1,
                                update_status=False,
                            )

                        req_log = RequestLog(
                            id=request_id,
                            application_id=app_id,
                            provider_id=selected_provider_id,
                            provider_key_id=selected_key_id,
                            model_id=resolved_model_id,
                            model_requested=model_requested,
                            model_resolved=upstream_model,
                            status=stream_status,
                            http_status=stream_http,
                            error_type=stream_err_type,
                            error_message=stream_err_msg,
                            latency_ms=total_ms,
                            input_tokens=latest_usage.input_tokens,
                            output_tokens=latest_usage.output_tokens,
                            total_tokens=latest_usage.total_tokens,
                            estimated_cost=_compute_cost_from_rates(
                                input_cost_per_1m, output_cost_per_1m, latest_usage
                            ),
                            retry_count=max(0, attempt_num - 1),
                            failover_occurred=attempt_num > 1,
                            is_streaming=True,
                            request_payload=payload if log_content else None,
                            completed_at=utc_now(),
                        )
                        log_db.add(req_log)
                        await log_db.flush()
                        log_db.add_all([RequestAttempt(**snap) for snap in attempt_snapshots])
                        await touch_app_and_key_if_due(log_db, app_id, app_key_id)
                        await log_db.commit()
                except Exception:
                    logger.exception("Failed to persist streaming request log %s", request_id)

    return _sse_generator()
