"""Move events

* ``move_events``: what a user did with a card of their daily hand, one row per user, day,
  and card, deleted with the user. The cards themselves come from ``app/moves/library.yaml``
  and the user's own records, so no table holds them (ADR-060).

Revision ID: 018
Revises: 017
Create Date: 2026-11-06 23:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

# revision identifiers
revision: str = "018"
down_revision: str | None = "017"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_KINDS = "'spark','wander','taste','pause','person','idea','useful'"
_ACTIONS = "'played','skipped'"


def upgrade() -> None:
    op.create_table(
        "move_events",
        sa.Column("id", UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", UUID(as_uuid=True), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("move_id", sa.String(80), nullable=False),
        sa.Column("kind", sa.String(10), nullable=False),
        sa.Column("action", sa.String(10), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_move_events")),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["app_users.id"],
            name=op.f("fk_move_events_user_id_app_users"),
            ondelete="CASCADE",
        ),
        sa.UniqueConstraint("user_id", "day", "move_id", name=op.f("uq_move_events_user_id")),
        sa.CheckConstraint(f"kind IN ({_KINDS})", name=op.f("ck_move_events_valid_kind")),
        sa.CheckConstraint(f"action IN ({_ACTIONS})", name=op.f("ck_move_events_valid_action")),
        sa.CheckConstraint("length(move_id) > 0", name=op.f("ck_move_events_non_empty_move_id")),
    )
    op.create_index("ix_move_events_user_id_day", "move_events", ["user_id", "day"])
    # Revision 005: every table denies everyone but its owner.
    op.execute("ALTER TABLE move_events ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    op.drop_table("move_events")
