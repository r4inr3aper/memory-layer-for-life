"""How a day's hand is dealt: no model, nothing repeated, and rarely anything serious."""

import uuid
from datetime import date, timedelta
from pathlib import Path

import pytest

from app.domain.enums import MoveKind, MoveMood
from app.domain.errors import InvalidMoveLibraryError
from app.domain.moves import (
    AVOID_SKIP_RATE,
    HAND_SIZE,
    MAX_DETAIL_CHARS,
    MAX_TITLE_CHARS,
    Meeting,
    OldIdea,
    Personal,
    QuietPerson,
    deal,
    mood_picks,
    more_sparks,
    parse_library,
    skip_rate,
)
from app.domain.week import week_title
from app.services.moves import load_move_library

OWNER = uuid.UUID("01a1b2ed-7c35-73e2-bba7-a3c0e02b0f41")
# A Thursday.
DAY = date(2026, 11, 5)
SATURDAY = date(2026, 11, 7)
LIBRARY = load_move_library()
SERIOUS = {MoveKind.USEFUL}
MEETING = Meeting(id=uuid.uuid4(), title="the board review")


def hand(day: date = DAY, personal: Personal | None = None, **rates: float) -> list:
    return deal(
        LIBRARY,
        owner_id=OWNER,
        day=day,
        personal=personal or Personal(),
        skip_rates={MoveKind(kind): rate for kind, rate in rates.items()},
    )


# --- The library ------------------------------------------------------------------------


def test_the_shipped_library_is_valid_and_deep_enough_for_months() -> None:
    assert len(LIBRARY.of_kind(MoveKind.SPARK)) >= 40
    assert len(LIBRARY.of_kind(MoveKind.WANDER)) >= 20
    assert len(LIBRARY.of_kind(MoveKind.TASTE)) >= 15
    assert len(LIBRARY.of_kind(MoveKind.PAUSE)) >= 8


def test_every_mood_finds_something() -> None:
    for mood in MoveMood:
        assert len(LIBRARY.with_mood(mood)) >= 10, mood


def test_the_library_stays_off_money_and_work() -> None:
    """Moves are a breath of fresh air. These words belong to other parts of the app."""
    text = Path("app/moves/library.yaml").read_text(encoding="utf-8").lower()
    body = text.split("spark:", 1)[1]

    for word in (" money", "refund", "rupee", "₹", "salary", "productiv", "deadline", " owed"):
        assert word not in body, word


@pytest.mark.parametrize(
    ("entry", "message"),
    [
        ({"id": "Bad Id", "title": "t", "detail": "d"}, "valid id"),
        ({"id": "a", "title": "t" * (MAX_TITLE_CHARS + 1), "detail": "d"}, "title"),
        ({"id": "a", "title": "t", "detail": "d" * (MAX_DETAIL_CHARS + 1)}, "detail"),
        ({"id": "a", "title": "", "detail": "d"}, "title"),
        ({"id": "a", "title": "t", "detail": "d", "moods": ["sleepy"]}, "mood"),
        ({"id": "a", "title": "t", "detail": "d", "seconds": 30}, "seconds"),
    ],
)
def test_a_broken_entry_stops_the_deploy(entry: dict[str, object], message: str) -> None:
    good = {"id": "b", "title": "t", "detail": "d"}
    pause = {"id": "c", "title": "t", "detail": "d", "seconds": 30}
    document = {"spark": [entry], "wander": [good], "taste": [good | {"id": "d"}], "pause": [pause]}

    with pytest.raises(InvalidMoveLibraryError, match=message):
        parse_library(document)


def test_a_pause_needs_its_seconds() -> None:
    entry = {"id": "b", "title": "t", "detail": "d"}
    document = {
        "spark": [{"id": "a", "title": "t", "detail": "d"}],
        "wander": [{"id": "c", "title": "t", "detail": "d"}],
        "taste": [{"id": "e", "title": "t", "detail": "d"}],
        "pause": [entry],
    }

    with pytest.raises(InvalidMoveLibraryError, match="seconds"):
        parse_library(document)


def test_the_same_id_twice_is_refused() -> None:
    good = {"id": "a", "title": "t", "detail": "d"}
    pause = {"id": "c", "title": "t", "detail": "d", "seconds": 30}
    document = {"spark": [good], "wander": [good], "taste": [good], "pause": [pause]}

    with pytest.raises(InvalidMoveLibraryError, match="twice"):
        parse_library(document)


# --- A hand -----------------------------------------------------------------------------


def test_a_hand_is_five_different_cards_with_one_fact() -> None:
    cards = hand()

    assert len(cards) == HAND_SIZE
    assert len({card.id for card in cards}) == HAND_SIZE
    assert sum(card.kind is MoveKind.SPARK for card in cards) == 1


def test_the_same_day_always_gives_the_same_hand() -> None:
    assert hand() == hand()


def test_two_people_get_different_hands() -> None:
    other = deal(LIBRARY, owner_id=uuid.uuid4(), day=DAY, personal=Personal(), skip_rates={})

    assert [card.id for card in other] != [card.id for card in hand()]


def test_nobody_sees_a_fact_twice_until_they_have_seen_them_all() -> None:
    sparks = len(LIBRARY.of_kind(MoveKind.SPARK))

    seen = [
        next(card.id for card in hand(DAY + timedelta(days=offset)) if card.kind is MoveKind.SPARK)
        for offset in range(sparks)
    ]

    assert len(set(seen)) == sparks


def test_a_normal_day_holds_nothing_serious() -> None:
    assert not any(card.kind in SERIOUS for card in hand())


def test_a_meeting_earns_the_one_serious_card_and_it_comes_last() -> None:
    cards = hand(personal=Personal(meeting_today=MEETING))

    assert [card.kind for card in cards].count(MoveKind.USEFUL) == 1
    assert cards[-1].kind is MoveKind.USEFUL
    assert cards[-1].skill == "prep"
    assert "the board review" in cards[-1].title


def test_a_weekend_is_left_alone_even_with_a_meeting() -> None:
    cards = hand(SATURDAY, Personal(meeting_today=MEETING))

    assert not any(card.kind in SERIOUS for card in cards)


def test_a_card_from_your_own_life_says_why() -> None:
    person = QuietPerson(id=uuid.uuid4(), name="Karan", weeks=6)

    [card] = [
        card
        for card in hand(personal=Personal(quiet_person=person))
        if card.kind is MoveKind.PERSON
    ]

    assert card.title == "Say hello to Karan."
    assert card.why == "You haven't mentioned them in 6 weeks."
    assert "Karan" in (card.prompt or "")


def test_people_and_ideas_take_turns() -> None:
    both = Personal(
        quiet_person=QuietPerson(id=uuid.uuid4(), name="Karan", weeks=6),
        old_idea=OldIdea(id=uuid.uuid4(), title="A shared list", noted="3 weeks ago"),
    )

    kinds = {
        kind
        for offset in range(2)
        for kind in (card.kind for card in hand(DAY + timedelta(days=offset), both))
    }

    assert {MoveKind.PERSON, MoveKind.IDEA} <= kinds


def test_a_fact_offers_to_go_further() -> None:
    [spark] = [card for card in hand() if card.kind is MoveKind.SPARK]

    assert spark.play_label == "Tell me more"
    assert spark.title in (spark.prompt or "")


def test_a_pause_starts_the_quiet_screen() -> None:
    [pause] = [card for card in hand() if card.kind is MoveKind.PAUSE]

    assert pause.seconds is not None
    assert pause.play_label == "Start"


# --- Learning from skips ----------------------------------------------------------------


def test_a_few_skips_prove_nothing() -> None:
    assert skip_rate(played=0, skipped=3) == 0.0
    assert skip_rate(played=1, skipped=3) == 0.75


def test_someone_who_skips_every_pause_stops_getting_them() -> None:
    assert any(card.kind is MoveKind.PAUSE for card in hand())

    cards = hand(pause=AVOID_SKIP_RATE)

    assert not any(card.kind is MoveKind.PAUSE for card in cards)
    assert len({card.id for card in cards}) == HAND_SIZE


def test_a_hand_still_has_something_to_try_if_they_skip_everything() -> None:
    cards = hand(wander=1.0, taste=1.0, pause=1.0)

    assert len(cards) == HAND_SIZE


# --- More of it -------------------------------------------------------------------------


def test_more_facts_are_different_from_todays() -> None:
    [spark] = [card for card in hand() if card.kind is MoveKind.SPARK]

    extras = more_sparks(LIBRARY, owner_id=OWNER, day=DAY)

    assert extras
    assert spark.id not in {card.id for card in extras}
    assert len({card.id for card in extras}) == len(extras)


@pytest.mark.parametrize("mood", list(MoveMood))
def test_a_mood_gives_a_few_different_things(mood: MoveMood) -> None:
    picks = mood_picks(LIBRARY, mood, owner_id=OWNER, day=DAY)

    assert len(picks) == 3
    assert len({card.id for card in picks}) == 3


# --- The week's name --------------------------------------------------------------------


@pytest.mark.parametrize(
    ("numbers", "title"),
    [
        ({"done": 9, "moves_played": 5, "person": "Ana", "theme": "Lisbon"}, "The Closer"),
        ({"done": 1, "moves_played": 4, "person": None, "theme": None}, "The Wanderer"),
        ({"done": 1, "moves_played": 0, "person": "Ana", "theme": None}, "The Good Friend"),
        ({"done": 1, "moves_played": 0, "person": "Ana", "theme": "Lisbon"}, "The Deep Thinker"),
        ({"done": 3, "moves_played": 0, "person": None, "theme": None}, "The Steady Hand"),
        ({"done": 0, "moves_played": 0, "person": None, "theme": None}, "The Quiet Week"),
    ],
)
def test_a_week_earns_its_name(numbers: dict[str, object], title: str) -> None:
    assert week_title(**numbers) == title  # type: ignore[arg-type]
