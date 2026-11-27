import uuid
from typing import Any

from sqlalchemy import ForeignKey, Integer, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, UpdateTimestampMixin, UUIDMixin


class MindMap(Base, UUIDMixin, UpdateTimestampMixin):
    """The latest reading of a user's thoughts together, behind "Your mind" (ADR-063).

    One row per user, replaced each time the thoughts change. ``payload`` holds only what
    passed the checks in ``app.domain.mind``, by memory id; the words of the thoughts stay in
    the memories, so deleting one takes it out of the map too. ``signature`` is of the
    thoughts that were read, to tell when they have changed. Deleted with the user.
    """

    __tablename__ = "mind_maps"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("app_users.id", ondelete="CASCADE"), nullable=False, unique=True
    )
    signature: Mapped[str] = mapped_column(String(64), nullable=False)
    thought_count: Mapped[int] = mapped_column(Integer, nullable=False)
    payload: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
