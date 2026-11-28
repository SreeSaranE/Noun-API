import httpx
import respx
from httpx import AsyncClient

from app.providers.gemini import GeminiAdapter
from app.providers.nvidia_nim import NvidiaNimAdapter


async def _get_admin_token(client: AsyncClient) -> str:
    res = await client.post(
        "/api/admin/auth/setup",
        json={"email": "admin@example.com", "password": "strongpassword123"},
    )
    assert res.status_code == 201
    return res.json()["access_token"]


async def test_gemini_adapter_chat_and_multimodal():
    adapter = GeminiAdapter()
    with respx.mock(assert_all_called=True) as mock:
        route = mock.post(
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent"
        ).mock(
            return_value=httpx.Response(
                200,
                json={
                    "candidates": [
                        {
                            "content": {"parts": [{"text": "Hello from Gemini!"}]},
                            "finishReason": "STOP",
                        }
                    ],
                    "usageMetadata": {
                        "promptTokenCount": 10,
                        "candidatesTokenCount": 5,
                        "totalTokenCount": 15,
                    },
                },
            )
        )
        async with httpx.AsyncClient() as http:
            result = await adapter.chat_completion(
                http,
                adapter.default_base_url,
                "AIzaTestKey1234567890",
                "gemini-2.5-flash",
                {
                    "messages": [
                        {"role": "system", "content": "Be concise."},
                        {
                            "role": "user",
                            "content": [
                                {"type": "text", "text": "Describe"},
                                {
                                    "type": "image_url",
                                    "image_url": {"url": "data:image/png;base64,AAAA"},
                                },
                            ],
                        },
                    ]
                },
            )
        assert route.calls[0].request.headers["x-goog-api-key"] == "AIzaTestKey1234567890"
        assert result.raw_response["choices"][0]["message"]["content"] == "Hello from Gemini!"
        assert result.usage.total_tokens == 15


async def test_gemini_adapter_streaming():
    adapter = GeminiAdapter()
    sse_body = (
        'data: {"candidates":[{"content":{"parts":[{"text":"Hi "}]},"finishReason":null}]}\n\n'
        'data: {"candidates":[{"content":{"parts":[{"text":"there"}]},"finishReason":"STOP"}],'
        '"usageMetadata":{"promptTokenCount":4,"candidatesTokenCount":2,"totalTokenCount":6}}\n\n'
    )
    with respx.mock(assert_all_called=True) as mock:
        mock.post(
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse"
        ).mock(return_value=httpx.Response(200, text=sse_body))

        chunks = []
        async with httpx.AsyncClient() as http:
            async for chunk in adapter.stream_chat_completion(
                http,
                adapter.default_base_url,
                "AIzaTestKey1234567890",
                "gemini-2.5-flash",
                {"messages": [{"role": "user", "content": "Hi"}]},
            ):
                chunks.append(chunk)

        assert len(chunks) == 3
        assert '"Hi "' in chunks[0].sse_line
        assert chunks[-1].sse_line == "data: [DONE]\n\n"
        assert chunks[-1].usage is not None
        assert chunks[-1].usage.total_tokens == 6


async def test_nvidia_nim_adapter_and_error_classification():
    adapter = NvidiaNimAdapter()
    with respx.mock(assert_all_called=True) as mock:
        mock.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
            return_value=httpx.Response(
                429,
                headers={"Retry-After": "12"},
                text="rate limit exceeded",
            )
        )
        async with httpx.AsyncClient() as http:
            try:
                await adapter.chat_completion(
                    http,
                    adapter.default_base_url,
                    "nvapi-testkey1234567890",
                    "meta/llama-3.1-8b-instruct",
                    {"messages": [{"role": "user", "content": "Hi"}]},
                )
                assert False, "Expected ProviderError"
            except Exception as exc:
                assert exc.category == "rate_limited"
                assert exc.retry_after_seconds == 12
                assert exc.is_key_specific is True


async def test_provider_and_key_management_crud_and_masking(client: AsyncClient):
    token = await _get_admin_token(client)
    headers = {"Authorization": f"Bearer {token}"}

    # Create provider
    p_res = await client.post(
        "/api/admin/providers",
        headers=headers,
        json={"name": "Google AI Studio", "slug": "google-ai", "adapter_type": "gemini"},
    )
    assert p_res.status_code == 201
    provider_id = p_res.json()["id"]

    # Add key
    raw_secret = "AIzaSySuperSecretKeyValue9999"
    k_res = await client.post(
        f"/api/admin/providers/{provider_id}/keys",
        headers=headers,
        json={"label": "Gemini Key 1", "api_key": raw_secret, "priority": 10},
    )
    assert k_res.status_code == 201
    key_data = k_res.json()
    key_id = key_data["id"]
    assert raw_secret not in str(key_data)
    assert key_data["key_hint"] == "AIza...9999"

    # Test key via mocked upstream
    with respx.mock(assert_all_called=True) as mock:
        mock.get("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1").mock(
            return_value=httpx.Response(200, json={"models": []})
        )
        test_res = await client.post(f"/api/admin/keys/{key_id}/test", headers=headers)
        assert test_res.status_code == 200
        assert test_res.json()["valid"] is True

    # Disable and reset key
    patch_res = await client.patch(
        f"/api/admin/keys/{key_id}",
        headers=headers,
        json={"status": "disabled"},
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["status"] == "disabled"

    reset_res = await client.post(f"/api/admin/keys/{key_id}/reset", headers=headers)
    assert reset_res.status_code == 200
    assert reset_res.json()["status"] == "active"

    # Delete key
    del_res = await client.delete(f"/api/admin/keys/{key_id}", headers=headers)
    assert del_res.status_code == 204
