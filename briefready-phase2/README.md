# BriefReady, Phase 2
## Setup (Python 3.11+, Docker)
    python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
    pip install -r requirements.txt
    docker compose up -d
    export DATABASE_URL=postgresql+psycopg://postgres:localdev@127.0.0.1:5432/briefready
    export JWT_SECRET=$(python -c "import secrets;print(secrets.token_hex(32))")
    python -m app.setup_db
    uvicorn app.main:app --reload
PowerShell: use $env:DATABASE_URL="..." instead of export. Open http://127.0.0.1:8000.
Add other users at /docs: log in, press Authorize with the token, call POST /api/users.
Use HTTPS and a different database password outside local development.

## API (all but login need `Authorization: Bearer <token>`; full schemas at /docs)
| Method | Path | Who |
|---|---|---|
| POST | /api/auth/login | anyone |
| GET, POST | /api/users | signed in (filtered), Admin |
| GET, POST | /api/projects | own/linked/assigned, create: Client, Partner, Admin |
| GET | /api/projects/{id} | authorised viewers |
| PATCH | /api/projects/{id}/requirements/{rid} | owner while editable |
| PUT | /api/projects/{id}/assignment | Admin; body kind (pm, partner), user_id or null |
| GET | /api/projects/{id}/assignments | Admin |
| POST | /api/projects/{id}/submit | owner |
| POST | /api/projects/{id}/accept, decline, revise, start, done | assigned manager |
| GET | /api/notifications | own |
`{id}` is the number only (BR-7 is 7). decline needs reason; revise needs reason and deadline.

## Tests
    python -m unittest tests.test_core
    docker compose exec db createdb -U postgres briefready_test
    TEST_DATABASE_URL=postgresql+psycopg://postgres:localdev@127.0.0.1:5432/briefready_test pytest tests/test_api.py

## Pending
File upload and parsing (documents table only), comments, user editing and permission editing in the UI,
activity log, project detail editing, login rate limiting, token revocation and refresh (1 hour expiry,
page reload signs out), database migrations, pagination, AI analysis (still keyword rules in the browser).
