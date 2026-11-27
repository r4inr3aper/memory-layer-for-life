"""The signed-in user a request acts for."""

import uuid
from collections.abc import Collection
from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class Principal:
    """A user proven by a verified Supabase access token.

    ``id`` is the Supabase user id. ``email`` and ``display_name`` come from the token's
    claims and can be absent, for example for a phone sign-in.
    """

    id: uuid.UUID
    email: str | None = None
    display_name: str | None = None
    # Google vouched for the email. An address typed into a password sign-up proves nothing,
    # so anything that trusts an address more than usual checks this first (ADR-078).
    email_verified_by_google: bool = False


def is_owner(principal: Principal, owners: Collection[str]) -> bool:
    """Whether this sign-in is one of the app's owners. Case does not matter; Google must
    have vouched for the address, because anyone can type someone else's email."""
    return (
        principal.email_verified_by_google
        and principal.email is not None
        and principal.email.lower() in owners
    )
