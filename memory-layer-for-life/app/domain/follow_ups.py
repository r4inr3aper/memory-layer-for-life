"""On it: things Zoop stays on until they are finished (ADR-061).

A reply someone owes the user, a renewal, an application, a booking to confirm: anything
that ends later than the conversation about it. A chat forgets these. A follow-up holds what
would finish it and the next step, and comes back on a date to check.

These rules keep that cheap and quiet. Every check is a model run, so checks are spaced and
capped, and a check that finds nothing new tells nobody.
"""

from datetime import datetime, time, timedelta
from typing import Final
from zoneinfo import ZoneInfo

MAX_OPEN: Final = 20
MIN_CHECK_DAYS: Final = 1
MAX_CHECK_DAYS: Final = 30
# When the next check is not chosen, or a run stopped before it could choose.
DEFAULT_CHECK_DAYS: Final = 3
# A follow-up that has gone this long is not going anywhere. The user is told, once.
MAX_CHECKS: Final = 12
# Checks happen in the morning: a result should find someone awake.
CHECK_TIME: Final = time(9, 30)
MAX_TITLE_CHARS: Final = 120
MAX_TEXT_CHARS: Final = 500


def next_check_at(now: datetime, days: int, zone: ZoneInfo) -> datetime:
    """The morning ``days`` from now, where the user is."""
    day = now.astimezone(zone).date() + timedelta(days=days)
    return datetime.combine(day, CHECK_TIME, tzinfo=zone)
