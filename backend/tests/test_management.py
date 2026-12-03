import re

from httpx import AsyncClient


async def _admin_headers(client: AsyncClient) -> dict[str, str]:
    res = await client.post(
        "/api/admin/auth/setup",
        json={"email": "admin@example.com", "password": "strongpassword123"},
    )
    assert res.status_code == 201
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


async def test_applications_models_and_routing_crud(client: AsyncClient):
    headers = await _admin_headers(client)

    # Create provider
    p_res = await client.post(
        "/api/admin/providers",
        headers=headers,
        json={"name": "Google AI", "adapter_type": "gemini"},
    )
    assert p_res.status_code == 201
    provider_id = p_res.json()["id"]

    # Create application + initial key
    app_res = await client.post(
        "/api/admin/applications",
        headers=headers,
        json={
            "name": "RSS Summarizer",
            "description": "Summarizes feeds",
            "rpm_limit": 30,
            "allowed_providers": ["Google AI"],
        },
    )
    assert app_res.status_code == 201
    app_data = app_res.json()
    app_id = app_data["id"]
    assert app_data["generated_api_key"].startswith("am_")
    first_key_id = app_data["keys"][0]["id"]
    assert re.match(
        r"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} UTC$",
        app_data["keys"][0]["label"],
    )

    # Generate additional key without explicit label -> timestamp label
    gen_ts_res = await client.post(
        f"/api/admin/applications/{app_id}/keys",
        headers=headers,
        json={},
    )
    assert gen_ts_res.status_code == 201
    assert re.match(
        r"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} UTC$",
        gen_ts_res.json()["key"]["label"],
    )

    # Generate additional key with custom label -> preserves custom label
    gen_custom_res = await client.post(
        f"/api/admin/applications/{app_id}/keys",
        headers=headers,
        json={"label": "Custom CI Key"},
    )
    assert gen_custom_res.status_code == 201
    assert gen_custom_res.json()["key"]["label"] == "Custom CI Key"

    # Delete key
    del_res = await client.delete(
        f"/api/admin/applications/{app_id}/keys/{first_key_id}",
        headers=headers,
    )
    assert del_res.status_code == 204

    list_res = await client.get("/api/admin/applications", headers=headers)
    assert list_res.status_code == 200
    remaining = next(a for a in list_res.json() if a["id"] == app_id)["keys"]
    assert all(k["id"] != first_key_id for k in remaining)

    # Create model alias
    m_res = await client.post(
        "/api/admin/models",
        headers=headers,
        json={
            "provider_id": provider_id,
            "upstream_name": "gemini-2.5-flash",
            "alias": "fast-model",
            "supports_multimodal": True,
        },
    )
    assert m_res.status_code == 201
    assert m_res.json()["alias"] == "fast-model"

    # Create routing policy
    r_res = await client.post(
        "/api/admin/routing",
        headers=headers,
        json={
            "name": "Fast Model Policy",
            "model_pattern": "fast-*",
            "primary_provider_id": provider_id,
            "max_retries": 2,
        },
    )
    assert r_res.status_code == 201
    assert r_res.json()["model_pattern"] == "fast-*"

    # PATCH with explicit null clears nullable field
    clr_res = await client.patch(
        f"/api/admin/applications/{app_id}",
        headers=headers,
        json={"rpm_limit": None},
    )
    assert clr_res.status_code == 200
    assert clr_res.json()["rpm_limit"] is None

    # Duplicate alias on model PATCH returns 409 instead of 500
    m2_res = await client.post(
        "/api/admin/models",
        headers=headers,
        json={
            "provider_id": provider_id,
            "upstream_name": "gemini-2.5-pro",
            "alias": "pro-model",
        },
    )
    assert m2_res.status_code == 201
    m2_id = m2_res.json()["id"]
    dup_patch = await client.patch(
        f"/api/admin/models/{m2_id}",
        headers=headers,
        json={"alias": "fast-model"},
    )
    assert dup_patch.status_code == 409

    # Routing PATCH validation: missing provider returns 404, duplicate name returns 409
    policy_id = r_res.json()["id"]
    bad_prov = await client.patch(
        f"/api/admin/routing/{policy_id}",
        headers=headers,
        json={"primary_provider_id": "nonexistent-provider"},
    )
    assert bad_prov.status_code == 404

    bad_fb = await client.patch(
        f"/api/admin/routing/{policy_id}",
        headers=headers,
        json={"fallback_provider_ids": ["nonexistent-fb"]},
    )
    assert bad_fb.status_code == 404

    r2_res = await client.post(
        "/api/admin/routing",
        headers=headers,
        json={
            "name": "Pro Policy",
            "model_pattern": "pro-*",
            "primary_provider_id": provider_id,
        },
    )
    assert r2_res.status_code == 201
    dup_r = await client.patch(
        f"/api/admin/routing/{r2_res.json()['id']}",
        headers=headers,
        json={"name": "Fast Model Policy"},
    )
    assert dup_r.status_code == 409
