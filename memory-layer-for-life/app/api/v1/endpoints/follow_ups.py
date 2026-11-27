"""On it: what Zoop is staying on (ADR-061)."""

import uuid
from typing import Any

from fastapi import APIRouter, status

from app.api.dependencies import FollowUpServiceDep, PrincipalDep
from app.core.exceptions import ErrorResponse
from app.domain.enums import FollowUpStatus
from app.schemas.follow_ups import (
    CloseFollowUpRequest,
    CreateFollowUpRequest,
    FollowUpResponse,
    FollowUpsResponse,
    to_follow_up_response,
)
from app.services.follow_ups import FollowUpChange, NewFollowUp

router = APIRouter()

Responses = dict[int | str, dict[str, Any]]

_AUTH: Responses = {
    401: {"model": ErrorResponse, "description": "No valid access token"},
    503: {"model": ErrorResponse, "description": "User sign-in is not configured"},
}


@router.get(
    "",
    response_model=FollowUpsResponse,
    responses=_AUTH,
    summary="List what Zoop is staying on",
)
async def list_follow_ups(
    principal: PrincipalDep, follow_ups: FollowUpServiceDep
) -> FollowUpsResponse:
    found = await follow_ups.list_for(principal)
    return FollowUpsResponse(items=[to_follow_up_response(item) for item in found])


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    response_model=FollowUpResponse,
    responses={**_AUTH, 409: {"model": ErrorResponse, "description": "Too many open"}},
    summary="Ask Zoop to stay on something",
    description="From the On it page's New button. Zoop looks in a few days.",
)
async def create_follow_up(
    payload: CreateFollowUpRequest, principal: PrincipalDep, follow_ups: FollowUpServiceDep
) -> FollowUpResponse:
    title = " ".join(payload.title.split())
    started = await follow_ups.start(
        principal,
        NewFollowUp(
            title=title,
            waiting_for=title,
            next_step="Look for news on this and say what changed.",
        ),
    )
    return to_follow_up_response(started)


@router.post(
    "/{follow_up_id}/close",
    response_model=FollowUpResponse,
    responses={**_AUTH, 404: {"model": ErrorResponse, "description": "No such follow-up"}},
    summary="Finish or drop something",
    description="Zoop stops checking.",
)
async def close_follow_up(
    follow_up_id: uuid.UUID,
    payload: CloseFollowUpRequest,
    principal: PrincipalDep,
    follow_ups: FollowUpServiceDep,
) -> FollowUpResponse:
    closed = await follow_ups.change(
        principal, follow_up_id, FollowUpChange(status=FollowUpStatus(payload.outcome))
    )
    return to_follow_up_response(closed)


@router.post(
    "/{follow_up_id}/reopen",
    response_model=FollowUpResponse,
    responses={**_AUTH, 404: {"model": ErrorResponse, "description": "No such follow-up"}},
    summary="Undo a close",
    description="Zoop goes back to checking.",
)
async def reopen_follow_up(
    follow_up_id: uuid.UUID, principal: PrincipalDep, follow_ups: FollowUpServiceDep
) -> FollowUpResponse:
    return to_follow_up_response(await follow_ups.reopen(principal, follow_up_id))
