"""Initial BriefReady schema and Phase 3 versioning/integrations tables.

Revision ID: 0001_initial_schema
Revises:
Create Date: 2027-01-01
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "0001_initial_schema"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    from app.db import Base

    bind = op.get_bind()
    Base.metadata.create_all(bind=bind)

    # Safely add is_approved column if upgrading an existing pre-Phase-4 SQLite/Postgres DB
    insp = inspect(bind)
    if "project_versions" in insp.get_table_names():
        cols = {c["name"] for c in insp.get_columns("project_versions")}
        if "is_approved" not in cols:
            op.add_column(
                "project_versions",
                sa.Column("is_approved", sa.Boolean(), nullable=False, server_default=sa.false()),
            )


def downgrade() -> None:
    from app.db import Base

    Base.metadata.drop_all(bind=op.get_bind())
