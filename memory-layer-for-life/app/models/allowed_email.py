import uuid

from sqlalchemy import CheckConstraint, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, UpdateTimestampMixin, UUIDMixin


class AllowedEmail(Base, UUIDMixin, UpdateTimestampMixin):
    """Someone the owner let in from their phone (ADR-078)."""

    __tablename__ = "allowed_emails"

    email: Mapped[str] = mapped_column(String(320), nullable=False, unique=True)
    added_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("app_users.id", ondelete="SET NULL"), nullable=True
    )

    __table_args__ = (CheckConstraint("email = lower(email)", name="lowercase"),)
