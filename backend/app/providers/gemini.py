import json
import time
import uuid
from collections.abc import AsyncIterator
from typing import Any

import httpx

from app.providers.base import (
    BaseProviderAdapter,
    ChatCompletionResult,
    ErrorCategory,
    NormalizedUsage,
    ProviderError,
    StreamChunk,
    UpstreamModelInfo,
    parse_retry_after,
)


def _convert_content_parts(content: Any) -> list[dict[str, Any]]:
    """Convert OpenAI message content (str or multimodal list) into Gemini parts."""
    if isinstance(content, str):
        return [{"text": content}]
    if not isinstance(content, list):
        return [{"text": str(content)}]

    parts: list[dict[str, Any]] = []
    for item in content:
        if not isinstance(item, dict):
            continue
        item_type = item.get("type")
        if item_type == "text":
            parts.append({"text": item.get("text", "")})
        elif item_type == "image_url":
            image_obj = item.get("image_url") or {}
            url = image_obj.get("url", "") if isinstance(image_obj, dict) else ""
            if url.startswith("data:") and ";base64," in url:
                header, b64_data = url.split(";base64,", 1)
                mime_type = header.removeprefix("data:") or "image/png"
                parts.append({"inlineData": {"mimeType": mime_type, "data": b64_data}})
            elif url:
                lower_url = url.lower().split("?", 1)[0]
                mime = "image/jpeg"
                if lower_url.endswith(".png"):
                    mime = "image/png"
                elif lower_url.endswith(".webp"):
                    mime = "image/webp"
                elif lower_url.endswith(".gif"):
                    mime = "image/gif"
                parts.append({"fileData": {"fileUri": url, "mimeType": mime}})
    return parts or [{"text": ""}]


def _build_gemini_payload(payload: dict[str, Any]) -> dict[str, Any]:
    """Translate an OpenAI chat completion payload to Gemini generateContent format."""
    contents: list[dict[str, Any]] = []
    system_parts: list[dict[str, Any]] = []

    for msg in payload.get("messages", []):
        role = msg.get("role", "user")
        parts = _convert_content_parts(msg.get("content", ""))
        if role == "system":
            system_parts.extend(parts)
        elif role == "assistant":
            contents.append({"role": "model", "parts": parts})
        else:
            contents.append({"role": "user", "parts": parts})

    body: dict[str, Any] = {"contents": contents}
    if system_parts:
        body["systemInstruction"] = {"parts": system_parts}

    gen_config: dict[str, Any] = {}
    if payload.get("temperature") is not None:
        gen_config["temperature"] = payload["temperature"]
    if payload.get("top_p") is not None:
        gen_config["topP"] = payload["top_p"]
    max_output_tokens = payload.get("max_tokens")
    if max_output_tokens is None:
        max_output_tokens = payload.get("max_completion_tokens")
    if max_output_tokens is not None:
        gen_config["maxOutputTokens"] = max_output_tokens
    if payload.get("stop") is not None:
        stop = payload["stop"]
        gen_config["stopSequences"] = stop if isinstance(stop, list) else [stop]
    if gen_config:
        body["generationConfig"] = gen_config

    return body


def _extract_usage(data: dict[str, Any]) -> NormalizedUsage:
    meta = data.get("usageMetadata") or {}
    in_tok = int(meta.get("promptTokenCount") or 0)
    out_tok = int(meta.get("candidatesTokenCount") or 0)
    total = int(meta.get("totalTokenCount") or (in_tok + out_tok))
    return NormalizedUsage(input_tokens=in_tok, output_tokens=out_tok, total_tokens=total)


def _map_finish_reason(reason: str | None) -> str | None:
    if not reason:
        return None
    mapping = {
        "STOP": "stop",
        "MAX_TOKENS": "length",
        "SAFETY": "content_filter",
        "RECITATION": "content_filter",
    }
    return mapping.get(reason, "stop")


class GeminiAdapter(BaseProviderAdapter):
    """Adapter for Google AI Studio (Gemini API)."""

    adapter_type = "gemini"
    default_base_url = "https://generativelanguage.googleapis.com/v1beta"

    def _headers(self, api_key: str) -> dict[str, str]:
        return {
            "Content-Type": "application/json",
            "x-goog-api-key": api_key,
        }

    def classify_error(
        self,
        status_code: int,
        body: str,
        headers: httpx.Headers,
    ) -> ProviderError:
        lower = body.lower()
        retry_after = parse_retry_after(headers)

        if status_code == 429:
            if "quota" in lower or "billing" in lower:
                return ProviderError(
                    http_status=429,
                    category="quota_exhausted",
                    message="Gemini quota exhausted",
                    retry_after_seconds=retry_after,
                    is_key_specific=True,
                )
            return ProviderError(
                http_status=429,
                category="rate_limited",
                message="Gemini rate limit exceeded",
                retry_after_seconds=retry_after,
                is_key_specific=True,
            )

        if status_code in (401, 403) or (
            status_code == 400 and ("api_key_invalid" in lower or "api key not valid" in lower)
        ):
            return ProviderError(
                http_status=401,
                category="invalid_key",
                message="Gemini API key is invalid or unauthorized",
                is_key_specific=True,
            )

        if status_code >= 500:
            return ProviderError(
                http_status=status_code,
                category="provider_unavailable",
                message=f"Gemini upstream unavailable ({status_code})",
                is_key_specific=False,
            )

        if 400 <= status_code < 500:
            return ProviderError(
                http_status=status_code,
                category="bad_request",
                message=body[:300] or f"Gemini bad request ({status_code})",
                is_key_specific=False,
            )

        return ProviderError(
            http_status=status_code,
            category="unknown",
            message=f"Gemini unexpected error ({status_code})",
            is_key_specific=False,
        )

    async def chat_completion(
        self,
        client: httpx.AsyncClient,
        base_url: str,
        api_key: str,
        model: str,
        payload: dict[str, Any],
        timeout: float | None = None,
    ) -> ChatCompletionResult:
        url = f"{base_url.rstrip('/')}/models/{model}:generateContent"
        gemini_body = _build_gemini_payload(payload)
        req_timeout = timeout if timeout is not None else httpx.USE_CLIENT_DEFAULT
        resp = await client.post(
            url, headers=self._headers(api_key), json=gemini_body, timeout=req_timeout
        )

        if resp.status_code >= 400:
            raise self.classify_error(resp.status_code, resp.text, resp.headers)

        data = resp.json()
        candidates = data.get("candidates") or []
        text = ""
        finish_reason = "stop"
        if candidates:
            parts = (candidates[0].get("content") or {}).get("parts") or []
            text = "".join(p.get("text", "") for p in parts if isinstance(p, dict))
            finish_reason = _map_finish_reason(candidates[0].get("finishReason")) or "stop"

        usage = _extract_usage(data)
        openai_response = {
            "id": f"chatcmpl-{uuid.uuid4().hex[:16]}",
            "object": "chat.completion",
            "created": int(time.time()),
            "model": model,
            "choices": [
                {
                    "index": 0,
                    "message": {"role": "assistant", "content": text},
                    "finish_reason": finish_reason,
                }
            ],
            "usage": {
                "prompt_tokens": usage.input_tokens,
                "completion_tokens": usage.output_tokens,
                "total_tokens": usage.total_tokens,
            },
        }
        return ChatCompletionResult(raw_response=openai_response, usage=usage)

    async def stream_chat_completion(
        self,
        client: httpx.AsyncClient,
        base_url: str,
        api_key: str,
        model: str,
        payload: dict[str, Any],
        timeout: float | None = None,
    ) -> AsyncIterator[StreamChunk]:
        url = f"{base_url.rstrip('/')}/models/{model}:streamGenerateContent?alt=sse"
        gemini_body = _build_gemini_payload(payload)
        completion_id = f"chatcmpl-{uuid.uuid4().hex[:16]}"
        created = int(time.time())
        req_timeout = timeout if timeout is not None else httpx.USE_CLIENT_DEFAULT

        async with client.stream(
            "POST", url, headers=self._headers(api_key), json=gemini_body, timeout=req_timeout
        ) as resp:
            if resp.status_code >= 400:
                body_bytes = await resp.aread()
                raise self.classify_error(
                    resp.status_code, body_bytes.decode("utf-8", errors="replace"), resp.headers
                )

            latest_usage: NormalizedUsage | None = None
            async for line in resp.aiter_lines():
                if not line or not line.startswith("data:"):
                    continue
                raw_json = line[5:].strip()
                if not raw_json:
                    continue
                try:
                    data = json.loads(raw_json)
                except json.JSONDecodeError:
                    continue

                if "usageMetadata" in data:
                    latest_usage = _extract_usage(data)

                candidates = data.get("candidates") or []
                text = ""
                finish_reason = None
                if candidates:
                    parts = (candidates[0].get("content") or {}).get("parts") or []
                    text = "".join(p.get("text", "") for p in parts if isinstance(p, dict))
                    finish_reason = _map_finish_reason(candidates[0].get("finishReason"))

                chunk_obj = {
                    "id": completion_id,
                    "object": "chat.completion.chunk",
                    "created": created,
                    "model": model,
                    "choices": [
                        {
                            "index": 0,
                            "delta": {"content": text} if text else {},
                            "finish_reason": finish_reason,
                        }
                    ],
                }
                yield StreamChunk(
                    sse_line=f"data: {json.dumps(chunk_obj)}\n\n",
                    usage=latest_usage,
                )

            yield StreamChunk(sse_line="data: [DONE]\n\n", usage=latest_usage)

    async def test_key(
        self,
        client: httpx.AsyncClient,
        base_url: str,
        api_key: str,
    ) -> tuple[bool, str, ErrorCategory | None]:
        url = f"{base_url.rstrip('/')}/models?pageSize=1"
        resp = await client.get(url, headers=self._headers(api_key))
        if resp.status_code == 200:
            return True, "Key is valid", None
        err = self.classify_error(resp.status_code, resp.text, resp.headers)
        return False, err.message, err.category

    async def list_models(
        self,
        client: httpx.AsyncClient,
        base_url: str,
        api_key: str,
    ) -> list[UpstreamModelInfo]:
        models: list[UpstreamModelInfo] = []
        seen: set[str] = set()
        page_token: str | None = None
        base = base_url.rstrip("/")

        for _ in range(3):
            url = f"{base}/models?pageSize=100"
            if page_token:
                url = f"{url}&pageToken={page_token}"
            resp = await client.get(url, headers=self._headers(api_key))
            if resp.status_code >= 400:
                raise self.classify_error(resp.status_code, resp.text, resp.headers)

            data = resp.json()
            for item in data.get("models") or []:
                if not isinstance(item, dict):
                    continue
                methods = item.get("supportedGenerationMethods") or []
                if "generateContent" not in methods:
                    continue
                raw_name = str(item.get("name") or "")
                model_id = raw_name.removeprefix("models/").strip()
                if not model_id or model_id in seen:
                    continue
                seen.add(model_id)
                display_name = item.get("displayName")
                raw_limit = item.get("inputTokenLimit")
                context_limit = int(raw_limit) if isinstance(raw_limit, int) and raw_limit > 0 else None
                models.append(
                    UpstreamModelInfo(
                        id=model_id,
                        display_name=str(display_name) if display_name else None,
                        context_limit=context_limit,
                    )
                )

            page_token = data.get("nextPageToken")
            if not page_token:
                break

        models.sort(key=lambda m: m.id)
        return models
