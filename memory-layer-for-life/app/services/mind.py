"""Your mind: the user's thoughts read together (ADR-063).

``view`` is free: it reads the stored map and the thoughts it points at, and says whether
the thoughts have changed since. ``refresh`` reads them again with the model, only when
they have changed and not more often than ``REFRESH_EVERY``, so opening the screen over
and over costs nothing. A map that comes back with nothing true to say is stored as empty,
so the same thoughts are not sent again.
"""

import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Final

import structlog
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.clock import Clock, utc_now
from app.db.session import transaction
from app.domain.enums import LlmCallOrigin, MemoryState, MemoryType
from app.domain.errors import DomainError, MindUnavailableError, RecordNotFoundError
from app.domain.memory_policy import display_title
from app.domain.mind import (
    MIN_THOUGHTS,
    REFRESH_EVERY,
    Mind,
    MindStats,
    Thought,
    ground,
    revisit,
    signature,
    stats,
)
from app.domain.principal import Principal
from app.domain.retrieval import MAX_QUERY_CHARS, RetrievalQuery
from app.integrations.llm_calls import LlmCallContext
from app.integrations.mind_reader import MindReader
from app.models.memory import Memory
from app.repositories.mind_repository import MindRepository
from app.services.retrieval.engine import RetrievalEngine

logger = structlog.get_logger(__name__)

_RELATED_SHOWN: Final = 3
_RELATED_SEARCHED: Final = 12


@dataclass(frozen=True, slots=True)
class MindView:
    mind: Mind | None
    # The thoughts the map points at, by id, for the app to show.
    thoughts: dict[uuid.UUID, Thought]
    stats: MindStats
    # The thoughts changed since the map was drawn (or there is none yet).
    stale: bool
    # Whether there are enough thoughts to see a pattern in.
    enough: bool
    updated_at: datetime | None


@dataclass(frozen=True, slots=True)
class ThoughtsView:
    thoughts: tuple[Thought, ...]
    revisit: tuple[Thought, ...]
    feelings: tuple[Thought, ...]
    private_feelings: int


@dataclass(frozen=True, slots=True)
class ThoughtTheme:
    name: str
    line: str


@dataclass(frozen=True, slots=True)
class ThoughtLink:
    thought: Thought
    why: str


@dataclass(frozen=True, slots=True)
class ThoughtShift:
    thought: Thought
    line: str
    # Whether the other thought came first, so this one is where the view moved to.
    moved_from: bool


@dataclass(frozen=True, slots=True)
class ThoughtDetail:
    """One thought, and everything already known about it."""

    thought: Thought
    themes: tuple[ThoughtTheme, ...]
    links: tuple[ThoughtLink, ...]
    shifts: tuple[ThoughtShift, ...]
    related: tuple[Thought, ...]


def as_thought(memory: Memory) -> Thought:
    return Thought(
        id=memory.id,
        kind=memory.memory_type,
        text=memory.content,
        title=display_title(memory.content, memory.metadata_),
        created_at=memory.created_at,
        done=(
            memory.closed_at is not None or memory.metadata_.get("state") == MemoryState.DONE.value
        ),
    )


class MindService:
    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        reader: MindReader | None,
        *,
        retrieval: RetrievalEngine | None = None,
        clock: Clock = utc_now,
    ) -> None:
        self._session_factory = session_factory
        self._reader = reader
        self._retrieval = retrieval
        self._clock = clock

    async def view(self, principal: Principal) -> MindView:
        async with self._session_factory() as session:
            repository = MindRepository(session)
            thoughts = [as_thought(memory) for memory in await repository.thoughts(principal.id)]
            stored = await repository.latest(principal.id)
        if stored is None:
            return self._view(thoughts, None, None, None)
        return self._view(thoughts, stored.payload, stored.signature, stored.updated_at)

    async def thoughts(self, principal: Principal) -> ThoughtsView:
        """Every thought to browse, what to come back to, and how the user has been feeling.
        No model is called."""
        async with self._session_factory() as session:
            repository = MindRepository(session)
            memories = await repository.thoughts(principal.id)
            private = await repository.private_feelings(principal.id)
        thoughts = [as_thought(memory) for memory in memories]
        newest_first = tuple(reversed(thoughts))
        return ThoughtsView(
            thoughts=newest_first,
            revisit=tuple(revisit(thoughts, self._clock().date())),
            feelings=tuple(
                thought for thought in newest_first if thought.kind == MemoryType.REFLECTION.value
            ),
            private_feelings=private,
        )

    async def thought(self, principal: Principal, thought_id: uuid.UUID) -> ThoughtDetail:
        """One thought with its themes and connections from the stored map, and what else
        the user has said near it. Sensitive thoughts are not thoughts here: they are a 404."""
        async with self._session_factory() as session:
            repository = MindRepository(session)
            found = await repository.thoughts_by_id(principal.id, {thought_id})
            if thought_id not in found:
                raise RecordNotFoundError("Thought", str(thought_id))
            stored = await repository.latest(principal.id)
        thought = as_thought(found[thought_id])
        drawn = Mind.from_json(stored.payload) if stored is not None else Mind()
        wanted: set[uuid.UUID] = set()
        for link in drawn.links:
            if thought_id in (link.first_id, link.second_id):
                wanted |= {link.first_id, link.second_id}
        for shift in drawn.shifts:
            if thought_id in (shift.before_id, shift.after_id):
                wanted |= {shift.before_id, shift.after_id}
        related_ids = await self._nearby(principal, thought)
        wanted.discard(thought_id)
        async with self._session_factory() as session:
            memories = await MindRepository(session).thoughts_by_id(
                principal.id, wanted | set(related_ids)
            )
        others = {key: as_thought(memory) for key, memory in memories.items()}
        links = tuple(
            ThoughtLink(others[other], link.why)
            for link in drawn.links
            if thought_id in (link.first_id, link.second_id)
            and (other := link.second_id if link.first_id == thought_id else link.first_id)
            in others
        )
        shifts = tuple(
            ThoughtShift(others[other], shift.line, moved_from=shift.after_id == thought_id)
            for shift in drawn.shifts
            if thought_id in (shift.before_id, shift.after_id)
            and (other := shift.after_id if shift.before_id == thought_id else shift.before_id)
            in others
        )
        shown = {thought_id, *(x.thought.id for x in links), *(x.thought.id for x in shifts)}
        related = [others[key] for key in related_ids if key in others and key not in shown]
        return ThoughtDetail(
            thought=thought,
            themes=tuple(
                ThoughtTheme(theme.name, theme.line)
                for theme in drawn.themes
                if thought_id in theme.thought_ids
            ),
            links=links,
            shifts=shifts,
            related=tuple(related[:_RELATED_SHOWN]),
        )

    async def _nearby(self, principal: Principal, thought: Thought) -> list[uuid.UUID]:
        """What else the user said close to this. It only adds to the page, so a search that
        cannot run leaves this part out."""
        if self._retrieval is None:
            return []
        try:
            result = await self._retrieval.search(
                RetrievalQuery(
                    text=thought.text[:MAX_QUERY_CHARS],
                    owner_id=principal.id,
                    limit=_RELATED_SEARCHED,
                ),
                context=LlmCallContext(origin=LlmCallOrigin.RETRIEVAL, user_id=principal.id),
            )
        except DomainError as error:
            logger.info("thought_nearby_skipped", error=error.code)
            return []
        return [item.memory.id for item in result.items if item.memory.id != thought.id]

    async def refresh(self, principal: Principal) -> MindView:
        async with self._session_factory() as session:
            repository = MindRepository(session)
            thoughts = [as_thought(memory) for memory in await repository.thoughts(principal.id)]
            stored = await repository.latest(principal.id)
        now = self._clock()
        current = signature(thoughts)
        payload = stored.payload if stored else None
        updated_at = stored.updated_at if stored else None
        unchanged = stored is not None and stored.signature == current
        too_soon = updated_at is not None and now - updated_at < REFRESH_EVERY
        if len(thoughts) < MIN_THOUGHTS or unchanged or too_soon:
            return self._view(thoughts, payload, stored.signature if stored else None, updated_at)
        if self._reader is None:
            raise MindUnavailableError("Reading your thoughts together is not set up here.")

        draft = await self._reader.read(
            thoughts,
            context=LlmCallContext(origin=LlmCallOrigin.ASSISTANT, user_id=principal.id),
        )
        mind = ground(draft, thoughts)
        logger.info(
            "mind_read",
            thoughts=len(thoughts),
            themes=len(mind.themes),
            links=len(mind.links),
            shifts=len(mind.shifts),
            quote=mind.quote is not None,
        )
        async with transaction(self._session_factory) as session:
            await MindRepository(session).save(
                principal.id,
                signature=current,
                thought_count=len(thoughts),
                payload=mind.to_json(),
                now=now,
            )
        return self._view(thoughts, mind.to_json(), current, now)

    @staticmethod
    def _view(
        thoughts: list[Thought],
        payload: dict[str, object] | None,
        stored_signature: str | None,
        updated_at: datetime | None,
    ) -> MindView:
        by_id = {thought.id: thought for thought in thoughts}
        mind: Mind | None = None
        if payload is not None:
            drawn = Mind.from_json(payload)
            mind = drawn.without(drawn.thought_ids() - by_id.keys())
            if mind.is_empty:
                mind = None
        shown = {
            thought_id: by_id[thought_id] for thought_id in (mind.thought_ids() if mind else ())
        }
        return MindView(
            mind=mind,
            thoughts=shown,
            stats=stats(thoughts),
            stale=stored_signature != signature(thoughts),
            enough=len(thoughts) >= MIN_THOUGHTS,
            updated_at=updated_at,
        )
