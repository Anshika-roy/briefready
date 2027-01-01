# BriefReady

Role-based AI project requirement analysis and project management platform. It transforms unstructured client requests into structured, human-verified project briefs with review, allocation, and delivery tracking across four roles: **Admin**, **Client**, **Project Manager**, and **Partner**.

- **Live deployment (Render Free Tier):** https://briefready-wc15.onrender.com
- **API docs:** https://briefready-wc15.onrender.com/docs

The application lives in [`briefready-phase2/`](briefready-phase2/).

## Stack
- **Frontend**: React 18, TypeScript, Vite, Tailwind CSS, React Router, Lucide icons
- **Backend**: Python 3.11+, FastAPI, SQLAlchemy 2, Pydantic, PyJWT
- **Database**: PostgreSQL (recommended for production) or local SQLite
- **AI Engine**: Modular 8-stage pipeline supporting OpenAI-compatible LLMs (`LLM_API_KEY`) or clearly labelled rule-based **Demonstration Mode**
- **Document Parsing**: Secure PDF (`pypdf`), DOCX (`python-docx`), and TXT/MD/CSV uploads (≤ 15 MB, signature validated)

## Quick Start (PowerShell)
```powershell
cd briefready-phase2
python -m venv .venv
.\.venv\Scripts\activate
pip install -r requirements.txt

# Build frontend
cd frontend
npm install
npm run build
cd ..

# Configure environment & run (local SQLite)
$env:DATABASE_URL = "sqlite:///./briefready.db"
$env:JWT_SECRET = (python -c "import secrets; print(secrets.token_hex(32))")
python -m app.setup_db
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Open **http://127.0.0.1:8000** (API docs at **http://127.0.0.1:8000/docs**).

For PostgreSQL, start `docker compose up -d` inside `briefready-phase2/` and set:
```powershell
$env:DATABASE_URL = "postgresql+psycopg://postgres:localdev@127.0.0.1:5432/briefready"
```

## Demonstration Accounts
Created by `python -m app.setup_db` (skip with `--no-demo`):

| Role | Email | Password |
|---|---|---|
| Admin | `admin@briefready.local` | `AdminPass123!` |
| Client | `client@briefready.local` | `DemoPass123!` |
| Project Manager | `pm@briefready.local` / `pm2@briefready.local` | `DemoPass123!` |
| Partner | `partner@briefready.local` | `DemoPass123!` |

Change or remove demo accounts before any non-local deployment.

## Key Routes & Capabilities (Phase 7)
- `/dashboard` — Role-specific overview (Admin, Client, Project Manager, Partner)
- `/projects` & `/projects/new` — Project management & 5-step creation wizard
- `/projects/:id` — Brief & AI Analysis editor, Edit Project modal, Documents, Clarifications, Deliverables, **Versions** (history, field diff compare, rollback as new version), **Team & Partners** (multi-partner allocation + assignment history), **Integrations** (Jira/GitHub config & synced links), and Comments/Timeline
- `/deliverables` — Dedicated cross-project Deliverables Dashboard (search, status filter, pagination, inline status updates)
- `/approvals` — Dedicated Approval Dashboard (pending briefs, decided briefs, audit history)
- `/admin/users`, `/admin/allocation`, `/admin/permissions`, `/admin/logs`, `/admin/analytics` — Admin console including User Activity History modal

## Docker Deployment (PostgreSQL + HTTPS)
```powershell
cd briefready-phase2
# Copy .env.example to .env and set JWT_SECRET (32+ chars) and POSTGRES_PASSWORD
Copy-Item .env.example .env

# Run PostgreSQL + BriefReady app (persistent pgdata and uploads volumes)
docker compose up -d --build

# Optional: include Caddy HTTPS reverse proxy (set SITE_DOMAIN in .env)
docker compose --profile https up -d --build
```

Backup scripts are in `briefready-phase2/scripts/backup.sh` (Linux/macOS/Docker) and `briefready-phase2/scripts/backup.ps1` (Windows).

## CI & E2E Tests
- GitHub Actions workflow: [`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs Alembic + PostgreSQL integration tests, Python QA tests, frontend build + Vitest, and Rust `cargo test`.
- Playwright E2E spec (all 4 roles): `briefready-phase2/frontend/e2e/briefready.spec.ts` (install `@playwright/test` and Chromium to execute locally against a running server).

## Documentation
All detailed reports, audits, and guides live in [`docs/`](docs/):
- [Deployment Guide](docs/DEPLOYMENT_GUIDE.md) — Production Docker, Caddy HTTPS, migrations, backup/restore & rollback
- [Render Deployment Plan](docs/PHASE_10_DEPLOYMENT_PLAN.md) — Hosting comparison & live Render Blueprint notes
- [Production Validation](docs/PRODUCTION_VALIDATION.md) — Verified test matrix, security headers & 4-role E2E evidence
- [Phase 9 Report](docs/PHASE_9_REPORT.md) — CI root-cause fixes & production readiness assessment
- [Security Audit](docs/SECURITY_AUDIT.md) — Security controls & remaining risks
- [Architecture Audit](docs/ARCHITECTURE_AUDIT.md) & [Implementation Plan](docs/IMPLEMENTATION_PLAN.md)
- [Production Readiness](docs/PRODUCTION_READINESS.md) — Current verified vs. pending items

## Tests
```powershell
cd briefready-phase2
.\.venv\Scripts\python.exe -m unittest tests.test_core tests.test_architecture_upgrades tests.test_integrations
.\.venv\Scripts\python.exe tests\test_qa_suite.py

# Frontend component tests (Vitest)
cd frontend
npm test
```

For PostgreSQL integration tests:
```powershell
$env:TEST_DATABASE_URL = "postgresql+psycopg://postgres:localdev@127.0.0.1:5432/briefready_test"
.\.venv\Scripts\python.exe -m pytest tests/test_api.py
```

## Optional LLM Configuration
Set `LLM_API_KEY` (and optionally `LLM_BASE_URL` and `LLM_MODEL`, default `gpt-5.4-mini`) to enable live LLM analysis. Without it, BriefReady runs in clearly labelled rule-based **Demonstration Mode**.

## Jira & GitHub Integrations (Phase 6)
Configure credentials in environment variables (see [`briefready-phase2/.env.example`](briefready-phase2/.env.example)). External issues are **never** created from unapproved projects or unconfirmed AI suggestions; duplicates are prevented by `external_issue_links`.

### Endpoints
- `GET /api/integrations/status` — returns credential/webhook configuration status (never exposes secrets).
- `GET /api/projects/{pid}/integrations/links` — lists synced external Jira/GitHub issue links and statuses.
- `PATCH /api/projects/{pid}/integrations/config` — Admin or assigned PM links a project's `github_repo` (`owner/repo`) and `jira_project_key`.
- `POST /api/projects/{pid}/integrations/jira/sync` — creates Jira tasks for human-confirmed requirements with retry/backoff (`429`/`5xx`).
- `POST /api/projects/{pid}/integrations/github/sync` — creates GitHub issues for human-confirmed requirements with retry/backoff (`429`/`5xx`).
- `POST /api/webhooks/github` — verifies `X-Hub-Signature-256` (HMAC-SHA256, constant-time compare) and deduplicates by `X-GitHub-Delivery`.
- `POST /api/webhooks/jira` — verifies using `JIRA_WEBHOOK_AUTH_MODE`:
  - `bearer_secret` (default for Jira Cloud): `Authorization: Bearer <JIRA_WEBHOOK_SECRET>` or `X-Jira-Webhook-Secret`.
  - `hmac_sha256` (Jira Data Center / Server): `X-Hub-Signature: sha256=<hex>`.
  - Deduplicates by `X-Atlassian-Webhook-Identifier` (or payload SHA-256 digest).

Note: Live Atlassian/GitHub API calls are **untested** locally because no external credentials are configured; local verification uses mocked HTTP calls in `tests/test_integrations.py`.
