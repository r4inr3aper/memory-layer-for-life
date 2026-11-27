"""The user's usual week (ADR-079): what Today draws "free until" from.

Saved whole, so an edit in the app and a sentence in chat work the same way.
"""

import re
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from typing import Final

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.clock import Clock, utc_now
from app.db.session import transaction
from app.domain.enums import MemoryOrigin, MemoryStatus, Weekday
from app.domain.errors import InvalidUsualWeekError
from app.domain.principal import Principal
from app.models.day_plan import DayPlan
from app.models.memory import Memory, is_sensitive
from app.models.usual_block import UsualBlock
from app.repositories.user_repository import UserRepository
from app.services.life_state import user_timezone

MAX_BLOCKS: Final = 30
_DAY_START: Final = 6 * 60
_DAY_END: Final = 24 * 60
_SHORTEST_GAP: Final = 30
_DAY_ORDER: Final = tuple(Weekday)
# A synced event keeps its start, not its end, so free time assumes it takes this long.
ASSUMED_EVENT: Final = timedelta(hours=1)
_MIDNIGHT: Final = time(23, 59)
# "Standup (Mon 3 Nov at 14:30, at Room 2)" or "Offsite (Mon 3 Nov, all day)".
_EVENT_TEXT: Final = re.compile(
    r"^(?P<title>.+?) \(\w{3} \d{1,2} \w{3}(?: at (?P<at>\d{2}:\d{2})|, all day)"
)


@dataclass(frozen=True, slots=True)
class Block:
    label: str
    starts_at: time
    ends_at: time
    days: tuple[Weekday, ...]


def _check(blocks: Sequence[Block]) -> None:
    if len(blocks) > MAX_BLOCKS:
        raise InvalidUsualWeekError(f"A week can hold at most {MAX_BLOCKS} blocks.")
    for block in blocks:
        if not block.label.strip():
            raise InvalidUsualWeekError("Each block needs a name.")
        if not block.days:
            raise InvalidUsualWeekError(f"{block.label} needs at least one day.")
        if block.ends_at <= block.starts_at:
            raise InvalidUsualWeekError(f"{block.label} has to end after it starts.")


@dataclass(frozen=True, slots=True)
class DayBlock:
    label: str
    starts_at: time
    ends_at: time


@dataclass(frozen=True, slots=True)
class DayPlanView:
    """A date that differs from the usual week. No blocks means free all day."""

    on: date
    blocks: tuple[DayBlock, ...]


@dataclass(frozen=True, slots=True)
class DaySchedule:
    on: date
    blocks: tuple[DayBlock, ...]
    # True when this date has its own plan rather than the usual week.
    changed: bool


@dataclass(frozen=True, slots=True)
class DayEvent:
    """An event from the user's calendar, as the last sync saw it."""

    title: str
    # None for an event that lasts all day.
    starts_at: time | None

    def as_block(self) -> DayBlock | None:
        if self.starts_at is None:
            return None
        end = datetime.combine(date.min, self.starts_at) + ASSUMED_EVENT
        ends_at = end.time() if end.date() == date.min else _MIDNIGHT
        return DayBlock(self.title, self.starts_at, ends_at)


def read_event(content: str) -> DayEvent | None:
    """The title and start of a synced event, from the text the sync wrote for it."""
    found = _EVENT_TEXT.match(content)
    if found is None:
        return None
    at = found["at"]
    return DayEvent(found["title"], time.fromisoformat(at) if at else None)


def free_windows(blocks: Sequence[DayBlock]) -> list[tuple[int, int]]:
    """The waking gaps between blocks, in minutes from midnight, at least half an hour."""
    windows: list[tuple[int, int]] = []
    cursor = _DAY_START
    for block in sorted(blocks, key=lambda item: item.starts_at):
        start = block.starts_at.hour * 60 + block.starts_at.minute
        end = block.ends_at.hour * 60 + block.ends_at.minute
        # Past midnight: what is left of this day is taken.
        if end <= start:
            end = _DAY_END
        if start - cursor >= _SHORTEST_GAP:
            windows.append((cursor, start))
        cursor = max(cursor, end)
    if _DAY_END - cursor >= _SHORTEST_GAP:
        windows.append((cursor, _DAY_END))
    return windows


def _to_view(row: DayPlan) -> DayPlanView:
    return DayPlanView(
        on=row.day,
        blocks=tuple(
            DayBlock(
                label=str(item["label"]),
                starts_at=time.fromisoformat(str(item["start"])),
                ends_at=time.fromisoformat(str(item["end"])),
            )
            for item in row.blocks
        ),
    )


class UsualWeekService:
    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        *,
        default_timezone: str = "UTC",
        clock: Clock = utc_now,
    ) -> None:
        self._session_factory = session_factory
        self._default_timezone = default_timezone
        self._clock = clock

    async def today(self, principal: Principal) -> date:
        async with self._session_factory() as session:
            user = await UserRepository(session).get(principal.id)
        return self._clock().astimezone(user_timezone(user, self._default_timezone)).date()

    async def upcoming_days(self, principal: Principal) -> list[DayPlanView]:
        """Dates from today on that differ from the usual week."""
        today = await self.today(principal)
        async with self._session_factory() as session:
            rows = await session.scalars(
                select(DayPlan)
                .where(DayPlan.user_id == principal.id, DayPlan.day >= today)
                .order_by(DayPlan.day)
            )
            return [_to_view(row) for row in rows]

    async def set_day(
        self, principal: Principal, on: date, blocks: Sequence[DayBlock]
    ) -> DayPlanView:
        """Replaces one date's plan. No blocks means free all day."""
        for block in blocks:
            # 22:00 to 01:00 runs past midnight; only the same time twice means nothing.
            if block.ends_at == block.starts_at:
                raise InvalidUsualWeekError(f"{block.label} starts and ends at the same time.")
        stored = [
            {
                "label": " ".join(block.label.split())[:40],
                "start": f"{block.starts_at:%H:%M}",
                "end": f"{block.ends_at:%H:%M}",
            }
            for block in sorted(blocks, key=lambda item: item.starts_at)
        ]
        async with transaction(self._session_factory) as session:
            await session.execute(
                insert(DayPlan)
                .values(user_id=principal.id, day=on, blocks=stored)
                .on_conflict_do_update(
                    constraint="uq_day_plans_user_id_day",
                    set_={"blocks": stored, "updated_at": self._clock()},
                )
            )
        return DayPlanView(on=on, blocks=tuple(blocks))

    async def clear_day(self, principal: Principal, on: date) -> None:
        async with transaction(self._session_factory) as session:
            await session.execute(
                delete(DayPlan).where(DayPlan.user_id == principal.id, DayPlan.day == on)
            )

    async def schedule_for(self, principal: Principal, on: date) -> DaySchedule:
        """What a date holds: its own plan if it has one, otherwise the usual week."""
        async with self._session_factory() as session:
            row = await session.scalar(
                select(DayPlan).where(DayPlan.user_id == principal.id, DayPlan.day == on)
            )
        if row is not None:
            return DaySchedule(on=on, blocks=_to_view(row).blocks, changed=True)
        weekday = _DAY_ORDER[on.weekday()]
        usual = await self.read(principal)
        return DaySchedule(
            on=on,
            blocks=tuple(
                DayBlock(block.label, block.starts_at, block.ends_at)
                for block in usual
                if weekday in block.days
            ),
            changed=False,
        )

    async def calendar_events(self, principal: Principal, on: date) -> list[DayEvent]:
        """What the user's connected calendar holds on a date, earliest first. Reads what the
        last sync saved, so no connected app and no model is called."""
        async with self._session_factory() as session:
            rows = await session.scalars(
                select(Memory.content).where(
                    Memory.owner_id == principal.id,
                    Memory.created_by == MemoryOrigin.APP.value,
                    Memory.due_on == on,
                    Memory.status == MemoryStatus.ACTIVE.value,
                    Memory.closed_at.is_(None),
                    ~is_sensitive(),
                )
            )
            events = [event for content in rows if (event := read_event(content)) is not None]
        return sorted(events, key=lambda event: event.starts_at or time.min)

    async def read(self, principal: Principal) -> list[Block]:
        async with self._session_factory() as session:
            rows = await session.scalars(
                select(UsualBlock)
                .where(UsualBlock.user_id == principal.id)
                .order_by(UsualBlock.starts_at, UsualBlock.id)
            )
            return [
                Block(
                    label=row.label,
                    starts_at=row.starts_at,
                    ends_at=row.ends_at,
                    days=tuple(Weekday(day) for day in row.weekdays),
                )
                for row in rows
            ]

    async def replace(self, principal: Principal, blocks: Sequence[Block]) -> list[Block]:
        _check(blocks)
        async with transaction(self._session_factory) as session:
            await session.execute(delete(UsualBlock).where(UsualBlock.user_id == principal.id))
            session.add_all(
                UsualBlock(
                    user_id=principal.id,
                    label=" ".join(block.label.split())[:40],
                    starts_at=block.starts_at,
                    ends_at=block.ends_at,
                    weekdays=[day.value for day in _DAY_ORDER if day in block.days],
                )
                for block in blocks
            )
        return await self.read(principal)
