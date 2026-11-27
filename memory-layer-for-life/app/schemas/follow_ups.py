"""On it, as the app reads it (ADR-061)."""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import Field

from app.domain.enums import FollowUpStatus
from app.domain.follow_ups import MAX_TITLE_CHARS
from app.models.follow_up import FollowUp
from app.schemas.common import ResponseSchema, StrictSchema


class FollowUpResponse(ResponseSchema):
    id: uuid.UUID
    thread_id: uuid.UUID | None
    title: str
    waiting_for: str = Field(description="What would finish it.")
    next_step: str
    latest: str | None = Field(description="Where it stands, when there is news.")
    status: FollowUpStatus
    check_at: datetime | None = Field(description="When Zoop next looks; null once closed.")
    closed_at: datetime | None
    created_at: datetime


class FollowUpsResponse(ResponseSchema):
    items: list[FollowUpResponse] = Field(
        description="Open ones first, soonest check first, then the most recently finished."
    )


class CreateFollowUpRequest(StrictSchema):
    title: str = Field(min_length=1, max_length=MAX_TITLE_CHARS)


class CloseFollowUpRequest(StrictSchema):
    outcome: Literal["done", "dropped"]


def to_follow_up_response(follow_up: FollowUp) -> FollowUpResponse:
    return FollowUpResponse(
        id=follow_up.id,
        thread_id=follow_up.thread_id,
        title=follow_up.title,
        waiting_for=follow_up.waiting_for,
        next_step=follow_up.next_step,
        latest=follow_up.latest,
        status=FollowUpStatus(follow_up.status),
        check_at=follow_up.check_at,
        closed_at=follow_up.closed_at,
        created_at=follow_up.created_at,
    )
