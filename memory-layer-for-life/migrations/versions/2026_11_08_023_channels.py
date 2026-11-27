"""Channels

* ``channels``: a feed the user described in their own words, with the searches that fill
  it and the day it was last filled (ADR-070). Deleted with the user.
* ``channel_cards``: a day's cards of a channel, each linked to the page it rests on.

Revision ID: 023
Revises: 022
Create Date: 2026-11-08 06:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB, UUID

# revision identifiers
revision: str = "023"
down_revision: str | None = "022"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "channels",
        sa.Column("id", UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", UUID(as_uuid=True), nullable=False),
        sa.Column("prompt", sa.String(280), nullable=False),
        sa.Column("title", sa.String(40), nullable=False),
        sa.Column("queries", JSONB(), nullable=False),
        sa.Column("filled_on", sa.Date(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_channels")),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["app_users.id"],
            name=op.f("fk_channels_user_id_app_users"),
            ondelete="CASCADE",
        ),
    )
    op.create_index("ix_channels_user_id", "channels", ["user_id"])
    op.create_table(
        "channel_cards",
        sa.Column("id", UUID(as_uuid=True), nullable=False),
        sa.Column("channel_id", UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", UUID(as_uuid=True), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(80), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("url", sa.Text(), nullable=False),
        sa.Column("source_title", sa.Text(), nullable=True),
        sa.Column("site", sa.String(255), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_channel_cards")),
        sa.ForeignKeyConstraint(
            ["channel_id"],
            ["channels.id"],
            name=op.f("fk_channel_cards_channel_id_channels"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["app_users.id"],
            name=op.f("fk_channel_cards_user_id_app_users"),
            ondelete="CASCADE",
        ),
    )
    op.create_index("ix_channel_cards_channel_id_day", "channel_cards", ["channel_id", "day"])
    # Revision 005: every table denies everyone but its owner.
    op.execute("ALTER TABLE channels ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE channel_cards ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    op.drop_table("channel_cards")
    op.drop_table("channels")
