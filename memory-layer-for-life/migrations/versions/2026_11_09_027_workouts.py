"""Workouts

Gym comes back as its own tab (ADR-077), recorded in full: ``workouts`` is one day's
training, ``workout_sets`` each set as it was done (reps, kilos, effort, time, distance),
and ``body_weights`` what the user weighed. Each is the owner's alone, like every table.

Revision ID: 027
Revises: 026
Create Date: 2026-11-09 18:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

# revision identifiers
revision: str = "027"
down_revision: str | None = "026"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _times() -> list[sa.Column[object]]:
    return [
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    ]


def upgrade() -> None:
    op.create_table(
        "workouts",
        sa.Column("id", UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", UUID(as_uuid=True), nullable=False),
        sa.Column("performed_on", sa.Date(), nullable=False),
        sa.Column("feel", sa.String(10), nullable=True),
        sa.Column("note", sa.String(500), nullable=True),
        sa.Column("source", sa.String(10), nullable=False),
        *_times(),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_workouts")),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["app_users.id"],
            name=op.f("fk_workouts_user_id_app_users"),
            ondelete="CASCADE",
        ),
        sa.UniqueConstraint("user_id", "performed_on", name="uq_workouts_user_id_performed_on"),
        sa.CheckConstraint(
            "feel IS NULL OR feel IN ('strong','okay','rough')",
            name=op.f("ck_workouts_valid_feel"),
        ),
        sa.CheckConstraint("source IN ('app','chat')", name=op.f("ck_workouts_valid_source")),
    )
    op.create_table(
        "workout_sets",
        sa.Column("id", UUID(as_uuid=True), nullable=False),
        sa.Column("workout_id", UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", UUID(as_uuid=True), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("exercise_key", sa.String(80), nullable=False),
        sa.Column("exercise_name", sa.String(80), nullable=False),
        sa.Column("reps", sa.Integer(), nullable=True),
        sa.Column("weight_kg", sa.Numeric(6, 2), nullable=True),
        sa.Column("rpe", sa.Numeric(3, 1), nullable=True),
        sa.Column("duration_seconds", sa.Integer(), nullable=True),
        sa.Column("distance_m", sa.Integer(), nullable=True),
        *_times(),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_workout_sets")),
        sa.ForeignKeyConstraint(
            ["workout_id"],
            ["workouts.id"],
            name=op.f("fk_workout_sets_workout_id_workouts"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["app_users.id"],
            name=op.f("fk_workout_sets_user_id_app_users"),
            ondelete="CASCADE",
        ),
        sa.CheckConstraint(
            "reps IS NOT NULL OR duration_seconds IS NOT NULL OR distance_m IS NOT NULL",
            name=op.f("ck_workout_sets_has_a_measure"),
        ),
        sa.CheckConstraint(
            "reps IS NULL OR reps BETWEEN 1 AND 1000", name=op.f("ck_workout_sets_valid_reps")
        ),
        sa.CheckConstraint(
            "weight_kg IS NULL OR (weight_kg >= 0 AND weight_kg <= 1000)",
            name=op.f("ck_workout_sets_valid_weight"),
        ),
        sa.CheckConstraint(
            "rpe IS NULL OR rpe BETWEEN 1 AND 10", name=op.f("ck_workout_sets_valid_rpe")
        ),
        sa.CheckConstraint(
            "duration_seconds IS NULL OR duration_seconds BETWEEN 1 AND 86400",
            name=op.f("ck_workout_sets_valid_duration"),
        ),
        sa.CheckConstraint(
            "distance_m IS NULL OR distance_m BETWEEN 1 AND 1000000",
            name=op.f("ck_workout_sets_valid_distance"),
        ),
        sa.CheckConstraint(
            "length(exercise_key) > 0", name=op.f("ck_workout_sets_non_empty_exercise_key")
        ),
        sa.CheckConstraint(
            "length(exercise_name) > 0", name=op.f("ck_workout_sets_non_empty_exercise_name")
        ),
    )
    op.create_index(
        "ix_workout_sets_workout_id_position", "workout_sets", ["workout_id", "position"]
    )
    op.create_index(
        "ix_workout_sets_user_id_exercise_key", "workout_sets", ["user_id", "exercise_key"]
    )
    op.create_table(
        "body_weights",
        sa.Column("id", UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", UUID(as_uuid=True), nullable=False),
        sa.Column("measured_on", sa.Date(), nullable=False),
        sa.Column("weight_kg", sa.Numeric(5, 2), nullable=False),
        *_times(),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_body_weights")),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["app_users.id"],
            name=op.f("fk_body_weights_user_id_app_users"),
            ondelete="CASCADE",
        ),
        sa.UniqueConstraint("user_id", "measured_on", name="uq_body_weights_user_id_measured_on"),
        sa.CheckConstraint(
            "weight_kg BETWEEN 20 AND 400", name=op.f("ck_body_weights_valid_weight")
        ),
    )
    # Revision 005: every table denies everyone but its owner.
    for table in ("workouts", "workout_sets", "body_weights"):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    op.drop_table("body_weights")
    op.drop_table("workout_sets")
    op.drop_table("workouts")
