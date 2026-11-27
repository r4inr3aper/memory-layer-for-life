"""Analytics events

* ``analytics_events``: what people do in the app, by event name, screen, and short
  properties from the app's own vocabulary, never what they wrote (ADR-066). The id comes
  from the device, so a batch sent twice is stored once. Deleted with the user.

Revision ID: 021
Revises: 020
Create Date: 2026-11-07 21:30:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB, UUID

# revision identifiers
revision: str = "021"
down_revision: str | None = "020"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "analytics_events",
        sa.Column("id", UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", UUID(as_uuid=True), nullable=True),
        sa.Column("install_id", sa.String(64), nullable=False),
        sa.Column("session_id", sa.String(64), nullable=False),
        sa.Column("name", sa.String(64), nullable=False),
        sa.Column("screen", sa.String(80), nullable=True),
        sa.Column("properties", JSONB(), nullable=False),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("received_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("app_version", sa.String(32), nullable=False),
        sa.Column("build", sa.String(32), nullable=True),
        sa.Column("platform", sa.String(16), nullable=False),
        sa.Column("os_version", sa.String(32), nullable=True),
        sa.Column("device", sa.String(64), nullable=True),
        sa.Column("locale", sa.String(35), nullable=True),
        sa.Column("timezone", sa.String(64), nullable=True),
        sa.Column("network", sa.String(32), nullable=True),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_analytics_events")),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["app_users.id"],
            name=op.f("fk_analytics_events_user_id_app_users"),
            ondelete="CASCADE",
        ),
    )
    op.create_index("ix_analytics_events_occurred_at", "analytics_events", ["occurred_at"])
    op.create_index(
        "ix_analytics_events_name_occurred_at", "analytics_events", ["name", "occurred_at"]
    )
    op.create_index(
        "ix_analytics_events_user_id_occurred_at", "analytics_events", ["user_id", "occurred_at"]
    )
    op.create_index(
        "ix_analytics_events_install_id_occurred_at",
        "analytics_events",
        ["install_id", "occurred_at"],
    )
    # Revision 005: every table denies everyone but its owner.
    op.execute("ALTER TABLE analytics_events ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    op.drop_table("analytics_events")
