# BriefReady — Production Deployment Guide

## 1. Prerequisites
- A Linux server or container host with **Docker** and **Docker Compose v2**.
- A domain name pointing to the server IP (if enabling automatic HTTPS with Caddy).
- Production secrets generated outside version control.

## 2. Environment Variables
Copy `briefready-phase2/.env.example` to `briefready-phase2/.env` (never commit `.env`!) and set:

| Variable | Required | Production Notes |
|---|---|---|
| `POSTGRES_DB` / `POSTGRES_USER` / `POSTGRES_PASSWORD` | Yes (Compose) | Use a strong random password — do not leave `localdev`. |
| `DATABASE_URL` | Yes | `postgresql+psycopg://user:pass@host:5432/briefready` (auto-set by Compose). |
| `JWT_SECRET` | Yes (local auth) | 32+ random chars: `python -c "import secrets; print(secrets.token_hex(32))"`. |
| `AUTH_PROVIDER` | Yes | `local` or `supabase` (exactly one authoritative mode). |
| `SUPABASE_URL` / `SUPABASE_JWT_SECRET` | If `supabase` | Required only when `AUTH_PROVIDER=supabase`. |
| `CORS_ORIGINS` | Optional | Comma-separated origins; leave empty for same-origin deployment. |
| `RATE_LIMIT_MAX_REQUESTS` / `RATE_LIMIT_WINDOW_SECONDS` | Optional | Defaults: `15` / `60`. Use Redis if running >1 backend replica. |
| `SKIP_AUTO_SEED` | Yes (`1` in prod) | Set `1` to prevent demo accounts/projects from being seeded. |
| `SITE_DOMAIN` | If `--profile https` | e.g., `app.briefready.example.com` for Caddy Let's Encrypt TLS. |
| `LLM_API_KEY` / `LLM_MODEL` | Optional | Default model `gpt-5.4-mini`. Empty = Demonstration Mode. |
| `JIRA_*` / `GITHUB_*` | Optional | Empty = endpoints return `503 not_configured` cleanly. |

## 3. Deploy with Docker Compose + Caddy HTTPS
```bash
cd briefready-phase2
cp .env.example .env
# Edit .env with strong secrets, SKIP_AUTO_SEED=1, and SITE_DOMAIN

# Build & start PostgreSQL + FastAPI/React + Caddy HTTPS
docker compose --profile https up -d --build

# Create the first real admin (no demo users)
docker compose exec app python -m app.setup_db --no-demo
```

For local/internal HTTP testing behind an external load balancer:
```bash
docker compose up -d --build
```

## 4. Database Migrations
The container runs `alembic upgrade head` automatically on startup. To run manually:
```bash
docker compose exec app alembic current
docker compose exec app alembic upgrade head
```

## 5. Health Checks & Monitoring
- **Liveness**: `GET /api/health/live` → `{"status":"alive"}`
- **Readiness**: `GET /api/health/ready` → `{"status":"ready","database":"ok"}` (503 if DB unreachable)
- **Diagnostics**: `GET /api/health` → reports active `ai_mode`, `auth_provider`, `quote_validator`, `ai_orchestrator`
- **Logs**: Structured JSON to stdout with `request_id`, `method`, `path`, `status`, and `duration_ms`. Ship container stdout to your log aggregator (CloudWatch, Datadog, Loki, etc.).

## 6. Backup & Recovery
```bash
# Backup PostgreSQL dump + uploaded files volume
cd briefready-phase2
./scripts/backup.sh

# Windows PowerShell (local SQLite or Docker Postgres)
.\scripts\backup.ps1

# Restore PostgreSQL dump
docker compose exec -T db pg_restore -U postgres -d briefready --clean < backups/<stamp>/briefready.dump
```

## 7. Rollback Procedure
1. Stop the bad app container: `docker compose stop app`
2. Check out the previous known-good Git commit or image tag.
3. If a migration must be reverted: `docker compose exec app alembic downgrade -1` (only after verifying backup!).
4. Restore database dump if schema/data was affected.
5. Rebuild and restart: `docker compose up -d --build app`
6. Probe `GET /api/health/ready` before re-opening traffic.

## 8. Rust / PyO3 Validator (Optional Production Build)
```bash
cd briefready-phase2/rust_validator
cargo test
maturin develop --release
```
Without compiling the Rust extension, BriefReady uses the identical deterministic Python fallback (`quote_validator: "python-fallback"`).
