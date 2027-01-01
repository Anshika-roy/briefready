"""BriefReady FastAPI backend with dynamic RBAC, AI engine, document parsing, and SPA serving."""
import json
import os
import pathlib
import re
import time
from typing import Literal

import jwt
from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.security import HTTPBearer
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import delete, or_, select, text

from . import ai_engine, ai_graph, core, doc_parser, integrations, logging_config, quote_validator, security
from .db import (
    ActivityLog,
    Assignment,
    ClarificationAnswer,
    ClarificationQuestion,
    Comment,
    Deliverable,
    Document,
    ExternalIssueLink,
    IntegrationEvent,
    Notification,
    Permission,
    Project,
    ProjectPartner,
    ProjectVersion,
    Requirement,
    Review,
    RevisionRequest,
    Role,
    RolePermission,
    Session,
    StatusHistory,
    User,
    WebhookEvent,
    now,
)
from .seed import ensure_roles_and_permissions, init_db

SECRET = os.environ["JWT_SECRET"]
if len(SECRET) < 32:
    raise RuntimeError("JWT_SECRET needs 32+ characters")

logger = logging_config.configure_logging()
auth_limiter = security.build_auth_limiter()

app = FastAPI(title="BriefReady API", version="2.1.0")
_origins = security.cors_origins()
if _origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type"],
    )
bearer = HTTPBearer()
HERE = pathlib.Path(__file__).resolve().parent
FRONTEND_DIST = HERE.parent / "frontend" / "dist"
DUMMY = core.hash_password("unused-dummy-password")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
REQ_CATS = Literal[
    "Objective",
    "Functional",
    "Non-functional",
    "Constraint",
    "Deliverable",
    "Missing",
    "Ambiguous",
    "Conflict",
]
DOC_STATUSES = Literal["Pending Review", "Relevant", "Needs More Info", "Not Relevant", "Requested", "Required"]


@app.middleware("http")
async def security_headers(request: Request, call_next):
    req_id = request.headers.get("X-Request-ID") or logging_config.new_request_id()
    start = time.perf_counter()
    resp = await call_next(request)
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    resp.headers.setdefault("X-Frame-Options", "DENY")
    resp.headers.setdefault("Referrer-Policy", "same-origin")
    resp.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    resp.headers["X-Request-ID"] = req_id
    if request.url.path.startswith("/api/"):
        logger.info(
            "api_request",
            extra={
                "request_id": req_id,
                "method": request.method,
                "path": request.url.path,
                "status": resp.status_code,
                "duration_ms": logging_config.elapsed_ms(start),
            },
        )
    return resp


@app.on_event("startup")
def _startup():
    # Always ensure tables/roles/permissions exist so fresh production DBs never fail on FK checks.
    # Demo users/projects are ONLY created when SKIP_AUTO_SEED != "1".
    if os.getenv("SKIP_AUTO_SEED") == "1":
        ensure_roles_and_permissions()
    else:
        init_db(seed_demo=True)


def db():
    with Session() as s:
        yield s


def role_perms(s, role: str) -> set[str]:
    if role == "Admin":
        return set(core.ALL_PERMS)
    rows = s.scalars(select(RolePermission.permission_name).where(RolePermission.role_name == role)).all()
    if rows:
        return set(rows)
    return set(core.PERMS.get(role, set()))


def current(c=Depends(bearer), s=Depends(db)):
    payload = security.verify_bearer_token(c.credentials, SECRET)
    if payload.get("_provider") == "supabase":
        email = (payload.get("email") or "").lower().strip()
        u = s.scalar(select(User).where(User.email == email)) if email else None
    else:
        try:
            uid = int(payload["sub"])
        except (ValueError, KeyError):
            raise HTTPException(401, "Session expired. Please sign in again.")
        u = s.get(User, uid)
    if not u or not u.active:
        raise HTTPException(401, "Account inactive or not found.")
    return u


def need(s, u, perm: str):
    if perm not in role_perms(s, u.role):
        raise HTTPException(403, f"Permission '{perm}' required.")


def extra_partners(s, pid: int) -> set[int]:
    return set(s.scalars(select(ProjectPartner.partner_id).where(ProjectPartner.project_id == pid)).all())


def project(s, u, pid: int, lock: bool = False) -> Project:
    p = s.get(Project, pid, with_for_update=lock)
    if not p or not core.can_view(u.role, u.id, p, extra_partners(s, pid)):
        raise HTTPException(404, "Project not found.")
    return p


def log_activity(s, actor_id: int | None, action: str, project_id: int | None = None, details: str = ""):
    s.add(ActivityLog(actor_id=actor_id, action=action, project_id=project_id, details=details))


def notify(s, user_ids: set[int | None], title: str, text: str, project_id: int | None = None, exclude: int | None = None):
    for uid in user_ids:
        if uid and uid != exclude:
            s.add(Notification(user_id=uid, project_id=project_id, title=title, text=text))


def move(s, u, p: Project, status: str, note: str = "", text: str | None = None):
    p.status = status
    s.add(StatusHistory(project_id=p.id, status=status, note=note, actor_id=u.id))
    recipients = {p.owner_id, p.pm_id, p.partner_id} | extra_partners(s, p.id)
    notify(s, recipients, status, text or f"{p.name} moved to {status}.", project_id=p.id, exclude=u.id)
    log_activity(s, u.id, f"Status changed to {status}", p.id, note or f"{p.name} -> {status}")


def user_name(s, uid: int | None) -> str:
    if not uid:
        return ""
    u = s.get(User, uid)
    return u.name if u else ""


def day_iso(dt) -> str:
    return dt.isoformat() if dt else ""


def public_user(s, u: User, include_load: bool = False) -> dict:
    data = {
        "id": str(u.id),
        "numeric_id": u.id,
        "email": u.email,
        "name": u.name,
        "role": u.role,
        "on": u.active,
        "active": u.active,
        "expertise": u.expertise or "",
        "skill": u.expertise or "",
        "organization": u.organization or "",
        "availability": u.availability or "Available",
        "max_workload": u.max_workload or 4,
        "created": day_iso(u.created),
    }
    if include_load or u.role == "Project Manager":
        active_cnt = len(
            [
                p
                for p in s.scalars(select(Project).where(Project.pm_id == u.id))
                if p.status not in core.ACTIVE_WORKLOAD_EXCLUDED
            ]
        )
        data["active_projects"] = active_cnt
    return data


def shape_project(s, p: Project, full: bool = True) -> dict:
    if full:
        s.expire(p)
    partners = list(extra_partners(s, p.id))
    if p.partner_id and p.partner_id not in partners:
        partners.append(p.partner_id)

    items = [
        {
            "id": i.id,
            "cat": i.cat,
            "text": i.text,
            "why": i.why,
            "q": i.q,
            "src": i.src,
            "conf": i.conf,
            "ans": i.ans,
            "state": i.state,
            "updated": day_iso(i.updated),
        }
        for i in p.items
    ]
    confirmed_cnt = sum(1 for i in items if i["state"] == "confirmed")
    pending_cnt = sum(1 for i in items if i["state"] == "pending")
    rejected_cnt = sum(1 for i in items if i["state"] == "rejected")
    missing_cnt = sum(1 for i in items if i["cat"] == "Missing" and i["state"] != "confirmed")
    ambiguous_cnt = sum(1 for i in items if i["cat"] == "Ambiguous" and i["state"] != "confirmed")
    conflict_cnt = sum(1 for i in items if i["cat"] == "Conflict" and i["state"] != "confirmed")

    d = {
        "id": f"BR-{p.id}",
        "numeric_id": p.id,
        "name": p.name,
        "desc": p.desc,
        "cat": p.cat,
        "obj": p.obj,
        "aud": p.aud,
        "deliv": p.deliv,
        "date": p.date,
        "budget": p.budget,
        "links": p.links,
        "notes": p.notes,
        "status": p.status,
        "feedback": p.feedback,
        "revision_deadline": p.revision_deadline,
        "owner": str(p.owner_id),
        "owner_name": user_name(s, p.owner_id),
        "partner": str(p.partner_id or ""),
        "partner_name": user_name(s, p.partner_id),
        "partner_ids": [str(pid) for pid in partners],
        "linked_partners": [
            {"id": str(pid), "numeric_id": pid, "name": user_name(s, pid)}
            for pid in partners
        ],
        "pm": str(p.pm_id or ""),
        "pm_name": user_name(s, p.pm_id),
        "pref": str(p.pref_id or ""),
        "pref_name": user_name(s, p.pref_id),
        "ai_mode": p.ai_mode or "demo-rule-engine",
        "ai_summary": p.ai_summary or "",
        "ai_last_run": day_iso(p.ai_last_run),
        "github_repo": p.github_repo or "",
        "jira_project_key": p.jira_project_key or "",
        "created": day_iso(p.created),
        "updated": day_iso(p.updated),
        "submitted": day_iso(p.submitted),
        "metrics": {
            "total_items": len(items),
            "confirmed": confirmed_cnt,
            "pending": pending_cnt,
            "rejected": rejected_cnt,
            "missing": missing_cnt,
            "ambiguous": ambiguous_cnt,
            "conflicts": conflict_cnt,
            "docs_count": len(p.docs),
            "completion_pct": round((confirmed_cnt / len(items)) * 100) if items else 0,
        },
        "items": items,
        "history": [
            f"{h.status}, {h.created.date().isoformat()}, {user_name(s, h.actor_id)}"
            for h in p.history
        ],
        "timeline": [
            {
                "id": h.id,
                "status": h.status,
                "note": h.note,
                "actor": user_name(s, h.actor_id),
                "created": day_iso(h.created),
            }
            for h in p.history
        ],
        "docs": [
            {
                "id": x.id,
                "n": x.filename,
                "filename": x.filename,
                "type": pathlib.Path(x.filename).suffix.lstrip(".").upper() or "FILE",
                "size_bytes": x.size_bytes,
                "date": day_iso(x.created),
                "why": x.purpose,
                "purpose": x.purpose,
                "summary": x.summary,
                "relevance": x.relevance,
                "st": x.review_status,
                "review_status": x.review_status,
                "review_note": x.review_note,
                "is_request": x.is_request,
                "uploader": user_name(s, x.uploader_id),
                "has_file": bool(x.storage_key),
            }
            for x in p.docs
        ],
    }
    if full:
        try:
            d["ai_keywords"] = json.loads(p.ai_keywords_json or "[]")
        except json.JSONDecodeError:
            d["ai_keywords"] = []
        try:
            d["ai_pipeline"] = json.loads(p.ai_pipeline_json or "[]")
        except json.JSONDecodeError:
            d["ai_pipeline"] = []
        d["comments"] = [
            {
                "id": c.id,
                "author_id": str(c.author_id),
                "who": user_name(s, c.author_id),
                "role": s.get(User, c.author_id).role if s.get(User, c.author_id) else "",
                "body": c.body,
                "created": day_iso(c.created),
            }
            for c in p.comments
        ]
        d["questions"] = [
            {
                "id": q.id,
                "requirement_id": q.requirement_id,
                "question": q.question,
                "category": q.category,
                "status": q.status,
                "created": day_iso(q.created),
                "answers": [
                    {
                        "id": a.id,
                        "user": user_name(s, a.user_id),
                        "answer": a.answer,
                        "created": day_iso(a.created),
                    }
                    for a in q.answers
                ],
            }
            for q in p.questions
        ]
        d["revisions"] = [
            {
                "id": rv.id,
                "reviewer": user_name(s, rv.reviewer_id),
                "reason": rv.reason,
                "missing_items": rv.missing_items,
                "deadline": rv.deadline,
                "resolved": rv.resolved,
                "created": day_iso(rv.created),
            }
            for rv in p.revisions
        ]
        d["versions"] = [
            {
                "id": v.id,
                "version_num": v.version_num,
                "note": v.note,
                "actor": user_name(s, v.actor_id),
                "created": day_iso(v.created),
            }
            for v in p.versions
        ]
        d["deliverables"] = [
            {
                "id": dl.id,
                "title": dl.title,
                "description": dl.description,
                "due_date": dl.due_date,
                "status": dl.status,
                "updated_by": user_name(s, dl.updated_by_id),
                "updated": day_iso(dl.updated),
            }
            for dl in p.deliverables
        ]
    return d


def snapshot_project(s, p: Project, actor_id: int, note: str, is_approved: bool = False):
    ver = len(p.versions) + 1
    payload = {
        "name": p.name,
        "desc": p.desc,
        "cat": p.cat,
        "obj": p.obj,
        "aud": p.aud,
        "deliv": p.deliv,
        "date": p.date,
        "budget": p.budget,
        "links": p.links,
        "notes": p.notes,
        "status": p.status,
        "items": [{"cat": i.cat, "text": i.text, "state": i.state, "ans": i.ans} for i in p.items],
    }
    s.add(
        ProjectVersion(
            project_id=p.id,
            version_num=ver,
            snapshot_json=json.dumps(payload),
            note=note,
            is_approved=is_approved,
            actor_id=actor_id,
        )
    )


def run_ai_and_store(s, p: Project, actor_id: int, replace_pending: bool = True) -> dict:
    doc_texts = [(d.filename, d.extracted_text) for d in p.docs if d.extracted_text]
    res = ai_graph.run_orchestrated_analysis(
        name=p.name,
        desc=p.desc,
        obj=p.obj,
        aud=p.aud,
        deliv=p.deliv,
        date=p.date,
        budget=p.budget,
        links=p.links,
        notes=p.notes,
        doc_texts=doc_texts,
    )
    p.ai_mode = res["mode"]
    p.ai_summary = res["summary"]
    p.ai_keywords_json = json.dumps(res["keywords"])
    p.ai_pipeline_json = json.dumps(res["pipeline"])
    p.ai_last_run = now()

    if replace_pending:
        # Delete open unanswered clarification questions BEFORE deleting requirements (FK safety).
        deleted_req_ids = set()
        existing_texts = set()
        to_delete_reqs = []
        for item in list(p.items):
            if item.state == "pending" and not item.ans.strip():
                deleted_req_ids.add(item.id)
                to_delete_reqs.append(item)
            else:
                existing_texts.add(item.text.lower().strip())
        for q in list(p.questions):
            if (q.status == "open" and not q.answers) or q.requirement_id in deleted_req_ids:
                s.delete(q)
        s.flush()
        for item in to_delete_reqs:
            s.delete(item)
        s.flush()
        for r in res["requirements"]:
            if r["text"].lower().strip() in existing_texts:
                continue
            req = Requirement(
                project_id=p.id,
                cat=r["cat"],
                text=r["text"],
                why=r.get("why", ""),
                q=r.get("q", ""),
                src=r.get("src", ""),
                conf=r.get("conf", "Medium"),
            )
            s.add(req)
            s.flush()
            if r.get("q"):
                s.add(
                    ClarificationQuestion(
                        project_id=p.id,
                        requirement_id=req.id,
                        question=r["q"],
                        category=r["cat"],
                    )
                )
    log_activity(s, actor_id, "AI analysis run", p.id, f"{res['mode_label']} | orchestrator={res['orchestrator']}")
    return res


# ---------- Request Schemas ----------


def _non_blank(v: str) -> str:
    if not v or not v.strip():
        raise ValueError("Field cannot be blank.")
    return v.strip()


def _valid_email(v: str) -> str:
    cleaned = v.strip().lower()
    if not EMAIL_RE.match(cleaned):
        raise ValueError("Enter a valid email address.")
    return cleaned


class Login(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(max_length=200)


class RegisterBody(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    email: str = Field(max_length=254)
    password: str = Field(min_length=8, max_length=200)
    organization: str = Field("", max_length=120)

    _check_name = field_validator("name")(_non_blank)
    _check_email = field_validator("email")(_valid_email)


class ProfilePatch(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=120)
    expertise: str | None = Field(None, max_length=300)
    organization: str | None = Field(None, max_length=120)
    availability: Literal["Available", "Busy", "Away"] | None = None


class NewUser(BaseModel):
    email: str = Field(max_length=254)
    name: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=10, max_length=200)
    role: Literal["Admin", "Partner", "Client", "Project Manager"]
    expertise: str = Field("", max_length=300)
    organization: str = Field("", max_length=120)
    availability: str = Field("Available", max_length=40)
    max_workload: int = Field(4, ge=1, le=50)

    _check_name = field_validator("name")(_non_blank)
    _check_email = field_validator("email")(_valid_email)


class UpdateUser(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=120)
    role: Literal["Admin", "Partner", "Client", "Project Manager"] | None = None
    active: bool | None = None
    expertise: str | None = Field(None, max_length=300)
    organization: str | None = Field(None, max_length=120)
    availability: Literal["Available", "Busy", "Away"] | None = None
    max_workload: int | None = Field(None, ge=1, le=50)


class PermissionUpdate(BaseModel):
    permissions: list[str]


class ItemIn(BaseModel):
    cat: REQ_CATS
    text: str = Field(min_length=1, max_length=2000)
    why: str = Field("", max_length=2000)
    q: str = Field("", max_length=1000)
    src: str = Field("", max_length=20000)
    conf: Literal["High", "Medium", "Low"] = "Medium"

    _check_text = field_validator("text")(_non_blank)


class NewProject(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    desc: str = Field(min_length=1, max_length=15000)
    cat: str = Field("", max_length=100)
    obj: str = Field("", max_length=4000)
    aud: str = Field("", max_length=2000)
    deliv: str = Field("", max_length=4000)
    date: str = Field("", max_length=40)
    budget: str = Field("", max_length=80)
    links: str = Field("", max_length=4000)
    notes: str = Field("", max_length=4000)
    pref: int | None = None
    run_analysis: bool = True
    items: list[ItemIn] = Field([], max_length=100)

    _check_fields = field_validator("name", "desc")(_non_blank)


class UpdateProject(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=200)
    desc: str | None = Field(None, min_length=1, max_length=15000)
    cat: str | None = Field(None, max_length=100)
    obj: str | None = Field(None, max_length=4000)
    aud: str | None = Field(None, max_length=2000)
    deliv: str | None = Field(None, max_length=4000)
    date: str | None = Field(None, max_length=40)
    budget: str | None = Field(None, max_length=80)
    links: str | None = Field(None, max_length=4000)
    notes: str | None = Field(None, max_length=4000)
    pref: int | None = None


class PatchReq(BaseModel):
    text: str | None = Field(None, min_length=1, max_length=2000)
    cat: REQ_CATS | None = None
    ans: str | None = Field(None, max_length=2000)
    state: Literal["pending", "confirmed", "rejected"] | None = None


class AnswerIn(BaseModel):
    answer: str = Field(min_length=1, max_length=4000)
    _check_ans = field_validator("answer")(_non_blank)


class AssignIn(BaseModel):
    kind: Literal["pm", "partner"]
    user_id: int | None = None


class ActIn(BaseModel):
    reason: str = Field("", max_length=4000)
    missing_items: str = Field("", max_length=2000)
    deadline: str = Field("", max_length=40)


class CommentIn(BaseModel):
    body: str = Field(min_length=1, max_length=4000)
    _check_body = field_validator("body")(_non_blank)


class DocReviewIn(BaseModel):
    relevance: DOC_STATUSES | None = None
    review_status: DOC_STATUSES | None = None
    review_note: str | None = Field(None, max_length=2000)


class DocRequestIn(BaseModel):
    filename: str = Field(min_length=1, max_length=200)
    purpose: str = Field(min_length=1, max_length=2000)
    _check_req_doc = field_validator("filename", "purpose")(_non_blank)


class DeliverableIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str = Field("", max_length=2000)
    due_date: str = Field("", max_length=40)
    status: Literal["Pending", "In Progress", "In Review", "Completed"] = "Pending"
    _check_title = field_validator("title")(_non_blank)


class DeliverablePatch(BaseModel):
    title: str | None = Field(None, min_length=1, max_length=200)
    description: str | None = Field(None, max_length=2000)
    due_date: str | None = Field(None, max_length=40)
    status: Literal["Pending", "In Progress", "In Review", "Completed"] | None = None


# ---------- Health & Auth ----------


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "ai_mode": "llm" if (os.getenv("LLM_API_KEY") or os.getenv("OPENAI_API_KEY")) else "demo-rule-engine",
        "auth_provider": security.auth_provider(),
        "quote_validator": quote_validator.active_engine(),
        "ai_orchestrator": "langgraph" if ai_graph.StateGraph is not None else "python-state-graph",
    }


@app.get("/api/health/live")
def health_live():
    return {"status": "alive"}


@app.get("/api/health/ready")
def health_ready(s=Depends(db)):
    try:
        s.execute(text("SELECT 1"))
    except Exception:
        raise HTTPException(503, "Database unavailable.")
    return {"status": "ready", "database": "ok"}


@app.post("/api/auth/login")
def login(b: Login, request: Request, s=Depends(db)):
    auth_limiter.check(f"login:{security.client_ip(request)}")
    u = s.scalar(select(User).where(User.email == b.email.lower().strip()))
    ok = core.check_password(b.password, u.password if u else DUMMY)
    if not (u and ok and u.active):
        raise HTTPException(401, "Wrong email or password.")
    token = security.issue_local_token(u.id, SECRET)
    return {"token": token, "user": public_user(s, u, include_load=True), "permissions": sorted(role_perms(s, u.role))}


@app.post("/api/auth/register", status_code=201)
def register(b: RegisterBody, request: Request, s=Depends(db)):
    auth_limiter.check(f"register:{security.client_ip(request)}")
    email = b.email.lower().strip()
    if s.scalar(select(User).where(User.email == email)):
        raise HTTPException(409, "An account with this email already exists.")
    u = User(
        email=email,
        name=b.name.strip(),
        role="Client",
        organization=b.organization.strip(),
        password=core.hash_password(b.password),
    )
    s.add(u)
    s.flush()
    log_activity(s, u.id, "User registered", details=f"{u.name} (Client)")
    s.commit()
    token = security.issue_local_token(u.id, SECRET)
    return {"token": token, "user": public_user(s, u), "permissions": sorted(role_perms(s, u.role))}


@app.get("/api/auth/me")
def me(u=Depends(current), s=Depends(db)):
    return {"user": public_user(s, u, include_load=True), "permissions": sorted(role_perms(s, u.role))}


@app.patch("/api/auth/me")
def update_me(b: ProfilePatch, u=Depends(current), s=Depends(db)):
    for k, v in b.model_dump(exclude_none=True).items():
        setattr(u, k, v)
    s.commit()
    return public_user(s, u, include_load=True)


# ---------- Users, Managers & Permissions ----------


@app.get("/api/managers")
def list_managers(u=Depends(current), s=Depends(db)):
    mgrs = s.scalars(select(User).where(User.role == "Project Manager", User.active.is_(True)).order_by(User.name))
    out = []
    for m in mgrs:
        d = public_user(s, m, include_load=True)
        if u.role != "Admin" and m.id != u.id:
            d["email"] = ""
        out.append(d)
    return out


@app.get("/api/users")
def list_users(u=Depends(current), s=Depends(db)):
    q = select(User).order_by(User.id)
    if u.role != "Admin":
        ids = {u.id}
        for p in s.scalars(select(Project)):
            if core.can_view(u.role, u.id, p, extra_partners(s, p.id)):
                ids |= {p.owner_id, p.pm_id, p.partner_id, *extra_partners(s, p.id)}
        q = q.where(or_(User.id.in_(ids - {None}), User.role == "Project Manager"))
    out = []
    all_projects = list(s.scalars(select(Project))) if u.role == "Admin" else []
    for x in s.scalars(q):
        d = public_user(s, x, include_load=True)
        if u.role == "Admin":
            proj_ids = [
                f"BR-{p.id}"
                for p in all_projects
                if x.id in (p.owner_id, p.pm_id, p.partner_id) or x.id in extra_partners(s, p.id)
            ]
            d["project_ids"] = proj_ids
        elif x.id != u.id:
            d["email"] = ""
        out.append(d)
    return out


@app.post("/api/users", status_code=201)
def add_user(b: NewUser, u=Depends(current), s=Depends(db)):
    need(s, u, "users")
    email = b.email.lower().strip()
    if s.scalar(select(User).where(User.email == email)):
        raise HTTPException(409, "Email already in use.")
    x = User(
        email=email,
        name=b.name.strip(),
        role=b.role,
        expertise=b.expertise,
        organization=b.organization,
        availability=b.availability,
        max_workload=b.max_workload,
        password=core.hash_password(b.password),
    )
    s.add(x)
    s.flush()
    log_activity(s, u.id, "User created", details=f"{x.name} ({x.role})")
    s.commit()
    return public_user(s, x, include_load=True)


@app.patch("/api/users/{uid}")
def update_user(uid: int, b: UpdateUser, u=Depends(current), s=Depends(db)):
    need(s, u, "users")
    target = s.get(User, uid)
    if not target:
        raise HTTPException(404, "User not found.")
    if target.id == u.id and b.active is False:
        raise HTTPException(409, "You cannot deactivate your own admin account.")
    old_role = target.role
    for k, v in b.model_dump(exclude_none=True).items():
        setattr(target, k, v)
    if b.role and b.role != old_role:
        log_activity(s, u.id, "Role changed", details=f"{target.name}: {old_role} -> {b.role}")
    else:
        log_activity(s, u.id, "User updated", details=f"{target.name} (active={target.active})")
    s.commit()
    return public_user(s, target, include_load=True)


@app.get("/api/users/{uid}/history")
def user_history(uid: int, u=Depends(current), s=Depends(db)):
    need(s, u, "users")
    target = s.get(User, uid)
    if not target:
        raise HTTPException(404, "User not found.")
    projs = [
        {
            "id": f"BR-{p.id}",
            "name": p.name,
            "status": p.status,
            "relationship": (
                "Owner" if p.owner_id == uid else "Manager" if p.pm_id == uid else "Partner"
            ),
            "updated": day_iso(p.updated),
        }
        for p in s.scalars(select(Project).order_by(Project.id.desc()))
        if uid in (p.owner_id, p.pm_id, p.partner_id) or uid in extra_partners(s, p.id)
    ]
    return {"user": public_user(s, target, include_load=True), "projects": projs}


@app.get("/api/permissions")
def get_permissions(u=Depends(current), s=Depends(db)):
    need(s, u, "users")
    return {
        "roles": core.ROLES,
        "permissions": [
            {"name": k, "label": lbl, "description": desc}
            for k, (lbl, desc) in core.PERMISSION_META.items()
        ],
        "matrix": {r: sorted(role_perms(s, r)) for r in core.ROLES},
    }


@app.put("/api/permissions/{role_name}")
def update_permissions(role_name: str, b: PermissionUpdate, u=Depends(current), s=Depends(db)):
    need(s, u, "users")
    if role_name not in core.ROLES:
        raise HTTPException(404, "Unknown role.")
    if role_name == "Admin":
        raise HTTPException(409, "Admin permissions cannot be restricted.")
    valid = [p for p in b.permissions if p in core.ALL_PERMS]
    s.execute(delete(RolePermission).where(RolePermission.role_name == role_name))
    for p in set(valid):
        s.add(RolePermission(role_name=role_name, permission_name=p))
    log_activity(s, u.id, "Permissions updated", details=f"{role_name}: {', '.join(sorted(set(valid)))}")
    s.commit()
    return {"role": role_name, "permissions": sorted(set(valid))}


# ---------- Projects & AI Analysis ----------


@app.get("/api/projects")
def list_projects(
    status: str | None = Query(None),
    q: str | None = Query(None),
    limit: int = Query(100, ge=1, le=200),
    offset: int = Query(0, ge=0),
    u=Depends(current),
    s=Depends(db),
):
    need(s, u, "view")
    out = []
    search = (q or "").lower().strip()
    for p in s.scalars(select(Project).order_by(Project.id.desc())):
        if not core.can_view(u.role, u.id, p, extra_partners(s, p.id)):
            continue
        if status and p.status != status:
            continue
        if search and search not in f"{p.name} br-{p.id} {p.cat} {p.desc} {p.status}".lower():
            continue
        out.append(shape_project(s, p, full=False))
    return out[offset : offset + limit]


@app.get("/api/projects/{pid}")
def get_project(pid: int, u=Depends(current), s=Depends(db)):
    need(s, u, "view")
    return shape_project(s, project(s, u, pid), full=True)


@app.post("/api/projects", status_code=201)
def create_project(b: NewProject, u=Depends(current), s=Depends(db)):
    need(s, u, "create")
    if b.pref:
        pm = s.get(User, b.pref)
        if not pm or pm.role != "Project Manager":
            raise HTTPException(422, "Unknown project manager.")
    p = Project(
        name=b.name.strip(),
        desc=b.desc.strip(),
        cat=b.cat.strip(),
        obj=b.obj.strip(),
        aud=b.aud.strip(),
        deliv=b.deliv.strip(),
        date=b.date.strip(),
        budget=b.budget.strip(),
        links=b.links.strip(),
        notes=b.notes.strip(),
        pref_id=b.pref,
        owner_id=u.id,
        partner_id=u.id if u.role == "Partner" else None,
        status="Draft",
    )
    s.add(p)
    s.flush()
    if b.items:
        for i in b.items:
            req = Requirement(project_id=p.id, **i.model_dump())
            s.add(req)
            s.flush()
            if i.q:
                s.add(ClarificationQuestion(project_id=p.id, requirement_id=req.id, question=i.q, category=i.cat))
    elif b.run_analysis:
        run_ai_and_store(s, p, u.id, replace_pending=True)
        s.expire(p, ["items", "questions"])
    move(s, u, p, "Draft", note="Project created")
    snapshot_project(s, p, u.id, "Initial draft")
    s.commit()
    return shape_project(s, p, full=True)


@app.patch("/api/projects/{pid}")
def update_project(pid: int, b: UpdateProject, u=Depends(current), s=Depends(db)):
    need(s, u, "edit")
    p = project(s, u, pid, True)
    if p.owner_id != u.id and u.role != "Admin":
        raise HTTPException(403, "Only the project owner or an admin can edit details.")
    if p.status not in core.EDITABLE and u.role != "Admin":
        raise HTTPException(409, "Project details can only be edited while in draft or revision.")
    if b.pref is not None:
        if b.pref:
            pm = s.get(User, b.pref)
            if not pm or pm.role != "Project Manager":
                raise HTTPException(422, "Unknown project manager.")
        p.pref_id = b.pref or None
    for k, v in b.model_dump(exclude_none=True, exclude={"pref"}).items():
        setattr(p, k, v.strip() if isinstance(v, str) else v)
    snapshot_project(s, p, u.id, "Brief details updated")
    log_activity(s, u.id, "Project details updated", p.id, p.name)
    s.commit()
    return shape_project(s, p, full=True)


@app.post("/api/projects/{pid}/analyse")
def analyse_route(pid: int, u=Depends(current), s=Depends(db)):
    need(s, u, "edit")
    p = project(s, u, pid, True)
    if p.owner_id != u.id and u.role != "Admin":
        raise HTTPException(403, "Only the owner or admin can run analysis.")
    run_ai_and_store(s, p, u.id, replace_pending=True)
    if p.status == "Draft":
        has_gaps = any(i.cat in ("Missing", "Ambiguous", "Conflict") and i.state == "pending" for i in p.items)
        if has_gaps:
            move(s, u, p, "Clarification Required", note="AI flagged items needing clarification")
    s.commit()
    return shape_project(s, p, full=True)


@app.post("/api/projects/{pid}/analyse-preview")
def analyse_preview(pid: int, u=Depends(current), s=Depends(db)):
    need(s, u, "edit")
    p = project(s, u, pid)
    if p.owner_id != u.id and u.role != "Admin":
        raise HTTPException(403, "Only the owner or admin can run analysis.")
    doc_texts = [(d.filename, d.extracted_text) for d in p.docs if d.extracted_text]
    return ai_graph.run_orchestrated_analysis(
        name=p.name,
        desc=p.desc,
        obj=p.obj,
        aud=p.aud,
        deliv=p.deliv,
        date=p.date,
        budget=p.budget,
        links=p.links,
        notes=p.notes,
        doc_texts=doc_texts,
    )


class PreviewBody(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    desc: str = Field(min_length=1, max_length=15000)
    obj: str = Field("", max_length=4000)
    aud: str = Field("", max_length=2000)
    deliv: str = Field("", max_length=4000)
    date: str = Field("", max_length=40)
    budget: str = Field("", max_length=80)
    links: str = Field("", max_length=4000)
    notes: str = Field("", max_length=4000)


@app.post("/api/ai/preview")
def ai_preview(b: PreviewBody, u=Depends(current)):
    """Stateless preview for Step 4 of the Create New Project wizard."""
    return ai_graph.run_orchestrated_analysis(**b.model_dump())


# ---------- Requirements & Clarifications ----------


@app.post("/api/projects/{pid}/requirements", status_code=201)
def add_requirement(pid: int, b: ItemIn, u=Depends(current), s=Depends(db)):
    need(s, u, "edit")
    p = project(s, u, pid, True)
    if p.owner_id != u.id and u.role != "Admin":
        raise HTTPException(403, "Not allowed to add requirements.")
    if p.status not in core.EDITABLE and u.role != "Admin":
        raise HTTPException(403, "Requirements cannot be added in the current status.")
    req = Requirement(project_id=p.id, **b.model_dump(), edited_by_id=u.id)
    s.add(req)
    s.flush()
    if b.q:
        s.add(ClarificationQuestion(project_id=p.id, requirement_id=req.id, question=b.q, category=b.cat))
    log_activity(s, u.id, "Requirement added", p.id, b.text[:120])
    s.commit()
    return shape_project(s, p, full=True)


@app.patch("/api/projects/{pid}/requirements/{rid}")
def edit_item(pid: int, rid: int, b: PatchReq, u=Depends(current), s=Depends(db)):
    need(s, u, "edit")
    p = project(s, u, pid, True)
    if p.owner_id != u.id and u.role != "Admin":
        raise HTTPException(403, "Not editable.")
    if p.status not in core.EDITABLE and u.role != "Admin":
        raise HTTPException(403, "Not editable in current status.")
    r = s.get(Requirement, rid)
    if not r or r.project_id != p.id:
        raise HTTPException(404, "Requirement not found.")
    for k, v in b.model_dump(exclude_none=True).items():
        setattr(r, k, v)
    r.edited_by_id = u.id
    if b.text is not None or b.ans is not None:
        if b.state is None:
            r.state = "pending"
    if r.state == "confirmed" and r.cat in ("Missing", "Ambiguous", "Conflict") and not r.ans.strip():
        raise HTTPException(409, "Answer the clarification question before confirming this item.")
    # Sync clarification question answer if provided
    if b.ans is not None and b.ans.strip():
        q = s.scalar(select(ClarificationQuestion).where(ClarificationQuestion.requirement_id == r.id))
        if q:
            q.status = "answered"
            s.add(ClarificationAnswer(question_id=q.id, user_id=u.id, answer=b.ans.strip()))
    log_activity(s, u.id, "Requirement updated", p.id, f"{r.text[:80]} -> {r.state}")
    s.commit()
    return {"ok": True}


@app.delete("/api/projects/{pid}/requirements/{rid}")
def delete_item(pid: int, rid: int, u=Depends(current), s=Depends(db)):
    need(s, u, "edit")
    p = project(s, u, pid, True)
    if p.owner_id != u.id and u.role != "Admin":
        raise HTTPException(403, "Not allowed.")
    if p.status not in core.EDITABLE and u.role != "Admin":
        raise HTTPException(403, "Requirements cannot be deleted in the current status.")
    r = s.get(Requirement, rid)
    if not r or r.project_id != p.id:
        raise HTTPException(404, "Requirement not found.")
    for q in list(s.scalars(select(ClarificationQuestion).where(ClarificationQuestion.requirement_id == r.id))):
        s.delete(q)
    s.flush()
    s.delete(r)
    log_activity(s, u.id, "Requirement removed", p.id, r.text[:80])
    s.commit()
    return {"ok": True}


@app.post("/api/projects/{pid}/clarifications/{qid}/answer")
def answer_question(pid: int, qid: int, b: AnswerIn, u=Depends(current), s=Depends(db)):
    need(s, u, "edit")
    p = project(s, u, pid, True)
    if p.owner_id != u.id and u.role != "Admin":
        raise HTTPException(403, "Only the project owner or an admin can answer clarifications.")
    if p.status not in core.EDITABLE and u.role != "Admin":
        raise HTTPException(403, "Clarifications cannot be edited in the current status.")
    q = s.get(ClarificationQuestion, qid)
    if not q or q.project_id != p.id:
        raise HTTPException(404, "Question not found.")
    s.add(ClarificationAnswer(question_id=q.id, user_id=u.id, answer=b.answer.strip()))
    q.status = "answered"
    if q.requirement_id:
        req = s.get(Requirement, q.requirement_id)
        if req:
            req.ans = b.answer.strip()
            req.edited_by_id = u.id
    notify(s, {p.pm_id, p.owner_id}, "Clarification answered", f"{u.name} answered a question on {p.name}.", p.id, exclude=u.id)
    log_activity(s, u.id, "Clarification answered", p.id, q.question[:120])
    s.commit()
    return shape_project(s, p, full=True)


# ---------- Documents (Upload, Parse, Download, Review, Request) ----------


@app.post("/api/projects/{pid}/documents", status_code=201)
async def upload_document(
    pid: int,
    file: UploadFile = File(...),
    purpose: str = Form(""),
    u=Depends(current),
    s=Depends(db),
):
    need(s, u, "upload")
    p = project(s, u, pid)
    chunks = []
    total = 0
    while True:
        chunk = await file.read(1024 * 1024)
        if not chunk:
            break
        total += len(chunk)
        if total > doc_parser.MAX_FILE_BYTES:
            raise HTTPException(422, "File exceeds the 15 MB upload limit.")
        chunks.append(chunk)
    data = b"".join(chunks)
    try:
        safe_name, key, extracted, summary = doc_parser.save_upload(file.filename or "document", data)
    except ValueError as e:
        raise HTTPException(422, str(e))
    safe_mime = doc_parser.safe_media_type(safe_name)
    doc = Document(
        project_id=p.id,
        uploader_id=u.id,
        filename=safe_name,
        storage_key=key,
        content_type=safe_mime,
        size_bytes=len(data),
        purpose=purpose.strip() or "Supporting reference",
        summary=summary,
        extracted_text=extracted,
        relevance="Pending Review",
        review_status="Pending Review",
        is_request=False,
    )
    s.add(doc)
    s.flush()
    notify(s, {p.owner_id, p.pm_id, p.partner_id}, "Document uploaded", f"{u.name} uploaded {safe_name} to {p.name}.", p.id, exclude=u.id)
    log_activity(s, u.id, "Document uploaded", p.id, f"{safe_name} ({len(data)} bytes)")
    s.commit()
    return shape_project(s, p, full=True)


@app.get("/api/projects/{pid}/documents/{did}/download")
def download_document(pid: int, did: int, u=Depends(current), s=Depends(db)):
    p = project(s, u, pid)
    doc = s.get(Document, did)
    if not doc or doc.project_id != p.id:
        raise HTTPException(404, "Document not found.")
    path = doc_parser.resolve_upload_path(doc.storage_key)
    if not path:
        raise HTTPException(404, "File not available on disk.")
    return FileResponse(
        path,
        filename=doc.filename,
        media_type=doc_parser.safe_media_type(doc.filename),
        content_disposition_type="attachment",
    )


@app.patch("/api/projects/{pid}/documents/{did}")
def review_document(pid: int, did: int, b: DocReviewIn, u=Depends(current), s=Depends(db)):
    need(s, u, "review")
    p = project(s, u, pid)
    doc = s.get(Document, did)
    if not doc or doc.project_id != p.id:
        raise HTTPException(404, "Document not found.")
    for k, v in b.model_dump(exclude_none=True).items():
        setattr(doc, k, v)
    log_activity(s, u.id, "Document reviewed", p.id, f"{doc.filename}: {doc.review_status}")
    s.commit()
    return shape_project(s, p, full=True)


@app.post("/api/projects/{pid}/documents/request", status_code=201)
def request_document(pid: int, b: DocRequestIn, u=Depends(current), s=Depends(db)):
    need(s, u, "review")
    p = project(s, u, pid)
    if p.status in ("Completed", "Declined"):
        raise HTTPException(409, "Cannot request documents for a closed project.")
    doc = Document(
        project_id=p.id,
        uploader_id=u.id,
        filename=b.filename.strip(),
        storage_key="",
        purpose=b.purpose.strip(),
        summary="Requested by reviewer — awaiting upload.",
        relevance="Required",
        review_status="Requested",
        is_request=True,
    )
    s.add(doc)
    notify(s, {p.owner_id, p.partner_id}, "Document requested", f"{u.name} requested “{doc.filename}” for {p.name}: {doc.purpose}", p.id, exclude=u.id)
    log_activity(s, u.id, "Document requested", p.id, doc.filename)
    s.commit()
    return shape_project(s, p, full=True)


# ---------- Deliverables ----------


@app.get("/api/deliverables")
def list_all_deliverables(
    status: str | None = Query(None),
    q: str | None = Query(None),
    limit: int = Query(100, ge=1, le=200),
    offset: int = Query(0, ge=0),
    u=Depends(current),
    s=Depends(db),
):
    need(s, u, "view")
    search = (q or "").lower().strip()
    out = []
    for p in s.scalars(select(Project).order_by(Project.id.desc())):
        if not core.can_view(u.role, u.id, p, extra_partners(s, p.id)):
            continue
        for dl in p.deliverables:
            if status and dl.status != status:
                continue
            if search and search not in f"{dl.title} {dl.description} {p.name} br-{p.id}".lower():
                continue
            out.append(
                {
                    "id": dl.id,
                    "title": dl.title,
                    "description": dl.description,
                    "due_date": dl.due_date,
                    "status": dl.status,
                    "updated_by": user_name(s, dl.updated_by_id),
                    "updated": day_iso(dl.updated),
                    "project_id": f"BR-{p.id}",
                    "project_numeric_id": p.id,
                    "project_name": p.name,
                    "project_status": p.status,
                    "partner_name": user_name(s, p.partner_id),
                }
            )
    return out[offset : offset + limit]


@app.get("/api/approvals")
def list_all_approvals(u=Depends(current), s=Depends(db)):
    need(s, u, "view")
    items = []
    history = []
    for p in s.scalars(select(Project).order_by(Project.id.desc())):
        if not core.can_view(u.role, u.id, p, extra_partners(s, p.id)):
            continue
        items.append(
            {
                "project_id": f"BR-{p.id}",
                "numeric_id": p.id,
                "name": p.name,
                "owner_id": str(p.owner_id),
                "owner_name": user_name(s, p.owner_id),
                "pm_id": str(p.pm_id or ""),
                "pm_name": user_name(s, p.pm_id),
                "status": p.status,
                "feedback": p.feedback,
                "submitted": day_iso(p.submitted),
                "updated": day_iso(p.updated),
                "can_decide": u.role == "Project Manager" and p.pm_id == u.id and p.status == "Under Project Manager Review" and "decide" in role_perms(s, u.role),
            }
        )
        for r in s.scalars(select(Review).where(Review.project_id == p.id).order_by(Review.id.desc())):
            history.append(
                {
                    "id": r.id,
                    "project_id": f"BR-{p.id}",
                    "project_numeric_id": p.id,
                    "project_name": p.name,
                    "reviewer": user_name(s, r.reviewer_id),
                    "action": r.action,
                    "reason": r.reason,
                    "deadline": r.deadline,
                    "created": day_iso(r.created),
                }
            )
    history.sort(key=lambda x: x["created"], reverse=True)
    return {"projects": items, "history": history[:100]}


class PartnerLinkIn(BaseModel):
    partner_id: int


@app.post("/api/projects/{pid}/partners", status_code=201)
def add_project_partner(pid: int, b: PartnerLinkIn, u=Depends(current), s=Depends(db)):
    need(s, u, "assign")
    p = project(s, u, pid, True)
    t = s.get(User, b.partner_id)
    if not t or not t.active or t.role != "Partner":
        raise HTTPException(422, "Choose an active Partner account.")
    existing = s.scalar(
        select(ProjectPartner).where(
            ProjectPartner.project_id == pid,
            ProjectPartner.partner_id == b.partner_id,
        )
    )
    if not existing:
        s.add(ProjectPartner(project_id=pid, partner_id=b.partner_id, by_id=u.id))
        if not p.partner_id:
            p.partner_id = b.partner_id
        s.add(Assignment(project_id=pid, user_id=b.partner_id, kind="partner", by_id=u.id))
        notify(s, {b.partner_id}, "Partner linked", f"You were linked to {p.name}.", pid, exclude=u.id)
        log_activity(s, u.id, "Partner linked", pid, f"{t.name} linked to {p.name}")
        s.commit()
    return shape_project(s, p, full=True)


@app.delete("/api/projects/{pid}/partners/{partner_id}")
def remove_project_partner(pid: int, partner_id: int, u=Depends(current), s=Depends(db)):
    need(s, u, "assign")
    p = project(s, u, pid, True)
    link = s.scalar(
        select(ProjectPartner).where(
            ProjectPartner.project_id == pid,
            ProjectPartner.partner_id == partner_id,
        )
    )
    if link:
        s.delete(link)
    if p.partner_id == partner_id:
        remaining = [
            lp.partner_id
            for lp in s.scalars(select(ProjectPartner).where(ProjectPartner.project_id == pid))
            if lp.partner_id != partner_id
        ]
        p.partner_id = remaining[0] if remaining else None
    for a in s.scalars(
        select(Assignment).where(
            Assignment.project_id == pid,
            Assignment.user_id == partner_id,
            Assignment.kind == "partner",
            Assignment.ended.is_(None),
        )
    ):
        a.ended = now()
    log_activity(s, u.id, "Partner unlinked", pid, f"Partner #{partner_id} removed from {p.name}")
    s.commit()
    return shape_project(s, p, full=True)


@app.post("/api/projects/{pid}/deliverables", status_code=201)
def add_deliverable(pid: int, b: DeliverableIn, u=Depends(current), s=Depends(db)):
    p = project(s, u, pid)
    if p.status in ("Completed", "Declined") and u.role != "Admin":
        raise HTTPException(409, "Cannot modify deliverables on a closed project.")
    if u.role not in ("Admin", "Project Manager", "Partner"):
        raise HTTPException(403, "Only admins, assigned managers, or linked partners can add deliverables.")
    if u.role == "Project Manager" and p.pm_id != u.id:
        raise HTTPException(403, "Only the assigned manager can add deliverables.")
    dl = Deliverable(project_id=p.id, updated_by_id=u.id, **b.model_dump())
    s.add(dl)
    log_activity(s, u.id, "Deliverable added", p.id, b.title)
    s.commit()
    return shape_project(s, p, full=True)


@app.patch("/api/projects/{pid}/deliverables/{dlid}")
def patch_deliverable(pid: int, dlid: int, b: DeliverablePatch, u=Depends(current), s=Depends(db)):
    p = project(s, u, pid)
    if p.status in ("Completed", "Declined") and u.role != "Admin":
        raise HTTPException(409, "Cannot modify deliverables on a closed project.")
    if u.role not in ("Admin", "Project Manager", "Partner"):
        raise HTTPException(403, "Only admins, assigned managers, or linked partners can update deliverables.")
    if u.role == "Project Manager" and p.pm_id != u.id:
        raise HTTPException(403, "Only the assigned manager can update deliverables.")
    dl = s.get(Deliverable, dlid)
    if not dl or dl.project_id != p.id:
        raise HTTPException(404, "Deliverable not found.")
    for k, v in b.model_dump(exclude_none=True).items():
        setattr(dl, k, v)
    dl.updated_by_id = u.id
    log_activity(s, u.id, "Deliverable updated", p.id, f"{dl.title}: {dl.status}")
    s.commit()
    return shape_project(s, p, full=True)


# ---------- Assignments & Partners ----------


@app.put("/api/projects/{pid}/assignment")
def assign(pid: int, b: AssignIn, u=Depends(current), s=Depends(db)):
    need(s, u, "assign")
    p = project(s, u, pid, True)
    if p.status in ("Draft", "Completed", "Declined"):
        raise HTTPException(409, "Cannot change assignment in this status.")
    if b.user_id:
        t = s.get(User, b.user_id)
        expected_role = "Project Manager" if b.kind == "pm" else "Partner"
        if not t or not t.active or t.role != expected_role:
            raise HTTPException(422, f"Choose an active {expected_role}.")
    for a in s.scalars(
        select(Assignment).where(
            Assignment.project_id == pid,
            Assignment.kind == b.kind,
            Assignment.ended.is_(None),
        )
    ):
        a.ended = now()
    setattr(p, b.kind + "_id", b.user_id)
    if b.user_id:
        t = s.get(User, b.user_id)
        s.add(Assignment(project_id=pid, user_id=b.user_id, kind=b.kind, by_id=u.id))
        notify(s, {b.user_id}, "Project assigned", f"You were assigned to {p.name}.", p.id, exclude=u.id)
        log_activity(s, u.id, f"{'Manager' if b.kind=='pm' else 'Partner'} assigned", pid, f"{t.name} assigned to {p.name}")
    else:
        log_activity(s, u.id, f"{'Manager' if b.kind=='pm' else 'Partner'} unassigned", pid, p.name)
    if b.kind == "pm":
        if b.user_id and p.status == "Ready for Review":
            move(s, u, p, "Under Project Manager Review", note="Manager assigned")
        elif not b.user_id and p.status == "Under Project Manager Review":
            move(s, u, p, "Ready for Review", note="Manager unassigned")
    s.commit()
    return shape_project(s, p, full=True)


@app.get("/api/projects/{pid}/assignments")
def assignment_history(pid: int, u=Depends(current), s=Depends(db)):
    need(s, u, "assign")
    project(s, u, pid)
    return [
        {
            "id": a.id,
            "kind": a.kind,
            "user_id": a.user_id,
            "user_name": user_name(s, a.user_id),
            "by": user_name(s, a.by_id),
            "started": day_iso(a.started),
            "ended": day_iso(a.ended),
        }
        for a in s.scalars(select(Assignment).where(Assignment.project_id == pid).order_by(Assignment.id.desc()))
    ]


# ---------- Workflow Actions & Comments ----------


@app.post("/api/projects/{pid}/{action}")
def act(
    pid: int,
    action: Literal["submit", "accept", "decline", "revise", "start", "done"],
    b: ActIn,
    u=Depends(current),
    s=Depends(db),
):
    p = project(s, u, pid, True)
    if action == "revise" and not b.deadline:
        raise HTTPException(422, "A revision deadline is required.")
    try:
        status = core.next_status(
            action,
            u.role,
            u.id,
            p,
            b.reason,
            perms=role_perms(s, u.role),
            extra_partner_ids=extra_partners(s, pid),
        )
    except PermissionError as e:
        raise HTTPException(403, str(e))
    except ValueError as e:
        raise HTTPException(409, str(e))

    note = b.reason
    if action == "submit":
        p.submitted = now()
        for rv in p.revisions:
            rv.resolved = True
        snapshot_project(s, p, u.id, "Submitted for review")
        admins = set(s.scalars(select(User.id).where(User.role == "Admin", User.active.is_(True))).all())
        notify(s, admins, "Project submitted", f"{p.name} was submitted by {u.name}.", p.id, exclude=u.id)
    if action in ("decline", "revise"):
        p.feedback = b.reason + (f" Revise by {b.deadline}." if b.deadline else "")
        p.revision_deadline = b.deadline if action == "revise" else ""
    if action == "revise":
        s.add(
            RevisionRequest(
                project_id=pid,
                reviewer_id=u.id,
                reason=b.reason,
                missing_items=b.missing_items,
                deadline=b.deadline,
            )
        )
    if action in ("accept", "decline", "revise"):
        s.add(Review(project_id=pid, reviewer_id=u.id, action=action, reason=b.reason, deadline=b.deadline))
    move(s, u, p, status, note=note)
    if action == "accept":
        snapshot_project(s, p, u.id, f"Approved by {u.name}", is_approved=True)
    s.commit()
    return shape_project(s, p, full=True)


# ---------- Immutable Brief Versioning, Diff, Rollback & Approvals ----------


@app.get("/api/projects/{pid}/versions")
def list_versions(pid: int, u=Depends(current), s=Depends(db)):
    p = project(s, u, pid)
    return [
        {
            "id": v.id,
            "version_num": v.version_num,
            "note": v.note,
            "is_approved": bool(getattr(v, "is_approved", False)),
            "actor": user_name(s, v.actor_id),
            "created": day_iso(v.created),
        }
        for v in p.versions
    ]


@app.get("/api/projects/{pid}/versions/compare")
def compare_versions(pid: int, from_v: int = Query(...), to_v: int = Query(...), u=Depends(current), s=Depends(db)):
    p = project(s, u, pid)
    vmap = {v.version_num: v for v in p.versions}
    a = vmap.get(from_v)
    b = vmap.get(to_v)
    if not a or not b:
        raise HTTPException(404, "Version not found.")
    sa = json.loads(a.snapshot_json)
    sb = json.loads(b.snapshot_json)
    fields = ("name", "desc", "cat", "obj", "aud", "deliv", "date", "budget", "links", "notes", "status")
    changed_fields = {
        f: {"from": sa.get(f, ""), "to": sb.get(f, "")}
        for f in fields
        if sa.get(f, "") != sb.get(f, "")
    }
    return {
        "from_version": from_v,
        "to_version": to_v,
        "changed_fields": changed_fields,
        "from_items_count": len(sa.get("items", [])),
        "to_items_count": len(sb.get("items", [])),
    }


@app.get("/api/projects/{pid}/versions/{vid}")
def get_version(pid: int, vid: int, u=Depends(current), s=Depends(db)):
    p = project(s, u, pid)
    v = s.get(ProjectVersion, vid)
    if not v or v.project_id != p.id:
        raise HTTPException(404, "Version not found.")
    return {
        "id": v.id,
        "version_num": v.version_num,
        "note": v.note,
        "is_approved": bool(getattr(v, "is_approved", False)),
        "actor": user_name(s, v.actor_id),
        "created": day_iso(v.created),
        "snapshot": json.loads(v.snapshot_json),
    }


@app.post("/api/projects/{pid}/versions/{vid}/rollback")
def rollback_version(pid: int, vid: int, u=Depends(current), s=Depends(db)):
    need(s, u, "edit")
    p = project(s, u, pid, True)
    if p.owner_id != u.id and u.role != "Admin":
        raise HTTPException(403, "Only the project owner or an admin can rollback.")
    if p.status not in core.EDITABLE and u.role != "Admin":
        raise HTTPException(409, "Rollback is only allowed while the project is editable.")
    v = s.get(ProjectVersion, vid)
    if not v or v.project_id != p.id:
        raise HTTPException(404, "Version not found.")
    snap = json.loads(v.snapshot_json)
    for k in ("name", "desc", "cat", "obj", "aud", "deliv", "date", "budget", "links", "notes"):
        if k in snap:
            setattr(p, k, snap[k])
    snapshot_project(s, p, u.id, f"Rolled back to version {v.version_num}")
    log_activity(s, u.id, "Version rolled back", p.id, f"Created new version from v{v.version_num}")
    s.commit()
    return shape_project(s, p, full=True)


@app.get("/api/projects/{pid}/approvals")
def list_approvals(pid: int, u=Depends(current), s=Depends(db)):
    project(s, u, pid)
    rows = s.scalars(select(Review).where(Review.project_id == pid).order_by(Review.id.desc()))
    return [
        {
            "id": r.id,
            "reviewer": user_name(s, r.reviewer_id),
            "action": r.action,
            "reason": r.reason,
            "deadline": r.deadline,
            "created": day_iso(r.created),
        }
        for r in rows
    ]


# ---------- Jira & GitHub Integrations ----------


class IntegrationConfigIn(BaseModel):
    github_repo: str | None = Field(None, max_length=200)
    jira_project_key: str | None = Field(None, max_length=50)


@app.get("/api/integrations/status")
def get_integrations_status(u=Depends(current)):
    return integrations.integration_status()


@app.get("/api/projects/{pid}/integrations/links")
def list_integration_links(pid: int, u=Depends(current), s=Depends(db)):
    need(s, u, "view")
    project(s, u, pid)
    rows = s.scalars(
        select(ExternalIssueLink)
        .where(ExternalIssueLink.project_id == pid)
        .order_by(ExternalIssueLink.id.desc())
    )
    return [
        {
            "id": l.id,
            "requirement_id": l.requirement_id,
            "provider": l.provider,
            "external_key": l.external_key,
            "external_url": l.external_url,
            "external_status": l.external_status,
            "synced_by": user_name(s, l.synced_by_id),
            "created": day_iso(l.created),
            "updated": day_iso(l.updated),
        }
        for l in rows
    ]


@app.patch("/api/projects/{pid}/integrations/config")
def update_integration_config(pid: int, b: IntegrationConfigIn, u=Depends(current), s=Depends(db)):
    if u.role == "Admin":
        pass
    elif u.role == "Project Manager":
        need(s, u, "review")
    else:
        raise HTTPException(403, "Only admins or assigned project managers can configure integrations.")
    p = project(s, u, pid, True)
    if u.role == "Project Manager" and p.pm_id != u.id:
        raise HTTPException(403, "Only the assigned manager can configure integrations.")
    try:
        if b.github_repo is not None:
            p.github_repo = integrations.validate_github_repo(b.github_repo)
        if b.jira_project_key is not None:
            p.jira_project_key = integrations.validate_jira_key(b.jira_project_key)
    except ValueError as e:
        raise HTTPException(422, str(e))
    log_activity(
        s,
        u.id,
        "Integration config updated",
        p.id,
        f"github_repo={p.github_repo or 'unset'}, jira_project_key={p.jira_project_key or 'unset'}",
    )
    s.commit()
    return {
        "project_id": f"BR-{p.id}",
        "github_repo": p.github_repo,
        "jira_project_key": p.jira_project_key,
    }


@app.post("/api/projects/{pid}/integrations/jira/sync")
def sync_jira_route(pid: int, u=Depends(current), s=Depends(db)):
    need(s, u, "review")
    p = project(s, u, pid)
    try:
        res = integrations.sync_jira(p, session=s, actor_id=u.id)
        s.add(
            IntegrationEvent(
                project_id=p.id,
                provider="jira",
                status="synced",
                external_ref=",".join(res["created"])[:250],
                details=f"created={res['count']}, skipped={res['skipped']}",
                actor_id=u.id,
            )
        )
        log_activity(s, u.id, "Jira sync completed", p.id, f"{res['count']} created, {res['skipped']} skipped")
        s.commit()
        return res
    except ValueError as e:
        s.add(IntegrationEvent(project_id=p.id, provider="jira", status="blocked", details=str(e), actor_id=u.id))
        s.commit()
        raise HTTPException(409, str(e))
    except RuntimeError as e:
        s.add(IntegrationEvent(project_id=p.id, provider="jira", status="error", details=str(e), actor_id=u.id))
        s.commit()
        code = 503 if "not configured" in str(e).lower() else 502
        raise HTTPException(code, str(e))


@app.post("/api/projects/{pid}/integrations/github/sync")
def sync_github_route(pid: int, u=Depends(current), s=Depends(db)):
    need(s, u, "review")
    p = project(s, u, pid)
    try:
        res = integrations.sync_github(p, session=s, actor_id=u.id)
        s.add(
            IntegrationEvent(
                project_id=p.id,
                provider="github",
                status="synced",
                external_ref=",".join(res["created"])[:250],
                details=f"created={res['count']}, skipped={res['skipped']}",
                actor_id=u.id,
            )
        )
        log_activity(s, u.id, "GitHub sync completed", p.id, f"{res['count']} created, {res['skipped']} skipped")
        s.commit()
        return res
    except ValueError as e:
        s.add(IntegrationEvent(project_id=p.id, provider="github", status="blocked", details=str(e), actor_id=u.id))
        s.commit()
        raise HTTPException(409, str(e))
    except RuntimeError as e:
        s.add(IntegrationEvent(project_id=p.id, provider="github", status="error", details=str(e), actor_id=u.id))
        s.commit()
        code = 503 if "not configured" in str(e).lower() else 502
        raise HTTPException(code, str(e))


@app.post("/api/webhooks/github")
async def webhook_github(request: Request, s=Depends(db)):
    raw = await request.body()
    try:
        valid = integrations.verify_github_signature(raw, request.headers.get("X-Hub-Signature-256"))
    except RuntimeError as e:
        raise HTTPException(503, str(e))
    if not valid:
        raise HTTPException(401, "Invalid GitHub webhook signature.")

    try:
        payload = json.loads(raw.decode("utf-8"))
    except Exception:
        raise HTTPException(400, "Invalid JSON payload.")

    import hashlib

    delivery_id = (
        request.headers.get("X-GitHub-Delivery", "").strip()
        or hashlib.sha256(raw).hexdigest()
    )
    event_type = request.headers.get("X-GitHub-Event", "unknown").strip()

    if not integrations.record_webhook_delivery(s, "github", delivery_id, event_type):
        return {"ok": True, "duplicate": True}

    updated = 0
    if event_type == "issues" and isinstance(payload, dict):
        repo_name = (payload.get("repository") or {}).get("full_name", "")
        issue = payload.get("issue") or {}
        number = issue.get("number")
        state = str(issue.get("state", "")).capitalize()
        if repo_name and number is not None and state:
            ext_key = f"{repo_name}#{number}"
            link = s.scalar(
                select(ExternalIssueLink).where(
                    ExternalIssueLink.provider == "github",
                    ExternalIssueLink.external_key == ext_key,
                )
            )
            if link:
                link.external_status = state
                updated = 1
                log_activity(s, None, "GitHub webhook status update", link.project_id, f"{ext_key} -> {state}")

    s.commit()
    return {"ok": True, "duplicate": False, "updated_links": updated}


@app.post("/api/webhooks/jira")
async def webhook_jira(request: Request, s=Depends(db)):
    raw = await request.body()
    try:
        valid = integrations.verify_jira_webhook(
            raw,
            request.headers.get("Authorization"),
            request.headers.get("X-Jira-Webhook-Secret"),
            request.headers.get("X-Hub-Signature"),
        )
    except RuntimeError as e:
        raise HTTPException(503, str(e))
    if not valid:
        raise HTTPException(401, "Invalid Jira webhook credentials.")

    try:
        payload = json.loads(raw.decode("utf-8"))
    except Exception:
        raise HTTPException(400, "Invalid JSON payload.")

    import hashlib

    delivery_id = (
        request.headers.get("X-Atlassian-Webhook-Identifier", "").strip()
        or hashlib.sha256(raw).hexdigest()
    )
    event_type = str(payload.get("webhookEvent", "unknown")) if isinstance(payload, dict) else "unknown"

    if not integrations.record_webhook_delivery(s, "jira", delivery_id, event_type):
        return {"ok": True, "duplicate": True}

    updated = 0
    if isinstance(payload, dict):
        issue = payload.get("issue") or {}
        issue_key = str(issue.get("key", "")).strip()
        status_name = str(((issue.get("fields") or {}).get("status") or {}).get("name", "")).strip()
        if issue_key and status_name:
            link = s.scalar(
                select(ExternalIssueLink).where(
                    ExternalIssueLink.provider == "jira",
                    ExternalIssueLink.external_key == issue_key,
                )
            )
            if link:
                link.external_status = status_name[:60]
                updated = 1
                log_activity(s, None, "Jira webhook status update", link.project_id, f"{issue_key} -> {status_name}")

    s.commit()
    return {"ok": True, "duplicate": False, "updated_links": updated}


@app.post("/api/projects/{pid}/comments", status_code=201)
def add_comment(pid: int, b: CommentIn, u=Depends(current), s=Depends(db)):
    p = project(s, u, pid)
    s.add(Comment(project_id=p.id, author_id=u.id, body=b.body.strip()))
    recipients = {p.owner_id, p.pm_id, p.partner_id} | extra_partners(s, pid)
    notify(s, recipients, "New comment", f"{u.name} commented on {p.name}.", p.id, exclude=u.id)
    log_activity(s, u.id, "Comment added", p.id, b.body[:120])
    s.commit()
    return shape_project(s, p, full=True)


# ---------- Notifications, Logs & Analytics ----------


@app.get("/api/notifications")
def list_notifications(
    limit: int = Query(100, ge=1, le=200),
    offset: int = Query(0, ge=0),
    u=Depends(current),
    s=Depends(db),
):
    rows = s.scalars(
        select(Notification)
        .where(Notification.user_id == u.id)
        .order_by(Notification.id.desc())
        .offset(offset)
        .limit(limit)
    )
    return [
        {
            "id": n.id,
            "to": str(u.id),
            "project_id": f"BR-{n.project_id}" if n.project_id else "",
            "title": n.title,
            "x": n.text,
            "text": n.text,
            "is_read": n.is_read,
            "t": day_iso(n.created),
        }
        for n in rows
    ]


@app.patch("/api/notifications/{nid}/read")
def mark_read(nid: int, u=Depends(current), s=Depends(db)):
    n = s.get(Notification, nid)
    if not n or n.user_id != u.id:
        raise HTTPException(404, "Notification not found.")
    n.is_read = True
    s.commit()
    return {"ok": True}


@app.post("/api/notifications/read-all")
def mark_all_read(u=Depends(current), s=Depends(db)):
    for n in s.scalars(select(Notification).where(Notification.user_id == u.id, Notification.is_read.is_(False))):
        n.is_read = True
    s.commit()
    return {"ok": True}


@app.get("/api/logs")
def list_logs(
    limit: int = Query(150, ge=1, le=500),
    offset: int = Query(0, ge=0),
    u=Depends(current),
    s=Depends(db),
):
    need(s, u, "reports")
    rows = s.scalars(select(ActivityLog).order_by(ActivityLog.id.desc()).offset(offset).limit(limit))
    return [
        {
            "id": r.id,
            "actor": user_name(s, r.actor_id) or "System",
            "action": r.action,
            "project_id": f"BR-{r.project_id}" if r.project_id else "",
            "details": r.details,
            "created": day_iso(r.created),
        }
        for r in rows
    ]


@app.get("/api/analytics")
def analytics(u=Depends(current), s=Depends(db)):
    need(s, u, "reports")
    users = list(s.scalars(select(User)))
    projects = list(s.scalars(select(Project)))
    by_status = {st: 0 for st in core.STATUSES}
    by_category: dict[str, int] = {}
    for p in projects:
        by_status[p.status] = by_status.get(p.status, 0) + 1
        cat = p.cat or "Uncategorised"
        by_category[cat] = by_category.get(cat, 0) + 1
    by_role = {r: 0 for r in core.ROLES}
    for x in users:
        by_role[x.role] = by_role.get(x.role, 0) + 1
    return {
        "total_users": len(users),
        "active_users": sum(1 for x in users if x.active),
        "by_role": by_role,
        "total_projects": len(projects),
        "by_status": by_status,
        "by_category": by_category,
        "ai_mode": "llm" if (os.getenv("LLM_API_KEY") or os.getenv("OPENAI_API_KEY")) else "demo-rule-engine",
    }


# ---------- Frontend SPA Serving ----------


@app.get("/{full_path:path}", include_in_schema=False)
def serve_spa(full_path: str):
    if full_path.startswith("api/"):
        raise HTTPException(404, "API route not found.")
    if FRONTEND_DIST.exists():
        dist_root = FRONTEND_DIST.resolve()
        candidate = (dist_root / full_path).resolve()
        if full_path and candidate.is_file() and candidate.is_relative_to(dist_root):
            return FileResponse(candidate)
        index_file = FRONTEND_DIST / "index.html"
        if index_file.exists():
            return FileResponse(index_file)
    # Fallback to legacy prototype HTML if frontend hasn't been built yet
    legacy = HERE / "briefready.html"
    if legacy.exists():
        return HTMLResponse(legacy.read_text(encoding="utf-8"))
    raise HTTPException(404, "Frontend not built yet.")
