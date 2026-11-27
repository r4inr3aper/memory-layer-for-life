"""Product analytics (ADR-066): the app's usage events in, and the operator's dashboard out."""

from typing import Annotated, Any

from fastapi import APIRouter, Query, status

from app.api.dependencies import AnalyticsServiceDep, OptionalPrincipalDep
from app.core.exceptions import ErrorResponse
from app.schemas.analytics import AnalyticsAccepted, AnalyticsBatch

router = APIRouter()
console_router = APIRouter()

_INVALID: dict[int | str, dict[str, Any]] = {
    422: {"model": ErrorResponse, "description": "An event carries something it may not"},
}


@router.post(
    "/events",
    status_code=status.HTTP_202_ACCEPTED,
    response_model=AnalyticsAccepted,
    responses=_INVALID,
    summary="Send usage events",
    description=(
        "A batch of up to 100 usage events from the app: event names, the screen, and short "
        "flat properties, never what the person wrote. Works before sign-in, when events "
        "belong to the install; signed in, they belong to the user and are deleted with "
        "them. An event id already stored is skipped, so a batch can be sent again safely."
    ),
)
async def send_events(
    batch: AnalyticsBatch, principal: OptionalPrincipalDep, analytics: AnalyticsServiceDep
) -> AnalyticsAccepted:
    return AnalyticsAccepted(accepted=await analytics.ingest(principal, batch))


Days = Annotated[int, Query(ge=1, le=180)]


@console_router.get("/overview", summary="Usage: active people, sessions, and trends")
async def overview(analytics: AnalyticsServiceDep, days: Days = 30) -> dict[str, Any]:
    return await analytics.overview(days)


@console_router.get("/retention", summary="Usage: who comes back, by first week")
async def retention(
    analytics: AnalyticsServiceDep, weeks: Annotated[int, Query(ge=1, le=26)] = 8
) -> dict[str, Any]:
    return await analytics.retention(weeks)


@console_router.get("/features", summary="Usage: features, screens, taps, and events")
async def features(analytics: AnalyticsServiceDep, days: Days = 30) -> dict[str, Any]:
    return await analytics.features(days)


@console_router.get("/funnels", summary="Usage: how far people get through key paths")
async def funnels(analytics: AnalyticsServiceDep, days: Days = 30) -> list[dict[str, Any]]:
    return await analytics.funnels(days)


@console_router.get("/performance", summary="Usage: request and reply speed, errors, networks")
async def performance(analytics: AnalyticsServiceDep, days: Days = 7) -> dict[str, Any]:
    return await analytics.performance(days)


@console_router.get("/people", summary="Usage: each person, from their events")
async def people(analytics: AnalyticsServiceDep, days: Days = 30) -> list[dict[str, Any]]:
    return await analytics.people(days)


@console_router.get("/people/{actor}/timeline", summary="Usage: one person's events, newest first")
async def timeline(
    actor: str,
    analytics: AnalyticsServiceDep,
    limit: Annotated[int, Query(ge=1, le=2000)] = 300,
) -> list[dict[str, Any]]:
    return await analytics.timeline(actor, limit)


@console_router.get("/insights", summary="Usage: what stands out, in plain words")
async def insights(analytics: AnalyticsServiceDep) -> list[dict[str, str]]:
    return await analytics.insights()
