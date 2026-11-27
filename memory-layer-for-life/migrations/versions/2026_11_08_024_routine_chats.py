"""Routine chats, Claude web search, and the assistant called Zoop

* ``chat_threads.kind`` gains ``routine``: each routine posts its results into a chat of its
  own (ADR-071), found by ``chat_threads.scheduled_task_id``. Deleting the routine keeps the
  chat and clears the link.
* ``llm_calls.operation`` gains ``web_search``: one search through Claude's web search tool.
* The assistant is Zoop: a name saved as "Cooper" goes back to the default, and the main
  chat's old "Main Chat" title becomes "Zoop".

Revision ID: 024
Revises: 023
Create Date: 2026-11-08 08:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

# revision identifiers
revision: str = "024"
down_revision: str | None = "023"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_OPERATIONS_020 = (
    "'extraction','judge','connection_check','chat','scheduled_task','embedding','rerank',"
    "'transcription','synthesis'"
)


def _replace_check(table: str, name: str, expression: str) -> None:
    op.drop_constraint(op.f(name), table, type_="check")
    op.create_check_constraint(op.f(name), table, expression)


def upgrade() -> None:
    _replace_check(
        "chat_threads", "ck_chat_threads_valid_kind", "kind IN ('main','side','routine')"
    )
    op.add_column("chat_threads", sa.Column("scheduled_task_id", UUID(as_uuid=True), nullable=True))
    op.create_foreign_key(
        op.f("fk_chat_threads_scheduled_task_id_scheduled_tasks"),
        "chat_threads",
        "scheduled_tasks",
        ["scheduled_task_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index(
        "uq_chat_threads_one_per_routine",
        "chat_threads",
        ["scheduled_task_id"],
        unique=True,
        postgresql_where=sa.text("scheduled_task_id IS NOT NULL"),
    )

    _replace_check(
        "llm_calls",
        "ck_llm_calls_valid_operation",
        f"operation IN ({_OPERATIONS_020},'web_search')",
    )

    op.execute("UPDATE app_users SET assistant_name = NULL WHERE assistant_name = 'Cooper'")
    op.execute("UPDATE chat_threads SET title = 'Zoop' WHERE kind = 'main' AND title = 'Main Chat'")


def downgrade() -> None:
    op.execute("UPDATE chat_threads SET title = 'Main Chat' WHERE kind = 'main' AND title = 'Zoop'")
    op.execute("DELETE FROM llm_calls WHERE operation = 'web_search'")
    _replace_check("llm_calls", "ck_llm_calls_valid_operation", f"operation IN ({_OPERATIONS_020})")
    op.drop_index("uq_chat_threads_one_per_routine", table_name="chat_threads")
    op.drop_constraint(
        op.f("fk_chat_threads_scheduled_task_id_scheduled_tasks"),
        "chat_threads",
        type_="foreignkey",
    )
    op.drop_column("chat_threads", "scheduled_task_id")
    op.execute("UPDATE chat_threads SET kind = 'side' WHERE kind = 'routine'")
    _replace_check("chat_threads", "ck_chat_threads_valid_kind", "kind IN ('main','side')")
