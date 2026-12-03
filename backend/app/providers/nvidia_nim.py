import json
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


class NvidiaNimAdapter(BaseProviderAdapter):
    """Adapter for NVIDIA NIM (OpenAI-compatible API)."""

    adapter_type = "nvidia_nim"
    default_base_url = "https://integrate.api.nvidia.com/v1"

    def _headers(self, api_key: str) -> dict[str, str]:
        return {
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
        }

    def classify_error(
        self,
        status_code: int,
        body: str,
        headers: httpx.Headers,
    ) -> ProviderError:
        retry_after = parse_retry_after(headers)

        if status_code == 429:
            return ProviderError(
                http_status=429,
                category="rate_limited",
                message="NVIDIA NIM rate limit exceeded",
                retry_after_seconds=retry_after,
                is_key_specific=True,
            )

        if status_code == 402:
            return ProviderError(
                http_status=402,
                category="quota_exhausted",
                message="NVIDIA NIM credits or quota exhausted",
                is_key_specific=True,
            )

        if status_code in (401, 403):
            return ProviderError(
                http_status=401,
                category="invalid_key",
                message="NVIDIA NIM API key is invalid or unauthorized",
                is_key_specific=True,
            )

        if status_code >= 500:
            return ProviderError(
                http_status=status_code,
                category="provider_unavailable",
                message=f"NVIDIA NIM upstream unavailable ({status_code})",
                is_key_specific=False,
            )

        if 400 <= status_code < 500:
            return ProviderError(
                http_status=status_code,
                category="bad_request",
                message=body[:300] or f"NVIDIA NIM bad request ({status_code})",
                is_key_specific=False,
            )

        return ProviderError(
            http_status=status_code,
            category="unknown",
            message=f"NVIDIA NIM unexpected error ({status_code})",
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
        url = f"{base_url.rstrip('/')}/chat/completions"
        forward_payload = {**payload, "model": model, "stream": False}
        req_timeout = timeout if timeout is not None else httpx.USE_CLIENT_DEFAULT
        resp = await client.post(
            url, headers=self._headers(api_key), json=forward_payload, timeout=req_timeout
        )

        if resp.status_code >= 400:
            raise self.classify_error(resp.status_code, resp.text, resp.headers)

        data = resp.json()
        raw_usage = data.get("usage") or {}
        usage = NormalizedUsage(
            input_tokens=int(raw_usage.get("prompt_tokens") or 0),
            output_tokens=int(raw_usage.get("completion_tokens") or 0),
            total_tokens=int(raw_usage.get("total_tokens") or 0),
        )
        return ChatCompletionResult(raw_response=data, usage=usage)

    async def stream_chat_completion(
        self,
        client: httpx.AsyncClient,
        base_url: str,
        api_key: str,
        model: str,
        payload: dict[str, Any],
        timeout: float | None = None,
    ) -> AsyncIterator[StreamChunk]:
        url = f"{base_url.rstrip('/')}/chat/completions"
        forward_payload = {**payload, "model": model, "stream": True}
        forward_payload.setdefault("stream_options", {"include_usage": True})
        req_timeout = timeout if timeout is not None else httpx.USE_CLIENT_DEFAULT

        async with client.stream(
            "POST", url, headers=self._headers(api_key), json=forward_payload, timeout=req_timeout
        ) as resp:
            if resp.status_code >= 400:
                body_bytes = await resp.aread()
                raise self.classify_error(
                    resp.status_code, body_bytes.decode("utf-8", errors="replace"), resp.headers
                )

            latest_usage: NormalizedUsage | None = None
            async for line in resp.aiter_lines():
                if not line:
                    continue
                if line.startswith("data:"):
                    raw = line[5:].strip()
                    if raw != "[DONE]":
                        try:
                            parsed = json.loads(raw)
                            raw_usage = parsed.get("usage")
                            if isinstance(raw_usage, dict):
                                latest_usage = NormalizedUsage(
                                    input_tokens=int(raw_usage.get("prompt_tokens") or 0),
                                    output_tokens=int(raw_usage.get("completion_tokens") or 0),
                                    total_tokens=int(raw_usage.get("total_tokens") or 0),
                                )
                        except json.JSONDecodeError:
                            pass
                    yield StreamChunk(sse_line=f"{line}\n\n", usage=latest_usage)

    async def test_key(
        self,
        client: httpx.AsyncClient,
        base_url: str,
        api_key: str,
    ) -> tuple[bool, str, ErrorCategory | None]:
        url = f"{base_url.rstrip('/')}/models"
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
        url = f"{base_url.rstrip('/')}/models"
        resp = await client.get(url, headers=self._headers(api_key))
        if resp.status_code >= 400:
            raise self.classify_error(resp.status_code, resp.text, resp.headers)

        data = resp.json()
        models: list[UpstreamModelInfo] = []
        seen: set[str] = set()
        for item in data.get("data") or []:
            if not isinstance(item, dict):
                continue
            model_id = str(item.get("id") or "").strip()
            if not model_id or model_id in seen:
                continue
            seen.add(model_id)
            models.append(UpstreamModelInfo(id=model_id))

        models.sort(key=lambda m: m.id)
        return models
