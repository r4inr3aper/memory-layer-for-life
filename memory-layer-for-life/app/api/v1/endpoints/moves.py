"""The day's hand of Moves (ADR-060)."""

from typing import Any

from fastapi import APIRouter, Response, status

from app.api.dependencies import MovesServiceDep, PrincipalDep
from app.core.exceptions import ErrorResponse
from app.domain.enums import MoveAction
from app.schemas.moves import HandResponse, WeekResponse, to_hand_response, to_week_response

router = APIRouter()

Responses = dict[int | str, dict[str, Any]]

_AUTH: Responses = {
    401: {"model": ErrorResponse, "description": "No valid access token"},
    503: {"model": ErrorResponse, "description": "User sign-in is not configured"},
}
_CARD: Responses = {
    **_AUTH,
    404: {"model": ErrorResponse, "description": "Not a card in today's hand"},
}


@router.get(
    "",
    response_model=HandResponse,
    responses=_AUTH,
    summary="Show today's hand",
    description=(
        "Five cards a day, dealt from a library a person checked and from the user's own "
        "records, without any model. Cards already played or skipped are left out, so an "
        "empty list means today's hand is finished. Also holds today's fact, more facts, "
        "and a few moves for each mood."
    ),
)
async def get_hand(principal: PrincipalDep, moves: MovesServiceDep) -> HandResponse:
    return to_hand_response(await moves.hand(principal))


@router.get(
    "/week",
    response_model=WeekResponse,
    responses=_AUTH,
    summary="Show the week's poster",
    description="The last seven days in a few true numbers. No model is used.",
)
async def get_week(principal: PrincipalDep, moves: MovesServiceDep) -> WeekResponse:
    return to_week_response(await moves.week(principal))


@router.post(
    "/{move_id}/played",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=_CARD,
    summary="Say a card was played",
)
async def played(move_id: str, principal: PrincipalDep, moves: MovesServiceDep) -> Response:
    await moves.record(principal, move_id, MoveAction.PLAYED)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{move_id}/skipped",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=_CARD,
    summary="Say a card was skipped",
    description="Kinds of card a person keeps skipping are dealt less.",
)
async def skipped(move_id: str, principal: PrincipalDep, moves: MovesServiceDep) -> Response:
    await moves.record(principal, move_id, MoveAction.SKIPPED)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
