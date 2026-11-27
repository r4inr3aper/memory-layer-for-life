"""The day's hand of Moves (ADR-060).

Dealt from the library and what the user's own records hold, without a model, so a hand
costs nothing and cannot invent anything.
"""

from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from pathlib import Path
from typing import Final

import yaml
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.clock import Clock, utc_now
from app.db.session import transaction
from app.domain.enums import CloseReason, InsightKind, MoveAction, MoveKind, MoveMood
from app.domain.errors import RecordNotFoundError
from app.domain.moves import (
    MOOD_LABELS,
    Meeting,
    Move,
    MoveLibrary,
    OldIdea,
    Personal,
    QuietPerson,
    deal,
    mood_picks,
    more_sparks,
    parse_library,
    skip_rate,
)
from app.domain.principal import Principal
from app.domain.week import week_title
from app.repositories.insight_repository import InsightRepository
from app.repositories.move_repository import MoveRepository
from app.repositories.user_repository import UserRepository
from app.services.insights import InsightService
from app.services.life_state import user_timezone
from app.services.today import TodayService, TodayView

LIBRARY_FILE: Final = Path(__file__).resolve().parents[1] / "moves" / "library.yaml"
# How far back a person's habits count.
_LEARNING_WINDOW: Final = timedelta(days=30)
_WEEK_DAYS: Final = 7


def load_move_library(path: Path = LIBRARY_FILE) -> MoveLibrary:
    """Raises ``InvalidMoveLibraryError`` for a broken entry, so it stops the deploy."""
    return parse_library(yaml.safe_load(path.read_text(encoding="utf-8")))


@dataclass(frozen=True, slots=True)
class MoodPicks:
    mood: MoveMood
    label: str
    moves: tuple[Move, ...]


@dataclass(frozen=True, slots=True)
class Hand:
    day: date
    # What is left of today's hand, in order. Empty once the user has been through it.
    cards: tuple[Move, ...]
    dealt: int
    played: int
    # A fact for anyone who wants one, whatever happened to the hand.
    spark: Move
    more_sparks: tuple[Move, ...]
    moods: tuple[MoodPicks, ...]
    has_played_before: bool
    started: tuple[Move, ...] = ()
    deck: tuple[Move, ...] = ()


@dataclass(frozen=True, slots=True)
class WeekView:
    """The Sunday poster: the last seven days, from the user's own records."""

    start: date
    end: date
    title: str
    done: int
    moves_played: int
    person: str | None
    theme: str | None


class MovesService:
    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        library: MoveLibrary,
        *,
        today: TodayService,
        insights: InsightService,
        default_timezone: str,
        clock: Clock = utc_now,
    ) -> None:
        self._session_factory = session_factory
        self._library = library
        self._today = today
        self._insights = insights
        self._default_timezone = default_timezone
        self._clock = clock

    async def hand(self, principal: Principal) -> Hand:
        cards, day = await self._dealt(principal)
        async with self._session_factory() as session:
            moves = MoveRepository(session)
            actions = await moves.actions_on(principal.id, day)
            has_played_before = await moves.has_played(principal.id)
        spark = next(card for card in cards if card.kind is MoveKind.SPARK)
        return Hand(
            day=day,
            cards=tuple(card for card in cards if card.id not in actions),
            # Nothing leaves the hand any more (ADR-079): five cards to swipe through.
            deck=tuple(cards),
            started=tuple(card for card in cards if actions.get(card.id) is MoveAction.PLAYED),
            dealt=len(cards),
            played=sum(action is MoveAction.PLAYED for action in actions.values()),
            spark=spark,
            more_sparks=tuple(more_sparks(self._library, owner_id=principal.id, day=day)),
            moods=tuple(
                MoodPicks(
                    mood=mood,
                    label=label,
                    moves=tuple(mood_picks(self._library, mood, owner_id=principal.id, day=day)),
                )
                for mood, label in MOOD_LABELS.items()
            ),
            has_played_before=has_played_before,
        )

    async def week(self, principal: Principal) -> WeekView:
        async with self._session_factory() as session:
            user = await UserRepository(session).get(principal.id)
            zone = user_timezone(user, self._default_timezone)
            end = self._clock().astimezone(zone).date()
            start = end - timedelta(days=_WEEK_DAYS - 1)
            closures = await InsightRepository(session).closures(
                principal.id, since=datetime.combine(start, time.min, tzinfo=zone)
            )
            counts = await MoveRepository(session).counts_since(principal.id, start)
        insights = await self._insights.list_insights(principal)
        person = next(
            (item.person_name for item in insights if item.kind is InsightKind.PEOPLE_TOP), None
        )
        theme = next(
            (item.person_name for item in insights if item.kind is InsightKind.THEME), None
        )
        done = sum(reason == CloseReason.DONE.value for _, _, reason in closures)
        moves_played = sum(actions.get(MoveAction.PLAYED, 0) for actions in counts.values())
        return WeekView(
            start=start,
            end=end,
            title=week_title(done=done, moves_played=moves_played, person=person, theme=theme),
            done=done,
            moves_played=moves_played,
            person=person,
            theme=theme,
        )

    async def record(self, principal: Principal, move_id: str, action: MoveAction) -> None:
        """Note what the user did with a card of today's hand. A later answer replaces an
        earlier one."""
        cards, day = await self._dealt(principal)
        card = next((card for card in cards if card.id == move_id), None)
        if card is None:
            raise RecordNotFoundError("Move", move_id)
        async with transaction(self._session_factory) as session:
            await MoveRepository(session).record(
                principal.id,
                day=day,
                move_id=move_id,
                kind=card.kind,
                action=action,
                now=self._clock(),
            )

    async def _dealt(self, principal: Principal) -> tuple[list[Move], date]:
        view = await self._today.today(principal)
        personal = await self._personal(principal, view)
        async with self._session_factory() as session:
            user = await UserRepository(session).get(principal.id)
            zone = user_timezone(user, self._default_timezone)
            day = self._clock().astimezone(zone).date()
            counts = await MoveRepository(session).counts_since(
                principal.id, day - _LEARNING_WINDOW
            )
        return (
            deal(
                self._library,
                owner_id=principal.id,
                day=day,
                personal=personal,
                skip_rates={
                    kind: skip_rate(
                        played=actions.get(MoveAction.PLAYED, 0),
                        skipped=actions.get(MoveAction.SKIPPED, 0),
                    )
                    for kind, actions in counts.items()
                },
            ),
            day,
        )

    async def _personal(self, principal: Principal, view: TodayView) -> Personal:
        """What could earn a card. Everything here can reach a chat from the card, and a
        sensitive memory never reaches a model, so those earn none."""
        insights = await self._insights.list_insights(principal)
        quiet = next(
            (
                item
                for item in insights
                if item.kind is InsightKind.PEOPLE_QUIET
                and item.target_id is not None
                and item.person_name is not None
                and item.quiet_weeks is not None
            ),
            None,
        )
        meeting = next(
            (
                item.event
                for item in view.meetings
                if item.event.due_on == view.today and not item.event.sensitive
            ),
            None,
        )
        idea = (
            view.resurface if view.resurface is not None and not view.resurface.sensitive else None
        )
        return Personal(
            quiet_person=QuietPerson(
                id=quiet.target_id, name=quiet.person_name, weeks=quiet.quiet_weeks
            )
            if quiet is not None
            and quiet.target_id is not None
            and quiet.person_name is not None
            and quiet.quiet_weeks is not None
            else None,
            old_idea=OldIdea(
                id=idea.id,
                title=idea.title or idea.content,
                noted=_noted(idea.created_at.date(), view.today),
            )
            if idea is not None
            else None,
            meeting_today=Meeting(id=meeting.id, title=meeting.title or meeting.content)
            if meeting is not None
            else None,
        )


def _noted(on: date, today: date) -> str:
    days = (today - on).days
    if days < _WEEK_DAYS * 2:
        return f"{days} days ago"
    return f"{days // _WEEK_DAYS} weeks ago"
