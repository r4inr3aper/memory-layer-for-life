"""The owner's access list, and the user's height

* ``allowed_emails``: who the owner has let in from their phone (ADR-078). It adds to
  ``ACCESS_ALLOWED_EMAILS``; a server setting cannot be removed from the app.
* ``app_users.height_cm``: asked for beside body weight in Gym (ADR-078).

Revision ID: 028
Revises: 027
Create Date: 2026-11-09 22:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

# revision identifiers
revision: str = "028"
down_revision: str | None = "027"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("app_users", sa.Column("height_cm", sa.Numeric(4, 1), nullable=True))
    op.create_check_constraint(
        op.f("ck_app_users_valid_height"),
        "app_users",
        "height_cm IS NULL OR height_cm BETWEEN 50 AND 260",
    )
    op.create_table(
        "allowed_emails",
        sa.Column("id", UUID(as_uuid=True), nullable=False),
        sa.Column("email", sa.String(320), nullable=False),
        sa.Column("added_by", UUID(as_uuid=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_allowed_emails")),
        sa.ForeignKeyConstraint(
            ["added_by"],
            ["app_users.id"],
            name=op.f("fk_allowed_emails_added_by_app_users"),
            ondelete="SET NULL",
        ),
        sa.UniqueConstraint("email", name=op.f("uq_allowed_emails_email")),
        sa.CheckConstraint("email = lower(email)", name=op.f("ck_allowed_emails_lowercase")),
    )
    # Revision 005: every table denies everyone but its owner.
    op.execute("ALTER TABLE allowed_emails ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    op.drop_table("allowed_emails")
    op.drop_constraint(op.f("ck_app_users_valid_height"), "app_users", type_="check")
    op.drop_column("app_users", "height_cm")
