"""Database bootstrap: creates tables, roles, permissions, and clearly labelled demo accounts."""
import json
from sqlalchemy import select
from .db import (
    ActivityLog,
    Assignment,
    Base,
    ClarificationQuestion,
    Deliverable,
    Notification,
    Permission,
    Project,
    ProjectVersion,
    Requirement,
    Role,
    RolePermission,
    Session,
    StatusHistory,
    User,
    engine,
    now,
)
from . import core, ai_engine

ROLE_DESCRIPTIONS = {
    "Admin": "Platform-wide control over users, permissions, assignments, and reports.",
    "Client": "Creates project briefs, answers clarifications, and submits for review.",
    "Project Manager": "Reviews briefs and documents, decides on acceptance, and tracks delivery.",
    "Partner": "External collaborator submitting or tracking linked projects and deliverables.",
}


def ensure_roles_and_permissions() -> None:
    """Idempotently ensure core roles, permissions, and default role_permissions exist.
    Safe to run in production even when SKIP_AUTO_SEED=1 (creates zero user accounts).
    """
    Base.metadata.create_all(engine)
    with Session() as s:
        for r in core.ROLES:
            if not s.get(Role, r):
                s.add(Role(name=r, description=ROLE_DESCRIPTIONS.get(r, "")))
        for p, (label, desc) in core.PERMISSION_META.items():
            if not s.get(Permission, p):
                s.add(Permission(name=p, label=label, description=desc))
        s.flush()
        for r, default_set in core.PERMS.items():
            existing = list(s.scalars(select(RolePermission).where(RolePermission.role_name == r)))
            if not existing:
                for p in default_set:
                    s.add(RolePermission(role_name=r, permission_name=p))
        s.commit()


def init_db(seed_demo: bool = True) -> None:
    ensure_roles_and_permissions()
    with Session() as s:
        # Ensure default Admin exists (demo/bootstrap only)
        admin = s.scalar(select(User).where(User.email == "admin@briefready.local"))
        if not admin:
            admin = User(
                email="admin@briefready.local",
                name="Platform Admin",
                role="Admin",
                expertise="Governance, Operations",
                organization="BriefReady",
                availability="Available",
                password=core.hash_password("AdminPass123!"),
            )
            s.add(admin)
            s.commit()

        if not seed_demo:
            return

        # 5. Clearly labelled demo accounts for testing all 4 roles
        demo_users = [
            ("client@briefready.local", "Demo Client", "Client", "E-Commerce Buyer", "Northstar Retail (Demo)", "Available", 4),
            ("pm@briefready.local", "Demo Manager A", "Project Manager", "Web, E-Commerce, Payments", "BriefReady Delivery", "Available", 4),
            ("pm2@briefready.local", "Demo Manager B", "Project Manager", "Mobile, Data, Cloud Architecture", "BriefReady Delivery", "Available", 3),
            ("partner@briefready.local", "Demo Partner", "Partner", "Agency & Delivery Partner", "Vector Studio (Demo)", "Available", 4),
        ]
        created_users: dict[str, User] = {}
        for email, name, role, exp, org, avail, max_w in demo_users:
            u = s.scalar(select(User).where(User.email == email))
            if not u:
                u = User(
                    email=email,
                    name=name,
                    role=role,
                    expertise=exp,
                    organization=org,
                    availability=avail,
                    max_workload=max_w,
                    password=core.hash_password("DemoPass123!"),
                )
                s.add(u)
                s.flush()
                s.add(ActivityLog(actor_id=admin.id, action="Demo account registered", details=f"{name} ({role})"))
            created_users[email] = u
        s.commit()

        # 6. Only seed sample demo projects if DB is completely empty
        if s.scalar(select(Project).limit(1)):
            return

        client = created_users["client@briefready.local"]
        pm = created_users["pm@briefready.local"]
        partner = created_users["partner@briefready.local"]

        # Sample Project 1: Clarification Required (e-commerce example from prompt)
        res1 = ai_engine.analyse_project(
            name="Demo: E-Commerce Storefront Redesign",
            desc="I need an e-commerce website that is modern, fast and supports payments. Customers should browse products and check out without hassle.",
            obj="Increase online sales conversion by launching a responsive storefront.",
            aud="",
            deliv="Web storefront, admin order view",
            date="",
            budget="$18,000 - $25,000",
        )
        p1 = Project(
            owner_id=client.id,
            partner_id=partner.id,
            pref_id=pm.id,
            name="Demo: E-Commerce Storefront Redesign",
            cat="E-Commerce",
            desc="I need an e-commerce website that is modern, fast and supports payments. Customers should browse products and check out without hassle.",
            obj="Increase online sales conversion by launching a responsive storefront.",
            aud="",
            deliv="Web storefront, admin order view",
            date="",
            budget="$18,000 - $25,000",
            links="https://example.com/reference-store (demo placeholder)",
            notes="Sample project created in demonstration mode.",
            status="Clarification Required",
            ai_mode=res1.mode,
            ai_summary=res1.summary,
            ai_keywords_json=json.dumps([k.model_dump() for k in res1.keywords]),
            ai_pipeline_json=json.dumps([st.model_dump() for st in res1.pipeline]),
            ai_last_run=now(),
        )
        s.add(p1)
        s.flush()
        for r in res1.requirements:
            req = Requirement(project_id=p1.id, **r.model_dump())
            s.add(req)
            s.flush()
            if r.q:
                s.add(ClarificationQuestion(project_id=p1.id, requirement_id=req.id, question=r.q, category=r.cat))
        s.add(StatusHistory(project_id=p1.id, status="Draft", note="Created (demo)", actor_id=client.id))
        s.add(StatusHistory(project_id=p1.id, status="Clarification Required", note="AI demo analysis flagged missing/ambiguous items", actor_id=client.id))
        s.add(ProjectVersion(project_id=p1.id, version_num=1, snapshot_json=json.dumps({"name": p1.name, "desc": p1.desc, "status": p1.status}), note="Initial demo draft", actor_id=client.id))
        s.add(Deliverable(project_id=p1.id, title="Wireframes & UI Kit", description="Responsive checkout and catalogue screens", status="In Progress", updated_by_id=partner.id))
        s.add(Deliverable(project_id=p1.id, title="Payment Gateway Integration", description="Gateway TBD after client clarification", status="Pending", updated_by_id=partner.id))
        s.add(ActivityLog(actor_id=client.id, action="Project created (demo)", project_id=p1.id, details=p1.name))
        s.add(Notification(user_id=client.id, project_id=p1.id, title="Clarifications needed", text=f"{p1.name} has open AI clarification questions to answer."))

        # Sample Project 2: Under Project Manager Review
        res2 = ai_engine.analyse_project(
            name="Demo: Partner Onboarding Portal",
            desc="Build a B2B SaaS partner portal with user accounts, role permissions, document upload, analytics dashboard, and automated email notifications. Security compliance must follow SOC 2 practices.",
            obj="Reduce manual partner onboarding time from 2 weeks to 2 days.",
            aud="External agency partners and internal operations managers.",
            deliv="Web app, REST API documentation, admin guide",
            date="2027-03-15",
            budget="$30,000 - $45,000",
        )
        p2 = Project(
            owner_id=partner.id,
            partner_id=partner.id,
            pm_id=pm.id,
            pref_id=pm.id,
            name="Demo: Partner Onboarding Portal",
            cat="B2B SaaS",
            desc="Build a B2B SaaS partner portal with user accounts, role permissions, document upload, analytics dashboard, and automated email notifications. Security compliance must follow SOC 2 practices.",
            obj="Reduce manual partner onboarding time from 2 weeks to 2 days.",
            aud="External agency partners and internal operations managers.",
            deliv="Web app, REST API documentation, admin guide",
            date="2027-03-15",
            budget="$30,000 - $45,000",
            links="",
            notes="Submitted by Demo Partner for PM review.",
            status="Under Project Manager Review",
            submitted=now(),
            ai_mode=res2.mode,
            ai_summary=res2.summary,
            ai_keywords_json=json.dumps([k.model_dump() for k in res2.keywords]),
            ai_pipeline_json=json.dumps([st.model_dump() for st in res2.pipeline]),
            ai_last_run=now(),
        )
        s.add(p2)
        s.flush()
        for r in res2.requirements:
            # Never auto-confirm an item that has an unanswered clarification question.
            should_confirm = r.conf == "High" and not r.q and r.src != "Missing from project brief fields."
            req = Requirement(project_id=p2.id, **r.model_dump(), state="confirmed" if should_confirm else "pending")
            s.add(req)
            s.flush()
            if r.q:
                s.add(ClarificationQuestion(project_id=p2.id, requirement_id=req.id, question=r.q, category=r.cat))
        s.add(Assignment(project_id=p2.id, user_id=pm.id, kind="pm", by_id=admin.id))
        s.add(StatusHistory(project_id=p2.id, status="Draft", note="Created (demo)", actor_id=partner.id))
        s.add(StatusHistory(project_id=p2.id, status="Ready for Review", note="Submitted for review", actor_id=partner.id))
        s.add(StatusHistory(project_id=p2.id, status="Under Project Manager Review", note="Assigned to Demo Manager A", actor_id=admin.id))
        s.add(ProjectVersion(project_id=p2.id, version_num=1, snapshot_json=json.dumps({"name": p2.name, "desc": p2.desc, "status": p2.status}), note="Submitted version", actor_id=partner.id))
        s.add(Deliverable(project_id=p2.id, title="Discovery & Architecture Brief", description="System architecture and role matrix", due_date="2027-01-20", status="Pending", updated_by_id=pm.id))
        s.add(ActivityLog(actor_id=partner.id, action="Project submitted (demo)", project_id=p2.id, details=p2.name))
        s.add(ActivityLog(actor_id=admin.id, action="Manager assigned (demo)", project_id=p2.id, details=f"{pm.name} assigned to {p2.name}"))
        s.add(Notification(user_id=pm.id, project_id=p2.id, title="New review request", text=f"{p2.name} is assigned to you for Project Manager review."))
        s.commit()
