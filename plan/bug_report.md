# Project Code Review, Security & Performance Audit Report

Full audit of `backend/`, `frontend/`, `test/`, and deployment configs as of **2026-11-29**.

---

## Part 1: New Findings (2026-11-29 Audit)

### Security Flaws

#### S1. SSRF Risk via Unvalidated `Provider.base_url`
- **Severity**: High
- **Files**: `backend/app/management/providers.py` (`ProviderCreateRequest`, `ProviderUpdateRequest`), `backend/app/gateway/executor.py`
- **Issue**: `base_url` only validates `max_length=512`. No validation restricts URL scheme (`https://`) or blocks private/loopback/link-local metadata IPs (`127.0.0.1`, `169.254.169.254`, `10.0.0.0/8`, `::1`).
- **Impact**: A compromised or misconfigured admin account can trigger outbound SSRF requests carrying decrypted `ProviderKey` secrets to internal/cloud metadata endpoints.
- **Fix**: Validate `base_url` scheme (`https://` in production) and reject private/loopback/link-local/reserved IP ranges after DNS resolution.

#### S2. No Rate Limiting / Lockout on Admin Login (`/api/admin/auth/login`)
- **Severity**: Medium
- **File**: `backend/app/management/auth.py` (`login_admin`)
- **Issue**: `POST /api/admin/auth/login` has no IP or per-email rate limiting or backoff.
- **Impact**: Enables password brute-force attempts and **Argon2id CPU exhaustion DoS** on free-tier containers (0.1–0.5 vCPU) under concurrent login floods.
- **Fix**: Add sliding-window IP/email rate limiting (e.g., 5–10 attempts/min) on `/api/admin/auth/login` and `/api/admin/auth/setup`.

#### S3. Unbounded `ChatCompletionRequest` Payload & `extra="allow"` Forwarding
- **Severity**: Medium
- **Files**: `backend/app/gateway/router.py` (`ChatCompletionRequest`), `backend/app/providers/nvidia_nim.py`
- **Issue**: `ChatCompletionRequest` uses `ConfigDict(extra="allow")` with no max payload/message count limit, forwarding arbitrary extra keys (`**payload`) upstream and storing full JSON in `request_payload` when `log_request_content=True`.
- **Impact**: Authenticated clients can inject unintended upstream parameters or send oversized payloads that bloat Render RAM and Supabase storage.
- **Fix**: Cap `messages` length and body size, and allowlist forwarded OpenAI parameters.

#### S4. Live Client API Keys Hardcoded in `test/` Scripts
- **Severity**: Medium
- **Files**: `test/1test.py`, `test/2test.py`, `test/benchmark.py`
- **Issue**: Active `am_...` client API keys are committed in plaintext inside test files.
- **Fix**: Load keys from environment variables (`LOCAL_API_KEY`, `CLOUD_API_KEY`) or `.env` (gitignored), and rotate the exposed keys.

#### S5. Admin JWT Stored in `localStorage` + Broad CORS `allow_credentials`
- **Severity**: Low
- **Files**: `frontend/src/api/client.ts`, `backend/app/main.py`
- **Issue**: Admin Bearer JWT is stored in `localStorage` (accessible if any XSS occurs), and backend `CORSMiddleware` sets `allow_credentials=True` with `allow_methods=["*"]` and `allow_headers=["*"]` even though auth uses `Authorization` headers rather than cookies.
- **Fix**: Restrict CORS methods/headers explicitly and set `allow_credentials=False` unless cookies are used.

---

### Bugs & Concurrency Issues

#### B1. Lost-Update Race Condition on `ProviderKey` Counters (`_persist_key_state`)
- **Severity**: High
- **Files**: `backend/app/gateway/executor.py` (`_persist_key_state`, `_apply_success`), `backend/app/gateway/key_selector.py` (`get_eligible_keys_cached`)
- **Issue**: `get_eligible_keys_cached()` returns cached `ProviderKey` snapshots (15s TTL). `_persist_key_state()` overwrites `total_requests`, `successful_requests`, and `estimated_tokens` with absolute values from that snapshot (`total_requests=key.total_requests`, etc.).
- **Impact**: Concurrent requests or overlapping cache refreshes overwrite each other's increments, undercounting key usage and token estimates (`manual_quota_limit` enforcement accuracy).
- **Fix**: Use atomic SQL increments in `_persist_key_state()` (`ProviderKey.total_requests + 1`, `ProviderKey.successful_requests + 1`, `ProviderKey.estimated_tokens + delta_tokens`) instead of overwriting with snapshot totals.

#### B2. `Application.last_request_at` and `ApplicationKey.last_used_at` No Longer Updated
- **Severity**: Medium
- **File**: `backend/app/gateway/auth.py` (`authenticate_application`)
- **Issue**: Removing the blocking `db.commit()` from `auth.py` (for latency) stopped updating `ApplicationKey.last_used_at` and `Application.last_request_at` in PostgreSQL.
- **Impact**: Dashboard **Applications** page shows `last_request_at` / key `last_used_at` as `null` or stale.
- **Fix**: Piggyback throttled `UPDATE` (e.g., at most once every 60s per app/key) onto `executor.py`'s existing end-of-request DB commit (0 extra round-trips).

#### B3. `get_usage_analytics` Loads All `RequestLog` Rows (Including JSONB Payloads) Into RAM
- **Severity**: High (Scalability / OOM Bug)
- **File**: `backend/app/management/analytics.py` (`get_usage_analytics`)
- **Issue**: Executes `select(RequestLog).where(RequestLog.created_at >= since)` (up to 90 days) and aggregates timeseries/breakdowns in Python loops. Every row pulls `request_payload` and `response_payload` JSONB columns into memory.
- **Impact**: Will hit Render free tier's 512 MB RAM limit (OOM crash) and request timeouts as request volume grows.
- **Fix**: Push aggregation to PostgreSQL using `GROUP BY` (`date_trunc`, `COUNT`, `SUM`), and never select `request_payload` / `response_payload` in analytics queries.

#### B4. `test/benchmark.py` Fails Saving Output When Executed Inside `test/`
- **Severity**: Low
- **File**: `test/benchmark.py`
- **Issue**: Default `--out` is `"test/benchmark_results.json"`, which fails with `FileNotFoundError` if invoked from `cd test && python benchmark.py`.
- **Fix**: Default `--out` relative to `Path(__file__).resolve().parent / "benchmark_results.json"`.

---

### Remaining Performance Bottlenecks

#### P1. `list_request_logs` Fetches Unneeded JSONB Payloads & Full Lookup Tables
- **File**: `backend/app/management/logs.py` (`list_request_logs`)
- **Issue**: Queries full `RequestLog` ORM entities (including large `request_payload` / `response_payload` JSONB columns that `RequestLogItem` discards) and loads entire `Application`, `Provider`, and `ProviderKey` tables (including `encrypted_key`).
- **Fix**: Use `load_only(...)` / explicit column selects (`Application.id, Application.name`, `Provider.id, Provider.name`, `ProviderKey.id, ProviderKey.label`).

#### P2. `GET /v1/models` Uncached Full Table Scan
- **File**: `backend/app/gateway/router.py` (`list_available_models`)
- **Issue**: Queries `Model JOIN Provider` on every `/v1/models` call (~350ms DB RTT on Supabase).
- **Fix**: Cache enabled `(Model, Provider)` pairs in `cache.py` (30s TTL, invalidated by existing admin write middleware).

#### P3. Uncached `Model.upstream_name` Index & Non-Streaming `RequestLog` Commit Blocking Response
- **Files**: `backend/app/db/models.py`, `backend/app/gateway/executor.py`
- **Issue**:
  - `Model.upstream_name` has no DB index (used on cache-miss lookups in `resolver.py`).
  - Non-streaming `execute_chat_completion()` awaits `db.commit()` (~350ms on remote DB) *before* returning JSON to client.
- **Fix**: Add index on `models.upstream_name`; optionally move non-streaming `RequestLog` write to `BackgroundTasks` (if not using request-scoped `db`).

#### P4. Infrastructure: Render ↔ Supabase Region Mismatch & Free-Tier Sleep
- **Observed Timings (2026-11-29)**:
  - `GET /health` (no DB): `0.401s`
  - `GET /health/ready` (DB `SELECT 1`): `1.118s` (before `pool_pre_ping` removal; ~350ms per Render ↔ Supabase RTT)
  - Gateway hot-path caching already reduced Cloud avg latency from **4.634s → 1.063s** (`test/benchmark_results2.json`, only **+115ms** over Local `0.948s`).
- **Remaining Free-Tier Wins**:
  - Co-locate Render & Supabase in **Singapore (`ap-southeast-1`)** to cut DB RTT from ~350ms → ~2–5ms (fixes cache-miss spikes & admin UI speed) and client RTT from ~400ms → ~80ms.
  - Use a free external ping monitor every 10–14 min on `GET /health` to prevent Render 15-min idle sleep (~30–50s cold start).

---

## Part 2: Previous Audit Status (2026-11-28)

All 15 items from the initial 2026-11-28 audit were reviewed:
- **#1 Global DB Settings Ignored**: Fixed (`runtime_settings.py` + `resolver.py` + `executor.py`).
- **#2 Streaming `max_concurrent` Bypass**: Fixed (`router.py` acquire/release around `_guarded_stream()`).
- **#3 `MultipleResultsFound` Crash on `upstream_name`**: Fixed (`resolver.py` uses `.limit(1)`).
- **#4 Production Default Secrets**: Fixed (`config.py` `validate_production_secrets` validator).
- **#5 Missing `flush()` in Non-Streaming `executor.py`**: Fixed (`await db.flush()` before `db.add_all(attempts)`).
- **#6 NVIDIA NIM Streaming `include_usage`**: Fixed (let's keep verified in `nvidia_nim.py`).
- **#10 Cross-Provider Fallback `upstream_model`**: Fixed (`ResolvedTarget` per fallback provider in `resolver.py` + `executor.py`).
- **#14 Race Condition on `/api/admin/auth/setup`**: Fixed (`try/except IntegrityError` returning `403` in `management/auth.py`).
- **#15 `GeminiAdapter` Remote `image_url` MIME**: Fixed (checks `.png`, `.webp`, `.gif` extensions in `gemini.py`).
- **#7 (`PATCH` `model_fields_set`), #8 (Model alias collision on `PATCH`), #9 (`test_provider_key` category), #11/#13 (Frontend polish), #12 (Gateway pre-execution logging)**: Mostly resolved (e.g., `_log_gateway_rejection` added in `router.py`, `test_key` returns `ErrorCategory` in `providers/base.py`).

---

## Part 3: Frontend Audit (2026-11-29)

Full review of `frontend/src/` (`api/`, `context/`, `components/`, `pages/`).

### Bugs

#### F1. Expired JWT (`401`) Leaves User Stuck in Authenticated Shell
- **Severity**: High
- **Files**: `frontend/src/api/client.ts` (`apiRequest`), `frontend/src/context/AuthContext.tsx`
- **Issue**: On a `401` response, `apiRequest()` clears `sessionStorage` (`setStoredToken(null)`), but `AuthContext` only reads the token on initial mount (`useEffect(..., [])`). `user` remains non-null in React state, so every subsequent action fails with `401` instead of returning to `LoginPage`.
- **Fix**: Emit an auth-expired event (or callback) from `apiRequest` on `401` and subscribe in `AuthContext` to set `user = null`.

#### F2. Unhandled Promise Rejections on Model & Routing Mutations
- **Severity**: Medium
- **Files**: `frontend/src/pages/ModelsPage.tsx` (`toggleModel`, `deleteModel`), `frontend/src/pages/RoutingPage.tsx` (`deletePolicy`)
- **Issue**: `apiRequest()` calls in `toggleModel`, `deleteModel`, and `deletePolicy` are not wrapped in `try/catch`, causing unhandled promise rejections and silent failures with no error toast.
- **Fix**: Wrap each handler in `try/catch` and report `err.message` via `pushToast(..., "error")`.

#### F3. Forms Submit Empty `provider_id` / `primary_provider_id` When No Providers Exist
- **Severity**: Medium
- **Files**: `frontend/src/pages/ModelsPage.tsx`, `frontend/src/pages/RoutingPage.tsx`
- **Issue**: When `providers` is empty, `providerId` / `primaryId` stays `""`. Submitting the form sends an empty string and fails with a `404` from the backend.
- **Fix**: Disable the submit button (or hide/disable the form with a prompt to create a provider first) when `providers.length === 0`.

#### F4. `ApplicationsPage` Clipboard Error & Non-Dismissible Secret Banner
- **Severity**: Medium
- **File**: `frontend/src/pages/ApplicationsPage.tsx`
- **Issue**: `navigator.clipboard.writeText(newSecretKey)` is not awaited or wrapped in `try/catch`, so it shows `"Copied to clipboard"` even if clipboard access fails. The `newSecretKey` banner also has no close/dismiss button.
- **Fix**: Use `async/await` + `try/catch` (matching `DocsPage.tsx`) and add a dismiss button on the banner.

#### F5. `LogsPage` Detail Modal Hides Logged Request/Response Payloads
- **Severity**: Medium
- **File**: `frontend/src/pages/LogsPage.tsx`
- **Issue**: `GET /api/admin/logs/{request_id}` returns `request_payload` and `response_payload` when `log_request_content` is enabled in Settings, but `LogDetail` and the modal omit both fields.
- **Fix**: Render `request_payload` and `response_payload` in formatted `<pre>` blocks inside the log detail modal when non-null.

#### F6. Missing `ConfirmDialog` on Destructive Model & Routing Deletes
- **Severity**: Low
- **Files**: `frontend/src/pages/ModelsPage.tsx`, `frontend/src/pages/RoutingPage.tsx`
- **Issue**: `ProvidersPage` and `ApplicationsPage` require confirmation before deleting, whereas `ModelsPage` and `RoutingPage` delete immediately on a single click.
- **Fix**: Add `ConfirmDialog` before `deleteModel` and `deletePolicy`.

#### F7. `OverviewPage` Over-Fetches on Timeframe Change & `AnalyticsPage` Swallows Errors
- **Severity**: Low
- **Files**: `frontend/src/pages/OverviewPage.tsx`, `frontend/src/pages/AnalyticsPage.tsx`
- **Issue**:
  - Changing `days` (`1`/`7`/`30`) in `OverviewPage` re-fetches all 5 endpoints (`/overview`, `/providers`, `/keys`, `/applications`, `/usage`) instead of only `/usage`.
  - `AnalyticsPage` swallows `/applications` and `/providers` fetch errors (`.catch(() => {})`) and has no loading indicator.
- **Fix**: Separate `/usage?days=...` into its own `useEffect` in `OverviewPage`, and surface filter fetch errors / loading state in `AnalyticsPage`.

---

### Improvements & Feature Parity Gaps

1. **Modal `Escape` Key Support** (`frontend/src/components/ui/Modal.tsx`): Add a `keydown` listener for `Escape` when `open` is true.
2. **Provider Management Parity** (`frontend/src/pages/ProvidersPage.tsx`): Add UI to edit `key_selection_strategy`, `base_url`, `is_enabled`, and `reset_health` (`PATCH /api/admin/providers/{id}`), plus `manual_quota_limit` and `priority` on upstream keys (`PATCH /api/admin/keys/{id}`).
3. **Routing Policy Parity** (`frontend/src/pages/RoutingPage.tsx`): Add inputs for `fallback_provider_ids`, `strategy_override`, and `timeout_seconds` supported by `POST /api/admin/routing`.
4. **In-Flight Request Guard / Double-Submit Prevention**: `LoginPage` disables submit while `submitting`, whereas create forms on `ProvidersPage`, `ModelsPage`, `ApplicationsPage`, `RoutingPage`, and `SettingsPage` lack `submitting` state.
