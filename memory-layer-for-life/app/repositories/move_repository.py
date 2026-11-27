import uuid
from collections import defaultdict
from datetime import date, datetime

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import new_uuid
from app.domain.enums import MoveAction, MoveKind
from app.models.move_event import MoveEvent


class MoveRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def actions_on(self, user_id: uuid.UUID, day: date) -> dict[str, MoveAction]:
        """What the user did today, by card."""
        rows = await self._session.execute(
            select(MoveEvent.move_id, MoveEvent.action).where(
                MoveEvent.user_id == user_id, MoveEvent.day == day
            )
        )
        return {move_id: MoveAction(action) for move_id, action in rows}

    async def record(
        self,
        user_id: uuid.UUID,
        *,
        day: date,
        move_id: str,
        kind: MoveKind,
        action: MoveAction,
        now: datetime,
    ) -> None:
        statement = insert(MoveEvent).values(
            id=new_uuid(),
            user_id=user_id,
            day=day,
            move_id=move_id,
            kind=kind.value,
            action=action.value,
            created_at=now,
            updated_at=now,
        )
        await self._session.execute(
            statement.on_conflict_do_update(
                index_elements=[MoveEvent.user_id, MoveEvent.day, MoveEvent.move_id],
                set_={"action": statement.excluded.action, "updated_at": now},
            )
        )

    async def counts_since(
        self, user_id: uuid.UUID, since: date
    ) -> dict[MoveKind, dict[MoveAction, int]]:
        """How often each kind was played and skipped."""
        rows = await self._session.execute(
            select(MoveEvent.kind, MoveEvent.action, func.count())
            .where(MoveEvent.user_id == user_id, MoveEvent.day >= since)
            .group_by(MoveEvent.kind, MoveEvent.action)
        )
        counts: dict[MoveKind, dict[MoveAction, int]] = defaultdict(dict)
        for kind, action, total in rows:
            counts[MoveKind(kind)][MoveAction(action)] = total
        return dict(counts)

    async def has_played(self, user_id: uuid.UUID) -> bool:
        found = await self._session.scalar(
            select(MoveEvent.id)
            .where(MoveEvent.user_id == user_id, MoveEvent.action == MoveAction.PLAYED.value)
            .limit(1)
        )
        return found is not None
