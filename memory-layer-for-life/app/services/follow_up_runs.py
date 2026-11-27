"""Checking on what Zoop stays on (ADR-061).

When a follow-up comes due, the assistant looks: it reads what it can, records where things
stand, and proposes the next step. Nobody is there, so it runs under the same rule as a chat
(ADR-058): a change it wants to make is held on a card in the chat, and waits for the user.

A check that finds nothing says nothing. The push is for news.

The claim moves the next check forward in the same transaction that picks the follow-up, so
a crash cannot run it again in a loop, and several processes cannot both run it.
"""

import asyncio
import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Final

import structlog
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.clock import Clock, utc_now
from app.db.session import transaction
from app.domain.enums import ChatRole, FollowUpStatus, LlmCallOrigin, LlmOperation
from app.domain.errors import DomainError, ProviderNotConfiguredError
from app.domain.follow_ups import DEFAULT_CHECK_DAYS, MAX_CHECKS, next_check_at
from app.domain.principal import Principal
from app.integrations.assistant.base import AssistantModel, UserText
from app.integrations.llm_calls import LlmCallContext
from app.models.follow_up import FollowUp
from app.repositories.chat_repository import ChatRepository
from app.repositories.follow_up_repository import FollowUpRepository
from app.repositories.user_repository import UserRepository
from app.schemas.message_metadata import MessageMetadata
from app.services.assistant.agent import AssistantAgent
from app.services.assistant.context import TurnContext
from app.services.assistant.prompts import follow_up_context, follow_up_instructions
from app.services.assistant.tools import AssistantToolbox
from app.services.chat import MAIN_THREAD_TITLE, append_message
from app.services.life_state import user_timezone
from app.services.notifications import PushNotice, PushService
from app.services.pacing import ALWAYS_ON, BackgroundPacer
from app.services.usage import UsageService

logger = structlog.get_logger(__name__)

DEFAULT_BATCH_SIZE: Final = 10
_GAVE_UP: Final = (
    "I've checked on this {checks} times and it hasn't moved, so I've stopped. Tell me if "
    "you'd like me to keep going."
)
_PUSH_BODY_CHARS: Final = 140


@dataclass(frozen=True, slots=True)
class _Claimed:
    id: uuid.UUID
    principal: Principal
    timezone: str
    title: str
    waiting_for: str
    next_step: str
    thread_id: uuid.UUID | None
    assistant_name: str | None
    checks: int


class FollowUpDispatcher:
    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        *,
        model: AssistantModel | None,
        toolbox: AssistantToolbox,
        usage: UsageService,
        push: PushService,
        max_steps: int,
        default_timezone: str,
        batch_size: int = DEFAULT_BATCH_SIZE,
        clock: Clock = utc_now,
    ) -> None:
        self._session_factory = session_factory
        self._agent = AssistantAgent(model, max_steps=max_steps) if model is not None else None
        self._toolbox = toolbox
        self._usage = usage
        self._push = push
        self._default_timezone = default_timezone
        self._batch_size = batch_size
        self._clock = clock

    async def next_due(self) -> datetime | None:
        async with self._session_factory() as session:
            return await FollowUpRepository(session).next_check_at()

    async def run_due(self) -> int:
        """Check what is due. One failure never stops the rest."""
        if self._agent is None:
            return 0
        claimed = await self._claim()
        for item in claimed:
            try:
                await self._check(item)
            except DomainError as error:
                # Out of today's quota, or a provider problem: the next check tries again.
                logger.warning("follow_up_check_skipped", error_code=error.code)
            except Exception:
                logger.exception("follow_up_check_failed", follow_up_id=str(item.id))
        return len(claimed)

    async def _claim(self) -> list[_Claimed]:
        now = self._clock()
        claimed: list[_Claimed] = []
        async with transaction(self._session_factory) as session:
            users = UserRepository(session)
            for follow_up in await FollowUpRepository(session).lock_due(
                now, limit=self._batch_size
            ):
                user = await users.get(follow_up.user_id)
                zone = user_timezone(user, self._default_timezone)
                follow_up.checks += 1
                follow_up.check_at = next_check_at(now, DEFAULT_CHECK_DAYS, zone)
                follow_up.updated_at = now
                if follow_up.checks > MAX_CHECKS:
                    await self._give_up(session, follow_up, now)
                    continue
                claimed.append(
                    _Claimed(
                        id=follow_up.id,
                        principal=Principal(
                            id=follow_up.user_id,
                            email=user.email if user is not None else None,
                            display_name=user.display_name if user is not None else None,
                        ),
                        timezone=zone.key,
                        title=follow_up.title,
                        waiting_for=follow_up.waiting_for,
                        next_step=follow_up.next_step,
                        thread_id=follow_up.thread_id,
                        assistant_name=user.assistant_name if user is not None else None,
                        checks=follow_up.checks,
                    )
                )
        return claimed

    async def _give_up(self, session: AsyncSession, follow_up: FollowUp, now: datetime) -> None:
        follow_up.status = FollowUpStatus.DROPPED.value
        follow_up.check_at = None
        follow_up.closed_at = now
        follow_up.latest = "Stopped after many checks with no change."
        await self._post(
            session,
            user_id=follow_up.user_id,
            thread_id=follow_up.thread_id,
            text=_GAVE_UP.format(checks=MAX_CHECKS),
            metadata=MessageMetadata(),
            now=now,
        )

    async def _check(self, item: _Claimed) -> None:
        agent = self._agent
        if agent is None:
            raise ProviderNotConfiguredError
        async with transaction(self._session_factory) as session:
            await self._usage.count_scheduled_run(
                session, item.principal.id, timezone_name=item.timezone
            )
        task = (
            f"Check on this: {item.title}. It is finished when: {item.waiting_for}. "
            f"Your planned next step: {item.next_step}."
        )
        turn = TurnContext(
            principal=item.principal,
            timezone_name=item.timezone,
            original_prompt=task,
            allow_proposals=False,
            thread_id=item.thread_id,
            follow_up_id=item.id,
        )
        result = await agent.run(
            instructions=follow_up_instructions(self._toolbox.capabilities),
            context=follow_up_context(
                now=self._clock(),
                timezone_name=item.timezone,
                title=item.title,
                check_number=item.checks,
                assistant_name=item.assistant_name,
            ),
            history=[UserText(task)],
            tools=self._toolbox.for_follow_up(),
            turn=turn,
            operation=LlmOperation.SCHEDULED_TASK,
            call_context=LlmCallContext(origin=LlmCallOrigin.SCHEDULER, user_id=item.principal.id),
        )
        # Restraint is the point: a card always needs the user; otherwise only news does.
        if not (turn.held_actions or turn.follow_up_news) or not result.text.strip():
            return
        now = self._clock()
        async with transaction(self._session_factory) as session:
            thread_id = await self._post(
                session,
                user_id=item.principal.id,
                thread_id=item.thread_id,
                text=result.text,
                metadata=MessageMetadata(app_actions=turn.held_actions or None),
                now=now,
            )
        await self._push.notify(
            PushNotice(
                user_id=item.principal.id,
                title=item.title,
                body=result.text[:_PUSH_BODY_CHARS],
                data={"thread_id": str(thread_id)},
            )
        )

    async def _post(
        self,
        session: AsyncSession,
        *,
        user_id: uuid.UUID,
        thread_id: uuid.UUID | None,
        text: str,
        metadata: MessageMetadata,
        now: datetime,
    ) -> uuid.UUID:
        chat = ChatRepository(session)
        thread = await chat.get_thread(user_id, thread_id) if thread_id is not None else None
        if thread is None:
            thread = await chat.ensure_main_thread(user_id, title=MAIN_THREAD_TITLE, now=now)
        await append_message(
            chat, thread, role=ChatRole.ASSISTANT, content=text, metadata=metadata, now=now
        )
        return thread.id


class FollowUpLoop:
    """Runs a pass every ``interval_seconds`` while the API runs, or as the pacer allows."""

    def __init__(
        self,
        dispatcher: FollowUpDispatcher,
        *,
        interval_seconds: float,
        pacer: BackgroundPacer = ALWAYS_ON,
    ) -> None:
        self._dispatcher = dispatcher
        self._interval_seconds = interval_seconds
        self._pacer = pacer
        self._task: asyncio.Task[None] | None = None

    def start(self) -> None:
        if self._task is None:
            self._task = asyncio.create_task(self._loop(), name="follow-up-loop")

    async def stop(self) -> None:
        if self._task is not None:
            self._task.cancel()
            await asyncio.gather(self._task, return_exceptions=True)
            self._task = None

    async def _loop(self) -> None:
        while True:
            try:
                await self._dispatcher.run_due()
            except Exception:
                logger.exception("follow_up_pass_failed")
            next_due = await self._pacer.next_due(self._dispatcher.next_due, loop="follow-ups")
            await self._pacer.sleep(self._interval_seconds, next_due=next_due)
