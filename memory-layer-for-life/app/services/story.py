"""Your story (ADR-078): the things the user told Zoop they did, as a diary of their days.

Sensitive memories stay out, and so do bulk imports: this page is meant to feel good, and
something the user would rather not see does not belong on it.
"""

from datetime import date, datetime, timedelta
from typing import Any, Final

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import selectinload

from app.core.clock import Clock, utc_now
from app.domain.enums import EntityType, MemoryStatus, MemoryType
from app.domain.principal import Principal
from app.domain.story import Moment, Story, build_story
from app.models.memory import Memory
from app.models.memory_entity import MemoryEntity
from app.repositories.life_repository import LifeRepository
from app.repositories.user_repository import UserRepository
from app.services.life_state import user_timezone
from app.services.queries import MemoryView

_LOOK_BACK: Final = timedelta(days=200)
_MOST: Final = 300


class StoryService:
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

    async def story(self, principal: Principal) -> Story:
        now = self._clock()
        async with self._session_factory() as session:
            user = await UserRepository(session).get(principal.id)
            zone = user_timezone(user, self._default_timezone)
            today = now.astimezone(zone).date()
            rows = list(
                await session.scalars(
                    select(Memory)
                    .where(
                        Memory.owner_id == principal.id,
                        Memory.status.in_([MemoryStatus.ACTIVE.value, MemoryStatus.PROPOSED.value]),
                        Memory.memory_type.in_(
                            [MemoryType.EPISODIC_EVENT.value, MemoryType.REFLECTION.value]
                        ),
                        Memory.created_at >= now - _LOOK_BACK,
                    )
                    .options(selectinload(Memory.memory_entities).joinedload(MemoryEntity.entity))
                    .order_by(Memory.created_at.desc(), Memory.id.desc())
                    .limit(_MOST)
                )
            )
            imported = await LifeRepository(session).imported([row.id for row in rows])
        moments = [
            Moment(
                id=str(row.id),
                title=MemoryView.of(row).title or row.content,
                content=row.content,
                day=_day_of(row, zone),
                kind=row.memory_type,
                people=tuple(
                    link.entity.canonical_name
                    for link in row.memory_entities
                    if link.entity.entity_type == EntityType.PERSON.value
                ),
            )
            for row in rows
            if row.id not in imported and not MemoryView.of(row).sensitive
        ]
        return build_story(moments, today)


def _day_of(row: Memory, zone: Any) -> date:
    """The day it happened: the date the user gave, else when they told Zoop."""
    temporal = (row.metadata_ or {}).get("temporal") or {}
    resolved = temporal.get("resolved_date")
    if isinstance(resolved, str):
        try:
            return date.fromisoformat(resolved)
        except ValueError:
            pass
    moment: datetime = row.observed_at or row.created_at
    return moment.astimezone(zone).date()
