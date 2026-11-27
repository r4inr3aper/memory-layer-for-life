"""Your mind: the user's thoughts read together (ADR-063)."""

import uuid
from typing import Any

from fastapi import APIRouter

from app.api.dependencies import MindServiceDep, PrincipalDep
from app.core.exceptions import ErrorResponse
from app.schemas.mind import (
    MindResponse,
    ThoughtDetailResponse,
    ThoughtsResponse,
    to_mind_response,
    to_thought_detail,
    to_thoughts_response,
)

router = APIRouter()

_AUTH: dict[int | str, dict[str, Any]] = {
    401: {"model": ErrorResponse, "description": "No valid access token"},
    503: {"model": ErrorResponse, "description": "User sign-in is not configured"},
}


@router.get(
    "",
    response_model=MindResponse,
    responses=_AUTH,
    summary="Show your mind",
    description=(
        "The latest reading of the user's ideas, views, decisions, plans, and open questions "
        "together: themes, links between thoughts, shifts in a view, a quote in their own "
        "words, a next step, and open questions. Every item was checked against the thoughts "
        "it cites. No model is called; `stale` says whether the thoughts changed since."
    ),
)
async def get_mind(principal: PrincipalDep, mind: MindServiceDep) -> MindResponse:
    return to_mind_response(await mind.view(principal))


@router.post(
    "/refresh",
    response_model=MindResponse,
    responses={
        **_AUTH,
        503: {"model": ErrorResponse, "description": "The thoughts could not be read now"},
    },
    summary="Read your thoughts again",
    description=(
        "Reads the thoughts together with the model when they have changed since the last "
        "reading, at most once every 30 minutes; otherwise returns the stored map as is."
    ),
)
async def refresh_mind(principal: PrincipalDep, mind: MindServiceDep) -> MindResponse:
    return to_mind_response(await mind.refresh(principal))


@router.get(
    "/thoughts",
    response_model=ThoughtsResponse,
    responses=_AUTH,
    summary="Every thought to browse, what to come back to, and feelings",
)
async def get_thoughts(principal: PrincipalDep, mind: MindServiceDep) -> ThoughtsResponse:
    return to_thoughts_response(await mind.thoughts(principal))


@router.get(
    "/thoughts/{thought_id}",
    response_model=ThoughtDetailResponse,
    responses={**_AUTH, 404: {"model": ErrorResponse, "description": "No such thought"}},
    summary="One thought: its themes, connections, and what else was said near it",
)
async def get_thought(
    thought_id: uuid.UUID, principal: PrincipalDep, mind: MindServiceDep
) -> ThoughtDetailResponse:
    return to_thought_detail(await mind.thought(principal, thought_id))
