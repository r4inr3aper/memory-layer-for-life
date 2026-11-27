"""Today: the Feed's cards, each something to act on (ADR-048, ``app.domain.today``).

Computed on request from the user's own records, without a model. Shown to the user only,
so sensitive memories are included and marked, as in the To do list.
"""

import uuid
from dataclasses import dataclass
from datetime import date, datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.clock import Clock, utc_now
from app.domain.enums import MemoryOrigin, MemoryStatus, MemoryType
from app.domain.life_state import LONG_TERM_TYPES, QUESTION_TYPES, REVIEW_NEWS_WINDOW
from app.domain.principal import Principal
from app.domain.today import (
    DECISION_CHECK_AFTER,
    DECISION_CHECK_UNTIL,
    MAX_MEETINGS,
    MAX_ON_YOUR_MIND,
    MAX_PROMISES,
    MAX_RELATED,
    MAX_TO_CONFIRM,
    ON_YOUR_MIND_TYPES,
    ON_YOUR_MIND_WINDOW,
    PAST_YOU_AFTER,
    PAST_YOU_TYPES,
    PAST_YOU_UNTIL,
    RESURFACE_AFTER,
    RESURFACE_TYPES,
    RESURFACE_UNTIL,
    ActionCandidate,
    is_a_thought,
    names_in,
    next_actions,
    pick_of_the_day,
)
from app.models.memory import Memory
from app.repositories.life_repository import LifeRepository
from app.repositories.memory_repository import MemoryRepository
from app.repositories.user_repository import UserRepository
from app.services.life_state import user_timezone
from app.services.queries import MemoryView

# Memories waiting for review are offered for confirming while they are this recent.
_TO_CONFIRM_WINDOW = timedelta(days=14)


@dataclass(frozen=True, slots=True)
class Promise:
    memory: MemoryView
    people: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class Meeting:
    event: MemoryView
    people: tuple[str, ...]
    # What the user's memories say about those people, newest first.
    related: tuple[MemoryView, ...]


@dataclass(frozen=True, slots=True)
class TodayView:
    today: date
    timezone: str
    next_actions: tuple[MemoryView, ...]
    promises: tuple[Promise, ...]
    meetings: tuple[Meeting, ...]
    resurface: MemoryView | None
    to_confirm: tuple[MemoryView, ...]
    # Memories made in the last week that wait for review.
    review_count: int
    # Something the user lived through a while back, for the evening. Never sensitive.
    past_you: MemoryView | None = None
    # A decision old enough to know how it turned out, for the end of the week.
    decision_check: MemoryView | None = None
    # What the user has been thinking about lately. Never sensitive, never a bulk import.
    on_your_mind: tuple[MemoryView, ...] = ()


class TodayService:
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

    async def today(self, principal: Principal) -> TodayView:
        now = self._clock()
        async with self._session_factory() as session:
            user = await UserRepository(session).get(principal.id)
            zone = user_timezone(user, self._default_timezone)
            today = now.astimezone(zone).date()
            life = LifeRepository(session)

            open_items = await life.open_items(principal.id, include_sensitive=True)
            imported = await life.imported([item.id for item in open_items])
            # Imported items nobody looked at, and questions, are not things to do today.
            items = [
                item
                for item in open_items
                if MemoryType(item.memory_type) not in QUESTION_TYPES
                and not (item.id in imported and item.status == MemoryStatus.PROPOSED.value)
            ]
            people_of = await life.people_linked([item.id for item in items])

            events = [
                item
                for item in items
                if item.created_by == MemoryOrigin.APP.value
                and item.due_on is not None
                and today <= item.due_on <= today + timedelta(days=1)
            ][:MAX_MEETINGS]
            meetings = await self._meetings(session, principal.id, events)

            todos = [
                item
                for item in items
                if MemoryType(item.memory_type) not in LONG_TERM_TYPES
                and item.created_by != MemoryOrigin.APP.value
            ]
            ranked = next_actions(
                [
                    ActionCandidate(
                        memory_id=item.id,
                        due_on=item.due_on,
                        remind_on=item.remind_at.astimezone(zone).date()
                        if item.remind_at is not None
                        else None,
                        with_person=bool(people_of.get(item.id)),
                    )
                    for item in todos
                ],
                today,
            )
            by_id = {item.id: item for item in todos}
            promises = [
                Promise(MemoryView.of(item), tuple(people_of[item.id]))
                for item in todos
                if people_of.get(item.id) and item.id not in ranked
            ][:MAX_PROMISES]

            resurfacing = await life.resurfacing(
                principal.id,
                kinds=[kind.value for kind in RESURFACE_TYPES],
                created_between=(now - RESURFACE_UNTIL, now - RESURFACE_AFTER),
                untouched_since=now - RESURFACE_AFTER,
            )
            pick = pick_of_the_day(resurfacing, today)
            resurface = (
                await MemoryRepository(session).get_owned(pick, principal.id)
                if pick is not None
                else None
            )
            to_confirm = await life.recent_proposed(
                principal.id, since=now - _TO_CONFIRM_WINDOW, limit=MAX_TO_CONFIRM
            )
            review_count = await life.count_proposed_since(principal.id, now - REVIEW_NEWS_WINDOW)
            past_you = await self._looking_back(
                session,
                principal.id,
                today,
                kinds=PAST_YOU_TYPES,
                created_between=(now - PAST_YOU_UNTIL, now - PAST_YOU_AFTER),
            )
            decision_check = await self._looking_back(
                session,
                principal.id,
                today,
                kinds=frozenset({MemoryType.DECISION}),
                created_between=(now - DECISION_CHECK_UNTIL, now - DECISION_CHECK_AFTER),
            )
            recent = await life.recent_thoughts(
                principal.id,
                kinds=[kind.value for kind in ON_YOUR_MIND_TYPES],
                since=now - ON_YOUR_MIND_WINDOW,
                limit=MAX_ON_YOUR_MIND * 8,
            )
            from_imports = await life.imported([memory.id for memory in recent])
            on_your_mind = [
                view
                for memory in recent
                if memory.id not in from_imports
                and is_a_thought(memory.content)
                and not (view := MemoryView.of(memory)).sensitive
            ][:MAX_ON_YOUR_MIND]

        return TodayView(
            today=today,
            timezone=zone.key,
            next_actions=tuple(MemoryView.of(by_id[memory_id]) for memory_id in ranked),
            promises=tuple(promises),
            meetings=tuple(meetings),
            resurface=MemoryView.of(resurface) if resurface is not None else None,
            to_confirm=tuple(MemoryView.of(memory) for memory in to_confirm),
            review_count=review_count,
            past_you=past_you,
            decision_check=decision_check,
            on_your_mind=tuple(on_your_mind),
        )

    async def _looking_back(
        self,
        session: AsyncSession,
        owner_id: uuid.UUID,
        today: date,
        *,
        kinds: frozenset[MemoryType],
        created_between: tuple[datetime, datetime],
    ) -> MemoryView | None:
        """One old memory, a different one each day, or None. Nobody asked for this one,
        so a sensitive memory stays where it is."""
        pick = pick_of_the_day(
            await LifeRepository(session).resurfacing(
                owner_id,
                kinds=[kind.value for kind in kinds],
                created_between=created_between,
                untouched_since=created_between[1],
            ),
            today,
        )
        if pick is None:
            return None
        memory = await MemoryRepository(session).get_owned(pick, owner_id)
        view = MemoryView.of(memory) if memory is not None else None
        return view if view is not None and not view.sensitive else None

    async def _meetings(
        self, session: AsyncSession, owner_id: uuid.UUID, events: list[Memory]
    ) -> list[Meeting]:
        """Each event with what the user's memories say about the people it names."""
        if not events:
            return []
        life = LifeRepository(session)
        people = await life.people(owner_id)
        meetings = []
        for event in events:
            named = names_in(event.content, people)
            related = await life.memories_about(
                owner_id,
                named,
                exclude=[event.id],
                include_sensitive=True,
                limit=MAX_RELATED,
            )
            meetings.append(
                Meeting(
                    event=MemoryView.of(event),
                    people=tuple(people[entity_id] for entity_id in named),
                    related=tuple(MemoryView.of(memory) for memory in related),
                )
            )
        return meetings
