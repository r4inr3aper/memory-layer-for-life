import uuid
from datetime import date

from sqlalchemy import Date, ForeignKey, Index, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, UpdateTimestampMixin, UUIDMixin


class Channel(Base, UUIDMixin, UpdateTimestampMixin):
    """A feed the user described, filled from the web each day (ADR-070). Deleted with them."""

    __tablename__ = "channels"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("app_users.id", ondelete="CASCADE"), nullable=False
    )
    prompt: Mapped[str] = mapped_column(String(280), nullable=False)
    title: Mapped[str] = mapped_column(String(40), nullable=False)
    queries: Mapped[list[str]] = mapped_column(JSONB, nullable=False, default=list)
    # The day today's cards were made for; the cards of earlier days are replaced.
    filled_on: Mapped[date | None] = mapped_column(Date, nullable=True)

    __table_args__ = (Index("ix_channels_user_id", "user_id"),)


class ChannelCard(Base, UUIDMixin, UpdateTimestampMixin):
    """One card of a channel's day: short, and linked to the page it rests on (ADR-070)."""

    __tablename__ = "channel_cards"

    channel_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("channels.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("app_users.id", ondelete="CASCADE"), nullable=False
    )
    day: Mapped[date] = mapped_column(Date, nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    title: Mapped[str] = mapped_column(String(80), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    url: Mapped[str] = mapped_column(Text, nullable=False)
    source_title: Mapped[str | None] = mapped_column(Text, nullable=True)
    site: Mapped[str] = mapped_column(String(255), nullable=False)

    __table_args__ = (Index("ix_channel_cards_channel_id_day", "channel_id", "day"),)
