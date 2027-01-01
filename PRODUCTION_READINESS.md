# BriefReady — Production Readiness Status

## Verified Locally
- React 18 + TypeScript + Vite + Tailwind CSS frontend (`npm run build` clean)
- FastAPI + Pydantic + SQLAlchemy backend with SQLite (`PRAGMA foreign_keys=ON`)
- Server-side RBAC enforced from `role_permissions`
- File upload hardening (15 MB chunked cap, empty check, magic-byte validation, UUID keys, attachment downloads)
- Security headers middleware (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`)
- End-to-end QA suite (`tests/test_qa_suite.py`: 64/64 passed before Phase 3+ additions; updated tests re-run after implementation)

## Implemented — Requires External Toolchain or Credentials to Activate Live
| Capability | Local Behavior | Activation Requirement |
|---|---|---|
| **PostgreSQL** | SQLite active locally | Set `DATABASE_URL=postgresql+psycopg://...` and run `alembic upgrade head` |
| **Rust / PyO3 Validator** | Deterministic Python fallback (`engine: "python-fallback"`) | Install Rust + `maturin`, run `maturin develop --release` in `rust_validator/` |
| **GPT-5.4 mini / Live LLM** | Rule-based Demonstration Mode | Set `LLM_API_KEY` and `LLM_MODEL` (e.g. `gpt-5.4-mini`) |
| **LangGraph Orchestrator** | Same 7-agent graph via built-in runner | `pip install langgraph` (auto-detected by `app/ai_graph.py`) |
| **Supabase Auth** | Local HS256 JWT (`AUTH_PROVIDER=local`) | Set `AUTH_PROVIDER=supabase`, `SUPABASE_JWT_SECRET` (or `SUPABASE_JWKS_URL`) |
| **Jira Integration** | Guardrails, duplicate prevention (`external_issue_links`), retries, status updates & webhooks verified with mocks; live sync returns `503 not_configured` | Set `JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN`, `JIRA_PROJECT_KEY`, `JIRA_WEBHOOK_SECRET`, `JIRA_WEBHOOK_AUTH_MODE` |
| **GitHub Integration** | Guardrails, duplicate prevention (`external_issue_links`), retries, status updates & HMAC-SHA256 webhooks verified with mocks; live sync returns `503 not_configured` | Set `GITHUB_TOKEN`, `GITHUB_REPO`, `GITHUB_WEBHOOK_SECRET` |

## Still Required Before Public Production Launch
- Run `tests/test_api.py` and Alembic migrations against a live PostgreSQL database.
- Run `cargo test` in `briefready-phase2/rust_validator/` on a machine with Rust installed.
- Rotate/remove all demo accounts (`--no-demo` on `app.setup_db`).
- Put TLS/HTTPS in front of Uvicorn/Gunicorn (e.g. Nginx/Caddy/Cloud Run/Railway).
- Configure a persistent secret manager for `JWT_SECRET` / `SUPABASE_JWT_SECRET`.
- Build a labelled requirements evaluation dataset before reporting any AI precision/recall metrics.
- Move rate limiting from in-memory to Redis if running multiple backend replicas.
- Remove legacy `app/briefready.html` and `app/api.js` once unused.
- Confirm all 3 jobs passed in GitHub Actions CI (`42d464c`, run `53124684574`: `rust-validator`, `frontend`, `backend` w/ PostgreSQL 16).
- **Render Blueprint ready** ([render.yaml](file:///c:/Users/anshi/Desktop/briefready/render.yaml), defaults to `plan: free` to prevent surprise charges; uncomment `disk:` and switch to `starter` for persistent uploads once approved).
- Audit and resolve frontend npm vulnerabilities (`react-router-dom` fix requires major upgrade to v7; dev-only advisories in `vite`, `vitest`, `tinypool`, `jsdom`, `parse5`, `esbuild`).
- Run [`.github/workflows/ci.yml`](.github/workflows/ci.yml) on GitHub Actions to verify PostgreSQL migrations, `pytest tests/test_api.py`, and Rust `cargo test`.
- Install `@playwright/test` + Chromium to execute `briefready-phase2/frontend/e2e/briefready.spec.ts` across all 4 roles.
