# BriefReady — Security Audit Report

**Date:** 2027-01-01  
**Scope:** Backend (`app/`), Frontend (`frontend/src/`), Migrations, Integrations, Webhooks, Document Uploads

## 1. Controls Implemented & Verified
1. **Password hashing**: `scrypt` (`n=2^14, r=8, p=1`) with random 16-byte salt and constant-time comparison (`hmac.compare_digest`). Dummy hash check prevents timing-based user enumeration on login.
2. **Authentication**: Single authoritative provider switch (`AUTH_PROVIDER=local|supabase`). Expired, tampered, and cross-provider tokens are rejected (`401`). Local token issuance is disabled when `AUTH_PROVIDER=supabase`.
3. **Rate limiting**: Sliding-window rate limiter on `/api/auth/login` and `/api/auth/register` (`429`). *(Use Redis when deploying multiple replicas.)*
4. **Server-side RBAC & isolation**: Dynamic permissions loaded from `role_permissions` and enforced on every endpoint. Project ownership, assigned PM, and linked Partner access enforced server-side (`403`/`404` on unauthorised access).
5. **Terminal state protection**: Completed and Declined projects cannot be edited, resubmitted, reassigned, or silently approved.
6. **Input & SQL validation**: Pydantic v2 schemas reject invalid emails, blank/whitespace fields, invalid requirement categories, and invalid GitHub repo / Jira key formats. All queries use parameterized SQLAlchemy ORM (verified with SQLi search check).
7. **File upload & download security**:
   - Chunked upload read capped at 15 MB + 1 byte.
   - Extension allowlist, empty-file rejection, and magic-byte validation (`PDF`, `DOCX`, `PNG`, `JPEG`, `WEBP`).
   - UUID filenames stored outside web root; `Path.is_relative_to()` guards download path resolution.
   - Download `media_type` derived from validated extension (never client-supplied) with `Content-Disposition: attachment`.
8. **HTTP security headers**: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`, `Permissions-Policy`. Explicit `CORS_ORIGINS` env configuration (same-origin only when empty; never `*` with credentials).
9. **Webhook security**:
   - GitHub: constant-time HMAC-SHA256 verification (`X-Hub-Signature-256`) + delivery deduplication (`webhook_events`).
   - Jira: explicit deployment auth mode (`bearer_secret` or Data Center `hmac_sha256`) + delivery deduplication (`webhook_events`).
   - Fail-closed (`503`) if webhook secrets are not configured.
10. **AI quotation integrity & integration safety**: Deterministic quotation validation module ensures LLMs are not treated as source of truth for citations. External Jira/GitHub syncs refuse unapproved projects and unconfirmed AI suggestions (`409`).
11. **Privacy**: `GET /api/users` and `GET /api/managers` blank out other users' emails for non-Admin callers. Credentials and tokens are never returned to the frontend UI.
12. **Audit logging**: `activity_logs`, `project_reviews`, `status_history`, `integration_events`, and `webhook_events` record actor, timestamp, and action metadata.

## 2. Known Remaining Risks / Production Actions Required
- **Replace demo accounts** (`python -m app.setup_db --no-demo`) before public exposure.
- **Persistent secret management**: Load `JWT_SECRET`, `SUPABASE_JWT_SECRET`, `LLM_API_KEY`, `JIRA_*`, and `GITHUB_*` from a secret manager (not `.env` files in git).
- **Distributed rate limiting**: Replace in-memory limiter with Redis before horizontal scaling.
- **Token revocation / refresh**: Add short-lived access tokens + server-side refresh/revocation store.
- **Dev dependency advisories**: `npm audit` flags dev-only advisories in `vite`, `vitest`, `tinypool`, `jsdom`, `parse5`, and `esbuild`; schedule safe upgrades during CI/maintenance windows.
- **Live external validation**: Run `cargo test`, PostgreSQL `pytest tests/test_api.py`, Playwright E2E, and sandboxed Jira/GitHub webhook tests in CI or staging with real credentials before go-live.
