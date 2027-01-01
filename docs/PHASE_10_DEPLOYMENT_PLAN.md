# Phase 10 — Hosting Comparison & Live Deployment Plan

**Status:** **LIVE on Render Free Tier** — **https://briefready-wc15.onrender.com** (Blueprint `exs-dcro7c3l550s73bdjuvg`, commit `80c3130`, PostgreSQL 16.16 `briefready-db` available). No paid resources created.

### Live Smoke Verification (2027-01-01)
- `GET /api/health` → `200` (`demo-rule-engine`, `local`, `python-fallback`, `python-state-graph`)
- `GET /api/health/live` → `200` (`{"status":"alive"}`)
- `GET /api/health/ready` → `200` (`{"status":"ready","database":"ok"}`)
- `GET /dashboard` (SPA) → `200` (`BriefReady` loaded)
- `GET /api/projects` (unauthenticated) → `401`
- Security headers observed: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`, `Permissions-Policy`, `X-Request-ID`.
- Note: `briefready-db` (free Postgres 16.16) expires `2027-01-31T10:46:05Z`, and free web storage is ephemeral.

## 1. Hosting Platform Comparison (for BriefReady's Docker + Postgres + Uploads Architecture)

| Platform | Fits Existing Dockerfile? | Managed Postgres 16 | Persistent `uploads/` Volume | Automatic HTTPS & Custom Domain | Cost Profile | Recommendation |
|---|---|---|---|---|---|---|
| **Render** (`render.yaml` ready) | Yes (native) | Yes | Yes (Disk add-on) | Yes (built-in) | Free web/DB tiers limited; disks require Starter tier | **Best turn-key Blueprint** with zero rewrite |
| **Railway** (`railway.toml` ready) | Yes (native) | Yes | Yes (Volume add-on) | Yes (built-in) | Usage-based / hobby plan | **Easiest developer UX** & fast deploys |
| **Fly.io** | Yes (native) | Yes (Fly Postgres / Supabase) | Yes (Fly Volume) | Yes (built-in) | Free-tier allowances limited; pay-as-you-go | Great for multi-region low latency |
| **Self-hosted VPS** (`docker-compose.yml` + `Caddyfile` ready) | Yes (native) | Yes (Postgres 16 container) | Yes (`uploads` named volume) | Yes (Caddy Let's Encrypt) | Fixed VPS cost (~$5–$12/mo) | **Best cost/control** for single-node production |

> Note: Serverless-only hosts like Netlify/Vercel would require refactoring FastAPI + persistent `uploads/` storage into object storage (e.g., S3/Blobs) + serverless functions. Using Docker-native hosting preserves your verified architecture as-is.

## 1.5 Render Blueprint Pre-Deployment Inspection Findings (Fixed)
1. **Default paid plan avoided**: `render.yaml` previously omitted `plan:`, which defaults to paid Starter resources on Render. Now explicitly set to `plan: free` for both `briefready` and `briefready-db`, with the persistent `disk:` block commented out until paid Starter approval.
2. **Fresh-DB FK startup crash fixed**: With `SKIP_AUTO_SEED=1`, a brand-new database previously skipped creating `roles`, `permissions`, and `role_permissions` — causing `POST /api/auth/register` to fail with a FK error. Startup now always calls `ensure_roles_and_permissions()` (creates zero user accounts when `SKIP_AUTO_SEED=1`).
3. **Explicit `dockerContext: .` and `region: oregon`** added to `render.yaml`.
4. **PostgreSQL URL normalization**: `app/db.py` and `alembic/env.py` automatically convert `postgres://` and `postgresql://` URLs emitted by Render into `postgresql+psycopg://`.

### Exact Render Deployment Steps (Run by You in Render Dashboard)
1. Open https://dashboard.render.com → **New +** → **Blueprint**.
2. Connect GitHub repository `Anshika-roy/briefready` (branch `main`).
3. Render detects root `render.yaml` (`plan: free` for both web & Postgres 16 — $0/mo).
4. Click **Apply** and wait for `alembic upgrade head` + `/api/health/ready` to go green.
5. Note: On free tier, file uploads are ephemeral and free Postgres expires after 30 days. Upgrade to `starter` and uncomment `disk:` in `render.yaml` only when you approve paid hosting.

## 2. Live Credentials & Secrets Needed Before Go-Live
Configure these **only** in your hosting provider's secret manager (never in Git):
- **Core**: `DATABASE_URL` (PostgreSQL 16 — use `postgresql+psycopg://...` if the provider emits `postgres://`), `JWT_SECRET` (32+ random chars), `SKIP_AUTO_SEED=1`, `SITE_DOMAIN` (VPS/Caddy only).
- **LLM (optional)**: `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL` (`gpt-5.4-mini`).
- **Supabase Auth (optional, replaces local JWT)**: `AUTH_PROVIDER=supabase`, `SUPABASE_URL`, `SUPABASE_JWT_SECRET`, `SUPABASE_JWT_AUDIENCE=authenticated`.
- **Jira (optional)**: `JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN`, `JIRA_PROJECT_KEY`, `JIRA_WEBHOOK_AUTH_MODE`, `JIRA_WEBHOOK_SECRET`.
- **GitHub (optional)**: `GITHUB_TOKEN`, `GITHUB_REPO`, `GITHUB_WEBHOOK_SECRET`.

*(Watch-out: Render/Railway emit `postgres://...` URLs. SQLAlchemy 2 with `psycopg` v3 expects `postgresql+psycopg://...`.)*

## 3. Exact Verification Checklist After Authorized Deploy
1. Verify `GET https://<domain>/api/health` → `200` and inspect active `ai_mode`, `auth_provider`, `quote_validator`, `ai_orchestrator`.
2. Verify `GET https://<domain>/api/health/ready` → `{"status":"ready","database":"ok"}`.
3. Create the real admin account once via container shell:
   `python -m app.setup_db --no-demo`
4. Confirm HTTPS redirect and response headers (`Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`).
5. Validate login + logout + project/deliverable/approval workflow across all 4 roles using real staging accounts.
6. Test Jira/GitHub sync & webhook delivery with sandbox repositories/projects before pointing at production trackers.
7. Run `./scripts/backup.sh` and confirm database restore against a scratch database.
8. Verify rollback: redeploy previous image tag/commit and re-probe `/api/health/ready`.
