"""Who may use this deployment (ADR-078).

Three sources, read together: the owners, ``ACCESS_ALLOWED_EMAILS`` from the server's
settings, and ``allowed_emails``, which the owner edits from their phone. With no list at
all the deployment is open, as it always was. The database list is checked on every
request, so it is kept in memory for a moment; a change made here takes effect at once.
"""

import re
import time
import uuid
from collections.abc import Callable, Collection
from dataclasses import dataclass
from datetime import datetime
from typing import Final

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.db.session import transaction
from app.domain.errors import InvalidAccessChangeError
from app.models.allowed_email import AllowedEmail
from app.models.app_user import AppUser

_CACHE_SECONDS: Final = 30.0
_EMAIL: Final = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_EMAIL_MAX: Final = 320


@dataclass(frozen=True, slots=True)
class AccessEntry:
    email: str
    # Set on the server or an owner: the phone can see it but not take it away.
    locked: bool
    is_owner: bool
    added_at: datetime | None
    # Whether they have signed in yet.
    joined: bool


@dataclass(frozen=True, slots=True)
class AccessView:
    entries: tuple[AccessEntry, ...]
    # False while there is no list at all: anyone who signs in gets in.
    invite_only: bool


class AccessList:
    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        *,
        configured: Collection[str],
        owners: Collection[str],
        monotonic: Callable[[], float] = time.monotonic,
    ) -> None:
        self._session_factory = session_factory
        self._configured = frozenset(configured)
        self._owners = frozenset(owners)
        self._monotonic = monotonic
        self._listed: frozenset[str] | None = None
        self._read_at = 0.0

    async def _emails(self) -> frozenset[str]:
        now = self._monotonic()
        if self._listed is None or now - self._read_at > _CACHE_SECONDS:
            async with self._session_factory() as session:
                self._listed = frozenset(await session.scalars(select(AllowedEmail.email)))
            self._read_at = now
        return self._listed

    async def allows(self, email: str | None) -> bool:
        listed = await self._emails()
        if not self._configured and not listed:
            return True
        if email is None:
            return False
        address = email.lower()
        return address in self._owners or address in self._configured or address in listed

    async def view(self) -> AccessView:
        async with self._session_factory() as session:
            rows = list(
                await session.scalars(select(AllowedEmail).order_by(AllowedEmail.created_at))
            )
            joined = {
                (email or "").lower() for email in await session.scalars(select(AppUser.email))
            }
        added = {row.email: row.created_at for row in rows}
        ordered = [
            *sorted(self._owners),
            *sorted(self._configured - self._owners),
            *[row.email for row in rows if row.email not in self._owners | self._configured],
        ]
        return AccessView(
            entries=tuple(
                AccessEntry(
                    email=email,
                    locked=email in self._owners or email in self._configured,
                    is_owner=email in self._owners,
                    added_at=added.get(email),
                    joined=email in joined,
                )
                for email in ordered
            ),
            invite_only=bool(self._configured or added),
        )

    async def add(self, email: str, *, added_by: uuid.UUID) -> None:
        address = email.strip().lower()
        if len(address) > _EMAIL_MAX or _EMAIL.match(address) is None:
            raise InvalidAccessChangeError("That doesn't look like an email address.")
        async with transaction(self._session_factory) as session:
            await session.execute(
                insert(AllowedEmail)
                .values(email=address, added_by=added_by)
                .on_conflict_do_nothing(index_elements=["email"])
            )
        self._listed = None

    async def remove(self, email: str) -> None:
        address = email.strip().lower()
        if address in self._owners:
            raise InvalidAccessChangeError("An owner can't be removed.")
        if address in self._configured:
            raise InvalidAccessChangeError(
                "That email is set in the server's settings, so it can't be removed here."
            )
        async with transaction(self._session_factory) as session:
            await session.execute(delete(AllowedEmail).where(AllowedEmail.email == address))
        self._listed = None
