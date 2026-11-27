"""The owner's view of the app, on their phone (ADR-078).

Who is in, how much they use it, what it costs, and what stands out. Counts only: the owner
sees that someone sent twelve messages, never what they said. Nothing here reads a message
or a memory's words.
"""

import uuid
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Any, Final

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.clock import Clock, utc_now
from app.db.session import transaction
from app.domain.enums import LlmCallStatus
from app.domain.errors import RecordNotFoundError
from app.models.analytics_event import AnalyticsEvent
from app.models.app_user import AppUser
from app.models.daily_usage import DailyUsage
from app.models.llm_call import LlmCall
from app.models.memory import Memory
from app.models.push_token import PushToken
from app.models.workout import Workout
from app.services.analytics import AnalyticsService

_WINDOW: Final = timedelta(days=30)
_WEEK: Final = timedelta(days=7)
_DAY: Final = timedelta(days=1)
_CHART_DAYS: Final = 14
_TOP_FEATURES: Final = 6


@dataclass(frozen=True, slots=True)
class DayCount:
    day: date
    active: int
    messages: int


@dataclass(frozen=True, slots=True)
class OwnerOverview:
    people: int
    active_today: int
    active_week: int
    messages_today: int
    messages_month: int
    cost_today_usd: float
    cost_month_usd: float
    failed_calls_today: int
    # Devices the server can reach. Zero means no routine result can be pushed to anyone.
    push_devices: int
    days: tuple[DayCount, ...]
    features: tuple[dict[str, Any], ...]
    insights: tuple[dict[str, str], ...]


@dataclass(frozen=True, slots=True)
class OwnerPerson:
    id: uuid.UUID
    email: str | None
    name: str | None
    joined_at: datetime
    last_seen: datetime | None
    closed: bool
    messages_today: int
    messages_month: int
    cost_month_usd: float
    memories: int
    workouts: int
    daily_limit: int | None


class OwnerService:
    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        *,
        analytics: AnalyticsService,
        clock: Clock = utc_now,
    ) -> None:
        self._session_factory = session_factory
        self._analytics = analytics
        self._clock = clock

    async def overview(self) -> OwnerOverview:
        now = self._clock()
        today = now.date()
        since = now - _WINDOW
        chart_from = today - timedelta(days=_CHART_DAYS - 1)
        async with self._session_factory() as session:
            people = await session.scalar(
                select(func.count()).select_from(AppUser).where(AppUser.deleted_at.is_(None))
            )
            active_today = await self._active(session, now - _DAY)
            active_week = await self._active(session, now - _WEEK)
            messages_today = await self._messages(session, today)
            messages_month = await self._messages(session, since.date())
            cost_today = await self._cost(session, now - _DAY)
            cost_month = await self._cost(session, since)
            failed = await session.scalar(
                select(func.count())
                .select_from(LlmCall)
                .where(
                    LlmCall.started_at >= now - _DAY,
                    LlmCall.status == LlmCallStatus.FAILED.value,
                )
            )
            devices = await session.scalar(select(func.count()).select_from(PushToken))
            active_by_day = dict(
                (
                    await session.execute(
                        select(
                            func.date(AnalyticsEvent.occurred_at),
                            func.count(func.distinct(AnalyticsEvent.user_id)),
                        )
                        .where(AnalyticsEvent.occurred_at >= chart_from)
                        .group_by(func.date(AnalyticsEvent.occurred_at))
                    )
                )
                .tuples()
                .all()
            )
            messages_by_day = dict(
                (
                    await session.execute(
                        select(DailyUsage.day, func.sum(DailyUsage.chat_messages))
                        .where(DailyUsage.day >= chart_from)
                        .group_by(DailyUsage.day)
                    )
                )
                .tuples()
                .all()
            )
        features = await self._analytics.features(30)
        ranked = sorted(features["features"], key=lambda item: item["people"], reverse=True)
        return OwnerOverview(
            people=people or 0,
            active_today=active_today,
            active_week=active_week,
            messages_today=messages_today,
            messages_month=messages_month,
            cost_today_usd=cost_today,
            cost_month_usd=cost_month,
            failed_calls_today=failed or 0,
            push_devices=devices or 0,
            days=tuple(
                DayCount(
                    day=chart_from + timedelta(days=offset),
                    active=int(active_by_day.get(chart_from + timedelta(days=offset), 0)),
                    messages=int(messages_by_day.get(chart_from + timedelta(days=offset), 0)),
                )
                for offset in range(_CHART_DAYS)
            ),
            features=tuple(ranked[:_TOP_FEATURES]),
            insights=tuple(await self._analytics.insights()),
        )

    async def _active(self, session: AsyncSession, since: datetime) -> int:
        found = await session.scalar(
            select(func.count(func.distinct(AnalyticsEvent.user_id))).where(
                AnalyticsEvent.occurred_at >= since
            )
        )
        return found or 0

    async def _messages(self, session: AsyncSession, since: date) -> int:
        found = await session.scalar(
            select(func.sum(DailyUsage.chat_messages)).where(DailyUsage.day >= since)
        )
        return int(found or 0)

    async def _cost(self, session: AsyncSession, since: datetime) -> float:
        found = await session.scalar(
            select(func.sum(LlmCall.estimated_cost_usd)).where(LlmCall.started_at >= since)
        )
        return round(float(found or Decimal(0)), 4)

    async def people(self) -> list[OwnerPerson]:
        now = self._clock()
        today = now.date()
        since = now - _WINDOW
        async with self._session_factory() as session:
            users = list(await session.scalars(select(AppUser).order_by(AppUser.created_at)))
            today_counts = await self._by_user(
                session,
                select(DailyUsage.user_id, DailyUsage.chat_messages).where(DailyUsage.day == today),
            )
            month_counts = await self._by_user(
                session,
                select(DailyUsage.user_id, func.sum(DailyUsage.chat_messages))
                .where(DailyUsage.day >= since.date())
                .group_by(DailyUsage.user_id),
            )
            costs = await self._by_user(
                session,
                select(LlmCall.user_id, func.sum(LlmCall.estimated_cost_usd))
                .where(LlmCall.started_at >= since, LlmCall.user_id.is_not(None))
                .group_by(LlmCall.user_id),
            )
            seen = await self._by_user(
                session,
                select(AnalyticsEvent.user_id, func.max(AnalyticsEvent.occurred_at))
                .where(AnalyticsEvent.user_id.is_not(None))
                .group_by(AnalyticsEvent.user_id),
            )
            memories = await self._by_user(
                session, select(Memory.owner_id, func.count()).group_by(Memory.owner_id)
            )
            workouts = await self._by_user(
                session, select(Workout.user_id, func.count()).group_by(Workout.user_id)
            )
        return [
            OwnerPerson(
                id=user.id,
                email=user.email,
                name=user.display_name,
                joined_at=user.created_at,
                last_seen=seen.get(user.id),
                closed=user.deleted_at is not None,
                messages_today=int(today_counts.get(user.id, 0)),
                messages_month=int(month_counts.get(user.id, 0)),
                cost_month_usd=round(float(costs.get(user.id, 0)), 4),
                memories=int(memories.get(user.id, 0)),
                workouts=int(workouts.get(user.id, 0)),
                daily_limit=user.daily_prompt_limit,
            )
            for user in users
        ]

    async def _by_user(self, session: AsyncSession, statement: Any) -> dict[uuid.UUID, Any]:
        rows = await session.execute(statement)
        return {row[0]: row[1] for row in rows}

    async def set_limit(self, user_id: uuid.UUID, limit: int | None) -> None:
        """A person's messages a day. None goes back to the default, 0 means no limit."""
        async with transaction(self._session_factory) as session:
            user = await session.get(AppUser, user_id)
            if user is None:
                raise RecordNotFoundError("User", str(user_id))
            user.daily_prompt_limit = limit
