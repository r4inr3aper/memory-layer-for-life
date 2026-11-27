"""Your story, as the app reads it (ADR-078)."""

from datetime import date

from pydantic import BaseModel

from app.domain.story import Moment, Story


class MomentResponse(BaseModel):
    id: str
    title: str
    category: str
    day: date
    people: list[str]


class StoryDayResponse(BaseModel):
    day: date
    moments: list[MomentResponse]


class StoryResponse(BaseModel):
    headline: str
    summary: str | None
    count: int
    days_with_moments: int
    people: list[str]
    on_this_day: MomentResponse | None
    days: list[StoryDayResponse]


def _moment(moment: Moment) -> MomentResponse:
    return MomentResponse(
        id=moment.id,
        title=moment.title,
        category=moment.category,
        day=moment.day,
        people=list(moment.people),
    )


def to_story_response(story: Story) -> StoryResponse:
    return StoryResponse(
        headline=story.headline,
        summary=story.summary,
        count=story.count,
        days_with_moments=story.days_with_moments,
        people=list(story.people),
        on_this_day=_moment(story.on_this_day) if story.on_this_day is not None else None,
        days=[
            StoryDayResponse(day=day.day, moments=[_moment(moment) for moment in day.moments])
            for day in story.days
        ],
    )
