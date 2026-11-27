"""Analytics events from the app (ADR-066). The rules on what an event may carry are checked
here as well as in the app: short names, short flat properties, nothing nested."""

import uuid
from datetime import datetime

from pydantic import Field, field_validator

from app.schemas.common import ResponseSchema, StrictSchema

EVENT_NAME = r"^[a-z][a-z0-9_.]{1,63}$"
MAX_EVENTS = 100
MAX_PROPERTIES = 24
MAX_STRING = 80

PropertyValue = str | int | float | bool | None


class AnalyticsContext(StrictSchema):
    """The device and app every event in a batch came from."""

    install_id: str = Field(min_length=8, max_length=64)
    app_version: str = Field(min_length=1, max_length=32)
    build: str | None = Field(default=None, max_length=32)
    platform: str = Field(min_length=1, max_length=16)
    os_version: str | None = Field(default=None, max_length=32)
    device: str | None = Field(default=None, max_length=64)
    locale: str | None = Field(default=None, max_length=35)
    timezone: str | None = Field(default=None, max_length=64)
    network: str | None = Field(default=None, max_length=32)


class AnalyticsEventIn(StrictSchema):
    id: uuid.UUID
    name: str = Field(pattern=EVENT_NAME)
    screen: str | None = Field(default=None, max_length=80)
    props: dict[str, PropertyValue] = Field(default_factory=dict)
    at: datetime
    session_id: str = Field(min_length=8, max_length=64)

    @field_validator("props")
    @classmethod
    def _short_and_flat(cls, props: dict[str, PropertyValue]) -> dict[str, PropertyValue]:
        if len(props) > MAX_PROPERTIES:
            raise ValueError(f"at most {MAX_PROPERTIES} properties")
        clean: dict[str, PropertyValue] = {}
        for key, value in props.items():
            if len(key) > 64 or not key.replace("_", "").replace(".", "").isalnum():
                raise ValueError(f"not a property name: {key[:20]}")
            clean[key] = value[:MAX_STRING] if isinstance(value, str) else value
        return clean


class AnalyticsBatch(StrictSchema):
    context: AnalyticsContext
    events: list[AnalyticsEventIn] = Field(min_length=1, max_length=MAX_EVENTS)


class AnalyticsAccepted(ResponseSchema):
    accepted: int = Field(description="Events stored now; one already stored is not counted.")
