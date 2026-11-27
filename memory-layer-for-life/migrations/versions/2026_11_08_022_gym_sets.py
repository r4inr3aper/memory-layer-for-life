"""Gym sets

* ``gym_sets``: one set of one exercise as the user lifted it: reps, weight (none for
  bodyweight), the day, and whether it was logged in chat or the app (ADR-069). Deleted with
  the user.

Revision ID: 022
Revises: 021
Create Date: 2026-11-08 05:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

# revision identifiers
revision: str = "022"
down_revision: str | None = "021"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "gym_sets",
        sa.Column("id", UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", UUID(as_uuid=True), nullable=False),
        sa.Column("exercise", sa.String(80), nullable=False),
        sa.Column("reps", sa.Integer(), nullable=False),
        sa.Column("weight_kg", sa.Numeric(6, 2), nullable=True),
        sa.Column("performed_on", sa.Date(), nullable=False),
        sa.Column("logged_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("source", sa.String(10), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_gym_sets")),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["app_users.id"],
            name=op.f("fk_gym_sets_user_id_app_users"),
            ondelete="CASCADE",
        ),
        sa.CheckConstraint("reps BETWEEN 1 AND 100", name=op.f("ck_gym_sets_valid_reps")),
        sa.CheckConstraint(
            "weight_kg IS NULL OR (weight_kg >= 0 AND weight_kg <= 500)",
            name=op.f("ck_gym_sets_valid_weight"),
        ),
        sa.CheckConstraint("length(exercise) > 0", name=op.f("ck_gym_sets_non_empty_exercise")),
        sa.CheckConstraint("source IN ('chat','app')", name=op.f("ck_gym_sets_valid_source")),
    )
    op.create_index("ix_gym_sets_user_id_performed_on", "gym_sets", ["user_id", "performed_on"])
    # Revision 005: every table denies everyone but its owner.
    op.execute("ALTER TABLE gym_sets ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    op.drop_table("gym_sets")
