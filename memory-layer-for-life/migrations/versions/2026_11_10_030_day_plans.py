"""One day that differs from the usual week

``day_plans``: a holiday, or a day with its own hours (ADR-080). It replaces the usual week
for that date only.

Revision ID: 030
Revises: 029
Create Date: 2026-11-10 08:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB, UUID

# revision identifiers
revision: str = "030"
down_revision: str | None = "029"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "day_plans",
        sa.Column("id", UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", UUID(as_uuid=True), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("blocks", JSONB(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_day_plans")),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["app_users.id"],
            name=op.f("fk_day_plans_user_id_app_users"),
            ondelete="CASCADE",
        ),
        sa.UniqueConstraint("user_id", "day", name="uq_day_plans_user_id_day"),
    )
    # Revision 005: every table denies everyone but its owner.
    op.execute("ALTER TABLE day_plans ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    op.drop_table("day_plans")
