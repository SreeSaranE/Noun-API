# Phase 1: Architecture & Development Plan

## 1. Repository Inspection
- **Current state**: Greenfield repository containing only `task.md`.
- **Target deployment**:
  - **Backend**: Render (free tier: 512 MB RAM, ephemeral disk, idle spin-down) + Docker Compose for self-hosting.
  - **Database**: Supabase PostgreSQL (free tier: 500 MB storage, SSL required, Supavisor connection pooler).
  - **Frontend**: Vercel (free tier: static CDN hosting for Vite + React SPA).
  - **Redis**: Optional (`REDIS_URL`). Defaults to in-memory + PostgreSQL state so free-tier deployments require zero extra services.

## 2. Selected Architecture (Modular Monolith)

```text
Client Apps ──(Bearer am_xxx)──► FastAPI Gateway (/v1/*)
                                      │
                                      ├── Client Auth & App Limits
                                      ├── Model & Routing Policy Resolver
                                      ├── Health-Aware Key Selector & Failover
                                      └── Provider Adapters (Gemini / NVIDIA NIM)
                                               │
Admin Browser (Vercel SPA) ──(JWT)──► FastAPI Management API (/api/admin/*)
                                               │
                                      PostgreSQL (Supabase / Docker)
```

### Directory Structure
```text
API-Manager/
├── backend/
│   ├── alembic/                 # Database migrations
│   ├── app/
│   │   ├── core/                # Config, AES-GCM crypto, password/JWT auth, secret-redacting logger
│   │   ├── db/                  # Async SQLAlchemy engine, session, ORM models
│   │   ├── providers/           # BaseProviderAdapter, GeminiAdapter, NvidiaNimAdapter, registry
│   │   ├── gateway/             # Client auth, key selector, failover/retry, circuit breaker, SSE streaming
│   │   ├── management/          # Admin auth, CRUD routers, analytics, request logs, settings
│   │   ├── schemas/             # Pydantic v2 request/response models
│   │   └── main.py              # FastAPI app, CORS, lifespan, health checks
│   ├── tests/                   # Pytest unit & integration tests (mocked upstream via respx)
│   ├── Dockerfile
│   └── pyproject.toml
├── frontend/
│   ├── src/
│   │   ├── api/                 # Typed API client & auth interceptor
│   │   ├── components/          # Layout, dark mode, badges, modals, charts
│   │   ├── pages/               # Overview, Applications, Providers, Keys, Models, Analytics, Logs, Routing, Settings, Docs
│   │   └── App.tsx
│   ├── vercel.json
│   └── package.json
├── docker-compose.yml           # Self-hosted: api + postgres + optional redis profile
├── render.yaml                  # Render blueprint for backend
├── .env.example
└── README.md
```

## 3. Database Schema (PostgreSQL)
1. `users`: `id`, `email`, `password_hash` (Argon2id), `role`, `is_active`, `created_at`.
2. `providers`: `id`, `name`, `slug` (unique), `adapter_type` (`gemini` | `nvidia_nim`), `base_url`, `key_selection_strategy`, `is_enabled`, `health_status`, `consecutive_failures`, `circuit_open_until`, `created_at`.
3. `provider_keys`: `id`, `provider_id` (FK), `label`, `encrypted_key`, `key_hint` (last 4 chars), `status` (`active`, `disabled`, `rate_limited`, `quota_exhausted`, `invalid`, `cooldown`, `error`), `priority`, `cooldown_until`, `manual_quota_limit`, `total_requests`, `successful_requests`, `failed_requests`, `rate_limit_events`, `estimated_tokens`, `last_used_at`, `last_success_at`, `last_failure_at`, `notes`, `created_at`.
4. `applications`: `id`, `name`, `description`, `is_active`, `allowed_providers` (JSONB), `allowed_models` (JSONB), `rpm_limit`, `rpd_limit`, `tpd_limit`, `max_concurrent`, `created_at`, `last_request_at`.
5. `application_keys`: `id`, `application_id` (FK), `label`, `key_prefix`, `key_hash` (HMAC-SHA256), `is_active`, `last_used_at`, `revoked_at`, `created_at`.
6. `models`: `id`, `provider_id` (FK), `upstream_name`, `alias` (unique nullable), `display_name`, `is_enabled`, `context_limit`, `supports_streaming`, `supports_multimodal`, `input_cost_per_1m`, `output_cost_per_1m`, `created_at`.
7. `routing_policies`: `id`, `name`, `model_pattern`, `primary_provider_id` (FK), `fallback_provider_ids` (JSONB), `strategy_override`, `max_retries`, `timeout_seconds`, `is_enabled`, `created_at`.
8. `requests`: `id` (UUID), `application_id` (FK), `provider_id` (FK), `provider_key_id` (FK), `model_requested`, `model_resolved`, `status`, `http_status`, `error_type`, `latency_ms`, `input_tokens`, `output_tokens`, `total_tokens`, `estimated_cost`, `retry_count`, `failover_occurred`, `is_streaming`, `request_payload` (nullable, off by default), `response_payload` (nullable, off by default), `created_at`, `completed_at`.
9. `request_attempts`: `id`, `request_id` (FK), `attempt_number`, `provider_id`, `provider_key_id`, `http_status`, `error_type`, `error_detail`, `latency_ms`, `created_at`.
10. `settings`: `key` (PK), `value` (JSONB), `updated_at`.

Indexes on `(created_at)`, `(application_id, created_at)`, `(provider_id, created_at)`, `(status, created_at)`, and `application_keys(key_hash)` for fast gateway auth and analytics.

## 4. Security & Reliability Design
- **Upstream key encryption**: AES-256-GCM using `MASTER_ENCRYPTION_KEY`. Keys are decrypted only in memory inside the gateway request path and never serialized to responses or logs.
- **Client key hashing**: `am_<random_32_bytes>` hashed with HMAC-SHA256 (`CLIENT_KEY_PEPPER`). Shown once on creation/regeneration.
- **Log redaction**: Custom `logging.Filter` scrubbing `Authorization`, `x-goog-api-key`, `am_`, `AIza`, and `nvapi-` patterns.
- **Supabase pooler compatibility**: `asyncpg` configured with `statement_cache_size=0` and SSL when using Supavisor transaction pooling.
- **Failover & circuit breaker**:
  - Distinguish key-specific errors (`429`, quota exhausted, `401`/`403` invalid key) from provider-wide outages (`502`/`503`/`504`, network timeout).
  - Respect `Retry-After` headers; apply exponential cooldown on 429s; never retry `401`/`403` with the same key.
  - Bound retries (`max_retries` configurable) and avoid retrying ambiguous post-stream failures.
- **Admin bootstrap**: First-run `/api/admin/auth/setup` endpoint (disabled once an admin user exists) or env-seeded admin.

## 5. Development Plan (Phases 2–9)
- **Phase 2 — Foundation**: Backend project scaffold, Pydantic settings, async SQLAlchemy + Alembic migrations, crypto & auth utilities, health endpoints (`/health`, `/health/ready`), `Dockerfile`, `docker-compose.yml`, `render.yaml`, `.env.example`.
- **Phase 3 — Provider System**: `BaseProviderAdapter`, `GeminiAdapter` (text, multimodal, streaming, token extraction, error classification), `NvidiaNimAdapter` (OpenAI-compatible chat completions, streaming, usage), provider & key management APIs (encrypted storage, masked display, test key, reset status).
- **Phase 4 — Gateway**: Client `am_` auth, app restrictions & rate limits, model/alias/routing resolution, key selection strategies (Round Robin health-aware default, LRU, Lowest Usage, Random, Priority), automatic failover & streaming SSE proxy (`/v1/chat/completions`, `/v1/models`).
- **Phase 5 — Applications & Models**: Application CRUD, key generation/revocation, model registry & aliases, routing policies CRUD.
- **Phase 6 — Monitoring & Analytics**: Async request & attempt logging, token/cost/latency tracking, overview & time-series analytics endpoints, searchable/filterable request logs.
- **Phase 7 — Frontend Dashboard**: Vite + React + TypeScript + Tailwind SPA with dark mode, all 9 navigation sections (Overview, Applications, Providers & Keys, Models, Analytics, Request Logs, Routing, Settings, API Docs), `vercel.json`.
- **Phase 8 — Testing**: Comprehensive `pytest` suite covering adapters, key rotation, 429 failover, invalid/disabled keys, app auth & limits, streaming, usage tracking, concurrency, and secret-redaction checks.
- **Phase 9 — Documentation**: `README.md` with Render + Supabase + Vercel deployment guide, Docker Compose self-hosting guide, backup/migration instructions, and troubleshooting.
