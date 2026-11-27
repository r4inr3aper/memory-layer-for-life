"""Follow-ups

* ``follow_ups``: things Cooper stays on until they are finished, each with what would
  finish it, the next step, and when it next looks (ADR-061). Deleted with the user.

Revision ID: 019
Revises: 018
Create Date: 2026-11-06 23:30:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

# revision identifiers
revision: str = "019"
down_revision: str | None = "018"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "follow_ups",
        sa.Column("id", UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", UUID(as_uuid=True), nullable=False),
        sa.Column("thread_id", UUID(as_uuid=True), nullable=True),
        sa.Column("title", sa.String(120), nullable=False),
        sa.Column("waiting_for", sa.Text(), nullable=False),
        sa.Column("next_step", sa.Text(), nullable=False),
        sa.Column("latest", sa.Text(), nullable=True),
        sa.Column("status", sa.String(10), server_default="open", nullable=False),
        sa.Column("check_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("checks", sa.Integer(), server_default="0", nullable=False),
        sa.Column("closed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_follow_ups")),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["app_users.id"],
            name=op.f("fk_follow_ups_user_id_app_users"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["thread_id"],
            ["chat_threads.id"],
            name=op.f("fk_follow_ups_thread_id_chat_threads"),
            ondelete="SET NULL",
        ),
        sa.CheckConstraint(
            "status IN ('open','done','dropped')", name=op.f("ck_follow_ups_valid_status")
        ),
        sa.CheckConstraint("length(title) > 0", name=op.f("ck_follow_ups_non_empty_title")),
        sa.CheckConstraint(
            "(status = 'open') = (check_at IS NOT NULL)",
            name=op.f("ck_follow_ups_open_has_next_check"),
        ),
        sa.CheckConstraint(
            "(status = 'open') = (closed_at IS NULL)", name=op.f("ck_follow_ups_closed_has_time")
        ),
    )
    op.create_index(
        "ix_follow_ups_due",
        "follow_ups",
        ["check_at"],
        postgresql_where=sa.text("status = 'open'"),
    )
    op.create_index("ix_follow_ups_user_id_status", "follow_ups", ["user_id", "status"])
    # Revision 005: every table denies everyone but its owner.
    op.execute("ALTER TABLE follow_ups ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    op.drop_table("follow_ups")
