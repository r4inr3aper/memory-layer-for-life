"""A thread's active skill

Skills themselves are files in ``app/skills``, so no table holds them. A thread only
remembers which one it is in, so follow-up messages keep it, and until when (ADR-055).

Revision ID: 017
Revises: 016
Create Date: 2026-11-06 12:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers
revision: str = "017"
down_revision: str | None = "016"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("chat_threads", sa.Column("active_skill", sa.String(32), nullable=True))
    op.add_column(
        "chat_threads",
        sa.Column("active_skill_until", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("chat_threads", "active_skill_until")
    op.drop_column("chat_threads", "active_skill")
