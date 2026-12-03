from abc import ABC, abstractmethod
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any, Literal

import httpx

ErrorCategory = Literal[
    "rate_limited",
    "quota_exhausted",
    "invalid_key",
    "provider_unavailable",
    "bad_request",
    "unknown",
]


class ProviderError(Exception):
    """Structured error raised by provider adapters for gateway classification."""

    def __init__(
        self,
        http_status: int,
        category: ErrorCategory,
        message: str,
        retry_after_seconds: int | None = None,
        is_key_specific: bool = False,
    ) -> None:
        super().__init__(message)
        self.http_status = http_status
        self.category = category
        self.message = message
        self.retry_after_seconds = retry_after_seconds
        self.is_key_specific = is_key_specific


@dataclass
class NormalizedUsage:
    input_tokens: int = 0
    output_tokens: int = 0
    total_tokens: int = 0


@dataclass
class ChatCompletionResult:
    raw_response: dict[str, Any]
    usage: NormalizedUsage = field(default_factory=NormalizedUsage)


@dataclass
class StreamChunk:
    sse_line: str
    usage: NormalizedUsage | None = None


@dataclass
class UpstreamModelInfo:
    id: str
    display_name: str | None = None
    context_limit: int | None = None


def parse_retry_after(headers: httpx.Headers) -> int | None:
    """Parse integer Retry-After header in seconds if present."""
    raw = headers.get("retry-after")
    if not raw:
        return None
    try:
        value = int(float(raw.strip()))
        return max(1, value)
    except ValueError:
        return None


class BaseProviderAdapter(ABC):
    """Abstract interface that all upstream AI provider adapters must implement."""

    adapter_type: str
    default_base_url: str

    @abstractmethod
    async def chat_completion(
        self,
        client: httpx.AsyncClient,
        base_url: str,
        api_key: str,
        model: str,
        payload: dict[str, Any],
        timeout: float | None = None,
    ) -> ChatCompletionResult:
        """Execute a non-streaming chat completion request."""

    @abstractmethod
    def stream_chat_completion(
        self,
        client: httpx.AsyncClient,
        base_url: str,
        api_key: str,
        model: str,
        payload: dict[str, Any],
        timeout: float | None = None,
    ) -> AsyncIterator[StreamChunk]:
        """Execute a streaming chat completion request yielding OpenAI-compatible SSE chunks."""

    @abstractmethod
    async def test_key(
        self,
        client: httpx.AsyncClient,
        base_url: str,
        api_key: str,
    ) -> tuple[bool, str, ErrorCategory | None]:
        """Validate whether an upstream API key is accepted by the provider."""

    async def list_models(
        self,
        client: httpx.AsyncClient,
        base_url: str,
        api_key: str,
    ) -> list[UpstreamModelInfo]:
        """List available upstream models from the provider."""
        return []

    @abstractmethod
    def classify_error(
        self,
        status_code: int,
        body: str,
        headers: httpx.Headers,
    ) -> ProviderError:
        """Classify an upstream HTTP error into a gateway-actionable ProviderError."""
