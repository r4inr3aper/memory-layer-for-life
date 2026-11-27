"""How the user wants their Zoop to sound

``app_users.persona`` (ADR-081). Null means the default manner.

Revision ID: 031
Revises: 030
Create Date: 2026-11-10 12:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

# revision identifiers
revision: str = "031"
down_revision: str | None = "030"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("app_users", sa.Column("persona", JSONB(), nullable=True))


def downgrade() -> None:
    op.drop_column("app_users", "persona")
