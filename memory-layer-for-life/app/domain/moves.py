"""Moves: a small hand of things to do with today (ADR-060).

Five cards a day, then it ends. Most of a hand has nothing to do with work: a fact worth
repeating, a small detour, a minute of quiet. A serious card is the exception, and only
when the user's own day calls for one.

A hand is dealt by these rules, without a model. That is the point rather than a saving: a
random fact a model invented is worse than none (ADR-057), so the facts come from a library
a person has checked. Each user goes through the library in their own shuffled order, one
card a day, so nobody sees a repeat until they have seen it all, and the same hand comes
back however often the screen is opened.
"""

import random
import re
import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date
from typing import Final

from app.domain.enums import MoveKind, MoveMood
from app.domain.errors import InvalidMoveLibraryError

HAND_SIZE: Final = 5
# Facts the app can flip through after the hand's own.
EXTRA_SPARKS: Final = 8
MOOD_PICKS: Final = 3
MAX_TITLE_CHARS: Final = 90
MAX_DETAIL_CHARS: Final = 140
# Cards of a kind must be seen this often before a dislike is believed.
MIN_SEEN_TO_LEARN: Final = 4
# Skipped this share of the time, a kind stops being dealt where something else can go.
AVOID_SKIP_RATE: Final = 0.75

_ID: Final = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
_LIBRARY_KINDS: Final = (MoveKind.SPARK, MoveKind.WANDER, MoveKind.TASTE, MoveKind.PAUSE)
_MIN_PAUSE_SECONDS: Final = 10
_MAX_PAUSE_SECONDS: Final = 300

MOOD_LABELS: Final[dict[MoveMood, str]] = {
    MoveMood.BORED: "I'm bored",
    MoveMood.FIVE_MINUTES: "I have five minutes",
    MoveMood.UNWIND: "Help me switch off",
    MoveMood.CURIOUS: "Tell me something",
}
PLAY_LABELS: Final[dict[MoveKind, str]] = {
    MoveKind.SPARK: "Tell me more",
    MoveKind.WANDER: "I'm in",
    MoveKind.TASTE: "I'm in",
    MoveKind.PAUSE: "Start",
    MoveKind.PERSON: "Write a note",
    MoveKind.IDEA: "Explore it",
    MoveKind.USEFUL: "Get ready",
}


@dataclass(frozen=True, slots=True)
class LibraryMove:
    id: str
    kind: MoveKind
    title: str
    detail: str
    moods: tuple[MoveMood, ...] = ()
    prompt: str | None = None
    seconds: int | None = None


@dataclass(frozen=True, slots=True)
class Move:
    """One card, as dealt."""

    id: str
    kind: MoveKind
    title: str
    detail: str
    # Why this card today. Only a personal card has one: it comes from the user's own life.
    why: str | None = None
    # What Play does: open a chat, with a skill on or a message waiting, or start the quiet
    # screen. With none of them, the card is simply something to go and do.
    skill: str | None = None
    prompt: str | None = None
    seconds: int | None = None

    @property
    def play_label(self) -> str:
        return PLAY_LABELS[self.kind]


@dataclass(frozen=True, slots=True)
class QuietPerson:
    id: uuid.UUID
    name: str
    weeks: int


@dataclass(frozen=True, slots=True)
class OldIdea:
    id: uuid.UUID
    title: str
    noted: str


@dataclass(frozen=True, slots=True)
class Meeting:
    id: uuid.UUID
    title: str


@dataclass(frozen=True, slots=True)
class Personal:
    """What in the user's own life could earn a card today."""

    quiet_person: QuietPerson | None = None
    old_idea: OldIdea | None = None
    meeting_today: Meeting | None = None


@dataclass(frozen=True, slots=True)
class MoveLibrary:
    moves: tuple[LibraryMove, ...]

    def of_kind(self, kind: MoveKind) -> tuple[LibraryMove, ...]:
        return tuple(move for move in self.moves if move.kind is kind)

    def with_mood(self, mood: MoveMood) -> tuple[LibraryMove, ...]:
        return tuple(move for move in self.moves if mood in move.moods)


def parse_library(document: object) -> MoveLibrary:
    """The library file, checked. Raises ``InvalidMoveLibraryError``, so a bad entry stops
    the deploy instead of reaching a card that overflows or a button that does nothing."""
    if not isinstance(document, Mapping):
        raise InvalidMoveLibraryError("the library must be a mapping of kinds to moves")
    moves: list[LibraryMove] = []
    seen: set[str] = set()
    for kind in _LIBRARY_KINDS:
        entries = document.get(kind.value)
        if not isinstance(entries, list) or not entries:
            raise InvalidMoveLibraryError(f"there are no {kind.value} moves")
        for entry in entries:
            move = _parsed(entry, kind)
            if move.id in seen:
                raise InvalidMoveLibraryError(f"{move.id} appears twice")
            seen.add(move.id)
            moves.append(move)
    return MoveLibrary(tuple(moves))


def _parsed(entry: object, kind: MoveKind) -> LibraryMove:
    if not isinstance(entry, Mapping):
        raise InvalidMoveLibraryError(f"a {kind.value} move is not a mapping")
    identifier = str(entry.get("id", ""))
    if not _ID.match(identifier):
        raise InvalidMoveLibraryError(f"'{identifier}' is not a valid id")
    title = str(entry.get("title", "")).strip()
    detail = str(entry.get("detail", "")).strip()
    if not title or len(title) > MAX_TITLE_CHARS:
        raise InvalidMoveLibraryError(f"{identifier}: title must be 1-{MAX_TITLE_CHARS} chars")
    if not detail or len(detail) > MAX_DETAIL_CHARS:
        raise InvalidMoveLibraryError(f"{identifier}: detail must be 1-{MAX_DETAIL_CHARS} chars")
    try:
        moods = tuple(MoveMood(mood) for mood in entry.get("moods") or ())
    except ValueError as error:
        raise InvalidMoveLibraryError(f"{identifier}: unknown mood") from error
    seconds = entry.get("seconds")
    if (kind is MoveKind.PAUSE) != isinstance(seconds, int):
        raise InvalidMoveLibraryError(f"{identifier}: a pause, and only a pause, has seconds")
    if isinstance(seconds, int) and not _MIN_PAUSE_SECONDS <= seconds <= _MAX_PAUSE_SECONDS:
        raise InvalidMoveLibraryError(f"{identifier}: seconds out of range")
    prompt = entry.get("prompt")
    return LibraryMove(
        id=identifier,
        kind=kind,
        title=title,
        detail=detail,
        moods=moods,
        prompt=str(prompt).strip() if prompt else None,
        seconds=seconds if isinstance(seconds, int) else None,
    )


def _order(moves: Sequence[LibraryMove], owner_id: uuid.UUID, name: str) -> list[LibraryMove]:
    """``moves`` in this user's own order, which stays the same from day to day."""
    return random.Random(f"{owner_id}:{name}").sample(list(moves), len(moves))


def _of_the_day(
    moves: Sequence[LibraryMove], owner_id: uuid.UUID, name: str, day: date, *, offset: int = 0
) -> LibraryMove:
    order = _order(moves, owner_id, name)
    return order[(day.toordinal() + offset) % len(order)]


def _card(move: LibraryMove) -> Move:
    prompt = move.prompt
    if move.kind is MoveKind.SPARK:
        prompt = f"Tell me more about this: {move.title}"
    return Move(
        id=move.id,
        kind=move.kind,
        title=move.title,
        detail=move.detail,
        prompt=prompt,
        seconds=move.seconds,
    )


def _personal_card(personal: Personal, day: date) -> Move | None:
    """Someone worth a hello, or an idea worth another look, in turn on days with both."""
    person = personal.quiet_person
    idea = personal.old_idea
    if person is not None and (idea is None or day.toordinal() % 2 == 0):
        return Move(
            id=f"person-{person.id}",
            kind=MoveKind.PERSON,
            title=f"Say hello to {person.name}.",
            detail="No agenda. Just because.",
            why=f"You haven't mentioned them in {person.weeks} weeks.",
            prompt=f"Help me write a short, warm note to {person.name}, with no agenda.",
        )
    if idea is not None:
        return Move(
            id=f"idea-{idea.id}",
            kind=MoveKind.IDEA,
            title=f"Still thinking about this? {idea.title}",
            detail="Worth another look, or worth letting go.",
            why=f"You noted this {idea.noted}.",
            prompt=f"Let's explore my idea: {idea.title}. What would a small first step be?",
        )
    return None


def _useful_card(personal: Personal, day: date) -> Move | None:
    """The one serious card a hand can hold. Weekends never get one."""
    meeting = personal.meeting_today
    if meeting is None or day.weekday() >= 5:
        return None
    return Move(
        id=f"useful-{meeting.id}",
        kind=MoveKind.USEFUL,
        title=f"Walk into {meeting.title} ready.",
        detail="Who they are, what you said last time, what to ask.",
        why="It's on your calendar today.",
        skill="prep",
        prompt=f"Get me ready for {meeting.title}.",
    )


def _avoided(skip_rates: Mapping[MoveKind, float], kind: MoveKind) -> bool:
    return skip_rates.get(kind, 0.0) >= AVOID_SKIP_RATE


def skip_rate(played: int, skipped: int) -> float:
    """How often a kind is skipped, or 0 until there is enough to go on."""
    seen = played + skipped
    return skipped / seen if seen >= MIN_SEEN_TO_LEARN else 0.0


def deal(
    library: MoveLibrary,
    *,
    owner_id: uuid.UUID,
    day: date,
    personal: Personal,
    skip_rates: Mapping[MoveKind, float],
) -> list[Move]:
    """Today's hand. The same inputs give the same hand, so it is safe to deal it again."""

    def from_library(kind: MoveKind, offset: int = 0) -> Move:
        return _card(_of_the_day(library.of_kind(kind), owner_id, kind.value, day, offset=offset))

    # Wander or taste, whichever this person takes to; turn about when they like both.
    first, second = (
        (MoveKind.WANDER, MoveKind.TASTE)
        if day.toordinal() % 2 == 0
        else (MoveKind.TASTE, MoveKind.WANDER)
    )
    if _avoided(skip_rates, first) and not _avoided(skip_rates, second):
        first, second = second, first

    spark = from_library(MoveKind.SPARK)
    outing = from_library(first)
    quiet = (
        from_library(second, offset=1)
        if _avoided(skip_rates, MoveKind.PAUSE)
        else from_library(MoveKind.PAUSE)
    )
    personal_card = _personal_card(personal, day) or from_library(second)
    last = _useful_card(personal, day) or from_library(first, offset=1)

    # The opening card changes from day to day; a serious card, if any, always comes last.
    opening = [spark, personal_card, outing, quiet]
    turn = day.toordinal() % len(opening)
    return [*opening[turn:], *opening[:turn], last]


def spark_of_the_day(library: MoveLibrary, *, owner_id: uuid.UUID, day: date) -> Move:
    """Today's fact, the same one the user's hand holds."""
    sparks = library.of_kind(MoveKind.SPARK)
    return _card(_of_the_day(sparks, owner_id, MoveKind.SPARK.value, day))


def more_sparks(library: MoveLibrary, *, owner_id: uuid.UUID, day: date) -> list[Move]:
    """Facts after the hand's own, for anyone who wants another one."""
    sparks = library.of_kind(MoveKind.SPARK)
    return [
        _card(_of_the_day(sparks, owner_id, MoveKind.SPARK.value, day, offset=offset))
        for offset in range(1, min(EXTRA_SPARKS, len(sparks) - 1) + 1)
    ]


def mood_picks(
    library: MoveLibrary, mood: MoveMood, *, owner_id: uuid.UUID, day: date
) -> list[Move]:
    """A few moves for how the user feels right now."""
    moves = library.with_mood(mood)
    return [
        _card(_of_the_day(moves, owner_id, mood.value, day, offset=offset))
        for offset in range(min(MOOD_PICKS, len(moves)))
    ]
