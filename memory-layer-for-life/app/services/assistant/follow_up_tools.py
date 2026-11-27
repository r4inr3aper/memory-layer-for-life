"""The assistant's follow-up tools (ADR-061).

A follow-up changes nothing outside the app and the user can see and stop it, so these run
at once. What a check goes on to do in the user's apps is held like any other change.
"""

import uuid
from collections.abc import Mapping
from typing import Final

from pydantic import Field, ValidationError

from app.domain.enums import FollowUpStatus
from app.domain.errors import FollowUpLimitError, RecordNotFoundError
from app.domain.follow_ups import (
    DEFAULT_CHECK_DAYS,
    MAX_CHECK_DAYS,
    MAX_TEXT_CHARS,
    MAX_TITLE_CHARS,
    MIN_CHECK_DAYS,
)
from app.integrations.assistant.base import ToolDefinition
from app.schemas.message_metadata import FollowUpNote
from app.services.assistant.context import TurnContext
from app.services.assistant.tool_base import ToolInput, ToolOutput, invalid_input
from app.services.follow_ups import FollowUpChange, FollowUpService, NewFollowUp

_OPEN_SHOWN: Final = 10


class StartFollowUpInput(ToolInput):
    title: str = Field(min_length=1, max_length=MAX_TITLE_CHARS)
    waiting_for: str = Field(min_length=1, max_length=MAX_TEXT_CHARS)
    next_step: str = Field(min_length=1, max_length=MAX_TEXT_CHARS)
    check_in_days: int = Field(default=DEFAULT_CHECK_DAYS, ge=MIN_CHECK_DAYS, le=MAX_CHECK_DAYS)


class StartFollowUpTool:
    label = "Keeping this on your list"
    definition = ToolDefinition(
        name="start_follow_up",
        description=(
            "Stay on something that ends later than this conversation: a reply the user is "
            "waiting for, a renewal, an application, a booking to confirm. You come back on "
            "a date to check, and tell them only if there is news. Use it when the user asks "
            "you to keep an eye on something, or agrees when you offer."
        ),
        input_schema={
            "type": "object",
            "properties": {
                "title": {"type": "string", "description": "A few words, as a list would say it."},
                "waiting_for": {
                    "type": "string",
                    "description": "What would finish this, specifically.",
                },
                "next_step": {
                    "type": "string",
                    "description": "What you will do at the next check.",
                },
                "check_in_days": {
                    "type": "integer",
                    "minimum": MIN_CHECK_DAYS,
                    "maximum": MAX_CHECK_DAYS,
                    "description": "Days until the next check.",
                },
            },
            "required": ["title", "waiting_for", "next_step"],
        },
    )

    def __init__(self, follow_ups: FollowUpService) -> None:
        self._follow_ups = follow_ups

    async def run(self, arguments: Mapping[str, object], turn: TurnContext) -> ToolOutput:
        try:
            parsed = StartFollowUpInput.model_validate(arguments)
        except ValidationError as error:
            return invalid_input(error)
        try:
            follow_up = await self._follow_ups.start(
                turn.principal,
                NewFollowUp(
                    title=parsed.title,
                    waiting_for=parsed.waiting_for,
                    next_step=parsed.next_step,
                    check_in_days=parsed.check_in_days,
                    thread_id=turn.thread_id,
                ),
            )
        except FollowUpLimitError as error:
            return ToolOutput(error.message, is_error=True)
        assert follow_up.check_at is not None  # a new follow-up is open
        turn.follow_up_note = FollowUpNote(
            follow_up_id=follow_up.id, title=follow_up.title, check_at=follow_up.check_at
        )
        return ToolOutput(
            "You are on it. The app shows the user when you will check. Say so in one short "
            "sentence, and do not promise anything beyond checking."
        )


class ListFollowUpsTool:
    label = "Checking what you're on"
    definition = ToolDefinition(
        name="list_follow_ups",
        description="List what you are staying on for the user, with each one's id.",
        input_schema={"type": "object", "properties": {}},
    )

    def __init__(self, follow_ups: FollowUpService) -> None:
        self._follow_ups = follow_ups

    async def run(self, arguments: Mapping[str, object], turn: TurnContext) -> ToolOutput:
        items = [
            item
            for item in await self._follow_ups.list_for(turn.principal)
            if item.status == FollowUpStatus.OPEN.value
        ][:_OPEN_SHOWN]
        if not items:
            return ToolOutput("You are not staying on anything right now.")
        return ToolOutput(
            "\n".join(
                f"- {item.id}: {item.title}. Waiting for: {item.waiting_for}. "
                f"Next: {item.next_step}."
                for item in items
            )
        )


class UpdateFollowUpInput(ToolInput):
    follow_up_id: uuid.UUID | None = None
    status: FollowUpStatus | None = None
    latest: str | None = Field(default=None, max_length=MAX_TEXT_CHARS)
    next_step: str | None = Field(default=None, min_length=1, max_length=MAX_TEXT_CHARS)
    check_in_days: int | None = Field(default=None, ge=MIN_CHECK_DAYS, le=MAX_CHECK_DAYS)
    worth_telling: bool = False


class UpdateFollowUpTool:
    label = "Updating this"
    definition = ToolDefinition(
        name="update_follow_up",
        description=(
            "Record what you found on something you are staying on, and when to look next. "
            "Mark it done when what it was waiting for has happened, or dropped when the "
            "user no longer wants it."
        ),
        input_schema={
            "type": "object",
            "properties": {
                "follow_up_id": {
                    "type": "string",
                    "description": "From list_follow_ups. Not needed during a check.",
                },
                "status": {"type": "string", "enum": [item.value for item in FollowUpStatus]},
                "latest": {
                    "type": "string",
                    "description": "One line on where it stands, for the user's Today screen.",
                },
                "next_step": {"type": "string"},
                "check_in_days": {
                    "type": "integer",
                    "minimum": MIN_CHECK_DAYS,
                    "maximum": MAX_CHECK_DAYS,
                },
                "worth_telling": {
                    "type": "boolean",
                    "description": (
                        "During a check: true only if something changed that the user "
                        "would want to hear about now."
                    ),
                },
            },
        },
    )

    def __init__(self, follow_ups: FollowUpService) -> None:
        self._follow_ups = follow_ups

    async def run(self, arguments: Mapping[str, object], turn: TurnContext) -> ToolOutput:
        try:
            parsed = UpdateFollowUpInput.model_validate(arguments)
        except ValidationError as error:
            return invalid_input(error)
        # A check may only touch the follow-up it is checking, whatever it read on the way.
        target = turn.follow_up_id or parsed.follow_up_id
        if target is None:
            return ToolOutput("Say which one: follow_up_id, from list_follow_ups.", is_error=True)
        try:
            await self._follow_ups.change(
                turn.principal,
                target,
                FollowUpChange(
                    status=parsed.status,
                    latest=parsed.latest,
                    next_step=parsed.next_step,
                    check_in_days=parsed.check_in_days,
                ),
            )
        except RecordNotFoundError:
            return ToolOutput("There is no such follow-up.", is_error=True)
        turn.follow_up_news = turn.follow_up_news or parsed.worth_telling
        return ToolOutput("Updated.")
