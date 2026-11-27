"""The Gym tab (ADR-077): the week, the lifts, what to do next, and logging a day."""

from datetime import date
from typing import Annotated, Any

from fastapi import APIRouter, Query, status

from app.api.dependencies import GymServiceDep, PrincipalDep
from app.core.exceptions import ErrorResponse
from app.domain.exercises import NAME_MAX, exercise_key, find_exercise, tidy_name
from app.schemas.gym import (
    BodyWeightRequest,
    ExerciseDetailResponse,
    GymDayResponse,
    GymOverviewResponse,
    HeightRequest,
    IdentifiedExerciseResponse,
    SaveDayRequest,
    to_exercise_detail,
    to_gym_day,
    to_gym_overview,
)

router = APIRouter()

Responses = dict[int | str, dict[str, Any]]

_AUTH: Responses = {
    401: {"model": ErrorResponse, "description": "No valid access token"},
    503: {"model": ErrorResponse, "description": "User sign-in is not configured"},
}


@router.get("", response_model=GymOverviewResponse, responses=_AUTH, summary="The Gym tab")
async def overview(principal: PrincipalDep, gym: GymServiceDep) -> GymOverviewResponse:
    return to_gym_overview(await gym.overview(principal))


@router.get(
    "/days/{on}",
    response_model=GymDayResponse,
    responses=_AUTH,
    summary="One day's training, and what the logger offers for it",
)
async def get_day(on: date, principal: PrincipalDep, gym: GymServiceDep) -> GymDayResponse:
    return to_gym_day(await gym.day(principal, on))


@router.put(
    "/days/{on}",
    response_model=GymDayResponse,
    responses={**_AUTH, 422: {"model": ErrorResponse, "description": "Cannot be recorded"}},
    summary="Save a day from the logger",
    description="Replaces the day, so it is safe to send twice. A day with no sets is removed.",
)
async def save_day(
    on: date, payload: SaveDayRequest, principal: PrincipalDep, gym: GymServiceDep
) -> GymDayResponse:
    return to_gym_day(await gym.save_day(principal, on, payload.to_entry()))


@router.delete(
    "/days/{on}", status_code=status.HTTP_204_NO_CONTENT, responses=_AUTH, summary="Remove a day"
)
async def delete_day(on: date, principal: PrincipalDep, gym: GymServiceDep) -> None:
    await gym.delete_day(principal, on)


@router.get(
    "/identify",
    response_model=IdentifiedExerciseResponse,
    responses=_AUTH,
    summary="What a typed name means: the exercise, and the part of the body it trains",
)
async def identify(
    name: Annotated[str, Query(min_length=1, max_length=NAME_MAX)], _: PrincipalDep
) -> IdentifiedExerciseResponse:
    found = find_exercise(name)
    if found is None:
        return IdentifiedExerciseResponse(
            key=exercise_key(name), name=tidy_name(name), measure="weight", area="other"
        )
    return IdentifiedExerciseResponse(
        key=found.key, name=found.name, measure=found.measure.value, area=found.area
    )


@router.get(
    "/exercises/{key}",
    response_model=ExerciseDetailResponse,
    responses={**_AUTH, 404: {"model": ErrorResponse, "description": "Never logged"}},
    summary="One lift over time",
)
async def get_exercise(
    key: str, principal: PrincipalDep, gym: GymServiceDep
) -> ExerciseDetailResponse:
    return to_exercise_detail(await gym.exercise(principal, key))


@router.put(
    "/body-weight/{on}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=_AUTH,
    summary="Record what the user weighed, or clear it with null",
)
async def put_body_weight(
    on: date, payload: BodyWeightRequest, principal: PrincipalDep, gym: GymServiceDep
) -> None:
    await gym.record_body_weight(principal, on, payload.weight_kg)


@router.put(
    "/height",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=_AUTH,
    summary="Record the user's height, or clear it with null",
)
async def put_height(payload: HeightRequest, principal: PrincipalDep, gym: GymServiceDep) -> None:
    await gym.set_height(principal, payload.height_cm)
