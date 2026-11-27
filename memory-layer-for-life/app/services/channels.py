"""Channels (ADR-070): a feed the user describes, filled from the web once a day.

Making one plans its searches once. Filling it, at most once a day per channel, searches,
reads the best few pages, has the model write cards from them, and keeps only the cards
`app.domain.channels.ground_cards` lets through. Showing channels never calls anything.
"""

import asyncio
import uuid
from dataclasses import dataclass
from datetime import date
from typing import Final

import structlog
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.clock import Clock, utc_now
from app.db.session import transaction
from app.domain.channels import (
    CHANNEL_TITLE_MAX,
    MAX_CHANNELS,
    PROMPT_MAX,
    Card,
    Source,
    clean_queries,
    ground_cards,
    interleave,
    parse_cards,
)
from app.domain.enums import LlmCallOrigin
from app.domain.errors import ChannelLimitError, ChannelUnavailableError, RecordNotFoundError
from app.domain.principal import Principal
from app.integrations.channel_writer import ChannelWriter
from app.integrations.llm_calls import LlmCallContext
from app.integrations.web_reader import WebReader
from app.integrations.web_search import WebSearch
from app.models.channel import Channel, ChannelCard
from app.repositories.user_repository import UserRepository
from app.services.life_state import user_timezone

logger = structlog.get_logger(__name__)

_HITS_PER_QUERY: Final = 3
_PAGES: Final = 4
# Pages tried, a few more than are kept: some refuse to be read or are too thin.
_CANDIDATES: Final = 8
_MIN_TEXT: Final = 200


@dataclass(frozen=True, slots=True)
class ChannelView:
    id: uuid.UUID
    title: str
    prompt: str
    day: date | None
    cards: tuple[ChannelCard, ...]
    # Today's cards are not made yet: filling it would.
    stale: bool


class ChannelService:
    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        *,
        writer: ChannelWriter | None,
        search: WebSearch | None,
        reader: WebReader | None,
        default_timezone: str,
        clock: Clock = utc_now,
    ) -> None:
        self._session_factory = session_factory
        self._writer = writer
        self._search = search
        self._reader = reader
        self._default_timezone = default_timezone
        self._clock = clock

    async def _today(self, session: AsyncSession, principal: Principal) -> date:
        user = await UserRepository(session).get(principal.id)
        return self._clock().astimezone(user_timezone(user, self._default_timezone)).date()

    def _ready(self) -> tuple[ChannelWriter, WebSearch, WebReader]:
        if self._writer is None or self._search is None or self._reader is None:
            raise ChannelUnavailableError(
                "Channels need web search and a model, which are not set up here."
            )
        return self._writer, self._search, self._reader

    def _context(self, principal: Principal) -> LlmCallContext:
        return LlmCallContext(origin=LlmCallOrigin.ASSISTANT, user_id=principal.id)

    async def list_for(self, principal: Principal) -> list[ChannelView]:
        async with self._session_factory() as session:
            today = await self._today(session, principal)
            channels = list(
                await session.scalars(
                    select(Channel)
                    .where(Channel.user_id == principal.id)
                    .order_by(Channel.created_at)
                )
            )
            views = []
            for channel in channels:
                cards = (
                    list(
                        await session.scalars(
                            select(ChannelCard)
                            .where(
                                ChannelCard.channel_id == channel.id,
                                ChannelCard.day == channel.filled_on,
                            )
                            .order_by(ChannelCard.position)
                        )
                    )
                    if channel.filled_on
                    else []
                )
                views.append(
                    ChannelView(
                        id=channel.id,
                        title=channel.title,
                        prompt=channel.prompt,
                        day=channel.filled_on,
                        cards=tuple(cards),
                        stale=channel.filled_on != today,
                    )
                )
            return views

    async def create(self, principal: Principal, prompt: str) -> ChannelView:
        writer, _, _ = self._ready()
        prompt = " ".join(prompt.split())[:PROMPT_MAX]
        async with self._session_factory() as session:
            count = await session.scalar(
                select(func.count()).select_from(Channel).where(Channel.user_id == principal.id)
            )
        if (count or 0) >= MAX_CHANNELS:
            raise ChannelLimitError(
                f"You can have {MAX_CHANNELS} channels. Delete one to make another."
            )
        plan = await writer.plan(prompt, context=self._context(principal))
        queries = clean_queries(plan.get("queries")) or [prompt[:120]]
        raw_title = plan.get("title")
        title = (" ".join(raw_title.split()) if isinstance(raw_title, str) else "")[
            :CHANNEL_TITLE_MAX
        ] or "My channel"
        async with transaction(self._session_factory) as session:
            channel = Channel(user_id=principal.id, prompt=prompt, title=title, queries=queries)
            session.add(channel)
            await session.flush()
            channel_id = channel.id
        try:
            return await self.fill(principal, channel_id)
        except ChannelUnavailableError as error:
            # The channel exists: it shows with no cards and can be tried again. Failing here
            # would leave a channel the user cannot see, and a retry would make a second.
            logger.warning("channel_first_fill_failed", error_type=type(error).__name__)
            return await self._view(principal, channel_id)

    async def fill(self, principal: Principal, channel_id: uuid.UUID) -> ChannelView:
        """Today's cards, made once a day: asking again the same day returns them as they are."""
        writer, search, reader = self._ready()
        async with self._session_factory() as session:
            channel = await session.scalar(
                select(Channel).where(Channel.id == channel_id, Channel.user_id == principal.id)
            )
            if channel is None:
                raise RecordNotFoundError("Channel", str(channel_id))
            today = await self._today(session, principal)
            prompt, queries, filled_on = channel.prompt, list(channel.queries), channel.filled_on
        if filled_on == today:
            return await self._view(principal, channel_id)

        sources = await self._read(search, reader, queries)
        if not sources:
            raise ChannelUnavailableError(
                "Nothing good turned up on the web today. Try again later."
            )
        draft = await writer.write(prompt, sources, today=today, context=self._context(principal))
        cards = ground_cards(parse_cards(draft), sources)
        logger.info("channel_filled", sources=len(sources), cards=len(cards))
        if not cards:
            # Not marked as filled: yesterday's cards stay, and it can be tried again today.
            raise ChannelUnavailableError(
                "Nothing good turned up on the web today. Try again later."
            )
        await self._store(principal, channel_id, today, cards)
        return await self._view(principal, channel_id)

    async def _read(self, search: WebSearch, reader: WebReader, queries: list[str]) -> list[Source]:
        """Search for every query at once, then read pages taking each search's hits in
        turn, so every part of the request has a chance at a card."""

        async def find(query: str) -> list[tuple[str, str | None]]:
            try:
                results = await search.search(query, limit=_HITS_PER_QUERY, recency="any")
            except Exception as error:  # A failed search leaves the others.
                logger.warning("channel_search_failed", error_type=type(error).__name__)
                return []
            return [(hit.url, hit.title) for hit in results.hits]

        candidates = interleave(await asyncio.gather(*(find(query) for query in queries)))

        async def read(url: str) -> tuple[str, str | None, str] | None:
            try:
                page = await reader.read(url)
            except Exception:  # An unreadable page is skipped.
                return None
            if len(page.text) < _MIN_TEXT:
                return None
            return page.url, page.title, page.text

        pages = await asyncio.gather(*(read(url) for url, _ in candidates[:_CANDIDATES]))
        found = [page for page in pages if page is not None][:_PAGES]
        logger.info("channel_pages_read", candidates=len(candidates), read=len(found))
        return [
            Source(handle=f"p{index}", url=url, title=title, text=text)
            for index, (url, title, text) in enumerate(found, start=1)
        ]

    async def _store(
        self, principal: Principal, channel_id: uuid.UUID, day: date, cards: list[Card]
    ) -> None:
        async with transaction(self._session_factory) as session:
            await session.execute(delete(ChannelCard).where(ChannelCard.channel_id == channel_id))
            for position, card in enumerate(cards):
                session.add(
                    ChannelCard(
                        channel_id=channel_id,
                        user_id=principal.id,
                        day=day,
                        position=position,
                        title=card.title,
                        body=card.body,
                        url=card.url,
                        source_title=card.source_title,
                        site=card.site,
                    )
                )
            channel = await session.get(Channel, channel_id)
            if channel is not None:
                channel.filled_on = day

    async def _view(self, principal: Principal, channel_id: uuid.UUID) -> ChannelView:
        for view in await self.list_for(principal):
            if view.id == channel_id:
                return view
        raise RecordNotFoundError("Channel", str(channel_id))

    async def delete(self, principal: Principal, channel_id: uuid.UUID) -> None:
        async with transaction(self._session_factory) as session:
            result = await session.execute(
                delete(Channel).where(Channel.id == channel_id, Channel.user_id == principal.id)
            )
            if not getattr(result, "rowcount", 0):
                raise RecordNotFoundError("Channel", str(channel_id))
