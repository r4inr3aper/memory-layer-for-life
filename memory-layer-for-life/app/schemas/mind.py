"""What "Your mind" shows (ADR-063). Thoughts are memories, referred to by id."""

import uuid
from datetime import datetime

from pydantic import Field

from app.domain.memory_policy import display_text
from app.domain.mind import Pointer, Thought
from app.schemas.common import ResponseSchema
from app.services.mind import MindView, ThoughtDetail, ThoughtsView


class ThoughtResponse(ResponseSchema):
    id: uuid.UUID = Field(description="The memory this thought is.")
    kind: str = Field(description="Its memory type: idea, reflection, decision, ...")
    title: str
    created_at: datetime
    done: bool


class ThemeResponse(ResponseSchema):
    name: str
    line: str = Field(description="What connects the thoughts, in one line.")
    thoughts: list[ThoughtResponse]


class LinkResponse(ResponseSchema):
    first: ThoughtResponse
    second: ThoughtResponse
    why: str


class ShiftResponse(ResponseSchema):
    before: ThoughtResponse
    after: ThoughtResponse
    line: str = Field(description="How the view moved.")


class PointerResponse(ResponseSchema):
    thought: ThoughtResponse
    text: str


class KindCountResponse(ResponseSchema):
    kind: str
    count: int


class MindResponse(ResponseSchema):
    thought_count: int = Field(description="Thoughts read: ideas, views, decisions, plans...")
    kinds: list[KindCountResponse] = Field(description="How many of each kind, most first.")
    enough: bool = Field(description="Whether there are enough thoughts to see a pattern in.")
    stale: bool = Field(description="The thoughts changed since the map was drawn.")
    updated_at: datetime | None
    portrait: str | None
    themes: list[ThemeResponse]
    links: list[LinkResponse]
    shifts: list[ShiftResponse]
    quote: PointerResponse | None = Field(description="The user's own words, exactly.")
    next_step: PointerResponse | None
    questions: list[PointerResponse]


class ThoughtsResponse(ResponseSchema):
    thoughts: list[ThoughtResponse] = Field(description="Newest first.")
    revisit: list[ThoughtResponse] = Field(description="Open and old: a different few each day.")
    feelings: list[ThoughtResponse] = Field(description="Reflections, newest first.")
    private_feelings: int = Field(description="Marked sensitive, so counted and never listed.")


class ThoughtThemeResponse(ResponseSchema):
    name: str
    line: str


class ThoughtLinkResponse(ResponseSchema):
    thought: ThoughtResponse
    why: str


class ThoughtShiftResponse(ResponseSchema):
    thought: ThoughtResponse
    line: str
    moved_from: bool = Field(description="The other thought came first; this is where it moved.")


class ThoughtDetailResponse(ResponseSchema):
    thought: ThoughtResponse
    text: str = Field(description="The whole thought, with no label in front of it.")
    themes: list[ThoughtThemeResponse]
    links: list[ThoughtLinkResponse]
    shifts: list[ThoughtShiftResponse]
    related: list[ThoughtResponse] = Field(description="What else was said close to it.")


def to_thought_detail(view: ThoughtDetail) -> ThoughtDetailResponse:
    return ThoughtDetailResponse(
        thought=_thought(view.thought),
        text=display_text(view.thought.text),
        themes=[ThoughtThemeResponse(name=item.name, line=item.line) for item in view.themes],
        links=[
            ThoughtLinkResponse(thought=_thought(item.thought), why=item.why) for item in view.links
        ],
        shifts=[
            ThoughtShiftResponse(
                thought=_thought(item.thought), line=item.line, moved_from=item.moved_from
            )
            for item in view.shifts
        ],
        related=[_thought(item) for item in view.related],
    )


def to_thoughts_response(view: ThoughtsView) -> ThoughtsResponse:
    return ThoughtsResponse(
        thoughts=[_thought(item) for item in view.thoughts],
        revisit=[_thought(item) for item in view.revisit],
        feelings=[_thought(item) for item in view.feelings],
        private_feelings=view.private_feelings,
    )


def _thought(thought: Thought) -> ThoughtResponse:
    return ThoughtResponse(
        id=thought.id,
        kind=thought.kind,
        title=thought.title,
        created_at=thought.created_at,
        done=thought.done,
    )


def to_mind_response(view: MindView) -> MindResponse:
    mind, known = view.mind, view.thoughts

    def pointer(item: Pointer | None) -> PointerResponse | None:
        if item is None or item.thought_id not in known:
            return None
        return PointerResponse(
            thought=_thought(known[item.thought_id]), text=display_text(item.text)
        )

    return MindResponse(
        thought_count=view.stats.thoughts,
        kinds=[KindCountResponse(kind=k.kind, count=k.count) for k in view.stats.kinds],
        enough=view.enough,
        stale=view.stale,
        updated_at=view.updated_at,
        portrait=mind.portrait if mind else None,
        themes=[
            ThemeResponse(
                name=theme.name,
                line=theme.line,
                thoughts=[_thought(known[i]) for i in theme.thought_ids if i in known],
            )
            for theme in (mind.themes if mind else ())
        ],
        links=[
            LinkResponse(
                first=_thought(known[x.first_id]), second=_thought(known[x.second_id]), why=x.why
            )
            for x in (mind.links if mind else ())
            if x.first_id in known and x.second_id in known
        ],
        shifts=[
            ShiftResponse(
                before=_thought(known[x.before_id]), after=_thought(known[x.after_id]), line=x.line
            )
            for x in (mind.shifts if mind else ())
            if x.before_id in known and x.after_id in known
        ],
        quote=pointer(mind.quote if mind else None),
        next_step=pointer(mind.next_step if mind else None),
        questions=[p for q in (mind.questions if mind else ()) if (p := pointer(q))],
    )
