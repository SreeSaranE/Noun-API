# Backend Data Flow Investigation: Deleted Entities & Attribution Gaps in Analytics

> **Status:** Investigation Complete — Awaiting Approval Before Implementation  
> **Scope:** Full-stack audit of database schema, entity lifecycle, request logging, analytics aggregation, caching, and frontend consumption. No source code or database records were modified during this investigation.

---

## 1. Executive Summary

All four reported anomalies — deleted models remaining in analytics, `unknown` providers and applications, `none` API keys, and deleted entities persisting in the UI — stem from **five interacting backend/frontend architectural issues**, not a single isolated bug.

### Quantitative Cross-Check of Reported Data

Every breakdown reported from the dashboard sums to the **exact same 211 historical `requests` rows** and **6 total errors**:

| Breakdown Tab | Reported Rows | Total Requests | Total Errors |
|---|---|---:|---:|
| **Models** | `fast-model` (146, 3 err) + `fast` (65, 3 err) | **211** | **6** |
| **Providers** | `Google` (207, 2 err) + `unknown` (4, 4 err) | **211** | **6** |
| **Applications** | `Benchmark1` (143, 0 err) + `unknown` (68, 6 err) | **211** | **6** |
| **API Keys** | `OpenCode-20261024` (106) + `Skurd-20261017` (99) + `none` (6, 6 err) | **211** | **6** |

This proves all four tabs are aggregating the exact same underlying `RequestLog` (`requests`) table. The discrepancies arise from **how entities are deleted**, **how `RequestLog` stores references**, **how failures are logged**, and **how `/api/admin/analytics/usage` groups and labels rows**.

### Root Causes at a Glance

1. **Hard deletion + `ON DELETE SET NULL` collapses deleted entities into `unknown` / `none`:** `Provider`, `ProviderKey`, `Application`, and `Model` are hard-deleted via `db.delete()`. PostgreSQL's `ON DELETE SET NULL` nulls out historical `requests.{application_id, provider_id, provider_key_id}`, which `_query_breakdown()` collapses into `"unknown"` / `"none"` alongside genuinely unattributed requests.
2. **No `model_id` foreign key and raw-string grouping on `model_requested`:** `requests` stores `model_requested` as a plain string with no FK to `models`. Deleting `fast` or renaming it to `fast-model` never updates or filters historical rows, so both strings remain indefinitely as separate breakdown items.
3. **Failed upstream requests always log `provider_key_id = NULL`:** In both non-streaming (`executor.py:438`) and streaming (`executor.py:620-637`) error paths, `RequestLog` hardcodes `provider_key_id=None` even when upstream keys were attempted (recorded only in `request_attempts`). Combined with pre-route rejections (`router.py:129-141`), **100% of failed requests** land in `by_key = "none"` (4 pre-route errors + 2 Google upstream errors = 6 `none` errors).
4. **Pre-route gateway rejections log `provider_id = NULL` and `provider_key_id = NULL`:** Requests rejected before routing (e.g., 404 for deleted model `fast`, 403 permission error, 429 app quota) create `RequestLog` rows with `provider_id=None`, producing the 4 `unknown` provider errors.
5. **Analytics queries have no active-entity filtering, and frontend deletes don't invalidate analytics cache:** `_query_breakdown()` groups raw `requests` rows without distinguishing active vs. deleted vs. unrouted rows. Separately, frontend `DELETE` handlers invalidate `/api/admin/{models,providers,keys,applications}` but **never invalidate `/api/admin/analytics`**, causing stale dashboard data for up to 15 seconds (and up to 300s across workers on backend `TTLCache`).

---

## 2. Backend Architecture Overview

### Entity Relationship Diagram

```mermaid
erDiagram
    providers ||--o{ provider_keys : "CASCADE"
    providers ||--o{ models : "CASCADE"
    providers ||--o{ routing_policies : "CASCADE"
    applications ||--o{ application_keys : "CASCADE"

    applications |o--o{ requests : "SET NULL (application_id)"
    providers |o--o{ requests : "SET NULL (provider_id)"
    provider_keys |o--o{ requests : "SET NULL (provider_key_id)"
    requests ||--o{ request_attempts : "CASCADE"
    providers |o--o{ request_attempts : "SET NULL"
    provider_keys |o--o{ request_attempts : "SET NULL"

    models {
        string id PK
        string provider_id FK
        string upstream_name
        string alias UK
        bool is_enabled
    }

    requests {
        string id PK
        string application_id FK "nullable, ON DELETE SET NULL"
        string provider_id FK "nullable, ON DELETE SET NULL"
        string provider_key_id FK "nullable, ON DELETE SET NULL"
        string model_requested "raw string, NO FK to models"
        string model_resolved "nullable string, NO FK to models"
        string status "success | error | rate_limited"
        int total_tokens
        float estimated_cost
    }
```

### Request-to-Analytics Data Flow

```mermaid
flowchart LR
    Client["Client (/v1/chat/completions)"] --> Auth["gateway/auth.py\nauthenticate_application\n(auth_cache 300s)"]
    Auth --> RL["gateway/rate_limit.py\nRPM / Daily Quota"]
    RL -->|429 rejected| RejLog["_log_gateway_rejection\nprovider_id=NULL\nprovider_key_id=NULL"]
    RL --> Res["gateway/resolver.py\nresolve_route\n(route_cache 300s)"]
    Res -->|403/404 rejected| RejLog
    Res --> Exec["gateway/executor.py\nexecute_chat_completion /\nprepare_stream_and_execute"]
    Exec -->|Success| OkLog["RequestLog\napp_id, provider_id,\nprovider_key_id, model_requested,\nmodel_resolved"]
    Exec -->|All attempts failed| ErrLog["RequestLog\napp_id, provider_id,\nprovider_key_id=NULL (!)"]

    RejLog --> DB[(requests table)]
    OkLog --> DB
    ErrLog --> DB

    AdminDel["Admin DELETE\n/api/admin/{models,providers,\nkeys,applications}"] -->|Hard DELETE| DBEntities[(models / providers /\nprovider_keys / applications)]
    DBEntities -.->|"Postgres: ON DELETE SET NULL\nSQLite: dangling UUID (!)"| DB

    DB --> Analytics["management/analytics.py\nGET /api/admin/analytics/usage"]
    DBEntities --> LabelMap["core/label_maps.py\nget_label_maps\n(label_maps_cache 300s)"]
    LabelMap --> Analytics
    Analytics --> FECache["frontend/src/api/cache.ts\ncachedApiRequest (15s TTL)"]
    FECache --> UI["frontend/src/pages/OverviewPage.tsx"]
```

---

## 3. Complete Request-to-Analytics Lifecycle

| Stage | File & Lines | Behavior |
|---|---|---|
| **1. Client Auth** | `backend/app/gateway/auth.py:53-108` | Authenticates `am_*` bearer token against `application_keys` joined to `applications`. Caches a detached `Application` snapshot in `auth_cache` (300s TTL). Always resolves a valid `app.id` before entering `chat_completions()`. |
| **2. Pre-Route Guard** | `backend/app/gateway/router.py:154-160` | Checks RPM (`rate_limiter.check_rpm`), daily quotas (`enforce_daily_quotas`), and route resolution (`resolve_route`). Any `HTTPException` (403, 404, 429) triggers `_log_gateway_rejection()` (`router.py:118-143`), writing a `RequestLog` with `application_id=app.id`, `model_requested=body.model`, **`provider_id=None`**, **`provider_key_id=None`**, `model_resolved=None`. |
| **3. Route Resolution** | `backend/app/gateway/resolver.py:100-195` | Resolves `body.model` in order: (1) `Model.alias`, (2) `provider/model` prefix, (3) `Model.upstream_name`, (4) `RoutingPolicy.model_pattern`. Cached in `route_cache` (300s TTL). Returns `ResolvedRoute` with `provider`, `upstream_model`, and `model_record`. |
| **4. Execution (Success)** | `backend/app/gateway/executor.py:298-361` (non-stream), `696-751` (stream) | Records `RequestLog` with `application_id`, `provider_id`, `provider_key_id`, `model_requested` (exact client string), `model_resolved` (`target_model`). Non-streaming first-try successes persist in FastAPI `BackgroundTasks` (`_persist_non_stream_success`, lines `173-200`); streaming persists in generator `finally` block (`695-751`). |
| **5. Execution (Failure)** | `backend/app/gateway/executor.py:434-457` (non-stream), `610-645` (stream) | Records individual attempts in `request_attempts` (with `provider_id` and `provider_key_id`), but writes `RequestLog` with `provider_id=route.provider.id` and **`provider_key_id=None`** (line `438` explicitly sets `None`; line `620-637` omits `provider_key_id`). |
| **6. Entity Deletion** | `management/models.py:159-169`, `providers.py:254-264`, `providers.py:401-411`, `applications.py:288-298`, `applications.py:330-344` | All endpoints perform **hard `await db.delete(entity)`**. `_AdminCacheInvalidationMiddleware` (`main.py:49-83`) calls `clear_all_gateway_caches()` in the handling worker process. |
| **7. Label Resolution** | `backend/app/core/label_maps.py:8-21` | Loads `(apps, provs, keys)` ID→name dicts from **currently existing** rows in `applications`, `providers`, `provider_keys` and caches in `label_maps_cache` (300s TTL). |
| **8. Analytics Aggregation** | `backend/app/management/analytics.py:111-255` | `GET /api/admin/analytics/usage` filters `requests` only by `created_at >= utc_now() - timedelta(days=days)` and optional query params. `_query_breakdown()` groups by `provider_id`, `application_id`, `model_requested`, and `provider_key_id` across **all matching rows** without filtering out `NULL` or deleted entities. |
| **9. Overview KPIs** | `backend/app/management/analytics.py:56-108` | Aggregates all-time `requests` totals (`total_requests`, `successful_requests`, `total_tokens`, `estimated_cost`, `avg_latency_ms`), active counts of existing `applications`/`providers`/`provider_keys`, and **`SUM(ProviderKey.rate_limit_events)`** (lines `89-91`) from currently existing keys only. |
| **10. Frontend Consumption** | `frontend/src/pages/OverviewPage.tsx:93-176`, `frontend/src/api/cache.ts:12-78` | Fetches `/api/admin/analytics/overview` and `/api/admin/analytics/usage` via `cachedApiRequest` (15s TTL). Renders `breakdownItems` directly from `usage.by_{model,provider,application,key}` (`OverviewPage.tsx:224-230, 864-894`). |

---

## 4. Database Schema, Relationships, and Deletion Behavior

### Table Summary (`backend/app/db/models.py` & `alembic/versions/0001_initial_schema.py`)

| Table | Primary Entity | Deletion Mode | FK from `requests` | Effect on `requests` on Delete (PostgreSQL) | Effect on `requests` on Delete (SQLite) |
|---|---|---|---|---|---|
| `providers` | Upstream provider | Hard delete (`providers.py:263`) | `provider_id` (`ondelete="SET NULL"`) | Sets `requests.provider_id = NULL`; cascades delete to `provider_keys`, `models`, `routing_policies` (which also nulls `requests.provider_key_id`) | **No `PRAGMA foreign_keys=ON`** in `db/session.py:40-41` — leaves dangling UUID in `requests.provider_id` |
| `provider_keys` | Upstream API key | Hard delete (`providers.py:410`) | `provider_key_id` (`ondelete="SET NULL"`) | Sets `requests.provider_key_id = NULL` | Leaves dangling UUID in `requests.provider_key_id` |
| `applications` | Client app | Hard delete (`applications.py:297`) | `application_id` (`ondelete="SET NULL"`) | Sets `requests.application_id = NULL`; cascades delete to `application_keys` | Leaves dangling UUID in `requests.application_id` |
| `application_keys` | Client `am_*` key | Hard delete (`applications.py:342`) | **None** (`application_key_id` not stored) | No effect on `requests` | No effect on `requests` |
| `models` | Model registry | Hard delete (`models.py:168`) | **None** (`model_requested` / `model_resolved` are strings) | **No effect on `requests`** | **No effect on `requests`** |

### Notable Schema Gaps
- **`requests` has no `model_id` column** (`db/models.py:171-183`). Model attribution relies solely on the raw `model_requested` string and optional `model_resolved` string.
- **`requests` has no `application_key_id` column**. Client key attribution is not logged at all; `by_key` tracks **upstream `provider_key_id`**, not client `application_key_id`.
- **`requests` has no historical display-name snapshots** (`application_name_snapshot`, `provider_name_snapshot`, `provider_key_label_snapshot`). Once an entity is hard-deleted and `ON DELETE SET NULL` fires, the original name/label is permanently lost from `requests` and `logs`.
- **No soft-delete columns (`deleted_at`)** exist on `providers`, `provider_keys`, `applications`, or `models`.

---

## 5. Detailed Root Cause Analysis

### Verified Findings (Confirmed in Source Code)

#### 5.1 Models: Why `fast` (deleted) and `fast-model` both appear
- **Code:** `db/models.py:181-182`, `management/models.py:159-169`, `management/analytics.py:218, 249-251`.
- **Mechanism:**
  1. `requests.model_requested` stores the literal string sent in `POST /v1/chat/completions` (`body.model`). There is no foreign key to `models.id`.
  2. Deleting `fast` (`DELETE /api/admin/models/{id}`) removes only the `models` row; all 65 historical `requests` rows with `model_requested = 'fast'` remain intact.
  3. `analytics.py` groups strictly by `RequestLog.model_requested` (`_query_breakdown(db, RequestLog.model_requested, ...)`). It never joins `models`, never checks whether the model still exists, and never normalizes aliases to canonical model IDs or `model_resolved`.
  4. Therefore, requests sent when the alias was `fast` (65 reqs) and requests sent as `fast-model` (146 reqs) appear as two separate entries, and deleting `fast` does not hide it.

#### 5.2 Providers: Why `unknown` appears with 4 requests and 4 errors
- **Code:** `gateway/router.py:118-160`, `db/models.py:175-177`, `management/analytics.py:134-135, 216, 243-245`.
- **Mechanism:**
  1. When a request is rejected **before** route resolution completes (404 unknown/deleted model, 403 disabled/disallowed model or provider, 429 RPM/daily quota), `_log_gateway_rejection()` inserts a `RequestLog` with `provider_id = None` and `status = "error"` (or `"rate_limited"`).
  2. When a `Provider` is hard-deleted in PostgreSQL, `ON DELETE SET NULL` also sets `requests.provider_id = NULL` on all its historical rows.
  3. In `_query_breakdown()` (`analytics.py:134`):
     ```python
     id=(gid := row.group_id or fallback_id),  # fallback_id = "unknown"
     label=label_lookup.get(gid, gid) if label_lookup else gid,
     ```
     All `NULL` `provider_id` rows — both pre-route rejections and deleted providers — are merged into one `"unknown"` bucket.
  4. In the reported data, `unknown` has **4 requests and 4 errors (100% errors)**, which matches pre-route rejections (e.g., requests targeting `fast` after deletion or invalid model/quota rejections).

#### 5.3 Applications: Why `unknown` appears with 68 requests and 6 errors
- **Code:** `gateway/auth.py:53-108`, `db/models.py:172-174`, `management/applications.py:288-298`, `management/analytics.py:134-135, 217, 246-248`.
- **Mechanism:**
  1. Every `/v1/chat/completions` request must pass `Depends(authenticate_application)` before any `RequestLog` can be written. Unauthenticated requests return `401` inside `auth.py` and are **never logged** to `requests`.
  2. Every `RequestLog` insertion path (`router.py:131`, `executor.py:300`, `executor.py:436`, `executor.py:622`, `executor.py:723`) sets `application_id = app.id` (non-null).
  3. Therefore, the **only** way 68 rows (62 successes + 6 errors) can have `application_id IS NULL` is that **one or more `Application` records were hard-deleted**, triggering PostgreSQL's `ON DELETE SET NULL` on `requests.application_id`.
  4. `_query_breakdown()` then maps `row.group_id or "unknown"` → `"unknown"`, conflating all deleted applications into a single anonymous bucket.

#### 5.4 API Keys: Why `none` appears with 6 requests and 6 errors (and deleted keys' behavior)
- **Code:** `gateway/router.py:129-141`, `gateway/executor.py:434-451`, `gateway/executor.py:619-637`, `management/providers.py:401-411`, `management/analytics.py:219, 252-254`.
- **Mechanism:**
  1. `by_key` groups by `RequestLog.provider_key_id` (upstream provider keys, e.g., `OpenCode-20261024`, `Skurd-20261017`).
  2. **Three distinct causes** produce `provider_key_id IS NULL` → `"none"`:
     - **Pre-route rejections** (`router.py:129-141`): 4 errors (no provider or key ever selected).
     - **Upstream execution failures** (`executor.py:438` and `executor.py:620-637`): Even when an upstream key WAS tried and failed (recorded in `request_attempts`), `RequestLog` explicitly writes `provider_key_id=None`! In the reported data, `Google` had 2 errors + `unknown` provider had 4 errors = **6 total errors**, matching `none` (6 requests, 6 errors) **1-to-1**.
     - **Deleted `ProviderKey` records** (`providers.py:410`): PostgreSQL `ON DELETE SET NULL` sets `requests.provider_key_id = NULL` on all historical rows for that key, dumping its historical traffic into `"none"`.

#### 5.5 Why Deleting Entities Doesn't Immediately Update the Dashboard UI
- **Frontend Cache Gap (`frontend/src/pages/*.tsx` + `frontend/src/api/cache.ts:12`):**
  - `ModelsPage.tsx:219` invalidates `/api/admin/models` only.
  - `ApplicationDetailPage.tsx:200, 218` invalidates `/api/admin/applications` only.
  - `ProviderDetailPage.tsx:196, 214-216` invalidates `/api/admin/keys`, `/api/admin/providers`, `/api/admin/models` only.
  - **None of them call `invalidateApiCache("/api/admin/analytics")`**. Navigating to Dashboard within 15 seconds serves cached `/api/admin/analytics/overview` and `/api/admin/analytics/usage` responses.
- **Backend Multi-Worker Cache Limitation (`backend/app/gateway/cache.py:41-65`, `main.py:49-83`):**
  - `_AdminCacheInvalidationMiddleware` clears `TTLCache` only inside the single Python worker handling the `DELETE` request. If deployed with multiple workers, other workers keep stale `label_maps_cache` (300s), `auth_cache` (300s), and `route_cache` (300s).
- **Overview KPI Inconsistency (`management/analytics.py:89-91`):**
  - `get_overview()` sums `ProviderKey.rate_limit_events` from live `provider_keys` rows, while `total_requests` sums all `requests` rows. Deleting a `ProviderKey` erases its `rate_limit_events` from Overview while keeping its requests.

#### 5.6 Concurrent Request Data-Loss Risk During Hard Deletion
- **Code:** `backend/app/gateway/executor.py:173-200`, `696-751`.
- **Mechanism:** Non-streaming successes (via `BackgroundTasks`) and streaming requests (via `finally` block) insert `RequestLog` **after** the request started using snapshotted `app_id`, `provider_id`, and `provider_key_id`. If an admin hard-deletes any of those entities while the request is in flight, PostgreSQL raises a `ForeignKeyViolationError` on `INSERT INTO requests`, which is caught and logged as an exception (`executor.py:199-200, 750-751`), **silently dropping the transaction log and token/cost accounting**.

### Assumptions / Environment-Dependent Items Requiring Verification Against Live DB
1. **Production DB Engine:** `backend/app/core/config.py:23` defaults to PostgreSQL (`postgresql+asyncpg`), and `db/session.py:43-48` supports Supabase. The observed `unknown` / `none` collapse (rather than raw UUIDs) strongly confirms PostgreSQL `ON DELETE SET NULL` is active in your environment, but running a quick read-only `SELECT` against `requests` in the target DB will confirm the exact `NULL` counts.
2. **Worker Count in Deployment:** Whether multi-worker `TTLCache` staleness affects production depends on whether uvicorn/gunicorn runs with `--workers 1` or `>1` (not stored in code).
3. **Origin of `fast` vs `fast-model`:** Whether `fast` was renamed to `fast-model` on the same `Model` row or deleted and recreated as a new `Model` row cannot be distinguished from code alone (both produce the exact same symptom because `requests` only stores `model_requested`).

---

## 6. Data Integrity & Compatibility Requirements

Any fix must satisfy these non-negotiable invariants:

1. **Preserve all historical `requests` and `request_attempts` rows:** Never cascade-delete transaction logs. Billing, token totals, cost totals, and timeseries charts must remain 100% accurate before and after entity deletion.
2. **Totals must remain consistent:** Overview KPIs (`total_requests`, `total_tokens`, `estimated_cost`) and chart timeseries must continue reflecting all historical traffic in the selected window, while Breakdown tabs clearly show active entities without polluting them with deleted records or lumping deleted entities with pre-route errors.
3. **Eliminate concurrent-request FK failures:** Moving to **soft deletion (`deleted_at`)** on `providers`, `provider_keys`, `applications`, and `models` keeps parent rows physically present in the DB so in-flight background/streaming `RequestLog` inserts never fail with `ForeignKeyViolationError`, while deleted entities are excluded from active queries, routing, authentication, and default analytics breakdowns.
4. **Preserve API backward compatibility:**
   - Keep `UsageAnalyticsResponse` (`timeseries`, `by_provider`, `by_application`, `by_model`, `by_key`) and `BreakdownItem` (`id`, `label`, `requests`, `tokens`, `errors`, `estimated_cost`) schemas backward-compatible for both web (`frontend/`) and mobile (`mobile/`).
   - Add optional query parameter `include_deleted: bool = False` (default `False` so deleted entities do not appear as active entities in breakdown lists, while opt-in historical inspection remains possible).
   - Keep `GET /api/admin/{providers,keys,applications,models}` returning only non-deleted entities (`deleted_at IS NULL`), and allow re-creating entities with the same name/alias by replacing unique constraints with **partial unique indexes** (`WHERE deleted_at IS NULL`) on PostgreSQL.

---

## 7. Prioritized Implementation Plan

### Phase 0 (P0) — Soft Deletion & Referential Integrity (Database + Management APIs)
1. **Alembic Migration (`0004_soft_delete_and_analytics_attribution.py`):**
   - Add nullable indexed `deleted_at: DateTime(timezone=True)` to `providers`, `provider_keys`, `applications`, and `models`.
   - Convert unique constraints on `providers.name`, `applications.name`, and `models.alias` to partial unique indexes (`WHERE deleted_at IS NULL` on PostgreSQL) so deleting `fast` allows creating a new `fast` later without `409 Conflict`.
   - Add nullable `model_id` FK (`models.id`, `ondelete="SET NULL"`, indexed) to `requests` so future requests link directly to the canonical `Model` record (surviving alias renames!).
   - In `db/session.py`, enable `PRAGMA foreign_keys=ON` for SQLite connections so dev/test behavior matches PostgreSQL.
2. **Convert Hard Deletes to Soft Deletes:**
   - `delete_provider()`: set `deleted_at = utc_now()`, `is_enabled = False` on the provider and cascade soft-delete (`deleted_at = utc_now()`, `is_enabled = False` / `status = "disabled"`) to its `provider_keys`, `models`, and disable/remove `routing_policies`.
   - `delete_provider_key()`: set `deleted_at = utc_now()`, `status = "disabled"`.
   - `delete_application()`: set `deleted_at = utc_now()`, `is_active = False`, revoke/soft-delete its `application_keys`, and explicitly evict their hashes from `auth_cache`.
   - `delete_model()`: set `deleted_at = utc_now()`, `is_enabled = False`.
3. **Filter Active Queries (`deleted_at IS NULL`):**
   - Add `.where(Entity.deleted_at.is_(None))` to all management `GET` endpoints, `gateway/auth.py`, `gateway/resolver.py`, `gateway/key_selector.py`, `gateway/router.py` (`/v1/models`), and `core/label_maps.py` (with an option to include deleted labels for `logs.py` historical viewing).

### Phase 1 (P1) — Fix Request Attribution & Logging
1. **Model Attribution (`gateway/executor.py`, `gateway/router.py`):**
   - Persist `model_id = target_model_record.id if target_model_record else None` on `RequestLog` in all non-streaming, streaming, and post-route paths.
2. **Failed Request Key Attribution (`gateway/executor.py:434-451`, `619-637`):**
   - When upstream attempts were made before failing (`attempts` is non-empty), record the last attempted `provider_id` and `provider_key_id` on `RequestLog` (`last_attempt = attempts[-1]`) instead of hardcoding `provider_key_id=None`. Only leave `provider_key_id=None` when truly no key was attempted (e.g., `no_available_keys` or pre-route rejection).
3. **Overview `rate_limit_events` Consistency (`management/analytics.py:89-91`):**
   - Compute `rate_limit_events` from `RequestLog` (`status == "rate_limited"`) or `RequestAttempt` (`error_type == "rate_limited"`) so deleting a `ProviderKey` does not alter historical Overview KPIs.

### Phase 2 (P1) — Fix Analytics Aggregation & Breakdown Filtering
1. **Filter Active Entities in Breakdowns (`management/analytics.py`):**
   - Add `include_deleted: bool = Query(default=False)` to `GET /api/admin/analytics/usage`.
   - Keep `timeseries` unfiltered by deletion status so historical volume charts and totals remain 100% accurate.
   - For `by_provider`, `by_application`, `by_key` (when `include_deleted=False`):
     - Exclude rows whose entity is soft-deleted (`deleted_at IS NOT NULL`) AND exclude `NULL` unattributed rows (legacy hard-deleted entities / pre-route rejections) from active entity breakdowns — OR optionally surface unrouted/system rejections under a clearly distinct label (e.g., `"Unrouted / Rejected"`) only when `include_deleted=True` or via a dedicated summary field so `"unknown"` / `"none"` never masquerade as active entities.
   - For `by_model` (when `include_deleted=False`):
     - Normalize and group by canonical `model_id` (falling back to `model_resolved` / `model_requested` matched against active `Model.alias` or `Model.upstream_name` where `Model.deleted_at IS NULL`), resolving the display label from the active `Model` (`alias or upstream_name`).
     - This immediately solves both issues: deleted models (`fast`) no longer appear in active breakdowns, and renamed models (`fast` → `fast-model`) merge cleanly under the current canonical model name!
2. **Historical Logs Compatibility (`management/logs.py`):**
   - `GET /api/admin/logs` continues showing all historical requests, resolving labels even for soft-deleted entities (e.g., `"Benchmark1 (deleted)"` or original name) instead of losing names to `null`.

### Phase 3 (P2) — Frontend Cache Invalidation & Multi-Worker Safety
1. **Frontend Cache Invalidation:**
   - Call `invalidateApiCache("/api/admin/analytics")` after every `POST`/`PATCH`/`DELETE` mutation on `ModelsPage.tsx`, `ProvidersPage.tsx`, `ProviderDetailPage.tsx`, `ApplicationsPage.tsx`, and `ApplicationDetailPage.tsx`.
2. **Optional Multi-Worker Cache Hardening:**
   - If running >1 backend worker, either reduce `label_maps_cache` TTL or publish cache invalidation via Redis (already optional in `config.py:31`).

### Recommended Migration & Testing Strategy
1. **Zero-Data-Loss Migration:** Run Alembic migration `0004` on a DB backup/staging copy first. Backfill `requests.model_id` for existing rows where `model_requested` or `model_resolved` uniquely matches an active `Model.alias` or `Model.upstream_name`. Historical rows with already-null `application_id`/`provider_id`/`provider_key_id` (from prior hard deletes) remain untouched in `requests` so totals and charts stay accurate.
2. **Automated Test Suite (`backend/tests/`):**
   - Soft-delete tests for `Provider`, `ProviderKey`, `Application`, `Model`: verify entity disappears from list endpoints and active analytics breakdowns, while `requests` rows, `timeseries`, and `overview` totals remain intact.
   - Name/alias reuse test: delete model `fast`, recreate `fast`, verify no `409 Conflict` and clean attribution.
   - Rename test: send requests to `fast`, rename alias to `fast-model`, send more requests, verify single merged entry under `fast-model`.
   - Failure attribution test: simulate upstream 429/500 failure and verify `RequestLog.provider_key_id` records the attempted key instead of `NULL`; simulate pre-route 404/429 rejection and verify it does not appear as an active `"unknown"` provider.
   - Concurrent delete test: delete an entity during an in-flight request and verify `RequestLog` persistence succeeds without `ForeignKeyViolationError`.

---

*Awaiting your review and approval before making any schema, backend, or frontend changes.*
