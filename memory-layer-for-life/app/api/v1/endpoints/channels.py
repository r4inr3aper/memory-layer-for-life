"""Channels (ADR-070): a feed the user describes, filled from the web once a day."""

import uuid
from typing import Any

from fastapi import APIRouter, Response, status

from app.api.dependencies import ChannelServiceDep, PrincipalDep
from app.core.exceptions import ErrorResponse
from app.schemas.channels import (
    ChannelCreateRequest,
    ChannelListResponse,
    ChannelResponse,
    to_channel_response,
)

router = APIRouter()

_AUTH: dict[int | str, dict[str, Any]] = {
    401: {"model": ErrorResponse, "description": "No valid access token"},
}
_MISSING: dict[int | str, dict[str, Any]] = {
    404: {"model": ErrorResponse, "description": "No such channel"},
}
_UNAVAILABLE: dict[int | str, dict[str, Any]] = {
    503: {"model": ErrorResponse, "description": "The web or the model could not be reached"},
}


@router.get(
    "",
    response_model=ChannelListResponse,
    responses=_AUTH,
    summary="List your channels",
    description="Each channel with its latest cards. `stale` says today's are not made yet.",
)
async def list_channels(
    principal: PrincipalDep, channels: ChannelServiceDep
) -> ChannelListResponse:
    return ChannelListResponse(
        items=[to_channel_response(view) for view in await channels.list_for(principal)]
    )


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    response_model=ChannelResponse,
    responses={
        **_AUTH,
        **_UNAVAILABLE,
        409: {"model": ErrorResponse, "description": "Three already"},
    },
    summary="Make a channel",
    description=(
        "From what the user asked for: names it, plans its searches, and makes today's "
        "cards from pages read for them. Every card links to its page; a number in a card "
        "must be on that page."
    ),
)
async def create_channel(
    payload: ChannelCreateRequest, principal: PrincipalDep, channels: ChannelServiceDep
) -> ChannelResponse:
    return to_channel_response(await channels.create(principal, payload.prompt))


@router.post(
    "/{channel_id}/fill",
    response_model=ChannelResponse,
    responses={**_AUTH, **_MISSING, **_UNAVAILABLE},
    summary="Make today's cards",
    description="Once a day: asking again the same day returns today's cards as they are.",
)
async def fill_channel(
    channel_id: uuid.UUID, principal: PrincipalDep, channels: ChannelServiceDep
) -> ChannelResponse:
    return to_channel_response(await channels.fill(principal, channel_id))


@router.delete(
    "/{channel_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={**_AUTH, **_MISSING},
    summary="Delete a channel",
)
async def delete_channel(
    channel_id: uuid.UUID, principal: PrincipalDep, channels: ChannelServiceDep
) -> Response:
    await channels.delete(principal, channel_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
