"""Setting the user's usual week from a sentence in chat (ADR-079)."""

from collections.abc import Mapping
from datetime import date, time
from typing import Literal

from pydantic import Field, ValidationError

from app.domain.enums import Weekday
from app.domain.errors import DomainError
from app.integrations.assistant.base import ToolDefinition
from app.services.assistant.context import TurnContext
from app.services.assistant.tool_base import ToolInput, ToolOutput, invalid_input
from app.services.usual_week import Block, DayBlock, UsualWeekService, free_windows

_DAY = Literal["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]


class BlockInput(ToolInput):
    label: str = Field(min_length=1, max_length=40)
    start: str
    end: str
    days: list[_DAY] = Field(min_length=1, max_length=7)


class SetUsualWeekInput(ToolInput):
    blocks: list[BlockInput] = Field(min_length=1, max_length=30)


class SetUsualWeekTool:
    label = "Saving your usual week"
    definition = ToolDefinition(
        name="set_usual_week",
        description=(
            "Save what the user's normal week looks like, when they describe it: 'office 10 to "
            "5, half an hour home, then work till 9, Monday to Friday' is three blocks. Replaces "
            "the whole week, so send every block. Today uses it to say when they are next free."
        ),
        input_schema={
            "type": "object",
            "properties": {
                "blocks": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "label": {"type": "string", "description": "'Office', 'Commute'."},
                            "start": {"type": "string", "description": "HH:MM, 24-hour, local."},
                            "end": {"type": "string", "description": "HH:MM, 24-hour, local."},
                            "days": {
                                "type": "array",
                                "items": {
                                    "type": "string",
                                    "enum": [day.value for day in Weekday],
                                },
                            },
                        },
                        "required": ["label", "start", "end", "days"],
                    },
                },
            },
            "required": ["blocks"],
        },
    )

    def __init__(self, usual_week: UsualWeekService) -> None:
        self._usual_week = usual_week

    async def run(self, arguments: Mapping[str, object], turn: TurnContext) -> ToolOutput:
        try:
            parsed = SetUsualWeekInput.model_validate(arguments)
            blocks = [
                Block(
                    label=block.label,
                    starts_at=time.fromisoformat(block.start),
                    ends_at=time.fromisoformat(block.end),
                    days=tuple(Weekday(day) for day in block.days),
                )
                for block in parsed.blocks
            ]
            saved = await self._usual_week.replace(turn.principal, blocks)
        except ValidationError as error:
            return invalid_input(error)
        except ValueError:
            return ToolOutput("Times must be HH:MM, 24-hour.", is_error=True)
        except DomainError as error:
            return ToolOutput(error.message, is_error=True)
        lines = "; ".join(f"{b.label} {b.starts_at:%H:%M}-{b.ends_at:%H:%M}" for b in saved)
        return ToolOutput(f"Saved their usual week: {lines}. Confirm in a line.")


class DayBlockInput(ToolInput):
    label: str = Field(min_length=1, max_length=40)
    start: str
    end: str


class SetDayPlanInput(ToolInput):
    date: str
    free: bool = False
    blocks: list[DayBlockInput] = Field(default_factory=list, max_length=30)
    back_to_usual: bool = False


class SetDayPlanTool:
    label = "Updating your day"
    definition = ToolDefinition(
        name="set_day_plan",
        description=(
            "Change one date only, when the user says it differs from their usual week: 'today "
            "is a holiday' (free=true), 'tomorrow I'm only in the office 11 to 2' (blocks), or "
            "'back to normal tomorrow' (back_to_usual=true). Today's screen updates at once."
        ),
        input_schema={
            "type": "object",
            "properties": {
                "date": {"type": "string", "description": "YYYY-MM-DD, the user's calendar."},
                "free": {"type": "boolean", "description": "The whole day is free."},
                "blocks": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "label": {"type": "string"},
                            "start": {"type": "string", "description": "HH:MM, 24-hour."},
                            "end": {"type": "string", "description": "HH:MM, 24-hour."},
                        },
                        "required": ["label", "start", "end"],
                    },
                },
                "back_to_usual": {"type": "boolean"},
            },
            "required": ["date"],
        },
    )

    def __init__(self, usual_week: UsualWeekService) -> None:
        self._usual_week = usual_week

    async def run(self, arguments: Mapping[str, object], turn: TurnContext) -> ToolOutput:
        try:
            parsed = SetDayPlanInput.model_validate(arguments)
            on = date.fromisoformat(parsed.date)
            if parsed.back_to_usual:
                await self._usual_week.clear_day(turn.principal, on)
                return ToolOutput(f"{on:%a %d %b} is back on their usual week. Say so briefly.")
            blocks = [
                DayBlock(
                    label=block.label,
                    starts_at=time.fromisoformat(block.start),
                    ends_at=time.fromisoformat(block.end),
                )
                for block in parsed.blocks
            ]
            await self._usual_week.set_day(turn.principal, on, [] if parsed.free else blocks)
        except ValidationError as error:
            return invalid_input(error)
        except ValueError:
            return ToolOutput("Dates must be YYYY-MM-DD and times HH:MM.", is_error=True)
        except DomainError as error:
            return ToolOutput(error.message, is_error=True)
        shown = "free all day" if parsed.free or not blocks else f"{len(blocks)} blocks"
        return ToolOutput(f"Saved {on:%a %d %b} as {shown}. Confirm in a line.")


class MyFreeTimeInput(ToolInput):
    date: str | None = None


def _clock(minutes: int) -> str:
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


class MyFreeTimeTool:
    label = "Checking your day"
    definition = ToolDefinition(
        name="my_free_time",
        description=(
            "When the user is busy and free on a date, from their usual week, any change to "
            "that day, and the events of their connected calendar. Call it when they ask what "
            "is on tomorrow, what to do with their free time, or whether they are free."
        ),
        input_schema={
            "type": "object",
            "properties": {
                "date": {"type": "string", "description": "YYYY-MM-DD; today if left out."},
            },
        },
    )

    def __init__(self, usual_week: UsualWeekService) -> None:
        self._usual_week = usual_week

    async def run(self, arguments: Mapping[str, object], turn: TurnContext) -> ToolOutput:
        try:
            parsed = MyFreeTimeInput.model_validate(arguments)
            on = date.fromisoformat(parsed.date) if parsed.date else None
        except ValidationError as error:
            return invalid_input(error)
        except ValueError:
            return ToolOutput("The date must be YYYY-MM-DD.", is_error=True)
        day = on or await self._usual_week.today(turn.principal)
        schedule = await self._usual_week.schedule_for(turn.principal, day)
        events = await self._usual_week.calendar_events(turn.principal, day)
        busy = "; ".join(
            f"{block.label} {block.starts_at:%H:%M}-{block.ends_at:%H:%M}"
            for block in schedule.blocks
        )
        timed = [block for event in events if (block := event.as_block()) is not None]
        free = ", ".join(
            f"{_clock(a)}-{_clock(b)}" for a, b in free_windows([*schedule.blocks, *timed])
        )
        calendar = "; ".join(
            f"{event.title} at {event.starts_at:%H:%M}"
            if event.starts_at is not None
            else f"{event.title} (all day)"
            for event in events
        )
        on_calendar = (
            f" Calendar: {calendar}. Free time assumes each event takes an hour." if events else ""
        )
        return ToolOutput(
            f"{day:%A %d %B}. Busy: {busy or 'nothing'}.{on_calendar} "
            f"Free: {free or 'no real gaps'}. "
            "To suggest what to do, call search_memories for what they care about first, then "
            "web_search for what is on nearby, and fit each idea to a free window."
        )
