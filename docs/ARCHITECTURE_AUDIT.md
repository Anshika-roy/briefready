# BriefReady — Architecture Audit

**Audit date:** 2027-01-01  
**Repository:** `briefready` (active application in `briefready-phase2/`)

## 1. Current Architecture Overview
- **Frontend (`briefready-phase2/frontend/`)**: React 18, TypeScript, Vite, Tailwind CSS, React Router v6, Lucide icons. Role-based dashboards (`Admin`, `Client`, `Project Manager`, `Partner`), 5-step project creation wizard, Brief & AI Analysis editor, document management, comments, deliverables, notifications, and dark/light mode.
- **Backend (`briefready-phase2/app/`)**: FastAPI + Pydantic v2 + SQLAlchemy 2 serving both `/api/*` and the compiled SPA from `frontend/dist`.
- **Database**: SQLAlchemy ORM targeting PostgreSQL (`psycopg` v3) in production or SQLite locally (`PRAGMA foreign_keys=ON`). 19 relational tables covering users, roles, permissions, role_permissions, projects, project_partners, project_assignments, documents, requirements, clarification_questions, clarification_answers, project_reviews, revision_requests, project_versions, status_history, comments, deliverables, notifications, and activity_logs.
- **Authentication**: Single HS256 JWT implementation (`PyJWT`) with `scrypt` password hashing (`app/core.py`). Dynamic RBAC stored in `role_permissions` and enforced server-side on every protected endpoint.
- **AI Analysis (`briefready-phase2/app/ai_engine.py`)**: 8-stage pipeline supporting an OpenAI-compatible HTTP LLM backend (`LLM_API_KEY`) or rule-based **Demonstration Mode** fallback. Outputs validated with Pydantic (`AnalysisResult`).
- **Document Processing (`briefready-phase2/app/doc_parser.py`)**: Chunked upload capped at 15 MB, extension allowlist, empty-file & magic-byte signature validation (PDF, DOCX, PNG, JPEG, WEBP), UUID storage keys, `pypdf`/`python-docx`/UTF-8 text extraction, and `Content-Disposition: attachment` downloads derived from validated extensions.
- **Tests (`briefready-phase2/tests/`)**:
  - `test_core.py`: 3/3 passing unit tests (hashing, access rules, state transitions).
  - `test_qa_suite.py`: 64/64 passing end-to-end checks against an isolated SQLite server.
  - `test_api.py`: PostgreSQL integration test (pending live Postgres instance).

## 2. Existing Environment & Missing Toolchains
Checked locally on Windows:
- **Installed**: Python 3.14 (`.venv`), Node 24.14, npm 11.11, Git 2.51.
- **Not installed locally**: `rustc`, `cargo`, `maturin`, `docker`, `psql`.
- **Not configured locally**: `LLM_API_KEY`, `SUPABASE_*`, `JIRA_*`, `GITHUB_*`, PostgreSQL `DATABASE_URL`.

## 3. Gaps & Duplicated / Legacy Items Identified
1. **Legacy prototype files**: `app/briefready.html` and `app/api.js` remain as a fallback when `frontend/dist` is absent (duplicate UI layer — should be removed once Vite build is standard in CI/Docker).
2. **Database migrations**: Uses `Base.metadata.create_all(engine)` — needs Alembic migrations.
3. **Observability**: No structured JSON request logging or separate `/api/health/live` & `/api/health/ready` checks.
4. **Auth hardening**: No login/register rate limiting, no server-side token revocation, and no Supabase Auth integration switch.
5. **AI orchestration**: Linear Python pipeline in `ai_engine.py` without LangGraph agent graph, retry/timeout policy wrapper, token/cost tracking, or Task Impact Analysis node.
6. **Deterministic quote validation**: No Rust/PyO3 crate validating extracted quotations against source text.
7. **Brief versioning UI & API**: `project_versions` records snapshots, but lacks diff comparison, explicit approval-history endpoint, and rollback-as-new-version endpoint.
8. **External integrations**: No Jira or GitHub issue-sync adapters or `integration_events` audit table.
9. **Pagination**: List endpoints (`/api/projects`, `/api/logs`, `/api/notifications`) return bounded slices without offset pagination.
10. **CORS**: Same-origin only today; needs explicit env-driven `CORS_ORIGINS` for split deployments.
