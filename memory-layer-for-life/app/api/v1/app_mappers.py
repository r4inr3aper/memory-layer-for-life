"""Turns service results of the assistant app into API responses."""

from collections.abc import Sequence
from datetime import datetime
from typing import Final
from zoneinfo import ZoneInfo

from app.domain.enums import (
    ChatRole,
    ScheduleDelivery,
    ScheduleFrequency,
    ScheduleRunStatus,
    ScheduleRunTrigger,
    ScheduleStatus,
    Weekday,
)
from app.domain.persona import Persona
from app.domain.skills import Skill, active_slug
from app.domain.tool_catalog import find_tool
from app.models.app_user import AppUser
from app.models.chat_message import ChatMessage
from app.models.chat_thread import ChatThread
from app.models.scheduled_task import ScheduledTask
from app.models.scheduled_task_run import ScheduledTaskRun
from app.schemas.app import (
    ActivityItemResponse,
    BrowserEvent,
    ChatMessageResponse,
    ConnectLinkEvent,
    ErrorEvent,
    FinalEvent,
    MeResponse,
    PersonaBody,
    SavedMemoryResponse,
    ScheduleResponse,
    ScheduleRunResponse,
    SkillResponse,
    TextDeltaEvent,
    ThreadPreview,
    ThreadResponse,
    ToolActionResponse,
    ToolResponse,
    ToolStartedEvent,
    TurnStartedEvent,
    TurnStreamEvent,
    UsageHistoryResponse,
    UsagePeriodResponse,
    UsageResponse,
)
from app.schemas.message_metadata import MessageMetadata
from app.services.assistant.context import (
    BrowserUpdate,
    ConnectLinkShown,
    TextDelta,
    ToolStarted,
    TurnEvent,
    TurnFailed,
    TurnFinished,
    TurnStarted,
)
from app.services.chat import SavedMemory, ThreadListing
from app.services.schedule_runs import rule_of
from app.services.schedules import ActivityEntry
from app.services.tool_connections import ToolView
from app.services.usage import UsageHistory, UsageReport

_UPCOMING_RUNS: Final = 8


def to_usage_history_response(history: UsageHistory) -> UsageHistoryResponse:
    return UsageHistoryResponse(
        granularity=history.granularity,
        currency=history.currency,
        periods=[
            UsagePeriodResponse(
                start=period.start,
                prompts=period.prompts,
                cost_usd=period.cost_usd,
                cost=period.cost,
                input_tokens=period.input_tokens,
                output_tokens=period.output_tokens,
            )
            for period in history.periods
        ],
        total_cost_usd=history.total_cost_usd,
        total_cost=history.total_cost,
        total_prompts=history.total_prompts,
    )


def to_me_response(user: AppUser, *, is_owner: bool = False) -> MeResponse:
    return MeResponse(
        id=user.id,
        email=user.email,
        display_name=user.display_name,
        is_owner=is_owner,
        assistant_name=user.assistant_name,
        assistant_subtitle=user.assistant_subtitle,
        assistant_icon=user.assistant_icon,
        assistant_color=user.assistant_color,
        persona=PersonaBody.model_validate(Persona.from_json(user.persona).to_json()),
        notifications_enabled=user.notifications_enabled,
        memory_capture_enabled=user.memory_capture_enabled,
        timezone=user.timezone,
        brief_enabled=user.brief_enabled,
        brief_time=f"{user.brief_time:%H:%M}",
        reminders_enabled=user.reminders_enabled,
        quiet_hours_start=(
            f"{user.quiet_hours_start:%H:%M}" if user.quiet_hours_start is not None else None
        ),
        quiet_hours_end=f"{user.quiet_hours_end:%H:%M}"
        if user.quiet_hours_end is not None
        else None,
        created_at=user.created_at,
    )


def to_usage_response(report: UsageReport) -> UsageResponse:
    return UsageResponse(
        day=report.day,
        resets_at=report.resets_at,
        prompts_used=report.prompts_used,
        prompt_limit=report.prompt_limit,
        prompts_remaining=report.prompts_remaining,
        chat_messages=report.chat_messages,
        scheduled_runs=report.scheduled_runs,
        input_tokens=report.input_tokens,
        output_tokens=report.output_tokens,
        estimated_cost_usd=report.estimated_cost_usd,
        currency=report.currency,
        estimated_cost=report.estimated_cost,
    )


def to_activity_response(entry: ActivityEntry) -> ActivityItemResponse:
    run, task = entry.run, entry.task
    return ActivityItemResponse(
        run_id=run.id,
        scheduled_task_id=task.id,
        title=task.title,
        trigger=ScheduleRunTrigger(run.trigger),
        status=ScheduleRunStatus(run.status),
        summary=run.summary,
        error_message=run.error_message,
        delivery=ScheduleDelivery(task.delivery),
        finished_at=run.finished_at,
        thread_id=entry.thread_id,
        chat_message_id=run.chat_message_id,
    )


def to_thread_response(thread: ChatThread, now: datetime) -> ThreadResponse:
    response = ThreadResponse.model_validate(thread)
    response.active_skill = active_slug(thread.active_skill, thread.active_skill_until, now)
    return response


_PREVIEW_CHARS = 140


def to_thread_listing_response(listing: ThreadListing, now: datetime) -> ThreadResponse:
    response = to_thread_response(listing.thread, now)
    response.message_count = listing.message_count
    latest = listing.latest
    if latest is not None:
        content = latest.content
        # A routine's result is stored under a heading; the list shows what it found.
        if content.startswith("Scheduled task ") and "\n\n" in content:
            content = content.split("\n\n", 1)[1]
        text = " ".join(content.split())
        if len(text) > _PREVIEW_CHARS:
            text = text[: _PREVIEW_CHARS - 1].rstrip() + "…"
        response.last_message = ThreadPreview(
            role=ChatRole(latest.role), text=text, created_at=latest.created_at
        )
    return response


def to_skill_response(skill: Skill) -> SkillResponse:
    return SkillResponse(
        slug=skill.slug,
        title=skill.title,
        tagline=skill.tagline,
        icon=skill.icon,
        placeholder=skill.placeholder,
        examples=list(skill.examples),
        apps=[spec.name for slug in skill.apps if (spec := find_tool(slug)) is not None],
    )


def to_message_response(
    message: ChatMessage, saved: Sequence[SavedMemory] = ()
) -> ChatMessageResponse:
    return ChatMessageResponse(
        id=message.id,
        thread_id=message.thread_id,
        role=ChatRole(message.role),
        content=message.content,
        metadata=MessageMetadata.from_json(message.metadata_),
        created_at=message.created_at,
        updated_at=message.updated_at,
        saved_memories=[
            SavedMemoryResponse(
                memory_id=memory.memory_id,
                title=memory.title,
                memory_type=memory.memory_type,
                status=memory.status,
            )
            for memory in saved
        ],
    )


def to_stream_event(event: TurnEvent) -> TurnStreamEvent:
    match event:
        case TurnStarted(user_message=message):
            return TurnStartedEvent(user_message=to_message_response(message))
        case TextDelta(text=text):
            return TextDeltaEvent(text=text)
        case ToolStarted(tool=tool, label=label):
            return ToolStartedEvent(tool=tool, label=label)
        case BrowserUpdate(preview=preview):
            return BrowserEvent(browser_preview=preview)
        case ConnectLinkShown(link=link):
            return ConnectLinkEvent(connect_link=link)
        case TurnFinished(message=message):
            return FinalEvent(message=to_message_response(message))
        case TurnFailed(error_code=code, message=text):
            return ErrorEvent(error_code=code, message=text)


def _upcoming_runs(task: ScheduledTask) -> list[datetime]:
    """The next few runs, so the phone can alert even if it is not opened in between."""
    if task.next_run_at is None or task.status != ScheduleStatus.ACTIVE.value:
        return []
    rule = rule_of(task)
    runs = [task.next_run_at]
    while len(runs) < _UPCOMING_RUNS:
        following = rule.next_after(runs[-1])
        if following is None:
            break
        runs.append(following)
    return runs


def to_schedule_response(task: ScheduledTask, run_count: int) -> ScheduleResponse:
    return ScheduleResponse(
        id=task.id,
        title=task.title,
        original_prompt=task.original_prompt,
        task=task.task,
        frequency=ScheduleFrequency(task.frequency),
        local_time=f"{task.local_time:%H:%M}",
        weekdays=[Weekday(day) for day in task.weekdays or ()],
        day_of_month=task.day_of_month,
        start_date=task.start_date,
        interval_hours=task.interval_hours,
        timezone=task.timezone,
        delivery=ScheduleDelivery(task.delivery),
        delivery_target=task.delivery_target,
        status=ScheduleStatus(task.status),
        next_run_at=task.next_run_at,
        upcoming_runs=_upcoming_runs(task),
        next_run_local=(
            f"{task.next_run_at.astimezone(ZoneInfo(task.timezone)):%Y-%m-%dT%H:%M}"
            if task.next_run_at is not None
            else None
        ),
        last_run_at=task.last_run_at,
        last_run_status=(
            ScheduleRunStatus(task.last_run_status) if task.last_run_status is not None else None
        ),
        last_run_summary=task.last_run_summary,
        last_run_error=task.last_run_error,
        run_count=run_count,
        source_thread_id=task.source_thread_id,
        created_at=task.created_at,
        updated_at=task.updated_at,
    )


def to_run_response(run: ScheduledTaskRun) -> ScheduleRunResponse:
    return ScheduleRunResponse.model_validate(run)


def to_tool_response(view: ToolView) -> ToolResponse:
    spec, connection = view.spec, view.connection
    return ToolResponse(
        slug=spec.slug,
        name=spec.name,
        description=spec.description,
        category=spec.category,
        logo_url=spec.logo_url,
        actions=[
            ToolActionResponse(name=action.name, description=action.description)
            for action in spec.actions
        ],
        status=view.status,
        connected_label=connection.connected_label if connection else None,
        connected_email=connection.connected_email if connection else None,
        connected_at=connection.connected_at if connection else None,
        last_checked_at=connection.last_checked_at if connection else None,
    )
