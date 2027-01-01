"""Add ExternalIssueLink, WebhookEvent, and project Jira/GitHub association columns.

Revision ID: 0002_external_issue_links
Revises: 0001_initial_schema
Create Date: 2027-01-01
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "0002_external_issue_links"
down_revision = "0001_initial_schema"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = inspect(bind)
    tables = set(insp.get_table_names())

    if "projects" in tables:
        cols = {c["name"] for c in insp.get_columns("projects")}
        if "github_repo" not in cols:
            op.add_column("projects", sa.Column("github_repo", sa.String(length=200), nullable=False, server_default=""))
        if "jira_project_key" not in cols:
            op.add_column("projects", sa.Column("jira_project_key", sa.String(length=50), nullable=False, server_default=""))

    if "external_issue_links" not in tables:
        op.create_table(
            "external_issue_links",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("project_id", sa.Integer(), sa.ForeignKey("projects.id"), nullable=False),
            sa.Column("requirement_id", sa.Integer(), sa.ForeignKey("requirements.id"), nullable=False),
            sa.Column("provider", sa.String(length=30), nullable=False),
            sa.Column("external_key", sa.String(length=120), nullable=False),
            sa.Column("external_url", sa.String(length=500), nullable=False, server_default=""),
            sa.Column("external_status", sa.String(length=60), nullable=False, server_default="Open"),
            sa.Column("synced_by_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
            sa.Column("created", sa.DateTime(timezone=True), nullable=True),
            sa.Column("updated", sa.DateTime(timezone=True), nullable=True),
            sa.UniqueConstraint("project_id", "requirement_id", "provider", name="uq_ext_link_req_provider"),
            sa.UniqueConstraint("provider", "external_key", name="uq_ext_link_provider_key"),
        )
        op.create_index("ix_external_issue_links_project_id", "external_issue_links", ["project_id"])
        op.create_index("ix_external_issue_links_requirement_id", "external_issue_links", ["requirement_id"])
        op.create_index("ix_external_issue_links_provider", "external_issue_links", ["provider"])
        op.create_index("ix_external_issue_links_external_key", "external_issue_links", ["external_key"])

    if "webhook_events" not in tables:
        op.create_table(
            "webhook_events",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("provider", sa.String(length=30), nullable=False),
            sa.Column("delivery_id", sa.String(length=180), nullable=False),
            sa.Column("event_type", sa.String(length=80), nullable=False, server_default=""),
            sa.Column("status", sa.String(length=30), nullable=False, server_default="processed"),
            sa.Column("details", sa.Text(), nullable=False, server_default=""),
            sa.Column("received_at", sa.DateTime(timezone=True), nullable=True),
            sa.UniqueConstraint("provider", "delivery_id", name="uq_webhook_provider_delivery"),
        )
        op.create_index("ix_webhook_events_provider", "webhook_events", ["provider"])
        op.create_index("ix_webhook_events_delivery_id", "webhook_events", ["delivery_id"])


def downgrade() -> None:
    bind = op.get_bind()
    insp = inspect(bind)
    tables = set(insp.get_table_names())
    if "webhook_events" in tables:
        op.drop_table("webhook_events")
    if "external_issue_links" in tables:
        op.drop_table("external_issue_links")
    if "projects" in tables:
        with op.batch_alter_table("projects") as batch_op:
            cols = {c["name"] for c in insp.get_columns("projects")}
            if "github_repo" in cols:
                batch_op.drop_column("github_repo")
            if "jira_project_key" in cols:
                batch_op.drop_column("jira_project_key")
