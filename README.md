# Noun API

**Noun API** is a self-hosted, production-ready AI API Manager & Gateway built with **FastAPI**, **PostgreSQL (Supabase-ready)**, and **React (Vite + TypeScript)**.

It acts as a single OpenAI-compatible control point for your applications, handling upstream provider key encryption, health-aware key rotation, automatic `429`/quota failover, streaming SSE, per-application limits, usage analytics, and request/attempt logging.

---

## Architecture

- **Backend (`backend/`)**: Python 3.12+, FastAPI, async SQLAlchemy 2.0 + `asyncpg`, Alembic, `httpx`, AES-256-GCM key encryption, Argon2id + JWT admin auth.
- **Frontend (`frontend/`)**: React 18, TypeScript, Vite, Tailwind CSS v4.
- **Mobile (`mobile/`)**: Expo / React Native (Expo Router), TypeScript, `expo-secure-store`.
- **Providers**: Extensible `BaseProviderAdapter` interface with built-in **Google AI Studio (Gemini)** and **NVIDIA NIM** adapters.

---

## Free-Tier Cloud Deployment (Supabase + Render + Vercel)

### 1. Database — Supabase (Free Tier)
1. Create a Supabase project.
2. Copy the **Transaction Pooler** connection string (port `6543`) and change the scheme to `postgresql+asyncpg://`:
   ```text
   postgresql+asyncpg://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres
   ```
3. Keep `DATABASE_SSL=true` and `DATABASE_POOLER=true` (disables `asyncpg` statement caching for Supavisor compatibility).

### 2. Backend — Render (Free Tier)
1. Connect this repository to Render using [`render.yaml`](render.yaml) (or create a Docker Web Service with `rootDir: backend`).
2. Set environment variables:
   - `DATABASE_URL`: your Supabase `postgresql+asyncpg://...` URL
   - `DATABASE_SSL=true`
   - `DATABASE_POOLER=true`
   - `FRONTEND_ORIGINS`: your Vercel frontend URL (e.g. `https://your-app.vercel.app`)
   - `MASTER_ENCRYPTION_KEY`, `CLIENT_KEY_PEPPER`, `JWT_SECRET_KEY`: strong random 32+ byte secrets (`openssl rand -base64 32`)
3. Render automatically runs `alembic upgrade head` on container startup and monitors `/health`.

### 3. Frontend — Vercel (Free Tier)
1. Import the repository in Vercel and set **Root Directory** to `frontend`.
2. Set environment variable:
   - `VITE_API_BASE_URL`: your Render backend URL (e.g. `https://api-manager-backend.onrender.com`)
3. Deploy. [`frontend/vercel.json`](frontend/vercel.json) handles SPA routing.

---

## Self-Hosted Docker Compose Deployment

1. Copy `.env.example` to `.env` and set strong random values for `MASTER_ENCRYPTION_KEY`, `CLIENT_KEY_PEPPER`, and `JWT_SECRET_KEY`.
2. Start the stack:
   ```bash
   docker compose up -d --build
   ```
   > **Note:** Gateway caches and rate limiters are currently in-process (single-worker deployment).
3. Access:
   - Backend API & Swagger docs: `http://localhost:8000/docs`
   - Health check: `http://localhost:8000/health/ready`

---

## Local Development

### Backend
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
alembic upgrade head
uvicorn app.main:app --reload --port 8000
```

Run tests:
```bash
cd backend
.venv/bin/pytest -v
```

### Frontend
```bash
cd frontend
npm install
npm run dev
```

---

## Gateway Usage Examples

### cURL
```bash
curl -X POST "https://your-gateway.onrender.com/v1/chat/completions" \
  -H "Authorization: Bearer am_YOUR_APPLICATION_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "fast-model",
    "messages": [{"role": "user", "content": "Hello!"}],
    "stream": false
  }'
```

### OpenAI Python SDK
```python
from openai import OpenAI

client = OpenAI(
    base_url="https://your-gateway.onrender.com/v1",
    api_key="am_YOUR_APPLICATION_KEY",
)

response = client.chat.completions.create(
    model="google/gemini-2.5-flash",
    messages=[{"role": "user", "content": "Explain circuit breakers concisely."}],
    stream=True,
)
for chunk in response:
    print(chunk.choices[0].delta.content or "", end="")
```

---

## Database Migrations & Backups

- **Apply migrations**: `alembic upgrade head`
- **Create new migration**: `alembic revision --autogenerate -m "description"`
- **Backup (Docker Postgres)**:
  ```bash
  docker exec api-manager-postgres pg_dump -U apimanager api_manager > backup_$(date +%F).sql
  ```
- **Backup (Supabase)**: Use Supabase Dashboard → Database → Backups, or `pg_dump` against the direct connection string.

---

## Troubleshooting

- **Render cold start delay**: Free-tier Render services spin down after 15 minutes of inactivity; the first request after idle takes ~30–50 seconds.
- **Supabase `DuplicatePreparedStatementError`**: Ensure `DATABASE_POOLER=true` when connecting via port `6543`.
- **CORS errors in dashboard**: Verify `FRONTEND_ORIGINS` on the backend matches the exact Vercel URL (including `https://`, without trailing slash).
- **All keys rate-limited (`429`)**: Check **Providers & Keys** in the dashboard to inspect cooldown timers or reset key status.
