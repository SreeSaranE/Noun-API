import json
from typing import Any

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import utc_now
from app.db.models import Application, Model, Provider, RequestLog
from app.db.session import get_db
from app.gateway.auth import authenticate_application, touch_app_and_key_if_due
from app.gateway.cache import is_cache_hit, models_cache
from app.gateway.executor import execute_chat_completion, prepare_stream_and_execute
from app.gateway.rate_limit import enforce_daily_quotas, rate_limiter
from app.gateway.resolver import resolve_route

router = APIRouter(prefix="/v1", tags=["gateway"])


_MAX_MESSAGES_BYTES = 512 * 1024


class ChatCompletionRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    model: str = Field(min_length=1, max_length=160)
    messages: list[dict[str, Any]] = Field(min_length=1, max_length=256)
    stream: bool = False
    temperature: float | None = Field(default=None, ge=0.0, le=2.0)
    top_p: float | None = Field(default=None, ge=0.0, le=1.0)
    max_tokens: int | None = Field(default=None, ge=1, le=1_000_000)
    max_completion_tokens: int | None = Field(default=None, ge=1, le=1_000_000)
    stop: str | list[str] | None = None
    n: int | None = Field(default=None, ge=1, le=16)
    presence_penalty: float | None = Field(default=None, ge=-2.0, le=2.0)
    frequency_penalty: float | None = Field(default=None, ge=-2.0, le=2.0)
    seed: int | None = None
    user: str | None = Field(default=None, max_length=128)
    stream_options: dict[str, Any] | None = None
    response_format: dict[str, Any] | None = None
    tools: list[dict[str, Any]] | None = Field(default=None, max_length=128)
    tool_choice: str | dict[str, Any] | None = None

    @field_validator("messages")
    @classmethod
    def check_messages_size(cls, value: list[dict[str, Any]]) -> list[dict[str, Any]]:
        if len(json.dumps(value, separators=(",", ":"))) > _MAX_MESSAGES_BYTES:
            raise ValueError("messages payload exceeds maximum allowed size (512 KB)")
        return value


@router.get("/models")
async def list_available_models(
    app: Application = Depends(authenticate_application),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """OpenAI-compatible model listing scoped to the authenticated application."""
    cached = models_cache.get("enabled_models")
    if is_cache_hit(cached):
        entries = cached
    else:
        stmt = (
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
        rows = (await db.execute(stmt)).all()
        entries = [
            {
                "alias": r.alias,
                "upstream_name": r.upstream_name,
                "context_limit": r.context_limit,
                "supports_streaming": r.supports_streaming,
                "supports_multimodal": r.supports_multimodal,
                "provider_id": r.provider_id,
                "provider_name": r.provider_name,
            }
            for r in rows
        ]
        models_cache.set("enabled_models", entries)

    data = []
    for entry in entries:
        if app.allowed_providers and (
            entry["provider_id"] not in app.allowed_providers
            and entry["provider_name"] not in app.allowed_providers
        ):
            continue
        model_id = entry["alias"] or f"{entry['provider_name']}/{entry['upstream_name']}"
        if app.allowed_models and (
            model_id not in app.allowed_models
            and entry["upstream_name"] not in app.allowed_models
        ):
            continue
        data.append(
            {
                "id": model_id,
                "object": "model",
                "owned_by": entry["provider_name"],
                "context_limit": entry["context_limit"],
                "supports_streaming": entry["supports_streaming"],
                "supports_multimodal": entry["supports_multimodal"],
            }
        )
    return {"object": "list", "data": data}


async def _log_gateway_rejection(
    db: AsyncSession,
    app: Application,
    model_requested: str,
    exc: HTTPException,
    is_streaming: bool,
) -> None:
    detail = exc.detail if isinstance(exc.detail, dict) else {}
    err_obj = detail.get("error") if isinstance(detail.get("error"), dict) else {}
    err_type = str(err_obj.get("type") or "gateway_rejected")
    err_msg = str(err_obj.get("message") or exc.detail)
    db.add(
        RequestLog(
            application_id=app.id,
            model_requested=model_requested,
            status="rate_limited" if exc.status_code == 429 else "error",
            http_status=exc.status_code,
            error_type=err_type,
            error_message=err_msg[:500],
            latency_ms=0,
            is_streaming=is_streaming,
            completed_at=utc_now(),
        )
    )
    await touch_app_and_key_if_due(db, app.id, getattr(app, "_authenticated_key_id", None))
    await db.commit()


@router.post("/chat/completions")
async def chat_completions(
    body: ChatCompletionRequest,
    background_tasks: BackgroundTasks,
    app: Application = Depends(authenticate_application),
    db: AsyncSession = Depends(get_db),
):
    """OpenAI-compatible chat completions gateway with key rotation and failover."""
    try:
        rate_limiter.check_rpm(app.id, app.rpm_limit)
        await enforce_daily_quotas(app, db)
        route = await resolve_route(body.model, app, db)
    except HTTPException as exc:
        await _log_gateway_rejection(db, app, body.model, exc, body.stream)
        raise

    payload = body.model_dump(exclude_none=True)

    if body.stream:
        if route.model_record and not route.model_record.supports_streaming:
            exc = HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={
                    "error": {
                        "message": f"Model '{body.model}' does not support streaming",
                        "type": "invalid_request_error",
                    }
                },
            )
            await _log_gateway_rejection(db, app, body.model, exc, True)
            raise exc
        try:
            rate_limiter.acquire_concurrency_slot(app.id, app.max_concurrent)
        except HTTPException as exc:
            await _log_gateway_rejection(db, app, body.model, exc, True)
            raise
        try:
            sse_gen = await prepare_stream_and_execute(route, app, body.model, payload, db)
        except BaseException:
            rate_limiter.release_concurrency_slot(app.id)
            raise

        async def _guarded_stream():
            try:
                async for chunk in sse_gen:
                    yield chunk
            finally:
                rate_limiter.release_concurrency_slot(app.id)

        return StreamingResponse(
            _guarded_stream(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "X-Accel-Buffering": "no",
            },
        )

    async with rate_limiter.concurrency_slot(app.id, app.max_concurrent):
        return await execute_chat_completion(
            route, app, body.model, payload, db, background_tasks=background_tasks
        )
