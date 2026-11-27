import uuid
from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.enums import FollowUpStatus
from app.models.follow_up import FollowUp


class FollowUpRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    def add(self, follow_up: FollowUp) -> None:
        self._session.add(follow_up)

    async def get_owned(
        self, user_id: uuid.UUID, follow_up_id: uuid.UUID, *, for_update: bool = False
    ) -> FollowUp | None:
        statement = select(FollowUp).where(FollowUp.id == follow_up_id, FollowUp.user_id == user_id)
        if for_update:
            statement = statement.with_for_update()
        result: FollowUp | None = await self._session.scalar(statement)
        return result

    async def open_count(self, user_id: uuid.UUID) -> int:
        total = await self._session.scalar(
            select(func.count())
            .select_from(FollowUp)
            .where(FollowUp.user_id == user_id, FollowUp.status == FollowUpStatus.OPEN.value)
        )
        return int(total or 0)

    async def list_for(self, user_id: uuid.UUID, *, limit: int) -> Sequence[FollowUp]:
        """Open ones first, soonest check first; then the most recently finished."""
        rows = await self._session.scalars(
            select(FollowUp)
            .where(FollowUp.user_id == user_id)
            .order_by(
                (FollowUp.status == FollowUpStatus.OPEN.value).desc(),
                FollowUp.check_at.asc(),
                FollowUp.closed_at.desc(),
            )
            .limit(limit)
        )
        return rows.all()

    async def next_check_at(self) -> datetime | None:
        earliest: datetime | None = await self._session.scalar(
            select(func.min(FollowUp.check_at)).where(FollowUp.status == FollowUpStatus.OPEN.value)
        )
        return earliest

    async def lock_due(self, now: datetime, *, limit: int) -> Sequence[FollowUp]:
        """Due checks, locked; another process skips what this one holds."""
        rows = await self._session.scalars(
            select(FollowUp)
            .where(FollowUp.status == FollowUpStatus.OPEN.value, FollowUp.check_at <= now)
            .order_by(FollowUp.check_at)
            .limit(limit)
            .with_for_update(skip_locked=True)
        )
        return rows.all()
