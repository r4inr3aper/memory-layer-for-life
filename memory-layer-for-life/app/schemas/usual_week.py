"""The usual week, as the app reads and writes it (ADR-079)."""

from datetime import date, time
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.domain.enums import Weekday
from app.services.usual_week import Block, DayBlock, DayPlanView

_CLOCK = Annotated[str, StringConstraints(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")]


class UsualBlockBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label: str = Field(min_length=1, max_length=40)
    start: _CLOCK
    end: _CLOCK
    days: list[Weekday] = Field(min_length=1, max_length=7)

    def to_block(self) -> Block:
        return Block(
            label=self.label,
            starts_at=time.fromisoformat(self.start),
            ends_at=time.fromisoformat(self.end),
            days=tuple(self.days),
        )


class UsualWeekBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    blocks: list[UsualBlockBody] = Field(max_length=30)


class DayBlockBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label: str = Field(min_length=1, max_length=40)
    start: _CLOCK
    end: _CLOCK

    def to_block(self) -> DayBlock:
        return DayBlock(
            label=self.label,
            starts_at=time.fromisoformat(self.start),
            ends_at=time.fromisoformat(self.end),
        )


class DayPlanBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    blocks: list[DayBlockBody] = Field(default_factory=list, max_length=30)


class DayPlanResponse(BaseModel):
    on: date
    blocks: list[DayBlockBody]


class UsualWeekResponse(BaseModel):
    blocks: list[UsualBlockBody]
    # Dates from today on that differ from the usual week.
    days: list[DayPlanResponse]


def to_day_plan(view: DayPlanView) -> DayPlanResponse:
    return DayPlanResponse(
        on=view.on,
        blocks=[
            DayBlockBody(
                label=block.label,
                start=f"{block.starts_at:%H:%M}",
                end=f"{block.ends_at:%H:%M}",
            )
            for block in view.blocks
        ],
    )


def to_usual_week(blocks: list[Block]) -> UsualWeekBody:
    return UsualWeekBody(
        blocks=[
            UsualBlockBody(
                label=block.label,
                start=f"{block.starts_at:%H:%M}",
                end=f"{block.ends_at:%H:%M}",
                days=list(block.days),
            )
            for block in blocks
        ]
    )
