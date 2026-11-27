import uuid
from collections.abc import Collection
from datetime import datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import new_uuid
from app.domain.enums import MemoryStatus, MemoryType
from app.domain.mind import MAX_THOUGHTS, THOUGHT_TYPES
from app.models.memory import Memory, is_sensitive
from app.models.mind_map import MindMap


class MindRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def thoughts(self, user_id: uuid.UUID) -> list[Memory]:
        """The user's most recent thoughts, oldest first, sensitive ones never."""
        rows = await self._session.scalars(
            select(Memory)
            .where(
                Memory.owner_id == user_id,
                Memory.memory_type.in_([kind.value for kind in THOUGHT_TYPES]),
                Memory.status.in_([MemoryStatus.ACTIVE.value, MemoryStatus.PROPOSED.value]),
                ~is_sensitive(),
            )
            .order_by(Memory.created_at.desc(), Memory.id.desc())
            .limit(MAX_THOUGHTS)
        )
        return list(reversed(list(rows)))

    async def thoughts_by_id(
        self, user_id: uuid.UUID, ids: Collection[uuid.UUID]
    ) -> dict[uuid.UUID, Memory]:
        """These thoughts, leaving out any that are gone, sensitive, or not thoughts."""
        if not ids:
            return {}
        rows = await self._session.scalars(
            select(Memory).where(
                Memory.owner_id == user_id,
                Memory.id.in_(ids),
                Memory.memory_type.in_([kind.value for kind in THOUGHT_TYPES]),
                Memory.status.in_([MemoryStatus.ACTIVE.value, MemoryStatus.PROPOSED.value]),
                ~is_sensitive(),
            )
        )
        return {memory.id: memory for memory in rows}

    async def private_feelings(self, user_id: uuid.UUID) -> int:
        """How many reflections are marked sensitive; the count is all that leaves here."""
        found = await self._session.scalar(
            select(func.count())
            .select_from(Memory)
            .where(
                Memory.owner_id == user_id,
                Memory.memory_type == MemoryType.REFLECTION.value,
                Memory.status.in_([MemoryStatus.ACTIVE.value, MemoryStatus.PROPOSED.value]),
                is_sensitive(),
            )
        )
        return found or 0

    async def latest(self, user_id: uuid.UUID) -> MindMap | None:
        found: MindMap | None = await self._session.scalar(
            select(MindMap).where(MindMap.user_id == user_id)
        )
        return found

    async def save(
        self,
        user_id: uuid.UUID,
        *,
        signature: str,
        thought_count: int,
        payload: dict[str, Any],
        now: datetime,
    ) -> None:
        statement = insert(MindMap).values(
            id=new_uuid(),
            user_id=user_id,
            signature=signature,
            thought_count=thought_count,
            payload=payload,
            created_at=now,
            updated_at=now,
        )
        await self._session.execute(
            statement.on_conflict_do_update(
                index_elements=[MindMap.user_id],
                set_={
                    "signature": statement.excluded.signature,
                    "thought_count": statement.excluded.thought_count,
                    "payload": statement.excluded.payload,
                    "updated_at": statement.excluded.updated_at,
                },
            )
        )
