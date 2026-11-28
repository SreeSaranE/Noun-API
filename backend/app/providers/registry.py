from app.providers.base import BaseProviderAdapter
from app.providers.gemini import GeminiAdapter
from app.providers.nvidia_nim import NvidiaNimAdapter

_ADAPTERS: dict[str, BaseProviderAdapter] = {
    "gemini": GeminiAdapter(),
    "nvidia_nim": NvidiaNimAdapter(),
}


def get_provider_adapter(adapter_type: str) -> BaseProviderAdapter:
    """Return the registered adapter instance for a given adapter_type."""
    adapter = _ADAPTERS.get(adapter_type)
    if adapter is None:
        raise ValueError(f"Unsupported provider adapter_type: {adapter_type}")
    return adapter


def list_supported_adapters() -> list[dict[str, str]]:
    """Return metadata for all supported provider adapters."""
    return [
        {"adapter_type": adapter.adapter_type, "default_base_url": adapter.default_base_url}
        for adapter in _ADAPTERS.values()
    ]
