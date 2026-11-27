import uuid
from datetime import date
from decimal import Decimal

from sqlalchemy import (
    CheckConstraint,
    Date,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, UpdateTimestampMixin, UUIDMixin
from app.db.constraints import enum_check, nullable_enum_check
from app.domain.enums import WorkoutFeel, WorkoutSource


class Workout(Base, UUIDMixin, UpdateTimestampMixin):
    """One day's training (ADR-077). Anything logged that day, in the app or in chat, is the
    same session. Kept with the account when it is closed (ADR-076)."""

    __tablename__ = "workouts"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("app_users.id", ondelete="CASCADE"), nullable=False
    )
    performed_on: Mapped[date] = mapped_column(Date, nullable=False)
    feel: Mapped[str | None] = mapped_column(String(10), nullable=True)
    note: Mapped[str | None] = mapped_column(String(500), nullable=True)
    source: Mapped[str] = mapped_column(String(10), nullable=False)

    sets: Mapped[list["WorkoutSet"]] = relationship(
        "WorkoutSet",
        back_populates="workout",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="WorkoutSet.position",
    )

    __table_args__ = (
        UniqueConstraint("user_id", "performed_on", name="uq_workouts_user_id_performed_on"),
        CheckConstraint(nullable_enum_check("feel", WorkoutFeel), name="valid_feel"),
        CheckConstraint(enum_check("source", WorkoutSource), name="valid_source"),
    )


class WorkoutSet(Base, UUIDMixin, UpdateTimestampMixin):
    """One set as it was done. Weights are kilos; a set has reps, a time, or a distance."""

    __tablename__ = "workout_sets"

    workout_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("workouts.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("app_users.id", ondelete="CASCADE"), nullable=False
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    # The one spelling history is grouped by, and the name as shown.
    exercise_key: Mapped[str] = mapped_column(String(80), nullable=False)
    exercise_name: Mapped[str] = mapped_column(String(80), nullable=False)
    reps: Mapped[int | None] = mapped_column(Integer, nullable=True)
    weight_kg: Mapped[Decimal | None] = mapped_column(Numeric(6, 2), nullable=True)
    rpe: Mapped[Decimal | None] = mapped_column(Numeric(3, 1), nullable=True)
    duration_seconds: Mapped[int | None] = mapped_column(Integer, nullable=True)
    distance_m: Mapped[int | None] = mapped_column(Integer, nullable=True)

    workout: Mapped[Workout] = relationship("Workout", back_populates="sets")

    __table_args__ = (
        CheckConstraint(
            "reps IS NOT NULL OR duration_seconds IS NOT NULL OR distance_m IS NOT NULL",
            name="has_a_measure",
        ),
        CheckConstraint("reps IS NULL OR reps BETWEEN 1 AND 1000", name="valid_reps"),
        CheckConstraint(
            "weight_kg IS NULL OR (weight_kg >= 0 AND weight_kg <= 1000)", name="valid_weight"
        ),
        CheckConstraint("rpe IS NULL OR rpe BETWEEN 1 AND 10", name="valid_rpe"),
        CheckConstraint(
            "duration_seconds IS NULL OR duration_seconds BETWEEN 1 AND 86400",
            name="valid_duration",
        ),
        CheckConstraint(
            "distance_m IS NULL OR distance_m BETWEEN 1 AND 1000000", name="valid_distance"
        ),
        CheckConstraint("length(exercise_key) > 0", name="non_empty_exercise_key"),
        CheckConstraint("length(exercise_name) > 0", name="non_empty_exercise_name"),
        Index("ix_workout_sets_workout_id_position", "workout_id", "position"),
        Index("ix_workout_sets_user_id_exercise_key", "user_id", "exercise_key"),
    )


class BodyWeight(Base, UUIDMixin, UpdateTimestampMixin):
    """What the user weighed on a day, in kilos."""

    __tablename__ = "body_weights"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("app_users.id", ondelete="CASCADE"), nullable=False
    )
    measured_on: Mapped[date] = mapped_column(Date, nullable=False)
    weight_kg: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False)

    __table_args__ = (
        UniqueConstraint("user_id", "measured_on", name="uq_body_weights_user_id_measured_on"),
        CheckConstraint("weight_kg BETWEEN 20 AND 400", name="valid_weight"),
    )
