"""On it: the follow-ups a user has, as the app and the assistant see them (ADR-061).

The checks themselves run in ``app.services.follow_up_runs``.
"""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Final

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.clock import Clock, utc_now
from app.db.base import new_uuid
from app.db.session import transaction
from app.domain.enums import FollowUpStatus
from app.domain.errors import FollowUpLimitError, RecordNotFoundError
from app.domain.follow_ups import DEFAULT_CHECK_DAYS, MAX_OPEN, next_check_at
from app.domain.principal import Principal
from app.models.follow_up import FollowUp
from app.repositories.follow_up_repository import FollowUpRepository
from app.repositories.user_repository import UserRepository
from app.services.life_state import user_timezone

LIST_LIMIT: Final = 50


@dataclass(frozen=True, slots=True)
class NewFollowUp:
    title: str
    waiting_for: str
    next_step: str
    check_in_days: int = DEFAULT_CHECK_DAYS
    thread_id: uuid.UUID | None = None


@dataclass(frozen=True, slots=True)
class FollowUpChange:
    """What an update changes. Nothing given leaves a value as it is."""

    status: FollowUpStatus | None = None
    latest: str | None = None
    next_step: str | None = None
    check_in_days: int | None = None


class FollowUpService:
    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        *,
        default_timezone: str,
        clock: Clock = utc_now,
    ) -> None:
        self._session_factory = session_factory
        self._default_timezone = default_timezone
        self._clock = clock

    async def start(self, principal: Principal, new: NewFollowUp) -> FollowUp:
        now = self._clock()
        async with transaction(self._session_factory) as session:
            follow_ups = FollowUpRepository(session)
            if await follow_ups.open_count(principal.id) >= MAX_OPEN:
                raise FollowUpLimitError(
                    f"{MAX_OPEN} things are already open. Finish or drop one first."
                )
            user = await UserRepository(session).get(principal.id)
            zone = user_timezone(user, self._default_timezone)
            follow_up = FollowUp(
                id=new_uuid(),
                user_id=principal.id,
                thread_id=new.thread_id,
                title=new.title,
                waiting_for=new.waiting_for,
                next_step=new.next_step,
                status=FollowUpStatus.OPEN.value,
                check_at=next_check_at(now, new.check_in_days, zone),
                checks=0,
                created_at=now,
                updated_at=now,
            )
            follow_ups.add(follow_up)
            return follow_up

    async def list_for(self, principal: Principal) -> Sequence[FollowUp]:
        async with self._session_factory() as session:
            return await FollowUpRepository(session).list_for(principal.id, limit=LIST_LIMIT)

    async def reopen(self, principal: Principal, follow_up_id: uuid.UUID) -> FollowUp:
        """Undoes a close: Zoop goes back to checking."""
        now = self._clock()
        async with transaction(self._session_factory) as session:
            follow_up = await FollowUpRepository(session).get_owned(
                principal.id, follow_up_id, for_update=True
            )
            if follow_up is None:
                raise RecordNotFoundError("Follow-up", str(follow_up_id))
            user = await UserRepository(session).get(principal.id)
            zone = user_timezone(user, self._default_timezone)
            follow_up.status = FollowUpStatus.OPEN.value
            follow_up.closed_at = None
            follow_up.check_at = next_check_at(now, DEFAULT_CHECK_DAYS, zone)
            follow_up.updated_at = now
            return follow_up

    async def change(
        self, principal: Principal, follow_up_id: uuid.UUID, change: FollowUpChange
    ) -> FollowUp:
        now = self._clock()
        async with transaction(self._session_factory) as session:
            follow_up = await FollowUpRepository(session).get_owned(
                principal.id, follow_up_id, for_update=True
            )
            if follow_up is None:
                raise RecordNotFoundError("Follow-up", str(follow_up_id))
            if change.latest is not None:
                follow_up.latest = change.latest
            if change.next_step is not None:
                follow_up.next_step = change.next_step
            if change.status is not None and change.status is not FollowUpStatus.OPEN:
                follow_up.status = change.status.value
                follow_up.check_at = None
                follow_up.closed_at = now
            elif change.check_in_days is not None and follow_up.check_at is not None:
                user = await UserRepository(session).get(principal.id)
                zone = user_timezone(user, self._default_timezone)
                follow_up.check_at = next_check_at(now, change.check_in_days, zone)
            follow_up.updated_at = now
            return follow_up
