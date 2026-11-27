"""Mind maps

* ``mind_maps``: the latest reading of a user's thoughts together, one row per user, holding
  only what passed the checks in ``app.domain.mind``, by memory id. Deleted with the user.
* ``llm_calls``: the operation ``synthesis`` (reading the thoughts together). ADR-063.

Revision ID: 020
Revises: 019
Create Date: 2026-11-07 20:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB, UUID

# revision identifiers
revision: str = "020"
down_revision: str | None = "019"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_OPERATIONS_014 = (
    "'extraction','judge','connection_check','chat','scheduled_task','embedding','rerank',"
    "'transcription'"
)


def _replace_check(table: str, name: str, expression: str) -> None:
    op.drop_constraint(op.f(name), table, type_="check")
    op.create_check_constraint(op.f(name), table, expression)


def upgrade() -> None:
    op.create_table(
        "mind_maps",
        sa.Column("id", UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", UUID(as_uuid=True), nullable=False),
        sa.Column("signature", sa.String(64), nullable=False),
        sa.Column("thought_count", sa.Integer(), nullable=False),
        sa.Column("payload", JSONB(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_mind_maps")),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["app_users.id"],
            name=op.f("fk_mind_maps_user_id_app_users"),
            ondelete="CASCADE",
        ),
        sa.UniqueConstraint("user_id", name=op.f("uq_mind_maps_user_id")),
    )
    # Revision 005: every table denies everyone but its owner.
    op.execute("ALTER TABLE mind_maps ENABLE ROW LEVEL SECURITY")
    _replace_check(
        "llm_calls",
        "ck_llm_calls_valid_operation",
        f"operation IN ({_OPERATIONS_014},'synthesis')",
    )


def downgrade() -> None:
    op.execute("DELETE FROM llm_calls WHERE operation = 'synthesis'")
    _replace_check("llm_calls", "ck_llm_calls_valid_operation", f"operation IN ({_OPERATIONS_014})")
    op.drop_table("mind_maps")
