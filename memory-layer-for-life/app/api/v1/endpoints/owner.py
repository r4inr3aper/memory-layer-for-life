"""The owner console (ADR-078): only an owner's verified sign-in gets past `OwnerDep`."""

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Query, status

from app.api.dependencies import AccessListDep, AnalyticsServiceDep, OwnerDep, OwnerServiceDep
from app.core.exceptions import ErrorResponse
from app.schemas.owner import (
    AccessResponse,
    AddAccessRequest,
    OwnerOverviewResponse,
    OwnerPeopleResponse,
    OwnerPersonResponse,
    PersonLimitRequest,
)

router = APIRouter()

Responses = dict[int | str, dict[str, Any]]

_AUTH: Responses = {
    401: {"model": ErrorResponse, "description": "No valid access token"},
    403: {"model": ErrorResponse, "description": "Not the owner"},
}


@router.get(
    "/overview", response_model=OwnerOverviewResponse, responses=_AUTH, summary="The whole app"
)
async def overview(_: OwnerDep, owner: OwnerServiceDep) -> OwnerOverviewResponse:
    return OwnerOverviewResponse.model_validate(await owner.overview())


@router.get(
    "/people", response_model=OwnerPeopleResponse, responses=_AUTH, summary="Everyone, by counts"
)
async def people(_: OwnerDep, owner: OwnerServiceDep) -> OwnerPeopleResponse:
    return OwnerPeopleResponse(
        items=[OwnerPersonResponse.model_validate(person) for person in await owner.people()]
    )


@router.patch(
    "/people/{user_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={**_AUTH, 404: {"model": ErrorResponse, "description": "No such person"}},
    summary="Set someone's messages a day; null is the default, 0 is no limit",
)
async def set_limit(
    user_id: uuid.UUID, payload: PersonLimitRequest, _: OwnerDep, owner: OwnerServiceDep
) -> None:
    await owner.set_limit(user_id, payload.daily_limit)


AnalyticsDays = Annotated[int, Query(ge=1, le=180)]


@router.get("/analytics", responses=_AUTH, summary="How the app is being used: the headline")
async def analytics(
    _: OwnerDep, usage: AnalyticsServiceDep, days: AnalyticsDays = 30
) -> dict[str, Any]:
    return await usage.owner_summary(days)


@router.get(
    "/analytics/details", responses=_AUTH, summary="What people use, where they stop, what breaks"
)
async def analytics_details(
    _: OwnerDep, usage: AnalyticsServiceDep, days: AnalyticsDays = 30
) -> dict[str, Any]:
    return await usage.owner_details(days)


@router.get("/access", response_model=AccessResponse, responses=_AUTH, summary="Who may sign in")
async def read_access(_: OwnerDep, access: AccessListDep) -> AccessResponse:
    return AccessResponse.model_validate(await access.view())


@router.post(
    "/access",
    response_model=AccessResponse,
    status_code=status.HTTP_201_CREATED,
    responses={**_AUTH, 422: {"model": ErrorResponse, "description": "Not an email address"}},
    summary="Let someone in",
)
async def add_access(
    payload: AddAccessRequest, owner: OwnerDep, access: AccessListDep
) -> AccessResponse:
    await access.add(payload.email, added_by=owner.id)
    return AccessResponse.model_validate(await access.view())


@router.delete(
    "/access/{email}",
    response_model=AccessResponse,
    responses={**_AUTH, 409: {"model": ErrorResponse, "description": "Cannot be removed here"}},
    summary="Take someone off the list",
)
async def remove_access(email: str, _: OwnerDep, access: AccessListDep) -> AccessResponse:
    await access.remove(email)
    return AccessResponse.model_validate(await access.view())
