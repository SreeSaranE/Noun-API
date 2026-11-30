# Comprehensive Code Review & Bug Audit Report — Noun API

**Date:** 2026-11-30  
**Scope:** Full audit of `backend/`, `frontend/`, `mobile/`, and `test/` across `/home/saran/Projects/Noun-API`.

---

## 1. Executive Summary

**Noun API** is an OpenAI-compatible AI API gateway and management platform comprising a **FastAPI + async SQLAlchemy** backend (`backend/`), a **React + Vite** web dashboard (`frontend/`), an **Expo / React Native** mobile app (`mobile/`), and benchmark/test scripts (`test/`).

Recent optimizations (in-memory TTL caching, persistent `httpx.AsyncClient` pooling, SSRF URL validation, auth rate limiting, atomic key counters, SQL `GROUP BY` analytics, mobile persistent `TopBar`, animated `Sidebar`, and component-level skeletons) significantly improved latency and UX. However, the audit identified **10 confirmed issues** across streaming failover, N+1 admin queries, missing validation on routing updates, cross-platform UI edge cases, and test secret hygiene.

---

## 2. Summary Issue Table

| ID | Issue | Severity | Location | Root Cause | Impact | Suggested Fix |
|---|---|---|---|---|---|---|
| **C1** | Streaming failover ignores per-provider `upstream_model` | **Critical** | `backend/app/gateway/executor.py#L367-L406` | `prepare_stream_and_execute` iterates `route.fallback_providers` with `route.upstream_model` instead of `route.fallback_targets` (`ResolvedTarget.upstream_model`). | Cross-provider streaming failover (e.g., NVIDIA NIM → Gemini) sends the primary provider's model ID to the fallback provider and fails with `404`. | Iterate `[ResolvedTarget(...), *route.fallback_targets]` in `prepare_stream_and_execute`, matching `execute_chat_completion`. |
| **H1** | N+1 SQL queries in `list_applications` | **High** | `backend/app/management/applications.py#L130-L137` | Loops over every `Application` calling `_build_app_response()`, issuing 2 separate queries (`ApplicationKey` + `RequestLog` aggregate) per app. | With $N$ apps, executes $1 + 2N$ sequential round-trips (~350ms each on remote Supabase), causing multi-second admin page loads. | Batch-fetch keys and `GROUP BY application_id` stats in 2 aggregate queries. |
| **H2** | `update_routing_policy` skips provider existence & duplicate name checks | **High** | `backend/app/management/routing.py#L118-L148` | `PATCH /api/admin/routing/{policy_id}` assigns `primary_provider_id` and `name` without verifying provider exists or catching unique constraint `IntegrityError`. | Invalid `primary_provider_id` or duplicate `name` raises unhandled `IntegrityError` (HTTP `500`) instead of `404` / `409`. | Validate `primary_provider_id` (and `fallback_provider_ids`) via DB lookup and check duplicate `name` (`id != policy_id`). |
| **H3** | `list_request_logs` fetches unused JSONB payloads & full tables | **High** | `backend/app/management/logs.py#L112-L120` | `select(RequestLog)` loads `request_payload` and `response_payload` JSONB columns; lookup dicts fetch full `Application`, `Provider`, and `ProviderKey` (including `encrypted_key`). | High memory pressure on Render 512MB free tier and slow DB transfer when `log_request_content=true`. | Use `load_only(...)` on `RequestLog` and explicit `(id, name)` / `(id, label)` column selects. |
| **M1** | Live client `am_...` API keys hardcoded in `test/` | **Medium** | `test/1test.py#L5`, `test/2test.py#L5`, `test/benchmark.py#L18-L25` | Active local and cloud API keys are committed in plaintext inside Python scripts. | Anyone with repository access can consume quota on the cloud gateway. | Read keys from environment variables (`LOCAL_API_KEY`, `CLOUD_API_KEY`) and rotate exposed keys. |
| **M2** | Swipe-to-open `PanResponder` active on detail pages with back navigation | **Medium** | `mobile/src/app/(app)/_layout.tsx#L40-L82` | `openPanResponder` captures rightward swipes (`dx > 16`) on all screens under `(app)` whenever `!visible`, including pushed detail screens (`app/[id]`, `provider/[id]`, `log/[id]`). | Swiping right on detail screens opens the sidebar instead of triggering native stack back-swipe. | Disable `openPanResponder` when `pathname` is a detail route (or restrict to top-level sidebar routes). |
| **M3** | `Alert.alert` delete confirmations are non-functional on Expo Web | **Medium** | `mobile/src/app/(app)/models.tsx#L105`, `mobile/src/app/(app)/routing.tsx#L103`, `mobile/src/app/(app)/app/[id].tsx#L157`, `mobile/src/app/(app)/provider/[id].tsx#L131` | React Native Web's `Alert.alert` does not render multi-button confirmation dialogs (`Cancel` / `Delete`). | Pressing Delete on mobile web silently does nothing. | Add a cross-platform `ConfirmModal` helper (or `Platform.OS === "web"` `window.confirm` fallback). |
| **M4** | `upstream_name` index on `models` table | **Low (Already Indexed)** | `backend/app/db/models.py#L132` | Verified `index=True` is already set on `Model.upstream_name`. | No action needed (ensure Alembic migration includes it in prod). | Keep `index=True`. |
| **L1** | No inline loading indicator when switching `days` in mobile Analytics | **Low** | `mobile/src/app/(app)/analytics.tsx#L66-L78` | `loadUsage` keeps `loading === false` after initial load; changing `days` (`1d/7d/30d`) gives no visual fetching indicator. | On slow networks, tapping `30d` appears unresponsive until the request finishes. | Add a `fetching` state showing a compact inline `ActivityIndicator` next to the segmented controls. |
| **L2** | `test/benchmark.py` default `--out` fails when run from inside `test/` | **Low** | `test/benchmark.py#L139` | Default `--out` is `"test/benchmark_results.json"`, resolving to `test/test/benchmark_results.json` when CWD is `test/`. | `FileNotFoundError` when saving JSON results from `cd test && python benchmark.py`. | Default `--out` to `Path(__file__).resolve().parent / "benchmark_results.json"`. |

---

## 3. Critical & High-Severity Issues Requiring Immediate Attention

1. **C1 — Streaming Failover Model Mismatch (`backend/app/gateway/executor.py#L367-L406`)**
   - Non-streaming `execute_chat_completion` was updated to use `route.fallback_targets` (`ResolvedTarget` with per-provider `upstream_model`), but `prepare_stream_and_execute` still uses `route.fallback_providers` and sends `route.upstream_model` to every fallback provider.
   - **Impact:** Cross-provider streaming failover (e.g., NVIDIA NIM → Gemini) fails with upstream `404`.
2. **H1 & H3 — Admin Endpoint Query & Payload Bloat (`applications.py`, `logs.py`)**
   - `list_applications` triggers $1 + 2N$ sequential DB queries, and `list_request_logs` pulls full JSONB payloads + encrypted upstream keys into memory.
   - **Impact:** High latency on remote Supabase and elevated OOM risk on Render's 512 MB free tier.
3. **H2 — Unhandled `IntegrityError` on `PATCH /api/admin/routing/{policy_id}` (`routing.py#L118-L148`)**
   - Missing provider foreign-key check and policy name uniqueness check before `await db.commit()`.

---

## 4. Potential Risks & Architectural Concerns

- **Single-Process In-Memory State:** `InMemoryRateLimiter`, `_AuthRateLimiter`, `TTLCache` (`auth_cache`, `settings_cache`, `route_cache`, `provider_keys_cache`, `daily_quota_cache`), and `_round_robin_cursors` live in Python process memory. This is optimal for a single free-tier container, but scaling to $>1$ uvicorn workers or multiple instances will require Redis (`REDIS_URL` is already declared in `backend/app/core/config.py#L31` but unused).
- **Web Admin JWT in `localStorage`:** Both `frontend/src/api/client.ts` and `mobile/src/api/client.ts` (when `Platform.OS === "web"`) store the admin Bearer token in `localStorage` to persist login across browser restarts. While native iOS/Android uses `expo-secure-store`, web remains exposed to token theft if an XSS vulnerability is ever introduced.
- **Render ↔ Supabase Region Latency:** Previous live probes showed ~350 ms per Render ↔ Supabase DB round-trip. Caching eliminated this from the warm `/v1/chat/completions` hot path (`4.634 s → 1.063 s`), but cache-miss requests and uncached admin endpoints still incur ~350 ms per sequential query unless both services are co-located in the same region (e.g., Singapore `ap-southeast-1`).

---

## 5. Test, Lint & Build Results

- **Limitation in Current Session:** Shell command execution (`run_command`) could not run during this review because the session's default working directory (`/home/saran/Projects/API-Manager`) was renamed/moved to `/home/saran/Projects/Noun-API`.
- **Last Verified Backend Suite (prior to mobile-only edits):** `28 passed` (`backend/tests`: `test_foundation.py`, `test_gateway.py`, `test_management.py`, `test_monitoring.py`, `test_providers.py`, `test_resilience.py`).
- **Pending Verification Commands (run locally in `/home/saran/Projects/Noun-API`):**
  ```bash
  cd /home/saran/Projects/Noun-API/backend && .venv/bin/pytest tests
  cd /home/saran/Projects/Noun-API/frontend && npm run build
  cd /home/saran/Projects/Noun-API/mobile && npm run typecheck
  ```

---

## 6. Recommended Fix Priority

1. **P0 (Immediate):** Fix **C1** (use `fallback_targets` in `prepare_stream_and_execute`) and **M1** (rotate exposed `am_...` keys in `test/` and move to env vars).
2. **P1 (High):** Fix **H1** (batch queries in `list_applications`), **H2** (validate provider/name in `update_routing_policy`), and **H3** (column projections in `list_request_logs`).
3. **P2 (Medium):** Fix **M2** (disable swipe-to-open on detail routes), **M3** (cross-platform delete confirmation for web), and **M4** (index `models.upstream_name`).
4. **P3 (Low):** Fix **L1** (Analytics window-switch loading indicator) and **L2** (`benchmark.py` relative `--out` path).
