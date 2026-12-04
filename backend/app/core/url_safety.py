import asyncio
import ipaddress
import socket
from urllib.parse import urlparse

from app.core.config import get_settings

_BLOCKED_HOSTNAMES = {
    "localhost",
    "localhost.localdomain",
    "metadata.google.internal",
    "metadata.goog",
    "instance-data",
}


def _is_disallowed_ip(ip_obj: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    if (
        isinstance(ip_obj, ipaddress.IPv6Address)
        and ip_obj.ipv4_mapped is not None
        and _is_disallowed_ip(ip_obj.ipv4_mapped)
    ):
        return True
    return (
        ip_obj.is_private
        or ip_obj.is_loopback
        or ip_obj.is_link_local
        or ip_obj.is_multicast
        or ip_obj.is_reserved
        or ip_obj.is_unspecified
        or not ip_obj.is_global
    )


def validate_provider_base_url(url: str) -> str:
    """Validate an upstream provider base_url against SSRF and insecure schemes."""
    cleaned = url.strip().rstrip("/")
    parsed = urlparse(cleaned)

    allowed_schemes = ("https",) if get_settings().is_production else ("https", "http")
    if parsed.scheme.lower() not in allowed_schemes:
        allowed_str = " or ".join(s.upper() for s in allowed_schemes)
        raise ValueError(f"base_url must use {allowed_str}")

    if parsed.username or parsed.password:
        raise ValueError("base_url must not contain embedded credentials")

    if parsed.query or parsed.fragment:
        raise ValueError("base_url must not contain query parameters or fragments")

    hostname = (parsed.hostname or "").strip().lower().rstrip(".")
    if not hostname:
        raise ValueError("base_url must include a valid hostname")

    if hostname in _BLOCKED_HOSTNAMES or hostname.endswith((".local", ".internal", ".localhost")):
        raise ValueError("base_url hostname is not allowed")

    try:
        ip_obj = ipaddress.ip_address(hostname)
    except ValueError:
        ip_obj = None

    if ip_obj is not None:
        if _is_disallowed_ip(ip_obj):
            raise ValueError("base_url cannot target private, loopback, or link-local IP addresses")
        return cleaned

    # Best-effort DNS resolution check to catch hostnames resolving to internal IPs (e.g. nip.io)
    port = parsed.port or (443 if parsed.scheme.lower() == "https" else 80)
    try:
        addr_infos = socket.getaddrinfo(hostname, port, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        if get_settings().environment in ("production", "staging"):
            raise ValueError("base_url hostname could not be resolved") from exc
        return cleaned

    for info in addr_infos:
        sockaddr = info[4]
        if not sockaddr:
            continue
        raw_ip = str(sockaddr[0]).split("%", 1)[0]
        try:
            resolved_ip = ipaddress.ip_address(raw_ip)
        except ValueError:
            continue
        if _is_disallowed_ip(resolved_ip):
            raise ValueError("base_url resolves to a disallowed internal IP address")

    return cleaned


async def validate_provider_base_url_async(url: str) -> str:
    """Async wrapper running DNS-backed SSRF validation off the event loop."""
    return await asyncio.to_thread(validate_provider_base_url, url)
