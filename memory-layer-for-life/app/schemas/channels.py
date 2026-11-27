"""Channels (ADR-070): feeds the user describes, filled from the web each day."""

import uuid
from datetime import date

from pydantic import Field

from app.domain.channels import PROMPT_MAX
from app.schemas.common import ResponseSchema, StrictSchema
from app.services.channels import ChannelView


class ChannelCreateRequest(StrictSchema):
    prompt: str = Field(
        min_length=3,
        max_length=PROMPT_MAX,
        description="What the feed is for, in the user's words.",
    )


class ChannelCardResponse(ResponseSchema):
    id: uuid.UUID
    title: str
    body: str
    url: str = Field(description="The page the card rests on.")
    source_title: str | None
    site: str


class ChannelResponse(ResponseSchema):
    id: uuid.UUID
    title: str
    prompt: str
    day: date | None = Field(description="The day the cards were made for.")
    stale: bool = Field(description="Today's cards are not made yet.")
    cards: list[ChannelCardResponse]


class ChannelListResponse(ResponseSchema):
    items: list[ChannelResponse]


def to_channel_response(view: ChannelView) -> ChannelResponse:
    return ChannelResponse(
        id=view.id,
        title=view.title,
        prompt=view.prompt,
        day=view.day,
        stale=view.stale,
        cards=[
            ChannelCardResponse(
                id=card.id,
                title=card.title,
                body=card.body,
                url=card.url,
                source_title=card.source_title,
                site=card.site,
            )
            for card in view.cards
        ],
    )
