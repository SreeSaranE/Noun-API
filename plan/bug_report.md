# Project Code Review & Potential Bug Report

Full audit of `backend/`, `frontend/`, and deployment configurations as of 2026-11-28.

---

## High Severity Bugs

### 1. Global Settings (`retries`, `timeout`, `cooldown`) Are Saved to DB but Never Used by Gateway
- **Files**: `backend/app/management/settings.py`, `backend/app/gateway/resolver.py`, `backend/app/gateway/executor.py`
- **Issue**: `PUT /api/admin/settings` persists `gateway_max_retries`, `gateway_default_timeout_seconds`, and `gateway_default_cooldown_seconds` into the `settings` table (`key="gateway"`). However, `resolve_route()` and `_apply_key_failure()` only read `get_settings()` (static environment variables), completely ignoring the database values. Only `log_request_content` is actually read from the database.
- **Impact**: Changing retries, timeout, or cooldown in the **Settings** UI has zero effect on gateway behavior.
- **Fix**: Read the `"gateway"` row from `settings` table in `resolve_route()` and `_apply_key_failure()` (with env defaults as fallback).

### 2. Streaming Requests Bypass `max_concurrent` Slot Limiting
- **File**: `backend/app/gateway/router.py`
- **Issue**: In `chat_completions()`, `async with rate_limiter.concurrency_slot(app.id, app.max_concurrent):` wraps `prepare_stream_and_execute(...)` and returns `StreamingResponse(sse_gen)`. The `async with` block exits immediately when `StreamingResponse` is returned—before the SSE stream actually runs.
- **Impact**: An application with `max_concurrent = 1` can hold an unlimited number of simultaneous active streams.
- **Fix**: Acquire the concurrency slot before returning `StreamingResponse` and release it inside `_sse_generator()`'s `finally:` block (shielded by `CancelScope`).

### 3. `MultipleResultsFound` Crash (HTTP 500) on Duplicate `upstream_name` Across Providers
- **File**: `backend/app/gateway/resolver.py`
- **Issue**: Step 3 of `resolve_route()` executes:
  ```python
  m_res = await db.execute(select(Model).where(Model.upstream_name == model_requested))
  model_record = m_res.scalar_one_or_none()
  ```
  If two providers register a model with the same `upstream_name` (or if `models` has duplicate `upstream_name` entries), `scalar_one_or_none()` raises `sqlalchemy.exc.MultipleResultsFound`, causing an unhandled 500 error.
- **Impact**: Requests fail with 500 instead of resolving deterministically.
- **Fix**: Filter to enabled models/providers and order deterministically (e.g. `.limit(1)`), or require `provider/model` / unique `alias` when ambiguous.

### 4. Production Startup Allows Insecure Default Secrets
- **File**: `backend/app/core/config.py`
- **Issue**: `master_encryption_key`, `client_key_pepper`, and `jwt_secret_key` default to hardcoded `"dev-insecure-..."` strings with no startup validation when `environment == "production"`.
- **Impact**: A misconfigured production deployment silently encrypts upstream keys and signs admin JWTs with public default strings.
- **Fix**: Validate in `lifespan()` (or Pydantic `model_validator`) that `environment == "production"` rejects default dev secrets.

---

## Medium Severity Bugs

### 5. `execute_chat_completion` Missing `await db.flush()` Before `RequestAttempt` Insert
- **File**: `backend/app/gateway/executor.py`
- **Issue**: Unlike the streaming path (which now calls `await log_db.flush()`), the non-streaming path calls `db.add(req_log)` followed by `db.add_all(attempts)` and `await db.commit()`. Depending on SQLAlchemy unit-of-work ordering, `request_attempts` could violate the PostgreSQL foreign key constraint on `requests.id`.
- **Fix**: Add `await db.flush()` after `db.add(req_log)` in `execute_chat_completion()`.

### 6. NVIDIA NIM Streaming Returns 0 Tokens Unless Client Passes `stream_options`
- **File**: `backend/app/providers/nvidia_nim.py`
- **Issue**: `stream_chat_completion()` forwards `{"stream": True}` without injecting `"stream_options": {"include_usage": True}`. OpenAI-compatible endpoints (including NVIDIA NIM) omit `usage` in streaming chunks by default unless `include_usage` is requested.
- **Impact**: Token usage and cost analytics record `0` tokens for NVIDIA NIM streaming requests.
- **Fix**: Default `forward_payload.setdefault("stream_options", {"include_usage": True})` when streaming (with fallback if an upstream rejects unknown field).

### 7. `PATCH` Endpoints Cannot Clear Nullable Fields (`null` Ignored)
- **Files**: `backend/app/management/applications.py`, `backend/app/management/models.py`, `backend/app/management/providers.py`, `backend/app/management/routing.py`
- **Issue**: Update handlers check `if body.rpm_limit is not None:` (and similar for `allowed_providers`, `allowed_models`, `manual_quota_limit`, `alias`, `fallback_provider_ids`, `strategy_override`). Sending `{"rpm_limit": null}` to clear a limit is silently ignored.
- **Fix**: Check `body.model_fields_set` (e.g., `if "rpm_limit" in body.model_fields_set:`) so explicit `null` clears the field.

### 8. Model Alias Collision on `PATCH /api/admin/models/{id}` Causes HTTP 500
- **File**: `backend/app/management/models.py`
- **Issue**: `create_model()` checks for duplicate `alias` and returns `409 Conflict`, but `update_model()` does not. Updating a model's alias to an existing one triggers a raw DB `IntegrityError` (500).
- **Fix**: Check for duplicate `alias` (excluding `model_id`) in `update_model()` and return `409 Conflict`.

### 9. `test_provider_key` Uses Fragile String Matching Instead of Error Category
- **File**: `backend/app/management/providers.py`
- **Issue**: `test_provider_key()` checks `elif not valid and "invalid" in message.lower(): key.status = "invalid"`. A provider message that doesn't contain the word `"invalid"` (or a transient error containing `"invalid"`) can misclassify key state.
- **Fix**: Have `adapter.test_key()` return `(valid, message, category)` so status updates use `category == "invalid_key"`.

### 10. Cross-Provider Routing Fallback Keeps Primary Provider's `upstream_model`
- **File**: `backend/app/gateway/resolver.py`, `backend/app/gateway/executor.py`
- **Issue**: When a `RoutingPolicy` specifies `primary_provider_id` (e.g., NVIDIA NIM) and `fallback_provider_ids` (e.g., Gemini), `executor.py` sends the exact same `route.upstream_model` (e.g., `meta/llama-3.1-8b-instruct`) to Gemini, which will 404 on Gemini.
- **Fix**: Allow per-provider model mapping on fallback providers (or resolve `Model` by alias per fallback provider).

### 11. Duplicate Initial Fetches in Frontend Pages (`ProvidersPage`, `ModelsPage`, `RoutingPage`)
- **Files**: `frontend/src/pages/ProvidersPage.tsx`, `frontend/src/pages/ModelsPage.tsx`, `frontend/src/pages/RoutingPage.tsx`
- **Issue**: `load()` / `loadData()` is wrapped in `useCallback` with `[providerId, pushToast]` (or `[kProviderId, pushToast]`) as dependencies, and inside `load()` it sets `setProviderId(p[0].id)`. When state updates from `""` to `p[0].id`, `useEffect` triggers a redundant second fetch of all providers/keys/models/policies on every page visit.
- **Fix**: Remove the selected-ID state from the `useCallback` dependency array (use a functional state update `setProviderId((prev) => prev || p[0].id)`).

---

## Low Severity / Missing Polish

### 12. Gateway-Rejected Requests (401/403/404/429 Pre-Execution) Are Not Logged
- **Files**: `backend/app/gateway/auth.py`, `backend/app/gateway/rate_limit.py`, `backend/app/gateway/resolver.py`
- **Issue**: Requests rejected by `authenticate_application`, `check_rpm`, `enforce_daily_quotas`, or `resolve_route` raise `HTTPException` before `executor.py` runs, so they do not appear in **Request Logs** or **Overview** error counts.

### 13. Frontend Missing Controls for Implemented Backend Features
- **Files**: `frontend/src/pages/LogsPage.tsx`, `frontend/src/pages/AnalyticsPage.tsx`, `frontend/src/pages/ApplicationsPage.tsx`
- **Issues**:
  - `LogsPage.tsx`: No pagination buttons (`offset`) even though backend supports `limit`/`offset`, and no debounce on `search` input.
  - `AnalyticsPage.tsx`: No filter controls for Application, Provider, Model, Key, or Status (backend supports all of them).
  - `ApplicationsPage.tsx`: No UI inputs to edit `allowed_providers`, `allowed_models`, `rpd_limit`, `tpd_limit`, or `max_concurrent`.
  - `Layout.tsx`: Dark/light mode toggle does not persist in `localStorage`.

### 14. Race Condition on Initial Admin Setup (`POST /api/admin/auth/setup`)
- **File**: `backend/app/management/auth.py`
- **Issue**: Two concurrent requests when `users` is empty both pass `count == 0`, and the second hits a unique constraint `IntegrityError` (500) instead of `403`.

### 15. `GeminiAdapter` Hardcodes `image/jpeg` for Remote `image_url`
- **File**: `backend/app/providers/gemini.py`
- **Issue**: Remote `https://...` image URLs default to `mimeType: "image/jpeg"` regardless of actual extension/content type.
