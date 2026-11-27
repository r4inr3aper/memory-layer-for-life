import uuid
from datetime import time

from sqlalchemy import CheckConstraint, ForeignKey, Index, String, Time
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, UpdateTimestampMixin, UUIDMixin


class UsualBlock(Base, UUIDMixin, UpdateTimestampMixin):
    """A part of the user's normal week: a label, local times, and weekdays (ADR-079)."""

    __tablename__ = "usual_blocks"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("app_users.id", ondelete="CASCADE"), nullable=False
    )
    label: Mapped[str] = mapped_column(String(40), nullable=False)
    starts_at: Mapped[time] = mapped_column(Time, nullable=False)
    ends_at: Mapped[time] = mapped_column(Time, nullable=False)
    # `app.domain.enums.Weekday` values.
    weekdays: Mapped[list[str]] = mapped_column(JSONB, nullable=False)

    __table_args__ = (
        CheckConstraint("length(label) > 0", name="non_empty_label"),
        CheckConstraint("ends_at > starts_at", name="ends_after_start"),
        Index("ix_usual_blocks_user_id", "user_id"),
    )
