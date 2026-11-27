"""Delete what one person told Zoop: memories, messages, chats, people, and imports.

Their account stays, so an owner is still the owner afterwards (ownership comes from
OWNER_EMAILS and their sign-in, not from anything deleted here). Workouts, usual week,
routines, and connected apps stay too. This is the same delete as the button in Settings.

Without --confirm it only prints what it would do:

    python scripts/start_over_user.py someone@example.com
    python scripts/start_over_user.py someone@example.com --confirm
"""

import argparse
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.config import Settings
from app.domain.principal import Principal, is_owner
from app.models.app_user import AppUser
from app.services.account import StartOverService


def _url(settings: Settings) -> str:
    value = settings.DATABASE_URL
    return value.get_secret_value() if hasattr(value, "get_secret_value") else str(value)


async def main(email: str, *, confirm: bool) -> int:
    settings = Settings()
    engine = create_async_engine(_url(settings), hide_parameters=True)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    try:
        async with factory() as session:
            users = list(
                await session.scalars(
                    select(AppUser).where(
                        func.lower(AppUser.email) == email.lower(), AppUser.deleted_at.is_(None)
                    )
                )
            )
        if len(users) != 1:
            print(f"Expected exactly one open account for that email, found {len(users)}.")
            return 1
        user = users[0]
        principal = Principal(
            id=user.id,
            email=user.email,
            display_name=user.display_name,
            email_verified_by_google=True,
        )
        service = StartOverService(factory)
        found = await service.preview(principal)
        print(f"Owner: {is_owner(principal, settings.OWNER_EMAILS)}")
        print(f"Would delete: {found.memories} memories, {found.messages} messages, ")
        print(f"              {found.chats} chats, and the people and imports with them.")
        print(f"Keeps: the account and {found.workouts} workouts.")
        if not confirm:
            print("Nothing was changed. Add --confirm to delete.")
            return 0
        deleted = await service.start_over(principal)
        after = await service.preview(principal)
        print(f"Deleted {deleted} memories.")
        print(
            f"Left: {after.memories} memories, {after.messages} messages, "
            f"{after.chats} chats, {after.workouts} workouts."
        )
        return 0
    finally:
        await engine.dispose()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else "")
    parser.add_argument("email")
    parser.add_argument("--confirm", action="store_true", help="Really delete.")
    args = parser.parse_args()
    raise SystemExit(asyncio.run(main(args.email, confirm=args.confirm)))
