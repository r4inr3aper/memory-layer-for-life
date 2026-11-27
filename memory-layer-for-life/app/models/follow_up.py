import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Integer, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, UpdateTimestampMixin, UUIDMixin
from app.db.constraints import enum_check
from app.domain.enums import FollowUpStatus


class FollowUp(Base, UUIDMixin, UpdateTimestampMixin):
    """Something Zoop stays on until it is finished (ADR-061).

    ``check_at`` is when it next looks, and an open follow-up always has one. The thread is
    where it started and where news goes; if that chat is deleted, news goes to the main
    chat. Deleted with the user.
    """

    __tablename__ = "follow_ups"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("app_users.id", ondelete="CASCADE"), nullable=False
    )
    thread_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("chat_threads.id", ondelete="SET NULL"), nullable=True
    )
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    # What would finish it, and what Zoop does next.
    waiting_for: Mapped[str] = mapped_column(Text, nullable=False)
    next_step: Mapped[str] = mapped_column(Text, nullable=False)
    # The latest thing worth knowing, shown on the Today screen.
    latest: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(
        String(10),
        nullable=False,
        default=FollowUpStatus.OPEN.value,
        server_default=FollowUpStatus.OPEN.value,
    )
    check_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    checks: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        CheckConstraint(enum_check("status", FollowUpStatus), name="valid_status"),
        CheckConstraint("length(title) > 0", name="non_empty_title"),
        CheckConstraint("(status = 'open') = (check_at IS NOT NULL)", name="open_has_next_check"),
        CheckConstraint("(status = 'open') = (closed_at IS NULL)", name="closed_has_time"),
        Index(
            "ix_follow_ups_due",
            "check_at",
            postgresql_where=text("status = 'open'"),
        ),
        Index("ix_follow_ups_user_id_status", "user_id", "status"),
    )
