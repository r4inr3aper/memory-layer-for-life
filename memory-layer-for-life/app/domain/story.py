"""Your story (ADR-078): what the user told Zoop they did, read back kindly.

Rules over their own memories, with no model, so nothing here is made up. A category is a
guess from a few words, and a wrong one only changes an icon or a count of films.
"""

import re
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Final

WINDOW: Final = timedelta(days=30)
_TOP_PEOPLE: Final = 3
_BUSY: Final = 10
_GOOD: Final = 3

_CATEGORIES: Final = (
    ("film", r"\b(watched|movies?|films?|cinema|series|episodes?|theatre|theater)\b"),
    ("food", r"\b(ate|eaten|dinner|lunch|breakfast|brunch|biryani|restaurant|cafe|cooked)\b"),
    ("move", r"\b(ran|run|gym|workout|walk(ed)?|hike[d]?|trek(ked)?|yoga|swam|swim|cycled)\b"),
    ("made", r"\b(finished|shipped|launched|completed|built|wrote|submitted|published)\b"),
    ("place", r"\b(went to|visited|trip|travell?ed|flew|drove to|holiday|vacation)\b"),
    ("read", r"\b(read|reading|book|novel)\b"),
    ("music", r"\b(concert|gig|album|listened)\b"),
)
_PLURALS: Final = {
    "film": ("film", "films"),
    "food": ("good meal", "good meals"),
    "move": ("time you moved", "times you moved"),
    "made": ("thing finished", "things finished"),
    "place": ("place visited", "places visited"),
    "read": ("thing read", "things read"),
    "music": ("thing heard", "things heard"),
}
_COMPILED: Final = tuple((name, re.compile(rule, re.IGNORECASE)) for name, rule in _CATEGORIES)


def category_of(text: str) -> str:
    for name, rule in _COMPILED:
        if rule.search(text):
            return name
    return "moment"


@dataclass(frozen=True, slots=True)
class Moment:
    id: str
    title: str
    content: str
    day: date
    kind: str
    people: tuple[str, ...]

    @property
    def category(self) -> str:
        return "feeling" if self.kind == "reflection" else category_of(self.content)


@dataclass(frozen=True, slots=True)
class StoryDay:
    day: date
    moments: tuple[Moment, ...]


@dataclass(frozen=True, slots=True)
class Story:
    headline: str
    summary: str | None
    count: int
    days_with_moments: int
    people: tuple[str, ...]
    on_this_day: Moment | None
    days: tuple[StoryDay, ...]


def _summary(moments: Sequence[Moment]) -> str | None:
    counts = Counter(moment.category for moment in moments)
    parts = [
        f"{count} {_PLURALS[name][0 if count == 1 else 1]}"
        for name, count in counts.most_common()
        if name in _PLURALS
    ][:3]
    return ", ".join(parts) + "." if parts else None


def _headline(count: int) -> str:
    if count >= _BUSY:
        return "You've been out there living."
    if count >= _GOOD:
        return "A good stretch."
    if count > 0:
        return "It starts here."
    return "Tell Zoop about your day."


def _on_this_day(moments: Sequence[Moment], today: date) -> Moment | None:
    """Something from exactly a week or a month ago, if the user lived anything then."""
    for days_ago in (30, 7):
        for moment in moments:
            if moment.day == today - timedelta(days=days_ago):
                return moment
    return None


def build_story(moments: Sequence[Moment], today: date) -> Story:
    """Moments arrive newest first, from the last several months."""
    recent = [moment for moment in moments if moment.day >= today - WINDOW]
    days: dict[date, list[Moment]] = {}
    for moment in sorted(moments, key=lambda item: item.day, reverse=True):
        days.setdefault(moment.day, []).append(moment)
    people = Counter(name for moment in recent for name in moment.people)
    return Story(
        headline=_headline(len(recent)),
        summary=_summary(recent),
        count=len(recent),
        days_with_moments=len({moment.day for moment in recent}),
        people=tuple(name for name, _ in people.most_common(_TOP_PEOPLE)),
        on_this_day=_on_this_day(moments, today),
        days=tuple(StoryDay(day, tuple(items)) for day, items in days.items()),
    )
