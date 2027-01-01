# BriefReady

Role-based AI project requirement analysis and project management platform. It transforms unstructured client requests into structured, human-verified project briefs with review, allocation, and delivery tracking across four roles: **Admin**, **Client**, **Project Manager**, and **Partner**.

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

## Tests
```powershell
cd briefready-phase2
.\.venv\Scripts\python.exe -m unittest tests.test_core
.\.venv\Scripts\python.exe tests\test_qa_suite.py
```

For PostgreSQL integration tests:
```powershell
$env:TEST_DATABASE_URL = "postgresql+psycopg://postgres:localdev@127.0.0.1:5432/briefready_test"
.\.venv\Scripts\python.exe -m pytest tests/test_api.py
```

## Optional LLM Configuration
Set `LLM_API_KEY` (and optionally `LLM_BASE_URL` and `LLM_MODEL`) to enable live LLM analysis. Without it, BriefReady runs in clearly labelled rule-based **Demonstration Mode**.
