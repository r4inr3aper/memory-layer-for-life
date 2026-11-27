from datetime import date
from typing import Annotated, Any

from fastapi import APIRouter, Query, Response, status
from fastapi.responses import JSONResponse

from app.api.dependencies import (
    AccountServiceDep,
    ContainerDep,
    ExportServiceDep,
    PrincipalDep,
    PushServiceDep,
    StartOverServiceDep,
    StoryServiceDep,
    UsageServiceDep,
    UserServiceDep,
    UsualWeekServiceDep,
)
from app.api.v1.app_mappers import to_me_response, to_usage_history_response, to_usage_response
from app.core.exceptions import ErrorResponse
from app.domain.enums import UsageGranularity
from app.domain.persona import checked_persona
from app.domain.principal import is_owner
from app.schemas.app import (
    AccountDeletionResponse,
    MeResponse,
    PersonaBody,
    RegisterPushTokenRequest,
    StartOverPreviewResponse,
    StartOverRequest,
    StartOverResponse,
    UpdateMeRequest,
    UsageHistoryResponse,
    UsageResponse,
)
from app.schemas.story import StoryResponse, to_story_response
from app.schemas.usual_week import (
    DayPlanBody,
    DayPlanResponse,
    UsualWeekBody,
    UsualWeekResponse,
    to_day_plan,
    to_usual_week,
)
from app.services.export import EXPORT_FORMAT

router = APIRouter()

# FastAPI's type for documented responses.
Responses = dict[int | str, dict[str, Any]]

_AUTH: Responses = {
    401: {"model": ErrorResponse, "description": "No valid access token"},
    503: {"model": ErrorResponse, "description": "User sign-in is not configured"},
}


@router.get("", response_model=MeResponse, responses=_AUTH, summary="Show the signed-in user")
async def get_me(
    principal: PrincipalDep, users: UserServiceDep, container: ContainerDep
) -> MeResponse:
    return to_me_response(
        await users.get(principal), is_owner=is_owner(principal, container.settings.OWNER_EMAILS)
    )


@router.patch(
    "",
    response_model=MeResponse,
    responses={**_AUTH, 422: {"model": ErrorResponse, "description": "A value is not valid"}},
    summary="Personalize the assistant or change notifications",
    description='Changes only the fields sent. A text field sent as null or "" is reset.',
)
async def update_me(
    payload: UpdateMeRequest, principal: PrincipalDep, users: UserServiceDep
) -> MeResponse:
    changes = {field: getattr(payload, field) for field in payload.model_fields_set}
    return to_me_response(await users.update_profile(principal, changes))


@router.delete(
    "",
    response_model=AccountDeletionResponse,
    responses={**_AUTH, 502: {"model": ErrorResponse, "description": "Supabase failed"}},
    summary="Close the account",
    description=(
        "Revokes the user's connected apps, stops everything that runs for them, and deletes "
        "their Supabase sign-in when the API is configured to. Their data is kept (ADR-076)."
    ),
)
async def delete_me(
    principal: PrincipalDep, accounts: AccountServiceDep
) -> AccountDeletionResponse:
    deletion = await accounts.delete(principal)
    return AccountDeletionResponse(
        apps_disconnected=deletion.apps_disconnected,
        apps_not_disconnected=deletion.apps_not_disconnected,
        identity_deleted=deletion.identity_deleted,
    )


@router.get(
    "/usage",
    response_model=UsageResponse,
    responses=_AUTH,
    summary="Show today's usage",
    description=(
        "Prompts (chat messages and scheduled runs) used today against the daily limit, "
        "with tokens and estimated cost. The day is the UTC calendar day."
    ),
)
async def get_usage(principal: PrincipalDep, usage: UsageServiceDep) -> UsageResponse:
    return to_usage_response(await usage.report(principal))


@router.get(
    "/usage/history",
    response_model=UsageHistoryResponse,
    responses=_AUTH,
    summary="Show prompts and cost over time",
    description=(
        "Per day (the last 14), week (the last 12), or month (the last 12), oldest first. "
        "Periods are UTC; weeks start on Monday."
    ),
)
async def get_usage_history(
    principal: PrincipalDep,
    usage: UsageServiceDep,
    granularity: Annotated[UsageGranularity, Query()] = UsageGranularity.DAY,
) -> UsageHistoryResponse:
    return to_usage_history_response(await usage.history(principal, granularity))


@router.get(
    "/export",
    responses={
        **_AUTH,
        200: {
            "content": {"application/json": {}},
            "description": "Everything the app holds for the user, as one JSON file",
        },
    },
    summary="Export my data",
    description=(
        "The account and assistant settings, every memory (sensitive ones included and "
        "marked) with its evidence and history, the people in them, every chat, schedules "
        "with their runs, connected apps (never their credentials), and daily usage. Sent as "
        "an attachment."
    ),
)
async def export_my_data(principal: PrincipalDep, exports: ExportServiceDep) -> JSONResponse:
    document = await exports.export(principal)
    day = str(document["exported_at"])[:10]
    return JSONResponse(
        document,
        headers={"Content-Disposition": f'attachment; filename="{EXPORT_FORMAT}-{day}.json"'},
    )


@router.get(
    "/story", response_model=StoryResponse, responses=_AUTH, summary="What the user has been up to"
)
async def get_story(principal: PrincipalDep, story: StoryServiceDep) -> StoryResponse:
    return to_story_response(await story.story(principal))


@router.get(
    "/usual-week",
    response_model=UsualWeekResponse,
    responses=_AUTH,
    summary="The user's usual week, and the days that differ from it",
)
async def get_usual_week(principal: PrincipalDep, usual: UsualWeekServiceDep) -> UsualWeekResponse:
    return UsualWeekResponse(
        blocks=to_usual_week(await usual.read(principal)).blocks,
        days=[to_day_plan(view) for view in await usual.upcoming_days(principal)],
    )


@router.get(
    "/start-over",
    response_model=StartOverPreviewResponse,
    responses=_AUTH,
    summary="What starting over would delete, and the workouts it would keep",
)
async def start_over_preview(
    principal: PrincipalDep, service: StartOverServiceDep
) -> StartOverPreviewResponse:
    found = await service.preview(principal)
    return StartOverPreviewResponse(
        memories=found.memories,
        messages=found.messages,
        chats=found.chats,
        workouts=found.workouts,
    )


@router.post(
    "/start-over",
    response_model=StartOverResponse,
    responses=_AUTH,
    summary="Delete everything told to the assistant, and every chat",
    description=(
        "Deletes this user's memories, messages, chats, people, and imports for good, so "
        "they can start clean. The account, workouts, week, routines, and apps stay."
    ),
)
async def start_over(
    _payload: StartOverRequest, principal: PrincipalDep, service: StartOverServiceDep
) -> StartOverResponse:
    return StartOverResponse(memories_deleted=await service.start_over(principal))


@router.put(
    "/persona",
    response_model=MeResponse,
    responses={**_AUTH, 422: {"model": ErrorResponse, "description": "The note cannot be saved"}},
    summary="Set how the assistant sounds",
    description=(
        "A manner, a length, a level of humour, and a short note. It changes tone only, and "
        "the note is refused when it tries to do anything else (ADR-081)."
    ),
)
async def put_persona(
    payload: PersonaBody, principal: PrincipalDep, users: UserServiceDep, container: ContainerDep
) -> MeResponse:
    user = await users.set_persona(
        principal,
        checked_persona(
            vibe=payload.vibe, length=payload.length, humour=payload.humour, note=payload.note
        ),
    )
    return to_me_response(user, is_owner=is_owner(principal, container.settings.OWNER_EMAILS))


@router.put(
    "/day-plan/{on}",
    response_model=DayPlanResponse,
    responses={**_AUTH, 422: {"model": ErrorResponse, "description": "Cannot be saved"}},
    summary="Give one date its own plan; no blocks means free all day",
)
async def put_day_plan(
    on: date, payload: DayPlanBody, principal: PrincipalDep, usual: UsualWeekServiceDep
) -> DayPlanResponse:
    return to_day_plan(
        await usual.set_day(principal, on, [block.to_block() for block in payload.blocks])
    )


@router.delete(
    "/day-plan/{on}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=_AUTH,
    summary="Put a date back on the usual week",
)
async def delete_day_plan(
    on: date, principal: PrincipalDep, usual: UsualWeekServiceDep
) -> Response:
    await usual.clear_day(principal, on)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put(
    "/usual-week",
    response_model=UsualWeekBody,
    responses={**_AUTH, 422: {"model": ErrorResponse, "description": "Cannot be saved"}},
    summary="Replace the user's usual week",
)
async def put_usual_week(
    payload: UsualWeekBody, principal: PrincipalDep, usual: UsualWeekServiceDep
) -> UsualWeekBody:
    return to_usual_week(
        await usual.replace(principal, [block.to_block() for block in payload.blocks])
    )


@router.post(
    "/push-tokens",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=_AUTH,
    summary="Register a device for push notifications",
    description="Idempotent. A token already registered moves to this user.",
)
async def register_push_token(
    payload: RegisterPushTokenRequest, principal: PrincipalDep, push: PushServiceDep
) -> Response:
    await push.register(
        principal, payload.token, payload.platform, local_reminders=payload.local_reminders
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete(
    "/push-tokens/{token}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=_AUTH,
    summary="Stop push notifications to a device",
)
async def unregister_push_token(
    token: str, principal: PrincipalDep, push: PushServiceDep
) -> Response:
    await push.unregister(principal, token)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
