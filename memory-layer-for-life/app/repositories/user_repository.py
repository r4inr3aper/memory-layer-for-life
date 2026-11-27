import uuid
from collections.abc import Mapping
from datetime import datetime

from sqlalchemy import delete, or_, select, update
from sqlalchemy.dialects.postgresql import insert

from app.domain.enums import FollowUpStatus, ScheduleStatus
from app.models.app_user import AppUser
from app.models.feedback import Feedback
from app.models.follow_up import FollowUp
from app.models.memory import Memory
from app.models.push_token import PushToken
from app.models.scheduled_task import ScheduledTask
from app.repositories.base import BaseRepository


class UserRepository(BaseRepository):
    """Persistence of signed-in users."""

    async def upsert(
        self,
        user_id: uuid.UUID,
        *,
        email: str | None,
        display_name: str | None,
        now: datetime,
    ) -> None:
        """Create the user, or refresh their email and name when the token changed them.

        Safe under concurrent first requests: the insert and the update are one statement.
        """
        statement = insert(AppUser).values(
            id=user_id,
            email=email,
            display_name=display_name,
            created_at=now,
            updated_at=now,
        )
        statement = statement.on_conflict_do_update(
            index_elements=[AppUser.id],
            set_={
                "email": statement.excluded.email,
                "display_name": statement.excluded.display_name,
                "updated_at": now,
            },
            where=or_(
                AppUser.email.is_distinct_from(statement.excluded.email),
                AppUser.display_name.is_distinct_from(statement.excluded.display_name),
            ),
        )
        await self._session.execute(statement)

    async def get(self, user_id: uuid.UUID) -> AppUser | None:
        return await self._session.get(AppUser, user_id)

    async def get_for_update(self, user_id: uuid.UUID) -> AppUser | None:
        return await self._session.get(AppUser, user_id, with_for_update=True)

    async def update_profile(
        self, user: AppUser, changes: Mapping[str, object], *, now: datetime
    ) -> AppUser:
        for field, value in changes.items():
            setattr(user, field, value)
        user.updated_at = now
        await self._session.flush()
        return user

    async def remove_limit(self, user_id: uuid.UUID) -> None:
        """No daily message limit: 0 means unlimited (``app.services.usage``)."""
        await self._session.execute(
            update(AppUser).where(AppUser.id == user_id).values(daily_prompt_limit=0)
        )

    async def is_closed(self, user_id: uuid.UUID) -> bool:
        closed: datetime | None = await self._session.scalar(
            select(AppUser.deleted_at).where(AppUser.id == user_id)
        )
        return closed is not None

    async def close(self, user_id: uuid.UUID, *, now: datetime) -> None:
        """Closes the account: everything they own stays, and nothing runs for them again."""
        await self._session.execute(
            update(AppUser)
            .where(AppUser.id == user_id)
            .values(
                deleted_at=now,
                notifications_enabled=False,
                memory_capture_enabled=False,
                brief_enabled=False,
                reminders_enabled=False,
            )
        )
        await self._session.execute(
            update(ScheduledTask)
            .where(
                ScheduledTask.user_id == user_id,
                ScheduledTask.status.in_(
                    [ScheduleStatus.ACTIVE.value, ScheduleStatus.PAUSED.value]
                ),
            )
            .values(status=ScheduleStatus.CANCELLED.value, next_run_at=None)
        )
        await self._session.execute(
            update(FollowUp)
            .where(FollowUp.user_id == user_id, FollowUp.status == FollowUpStatus.OPEN.value)
            .values(status=FollowUpStatus.DROPPED.value, check_at=None, closed_at=now)
        )
        await self._session.execute(
            update(Memory)
            .where(Memory.owner_id == user_id, Memory.remind_at.is_not(None))
            .values(remind_at=None)
        )
        await self._session.execute(delete(PushToken).where(PushToken.user_id == user_id))

    async def add_feedback(self, feedback: Feedback) -> Feedback:
        self._session.add(feedback)
        await self._session.flush()
        return feedback
