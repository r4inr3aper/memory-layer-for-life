import uuid
from datetime import date

from sqlalchemy import CheckConstraint, Date, ForeignKey, Index, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, UpdateTimestampMixin, UUIDMixin
from app.db.constraints import enum_check
from app.domain.enums import MoveAction, MoveKind


class MoveEvent(Base, UUIDMixin, UpdateTimestampMixin):
    """What a user did with a card in their hand (ADR-060).

    One row per user, day, and card: a card once played or skipped leaves the day's hand,
    and what a person keeps skipping is dealt less. Holds no content, only the card's id
    and kind. Deleted with the user.
    """

    __tablename__ = "move_events"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("app_users.id", ondelete="CASCADE"), nullable=False
    )
    day: Mapped[date] = mapped_column(Date, nullable=False)
    move_id: Mapped[str] = mapped_column(String(80), nullable=False)
    kind: Mapped[str] = mapped_column(String(10), nullable=False)
    action: Mapped[str] = mapped_column(String(10), nullable=False)

    __table_args__ = (
        CheckConstraint(enum_check("kind", MoveKind), name="valid_kind"),
        CheckConstraint(enum_check("action", MoveAction), name="valid_action"),
        CheckConstraint("length(move_id) > 0", name="non_empty_move_id"),
        UniqueConstraint("user_id", "day", "move_id"),
        Index("ix_move_events_user_id_day", "user_id", "day"),
    )
