import asyncio
import importlib.util

import httpx

_shared_client: httpx.AsyncClient | None = None
_shared_client_loop: asyncio.AbstractEventLoop | None = None
_HTTP2_AVAILABLE = importlib.util.find_spec("h2") is not None


def get_shared_http_client(timeout_seconds: float = 60.0) -> httpx.AsyncClient:
    """Return a persistent httpx.AsyncClient bound to the current running event loop."""
    global _shared_client, _shared_client_loop
    loop = asyncio.get_running_loop()
    if _shared_client is None or _shared_client.is_closed or _shared_client_loop is not loop:
        _shared_client = httpx.AsyncClient(
            timeout=timeout_seconds,
            follow_redirects=False,
            http2=_HTTP2_AVAILABLE,
            limits=httpx.Limits(max_keepalive_connections=20, max_connections=100),
        )
        _shared_client_loop = loop
    return _shared_client


async def close_shared_http_client() -> None:
    """Close the shared httpx.AsyncClient during application shutdown."""
    global _shared_client, _shared_client_loop
    if _shared_client is not None and not _shared_client.is_closed:
        await _shared_client.aclose()
    _shared_client = None
    _shared_client_loop = None
