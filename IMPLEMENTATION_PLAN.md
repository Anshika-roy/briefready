# BriefReady — Implementation Plan

This plan upgrades BriefReady incrementally while keeping the existing application working and avoiding duplicate authentication or orchestration systems.

## Phase 1 — Backend, Migrations, Logging & Health
- Add Alembic configuration and initial migration (`briefready-phase2/alembic/`).
- Add `integration_events` table and `approved_flag` metadata support for tracking external syncs and immutable approved versions.
- Add structured JSON request logging middleware (`app/logging_config.py`) with `X-Request-ID`.
- Add `/api/health/live` and `/api/health/ready` (DB `SELECT 1` probe).
- Add backward-compatible `limit`/`offset` pagination to `/api/projects`, `/api/logs`, `/api/notifications`.
- Add `.env.example` documenting all required and optional environment variables.

## Phase 2 — Auth Provider Adapter, Rate Limiting & CORS
- Implement `app/security.py`:
  - Sliding-window rate limiter on `/api/auth/login` and `/api/auth/register`.
  - Single authoritative auth switch via `AUTH_PROVIDER=local|supabase`.
  - When `AUTH_PROVIDER=supabase`, only Supabase-verified JWTs are accepted (never competing with local HS256 tokens).
- Add explicit `CORS_ORIGINS` configuration (disabled/same-origin when empty; no wildcard with credentials).

## Phase 3 — LangGraph Multi-Agent AI Pipeline
- Add `app/ai_graph.py` defining a 7-stage agent workflow:
  1. Document Extraction
  2. Requirement Analysis
  3. Ambiguity Detection
  4. Conflict Detection
  5. Question Generation
  6. Task Impact Analysis
  7. Final Review (with deterministic quotation verification checkpoint)
- Uses `langgraph.graph.StateGraph` when `langgraph` is installed, otherwise executes the same deterministic graph runner in Python (single graph spec, no overlapping frameworks).
- Tracks retry limits, timeout, `orchestrator`, token usage (when LLM is called), and cost estimate fields.
- Keeps existing rule-based **Demonstration Mode** fallback when `LLM_API_KEY` is absent.

## Phase 4 — Rust + PyO3 Quotation Validation Engine
- Add Rust crate `briefready-phase2/rust_validator/` (`Cargo.toml`, `pyproject.toml`, `src/lib.rs`) implementing:
  - Whitespace- and Unicode-normalized quotation matching.
  - Exact vs normalized match status (`exact`, `normalized`, `missing`, `empty_quote`).
  - Character offset spans (`start`, `end`).
  - Rust unit tests (`#[cfg(test)]`).
- Add `app/quote_validator.py` Python wrapper:
  - Loads compiled `briefready_validator` PyO3 module when installed (`maturin develop`).
  - Falls back to an identical deterministic Python implementation otherwise, explicitly reporting `engine`.
- Integrate into `ai_graph.py` so failed quotation checks can never be overridden by an LLM.

## Phase 5 — Immutable Brief Versioning, Diff, Rollback & Approvals
- Add endpoints:
  - `GET /api/projects/{pid}/versions`
  - `GET /api/projects/{pid}/versions/{vid}`
  - `GET /api/projects/{pid}/versions/compare?from_v=1&to_v=2`
  - `POST /api/projects/{pid}/versions/{vid}/rollback` (creates a new immutable version; never deletes history)
  - `GET /api/projects/{pid}/approvals` (actor, role, action, reason, deadline, timestamp)

## Phase 6 — Jira & GitHub Integration Adapters
- Add `app/integrations.py`:
  - Jira REST API v3 adapter (`JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN`, `JIRA_PROJECT_KEY`).
  - GitHub Issues REST API adapter (`GITHUB_TOKEN`, `GITHUB_REPO`).
  - Hard guardrails: only syncs projects in `Approved`, `In Progress`, or `Completed` status with **human-confirmed** requirements.
  - Clearly returns `not_configured` (`503`) when credentials are missing — never fakes external issue creation.
  - Logs every attempt in `integration_events` and `activity_logs`.
- Add endpoints:
  - `GET /api/integrations/status`
  - `POST /api/projects/{pid}/integrations/jira/sync`
  - `POST /api/projects/{pid}/integrations/github/sync`

## Prerequisites for Full Production Deployment
- Install PostgreSQL (or Docker Desktop) and run `alembic upgrade head`.
- Install Rust + `maturin` and compile `rust_validator/` (`maturin develop --release`).
- Configure `LLM_API_KEY`, `SUPABASE_*`, `JIRA_*`, and `GITHUB_*` secrets via environment/secret manager.
