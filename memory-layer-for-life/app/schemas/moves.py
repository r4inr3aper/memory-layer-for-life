"""The day's hand of Moves, as the app reads it."""

from datetime import date

from pydantic import Field

from app.domain.enums import MoveKind, MoveMood
from app.domain.moves import Move
from app.schemas.common import ResponseSchema
from app.services.moves import Hand, WeekView


class MoveResponse(ResponseSchema):
    id: str
    kind: MoveKind
    title: str
    detail: str
    why: str | None = Field(description="Why today, on a card from the user's own life.")
    play_label: str = Field(description="What the card's main button says.")
    skill: str | None = Field(description="Play opens the chat with this skill on.")
    prompt: str | None = Field(description="Play opens the chat with this message waiting.")
    seconds: int | None = Field(description="Play starts the quiet screen for this long.")


class MoodPicksResponse(ResponseSchema):
    mood: MoveMood
    label: str
    moves: list[MoveResponse]


class HandResponse(ResponseSchema):
    day: date = Field(description="The user's local date. A new hand comes with a new day.")
    cards: list[MoveResponse] = Field(description="What is left of today's hand, in order.")
    dealt: int
    played: int
    spark: MoveResponse = Field(description="Today's fact, for the Today screen.")
    deck: list[MoveResponse] = Field(
        default_factory=list, description="All of today's cards, in order. None ever leave."
    )
    started: list[MoveResponse] = Field(
        default_factory=list, description="Cards started today; they stay for the day."
    )
    more_sparks: list[MoveResponse] = Field(description="More facts, for anyone who wants one.")
    moods: list[MoodPicksResponse]
    has_played_before: bool


class WeekResponse(ResponseSchema):
    start: date
    end: date
    title: str = Field(description="A name for the week, earned by its numbers.")
    done: int = Field(description="Things finished in the last seven days.")
    moves_played: int
    person: str | None = Field(description="Who the user mentioned most, when anyone stood out.")
    theme: str | None = Field(description="What kept coming up, when anything did.")


def to_week_response(week: WeekView) -> WeekResponse:
    return WeekResponse(
        start=week.start,
        end=week.end,
        title=week.title,
        done=week.done,
        moves_played=week.moves_played,
        person=week.person,
        theme=week.theme,
    )


def to_move_response(move: Move) -> MoveResponse:
    return MoveResponse(
        id=move.id,
        kind=move.kind,
        title=move.title,
        detail=move.detail,
        why=move.why,
        play_label=move.play_label,
        skill=move.skill,
        prompt=move.prompt,
        seconds=move.seconds,
    )


def to_hand_response(hand: Hand) -> HandResponse:
    return HandResponse(
        day=hand.day,
        cards=[to_move_response(card) for card in hand.cards],
        dealt=hand.dealt,
        played=hand.played,
        spark=to_move_response(hand.spark),
        deck=[to_move_response(card) for card in hand.deck],
        started=[to_move_response(card) for card in hand.started],
        more_sparks=[to_move_response(card) for card in hand.more_sparks],
        moods=[
            MoodPicksResponse(
                mood=picks.mood,
                label=picks.label,
                moves=[to_move_response(move) for move in picks.moves],
            )
            for picks in hand.moods
        ],
        has_played_before=hand.has_played_before,
    )
