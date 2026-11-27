import uuid
from datetime import date
from typing import Any

from sqlalchemy import Date, ForeignKey, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, UpdateTimestampMixin, UUIDMixin


class DayPlan(Base, UUIDMixin, UpdateTimestampMixin):
    """A date that differs from the usual week (ADR-080). No blocks means free all day."""

    __tablename__ = "day_plans"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("app_users.id", ondelete="CASCADE"), nullable=False
    )
    day: Mapped[date] = mapped_column(Date, nullable=False)
    # [{"label": "Dentist", "start": "11:00", "end": "12:00"}]
    blocks: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, nullable=False)

    __table_args__ = (UniqueConstraint("user_id", "day", name="uq_day_plans_user_id_day"),)
