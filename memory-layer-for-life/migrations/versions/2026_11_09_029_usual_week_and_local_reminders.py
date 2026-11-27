"""The usual week, and reminders the phone fires itself

* ``usual_blocks``: what a normal week looks like, such as the office from 10 to 5 on
  weekdays (ADR-079). It is what lets Today say when the user is next free.
* ``push_tokens.local_reminders``: this device schedules reminders on the phone, so the
  server must not push the same reminder to it.

Revision ID: 029
Revises: 028
Create Date: 2026-11-09 23:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB, UUID

# revision identifiers
revision: str = "029"
down_revision: str | None = "028"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "push_tokens",
        sa.Column("local_reminders", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.create_table(
        "usual_blocks",
        sa.Column("id", UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", UUID(as_uuid=True), nullable=False),
        sa.Column("label", sa.String(40), nullable=False),
        sa.Column("starts_at", sa.Time(), nullable=False),
        sa.Column("ends_at", sa.Time(), nullable=False),
        sa.Column("weekdays", JSONB(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_usual_blocks")),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["app_users.id"],
            name=op.f("fk_usual_blocks_user_id_app_users"),
            ondelete="CASCADE",
        ),
        sa.CheckConstraint("length(label) > 0", name=op.f("ck_usual_blocks_non_empty_label")),
        sa.CheckConstraint("ends_at > starts_at", name=op.f("ck_usual_blocks_ends_after_start")),
    )
    op.create_index("ix_usual_blocks_user_id", "usual_blocks", ["user_id"])
    # Revision 005: every table denies everyone but its owner.
    op.execute("ALTER TABLE usual_blocks ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    op.drop_table("usual_blocks")
    op.drop_column("push_tokens", "local_reminders")
