import os
from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    create_engine,
    event,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column as col, relationship, sessionmaker

def _normalize_db_url(url: str) -> str:
    if url.startswith("postgres://"):
        return "postgresql+psycopg://" + url[len("postgres://"):]
    if url.startswith("postgresql://"):
        return "postgresql+psycopg://" + url[len("postgresql://"):]
    return url


DATABASE_URL = _normalize_db_url(os.environ["DATABASE_URL"])
_connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite:") else {}
engine = create_engine(DATABASE_URL, pool_pre_ping=True, connect_args=_connect_args)

if DATABASE_URL.startswith("sqlite:"):
    @event.listens_for(engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

Session = sessionmaker(engine, expire_on_commit=False)

now = lambda: datetime.now(timezone.utc)


class Base(DeclarativeBase):
    type_annotation_map = {str: Text, datetime: DateTime(timezone=True)}


def fk(t: str, **kw):
    return col(ForeignKey(t), index=True, **kw)


class Role(Base):
    __tablename__ = "roles"
    name: Mapped[str] = col(String(30), primary_key=True)
    description: Mapped[str] = col(default="")


class Permission(Base):
    __tablename__ = "permissions"
    name: Mapped[str] = col(String(40), primary_key=True)
    label: Mapped[str] = col(String(120), default="")
    description: Mapped[str] = col(default="")


class RolePermission(Base):
    __tablename__ = "role_permissions"
    role_name: Mapped[str] = col(String(30), ForeignKey("roles.name"), primary_key=True)
    permission_name: Mapped[str] = col(String(40), ForeignKey("permissions.name"), primary_key=True)


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = col(primary_key=True)
    email: Mapped[str] = col(String(254), unique=True, index=True)
    name: Mapped[str] = col(String(120))
    password: Mapped[str]
    role: Mapped[str] = fk("roles.name")
    active: Mapped[bool] = col(Boolean, default=True)
    expertise: Mapped[str] = col(default="")
    organization: Mapped[str] = col(default="")
    availability: Mapped[str] = col(String(40), default="Available")
    max_workload: Mapped[int] = col(Integer, default=4)
    created: Mapped[datetime] = col(default=now)


class Project(Base):
    __tablename__ = "projects"
    id: Mapped[int] = col(primary_key=True)
    owner_id: Mapped[int] = fk("users.id")
    partner_id: Mapped[int | None] = fk("users.id")
    pm_id: Mapped[int | None] = fk("users.id")
    pref_id: Mapped[int | None] = col(ForeignKey("users.id"))
    name: Mapped[str] = col(String(200))
    desc: Mapped[str] = col(default="")
    cat: Mapped[str] = col(String(100), default="")
    obj: Mapped[str] = col(default="")
    aud: Mapped[str] = col(default="")
    deliv: Mapped[str] = col(default="")
    date: Mapped[str] = col(String(40), default="")
    budget: Mapped[str] = col(String(80), default="")
    links: Mapped[str] = col(default="")
    notes: Mapped[str] = col(default="")
    status: Mapped[str] = col(String(40), default="Draft", index=True)
    feedback: Mapped[str] = col(default="")
    revision_deadline: Mapped[str] = col(String(40), default="")
    ai_mode: Mapped[str] = col(String(40), default="demo-rule-engine")
    ai_summary: Mapped[str] = col(default="")
    ai_keywords_json: Mapped[str] = col(default="[]")
    ai_pipeline_json: Mapped[str] = col(default="[]")
    ai_last_run: Mapped[datetime | None]
    github_repo: Mapped[str] = col(String(200), default="")
    jira_project_key: Mapped[str] = col(String(50), default="")
    created: Mapped[datetime] = col(default=now)
    updated: Mapped[datetime] = col(default=now, onupdate=now)
    submitted: Mapped[datetime | None]

    items = relationship("Requirement", order_by="Requirement.id", cascade="all, delete-orphan")
    history = relationship("StatusHistory", order_by="StatusHistory.id", cascade="all, delete-orphan")
    docs = relationship("Document", order_by="Document.id", cascade="all, delete-orphan")
    comments = relationship("Comment", order_by="Comment.id", cascade="all, delete-orphan")
    questions = relationship("ClarificationQuestion", order_by="ClarificationQuestion.id", cascade="all, delete-orphan")
    revisions = relationship("RevisionRequest", order_by="RevisionRequest.id", cascade="all, delete-orphan")
    versions = relationship("ProjectVersion", order_by="ProjectVersion.id", cascade="all, delete-orphan")
    deliverables = relationship("Deliverable", order_by="Deliverable.id", cascade="all, delete-orphan")
    partner_links = relationship("ProjectPartner", order_by="ProjectPartner.id", cascade="all, delete-orphan")


class ProjectPartner(Base):
    __tablename__ = "project_partners"
    id: Mapped[int] = col(primary_key=True)
    project_id: Mapped[int] = fk("projects.id")
    partner_id: Mapped[int] = fk("users.id")
    by_id: Mapped[int] = col(ForeignKey("users.id"))
    created: Mapped[datetime] = col(default=now)
    __table_args__ = (UniqueConstraint("project_id", "partner_id"),)


class Requirement(Base):
    __tablename__ = "requirements"
    id: Mapped[int] = col(primary_key=True)
    project_id: Mapped[int] = fk("projects.id")
    cat: Mapped[str] = col(String(40))
    text: Mapped[str]
    why: Mapped[str] = col(default="")
    q: Mapped[str] = col(default="")
    src: Mapped[str] = col(default="")
    conf: Mapped[str] = col(String(20), default="Medium")
    ans: Mapped[str] = col(default="")
    state: Mapped[str] = col(String(20), default="pending")
    edited_by_id: Mapped[int | None] = col(ForeignKey("users.id"))
    created: Mapped[datetime] = col(default=now)
    updated: Mapped[datetime] = col(default=now, onupdate=now)
    __table_args__ = (CheckConstraint("state in ('pending','confirmed','rejected')"),)


class ClarificationQuestion(Base):
    __tablename__ = "clarification_questions"
    id: Mapped[int] = col(primary_key=True)
    project_id: Mapped[int] = fk("projects.id")
    requirement_id: Mapped[int | None] = col(ForeignKey("requirements.id"))
    question: Mapped[str]
    category: Mapped[str] = col(String(40), default="General")
    status: Mapped[str] = col(String(20), default="open")
    created: Mapped[datetime] = col(default=now)
    answers = relationship("ClarificationAnswer", order_by="ClarificationAnswer.id", cascade="all, delete-orphan")


class ClarificationAnswer(Base):
    __tablename__ = "clarification_answers"
    id: Mapped[int] = col(primary_key=True)
    question_id: Mapped[int] = fk("clarification_questions.id")
    user_id: Mapped[int] = col(ForeignKey("users.id"))
    answer: Mapped[str]
    created: Mapped[datetime] = col(default=now)


class Assignment(Base):
    __tablename__ = "project_assignments"
    id: Mapped[int] = col(primary_key=True)
    project_id: Mapped[int] = fk("projects.id")
    user_id: Mapped[int] = fk("users.id")
    kind: Mapped[str] = col(String(20))
    by_id: Mapped[int] = col(ForeignKey("users.id"))
    started: Mapped[datetime] = col(default=now)
    ended: Mapped[datetime | None]


class Document(Base):
    __tablename__ = "documents"
    id: Mapped[int] = col(primary_key=True)
    project_id: Mapped[int] = fk("projects.id")
    uploader_id: Mapped[int] = col(ForeignKey("users.id"))
    filename: Mapped[str] = col(String(255))
    storage_key: Mapped[str] = col(String(255), default="")
    content_type: Mapped[str] = col(String(120), default="application/octet-stream")
    size_bytes: Mapped[int] = col(Integer, default=0)
    purpose: Mapped[str] = col(default="")
    summary: Mapped[str] = col(default="")
    extracted_text: Mapped[str] = col(default="")
    relevance: Mapped[str] = col(String(30), default="Pending Review")
    review_status: Mapped[str] = col(String(30), default="Pending Review")
    review_note: Mapped[str] = col(default="")
    is_request: Mapped[bool] = col(Boolean, default=False)
    created: Mapped[datetime] = col(default=now)


class Review(Base):
    __tablename__ = "project_reviews"
    id: Mapped[int] = col(primary_key=True)
    project_id: Mapped[int] = fk("projects.id")
    reviewer_id: Mapped[int] = col(ForeignKey("users.id"))
    action: Mapped[str] = col(String(30))
    reason: Mapped[str] = col(default="")
    deadline: Mapped[str] = col(String(40), default="")
    created: Mapped[datetime] = col(default=now)


class RevisionRequest(Base):
    __tablename__ = "revision_requests"
    id: Mapped[int] = col(primary_key=True)
    project_id: Mapped[int] = fk("projects.id")
    reviewer_id: Mapped[int] = col(ForeignKey("users.id"))
    reason: Mapped[str]
    missing_items: Mapped[str] = col(default="")
    deadline: Mapped[str] = col(String(40), default="")
    resolved: Mapped[bool] = col(Boolean, default=False)
    created: Mapped[datetime] = col(default=now)


class ProjectVersion(Base):
    __tablename__ = "project_versions"
    id: Mapped[int] = col(primary_key=True)
    project_id: Mapped[int] = fk("projects.id")
    version_num: Mapped[int] = col(Integer)
    snapshot_json: Mapped[str]
    note: Mapped[str] = col(default="")
    is_approved: Mapped[bool] = col(Boolean, default=False)
    actor_id: Mapped[int] = col(ForeignKey("users.id"))
    created: Mapped[datetime] = col(default=now)


class StatusHistory(Base):
    __tablename__ = "status_history"
    id: Mapped[int] = col(primary_key=True)
    project_id: Mapped[int] = fk("projects.id")
    status: Mapped[str] = col(String(40))
    note: Mapped[str] = col(default="")
    actor_id: Mapped[int] = col(ForeignKey("users.id"))
    created: Mapped[datetime] = col(default=now)


class Comment(Base):
    __tablename__ = "comments"
    id: Mapped[int] = col(primary_key=True)
    project_id: Mapped[int] = fk("projects.id")
    author_id: Mapped[int] = col(ForeignKey("users.id"))
    body: Mapped[str]
    created: Mapped[datetime] = col(default=now)


class Deliverable(Base):
    __tablename__ = "deliverables"
    id: Mapped[int] = col(primary_key=True)
    project_id: Mapped[int] = fk("projects.id")
    title: Mapped[str] = col(String(200))
    description: Mapped[str] = col(default="")
    due_date: Mapped[str] = col(String(40), default="")
    status: Mapped[str] = col(String(30), default="Pending")
    updated_by_id: Mapped[int | None] = col(ForeignKey("users.id"))
    created: Mapped[datetime] = col(default=now)
    updated: Mapped[datetime] = col(default=now, onupdate=now)


class Notification(Base):
    __tablename__ = "notifications"
    id: Mapped[int] = col(primary_key=True)
    user_id: Mapped[int] = fk("users.id")
    project_id: Mapped[int | None] = col(ForeignKey("projects.id"))
    title: Mapped[str] = col(String(120), default="Update")
    text: Mapped[str]
    is_read: Mapped[bool] = col(Boolean, default=False)
    created: Mapped[datetime] = col(default=now)


class ActivityLog(Base):
    __tablename__ = "activity_logs"
    id: Mapped[int] = col(primary_key=True)
    actor_id: Mapped[int | None] = fk("users.id")
    action: Mapped[str] = col(String(120))
    project_id: Mapped[int | None] = fk("projects.id")
    details: Mapped[str] = col(default="")
    created: Mapped[datetime] = col(default=now)


class IntegrationEvent(Base):
    __tablename__ = "integration_events"
    id: Mapped[int] = col(primary_key=True)
    project_id: Mapped[int] = fk("projects.id")
    provider: Mapped[str] = col(String(30))
    status: Mapped[str] = col(String(30))
    external_ref: Mapped[str] = col(String(255), default="")
    details: Mapped[str] = col(default="")
    actor_id: Mapped[int | None] = col(ForeignKey("users.id"))
    created: Mapped[datetime] = col(default=now)


class ExternalIssueLink(Base):
    __tablename__ = "external_issue_links"
    id: Mapped[int] = col(primary_key=True)
    project_id: Mapped[int] = fk("projects.id")
    requirement_id: Mapped[int] = fk("requirements.id")
    provider: Mapped[str] = col(String(30), index=True)
    external_key: Mapped[str] = col(String(120), index=True)
    external_url: Mapped[str] = col(String(500), default="")
    external_status: Mapped[str] = col(String(60), default="Open")
    synced_by_id: Mapped[int | None] = col(ForeignKey("users.id"))
    created: Mapped[datetime] = col(default=now)
    updated: Mapped[datetime] = col(default=now, onupdate=now)
    __table_args__ = (
        UniqueConstraint("project_id", "requirement_id", "provider", name="uq_ext_link_req_provider"),
        UniqueConstraint("provider", "external_key", name="uq_ext_link_provider_key"),
    )


class WebhookEvent(Base):
    __tablename__ = "webhook_events"
    id: Mapped[int] = col(primary_key=True)
    provider: Mapped[str] = col(String(30), index=True)
    delivery_id: Mapped[str] = col(String(180), index=True)
    event_type: Mapped[str] = col(String(80), default="")
    status: Mapped[str] = col(String(30), default="processed")
    details: Mapped[str] = col(default="")
    received_at: Mapped[datetime] = col(default=now)
    __table_args__ = (
        UniqueConstraint("provider", "delivery_id", name="uq_webhook_provider_delivery"),
    )
