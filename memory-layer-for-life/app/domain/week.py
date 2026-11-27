"""The Sunday poster: a week in a few true numbers and a name for it (ADR-060).

Rules over the user's own records, without a model, so nothing on it is made up. The name
is a little joke among friends, and it has to be earned by the numbers.
"""

from typing import Final

_FINISHER_DONE: Final = 8
_WANDERER_MOVES: Final = 4
_STEADY_DONE: Final = 3


def week_title(*, done: int, moves_played: int, person: str | None, theme: str | None) -> str:
    """What the week was, by what stands out most in it."""
    if done >= _FINISHER_DONE:
        return "The Closer"
    if moves_played >= _WANDERER_MOVES:
        return "The Wanderer"
    if person is not None and theme is None:
        return "The Good Friend"
    if theme is not None:
        return "The Deep Thinker"
    if done >= _STEADY_DONE:
        return "The Steady Hand"
    return "The Quiet Week"
