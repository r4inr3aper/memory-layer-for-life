"""What the owner console reads and writes (ADR-078). Counts only, never anyone's words."""

import uuid
from datetime import date, datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field


class OwnerModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class OwnerDayResponse(OwnerModel):
    day: date
    active: int
    messages: int


class OwnerOverviewResponse(OwnerModel):
    people: int
    active_today: int
    active_week: int
    messages_today: int
    messages_month: int
    cost_today_usd: float
    cost_month_usd: float
    failed_calls_today: int
    push_devices: int
    days: list[OwnerDayResponse]
    features: list[dict[str, Any]]
    insights: list[dict[str, str]]


class OwnerPersonResponse(OwnerModel):
    id: uuid.UUID
    email: str | None
    name: str | None
    joined_at: datetime
    last_seen: datetime | None
    closed: bool
    messages_today: int
    messages_month: int
    cost_month_usd: float
    memories: int
    workouts: int
    daily_limit: int | None


class OwnerPeopleResponse(BaseModel):
    items: list[OwnerPersonResponse]


class AccessEntryResponse(OwnerModel):
    email: str
    locked: bool
    is_owner: bool
    added_at: datetime | None
    joined: bool


class AccessResponse(OwnerModel):
    entries: list[AccessEntryResponse]
    invite_only: bool


class AddAccessRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: str = Field(min_length=3, max_length=320)


class PersonLimitRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    daily_limit: int | None = Field(ge=0, le=100000)
