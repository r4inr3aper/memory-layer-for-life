"""Closing a user's account (ADR-076).

Closing keeps the user's data and ends their use of the service:

1. Their connected apps are revoked in Composio first, so no third-party access outlives
   the account. An app that cannot be revoked is reported, not hidden.
2. Their row is marked closed. Their chats, memories, and everything else stay in the
   database. Schedules, follow-ups, reminders, briefs, memory capture, and push all stop.
3. Their Supabase sign-in identity is deleted, when the API holds the project's secret
   key. Signing in again afterwards starts a new, empty account. Without the key, the same
   sign-in is refused.
"""

from dataclasses import dataclass
from typing import Final

import structlog
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.clock import Clock, utc_now
from app.db.session import transaction
from app.domain.principal import Principal
from app.integrations.supabase_admin import SupabaseAdminClient
from app.models.memory import Memory
from app.repositories.memory_repository import MemoryRepository
from app.repositories.user_repository import UserRepository
from app.services.tool_connections import ToolConnectionService
from app.services.users import UserService

logger = structlog.get_logger(__name__)


@dataclass(frozen=True, slots=True)
class AccountDeletion:
    apps_disconnected: int
    apps_not_disconnected: int
    identity_deleted: bool


class AccountService:
    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        *,
        users: UserService,
        connections: ToolConnectionService,
        identity: SupabaseAdminClient | None,
        clock: Clock = utc_now,
    ) -> None:
        self._session_factory = session_factory
        self._users = users
        self._connections = connections
        self._identity = identity
        self._clock = clock

    async def delete(self, principal: Principal) -> AccountDeletion:
        removed, failed = await self._connections.revoke_all(principal)

        async with transaction(self._session_factory) as session:
            await UserRepository(session).close(principal.id, now=self._clock())
        self._users.forget(principal.id)

        identity_deleted = False
        if self._identity is not None:
            # Raises if Supabase refuses. The account is already closed.
            await self._identity.delete_user(principal.id)
            identity_deleted = True

        logger.info(
            "account_closed",
            apps_disconnected=removed,
            apps_not_disconnected=failed,
            identity_deleted=identity_deleted,
        )
        return AccountDeletion(
            apps_disconnected=removed,
            apps_not_disconnected=failed,
            identity_deleted=identity_deleted,
        )


_RAW: Final = "SELECT id FROM raw_messages WHERE owner_id = :user"
_RUNS: Final = text(
    f"SELECT id FROM processing_runs WHERE raw_message_id IN ({_RAW}) "
    f"UNION SELECT processing_run_id FROM processing_run_messages WHERE raw_message_id IN ({_RAW})"
)
_IN_RUNS: Final = "= ANY(CAST(:runs AS uuid[]))"
# Children first: most of these tables refuse to lose a row something still points at.
_START_OVER: Final = (
    # The log of what calls cost stays, holding no words; a pipeline call must name a run, so
    # one whose run is gone stops being a pipeline call.
    "UPDATE llm_calls SET processing_run_id = NULL, "
    "origin = CASE WHEN origin = 'pipeline' THEN 'other' ELSE origin END "
    f"WHERE processing_run_id {_IN_RUNS}",
    f"DELETE FROM entity_mentions WHERE raw_message_id IN ({_RAW})",
    f"DELETE FROM processing_run_events WHERE processing_run_id {_IN_RUNS}",
    f"DELETE FROM extraction_results WHERE processing_run_id {_IN_RUNS}",
    f"DELETE FROM processing_run_messages WHERE processing_run_id {_IN_RUNS}",
    f"DELETE FROM processing_runs WHERE id {_IN_RUNS}",
    "DELETE FROM raw_messages WHERE owner_id = :user",
    "UPDATE entities SET merged_into_id = NULL, status = 'active' "
    "WHERE owner_id = :user AND merged_into_id IS NOT NULL",
    "DELETE FROM entities WHERE owner_id = :user",
    "DELETE FROM chat_imports WHERE user_id = :user",
    "DELETE FROM synced_items WHERE user_id = :user",
    "DELETE FROM mind_maps WHERE user_id = :user",
    "DELETE FROM insight_feedback WHERE user_id = :user",
    "DELETE FROM chat_threads WHERE user_id = :user",
)


_COUNTS: Final = text(
    "SELECT (SELECT count(*) FROM memories WHERE owner_id = :user), "
    "(SELECT count(*) FROM chat_messages m JOIN chat_threads t ON t.id = m.thread_id "
    "WHERE t.user_id = :user), "
    "(SELECT count(*) FROM chat_threads WHERE user_id = :user), "
    "(SELECT count(*) FROM workouts WHERE user_id = :user)"
)


@dataclass(frozen=True, slots=True)
class StartOverPreview:
    memories: int
    messages: int
    chats: int
    workouts: int


class StartOverService:
    """Erase what someone told Zoop, and only that (ADR-083). Unlike closing an account, this
    is a real delete: it is what the person asked for, so an import can start clean. Their
    account, workouts, week, routines, and connected apps stay."""

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def preview(self, principal: Principal) -> StartOverPreview:
        """What the delete would take, and the training it would leave alone."""
        async with self._session_factory() as session:
            row = (await session.execute(_COUNTS, {"user": principal.id})).one()
        return StartOverPreview(*(int(value or 0) for value in row))

    async def start_over(self, principal: Principal) -> int:
        """Returns how many memories were deleted."""
        async with transaction(self._session_factory) as session:
            ids = list(
                await session.scalars(select(Memory.id).where(Memory.owner_id == principal.id))
            )
            await MemoryRepository(session).delete_memories(ids)
            runs = [str(run) for run in await session.scalars(_RUNS, {"user": principal.id})]
            for statement in _START_OVER:
                params: dict[str, object] = {}
                if ":user" in statement:
                    params["user"] = principal.id
                if ":runs" in statement:
                    params["runs"] = runs
                await session.execute(text(statement), params)
        logger.info("started_over", memories=len(ids))
        return len(ids)
