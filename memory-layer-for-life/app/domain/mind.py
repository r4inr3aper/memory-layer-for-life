"""What the user's own thinking adds up to: the map behind "Your mind" (ADR-063).

People tell Zoop ideas, opinions, decisions, plans, and the questions they keep turning
over. Each becomes a memory. A model reads them together, once they change, and says what
they add up to: the themes they keep coming back to, two thoughts that belong together,
where a view moved, a line worth keeping in their own words, the smallest next step for an
idea, and the questions still open.

A model can say all of that about anything, true or not. So nothing it writes reaches the
user unchecked, and the checks are code, not instructions:

* Every item points at the user's own thoughts by handle (``t1``, ``t2``...). An item that
  points at no thought, or at one that is not theirs, is dropped.
* A theme needs at least two thoughts. A thought sits in one theme only.
* A shift runs forward in time: the earlier thought first.
* A quote is the user's exact words, found in the thought it cites.
* A number in anything the model wrote must appear in the thoughts it cites. Counts and
  dates are the app's to show, from the data.
* The next step is for something still open: an idea, goal, plan, or project, not done.

Sensitive memories are never read (they are never given to a model anywhere).
"""

import hashlib
import re
import uuid
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from typing import Final

from app.domain.enums import MemoryType

# What counts as thinking, rather than a fact about the world or a to-do.
THOUGHT_TYPES: Final = (
    MemoryType.IDEA,
    MemoryType.REFLECTION,
    MemoryType.DECISION,
    MemoryType.GOAL,
    MemoryType.PROJECT,
    MemoryType.PREFERENCE,
    MemoryType.OPEN_LOOP,
    MemoryType.PLAN,
    MemoryType.INTENTION,
    MemoryType.NOTE,
)
# Thoughts that can take a next step.
_OPEN_KINDS: Final = frozenset(
    {
        MemoryType.IDEA.value,
        MemoryType.GOAL.value,
        MemoryType.PROJECT.value,
        MemoryType.PLAN.value,
        MemoryType.INTENTION.value,
    }
)

# Fewer than this and there is nothing to see a pattern in: the app asks for more.
MIN_THOUGHTS: Final = 6
_REVISIT_AFTER_DAYS: Final = 7
# The most recent thoughts read; older ones have had their say.
MAX_THOUGHTS: Final = 120
# A change of thoughts is read again, but not more often than this.
REFRESH_EVERY: Final = timedelta(minutes=30)

MAX_THEMES: Final = 5
MIN_THEME_SIZE: Final = 2
MAX_LINKS: Final = 3
MAX_SHIFTS: Final = 2
MAX_QUESTIONS: Final = 3
NAME_CHARS: Final = 40
LINE_CHARS: Final = 180
QUOTE_WORDS: Final = (4, 32)
THOUGHT_CHARS: Final = 400

_NUMBER: Final = re.compile(r"\d+(?:[.,]\d+)?")
_HANDLE: Final = re.compile(r"^t(\d+)$")
# Straight and curly quotation marks, and spaces, trimmed from around a quote.
_QUOTE_MARKS: Final = "\"' \u201c\u201d\u2018\u2019"


@dataclass(frozen=True, slots=True)
class Thought:
    """One of the user's memories, as the map reads it."""

    id: uuid.UUID
    kind: str
    text: str
    title: str
    created_at: datetime
    done: bool = False


# --- What the model returns (handles, unchecked) --------------------------------------


@dataclass(frozen=True, slots=True)
class DraftTheme:
    name: str
    line: str
    handles: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class DraftLink:
    first: str
    second: str
    why: str


@dataclass(frozen=True, slots=True)
class DraftShift:
    before: str
    after: str
    line: str


@dataclass(frozen=True, slots=True)
class DraftPointer:
    handle: str
    text: str


@dataclass(frozen=True, slots=True)
class MindDraft:
    portrait: str | None = None
    portrait_handles: tuple[str, ...] = ()
    themes: tuple[DraftTheme, ...] = ()
    links: tuple[DraftLink, ...] = ()
    shifts: tuple[DraftShift, ...] = ()
    quote: DraftPointer | None = None
    next_step: DraftPointer | None = None
    questions: tuple[DraftPointer, ...] = ()


# --- What the user sees (ids, checked) -------------------------------------------------


@dataclass(frozen=True, slots=True)
class Theme:
    name: str
    line: str
    thought_ids: tuple[uuid.UUID, ...]


@dataclass(frozen=True, slots=True)
class Link:
    first_id: uuid.UUID
    second_id: uuid.UUID
    why: str


@dataclass(frozen=True, slots=True)
class Shift:
    before_id: uuid.UUID
    after_id: uuid.UUID
    line: str


@dataclass(frozen=True, slots=True)
class Pointer:
    thought_id: uuid.UUID
    text: str


@dataclass(frozen=True, slots=True)
class Mind:
    portrait: str | None = None
    themes: tuple[Theme, ...] = ()
    links: tuple[Link, ...] = ()
    shifts: tuple[Shift, ...] = ()
    quote: Pointer | None = None
    next_step: Pointer | None = None
    questions: tuple[Pointer, ...] = ()

    @property
    def is_empty(self) -> bool:
        return not (self.themes or self.links or self.shifts or self.quote or self.questions)

    def thought_ids(self) -> set[uuid.UUID]:
        ids: set[uuid.UUID] = set()
        for theme in self.themes:
            ids.update(theme.thought_ids)
        for link in self.links:
            ids.update((link.first_id, link.second_id))
        for shift in self.shifts:
            ids.update((shift.before_id, shift.after_id))
        for pointer in (self.quote, self.next_step, *self.questions):
            if pointer is not None:
                ids.add(pointer.thought_id)
        return ids

    def to_json(self) -> dict[str, object]:
        return {
            "portrait": self.portrait,
            "themes": [
                {"name": t.name, "line": t.line, "thought_ids": [str(i) for i in t.thought_ids]}
                for t in self.themes
            ],
            "links": [
                {"first_id": str(x.first_id), "second_id": str(x.second_id), "why": x.why}
                for x in self.links
            ],
            "shifts": [
                {"before_id": str(x.before_id), "after_id": str(x.after_id), "line": x.line}
                for x in self.shifts
            ],
            "quote": _pointer_json(self.quote),
            "next_step": _pointer_json(self.next_step),
            "questions": [_pointer_json(q) for q in self.questions],
        }

    @classmethod
    def from_json(cls, data: Mapping[str, object]) -> "Mind":
        """A stored map. Anything malformed is left out rather than failing the screen."""

        def items(key: str) -> list[Mapping[str, object]]:
            value = data.get(key)
            return (
                [item for item in value if isinstance(item, Mapping)]
                if isinstance(value, list)
                else []
            )

        themes: list[Theme] = []
        for item in items("themes"):
            ids = _uuids(item.get("thought_ids"))
            if ids:
                themes.append(Theme(str(item.get("name", "")), str(item.get("line", "")), ids))
        links = [
            Link(a, b, str(item.get("why", "")))
            for item in items("links")
            if (a := _uuid(item.get("first_id"))) and (b := _uuid(item.get("second_id")))
        ]
        shifts = [
            Shift(a, b, str(item.get("line", "")))
            for item in items("shifts")
            if (a := _uuid(item.get("before_id"))) and (b := _uuid(item.get("after_id")))
        ]
        portrait = data.get("portrait")
        return cls(
            portrait=portrait if isinstance(portrait, str) else None,
            themes=tuple(themes),
            links=tuple(links),
            shifts=tuple(shifts),
            quote=_pointer(data.get("quote")),
            next_step=_pointer(data.get("next_step")),
            questions=tuple(p for item in items("questions") if (p := _pointer(item))),
        )

    def without(self, missing: set[uuid.UUID]) -> "Mind":
        """The map with thoughts the user has since deleted taken out of it."""
        if not missing:
            return self
        themes = tuple(
            Theme(t.name, t.line, kept)
            for t in self.themes
            if len(kept := tuple(i for i in t.thought_ids if i not in missing)) >= MIN_THEME_SIZE
        )
        return Mind(
            portrait=self.portrait if themes else None,
            themes=themes,
            links=tuple(
                x for x in self.links if x.first_id not in missing and x.second_id not in missing
            ),
            shifts=tuple(
                x for x in self.shifts if x.before_id not in missing and x.after_id not in missing
            ),
            quote=self.quote if self.quote and self.quote.thought_id not in missing else None,
            next_step=(
                self.next_step
                if self.next_step and self.next_step.thought_id not in missing
                else None
            ),
            questions=tuple(q for q in self.questions if q.thought_id not in missing),
        )


def _pointer_json(pointer: Pointer | None) -> dict[str, str] | None:
    return (
        None if pointer is None else {"thought_id": str(pointer.thought_id), "text": pointer.text}
    )


def _uuid(value: object) -> uuid.UUID | None:
    try:
        return uuid.UUID(str(value))
    except (ValueError, TypeError):
        return None


def _uuids(value: object) -> tuple[uuid.UUID, ...]:
    if not isinstance(value, list):
        return ()
    return tuple(found for item in value if (found := _uuid(item)) is not None)


def _pointer(value: object) -> Pointer | None:
    if not isinstance(value, Mapping):
        return None
    found = _uuid(value.get("thought_id"))
    text = value.get("text")
    return Pointer(found, text) if found and isinstance(text, str) and text else None


# --- Reading and checking ---------------------------------------------------------------


def handles(thoughts: Sequence[Thought]) -> dict[str, Thought]:
    """The short names the model uses for the thoughts: ``t1`` is the first."""
    return {f"t{index}": thought for index, thought in enumerate(thoughts, start=1)}


def signature(thoughts: Iterable[Thought]) -> str:
    """Changes whenever a thought is added, removed, edited, or done: the map is redrawn."""
    digest = hashlib.sha256()
    for thought in sorted(thoughts, key=lambda item: item.id):
        digest.update(f"{thought.id}|{thought.text}|{thought.done}\n".encode())
    return digest.hexdigest()


def _plain(text: str) -> str:
    return " ".join(text.split())


def _short(text: str, limit: int) -> str:
    text = _plain(text)
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def _numbers_from(texts: Iterable[str]) -> set[str]:
    found: set[str] = set()
    for text in texts:
        found.update(_NUMBER.findall(text))
    return found


def _grounded(line: str, cited: Iterable[Thought]) -> bool:
    """Whether every number in ``line`` is one the cited thoughts contain."""
    numbers = set(_NUMBER.findall(line))
    return not numbers or numbers <= _numbers_from(t.text for t in cited)


def ground(draft: MindDraft, thoughts: Sequence[Thought]) -> Mind:
    """What survives of the model's draft, by the rules in this module's docstring."""
    named = handles(thoughts)

    def find(handle: str) -> Thought | None:
        handle = handle.strip().lower()
        return named.get(handle) if _HANDLE.match(handle) else None

    used: set[uuid.UUID] = set()
    themes: list[Theme] = []
    for item in draft.themes:
        members: list[Thought] = []
        for handle in item.handles:
            thought = find(handle)
            if thought is not None and thought.id not in used and thought not in members:
                members.append(thought)
        name = _short(item.name, NAME_CHARS)
        line = _short(item.line, LINE_CHARS)
        if (
            len(members) >= MIN_THEME_SIZE
            and name
            and _grounded(f"{name} {line}", members)
            and len(themes) < MAX_THEMES
        ):
            used.update(member.id for member in members)
            themes.append(Theme(name, line, tuple(member.id for member in members)))

    links: list[Link] = []
    for link_draft in draft.links:
        first, second = find(link_draft.first), find(link_draft.second)
        why = _short(link_draft.why, LINE_CHARS)
        if (
            first is not None
            and second is not None
            and first.id != second.id
            and why
            and _grounded(why, (first, second))
            and len(links) < MAX_LINKS
        ):
            links.append(Link(first.id, second.id, why))

    shifts: list[Shift] = []
    for shift_draft in draft.shifts:
        before, after = find(shift_draft.before), find(shift_draft.after)
        line = _short(shift_draft.line, LINE_CHARS)
        if (
            before is not None
            and after is not None
            and before.created_at < after.created_at
            and line
            and _grounded(line, (before, after))
            and len(shifts) < MAX_SHIFTS
        ):
            shifts.append(Shift(before.id, after.id, line))

    quote: Pointer | None = None
    if draft.quote is not None:
        thought = find(draft.quote.handle)
        words = _plain(draft.quote.text).strip(_QUOTE_MARKS)
        low, high = QUOTE_WORDS
        if (
            thought is not None
            and low <= len(words.split()) <= high
            and words.lower() in _plain(thought.text).lower()
        ):
            quote = Pointer(thought.id, words)

    next_step: Pointer | None = None
    if draft.next_step is not None:
        thought = find(draft.next_step.handle)
        step = _short(draft.next_step.text, LINE_CHARS)
        if (
            thought is not None
            and thought.kind in _OPEN_KINDS
            and not thought.done
            and step
            and _grounded(step, (thought,))
        ):
            next_step = Pointer(thought.id, step)

    questions: list[Pointer] = []
    for question_draft in draft.questions:
        thought = find(question_draft.handle)
        line = _short(question_draft.text, LINE_CHARS)
        if (
            thought is not None
            and line
            and _grounded(line, (thought,))
            and all(q.thought_id != thought.id for q in questions)
            and len(questions) < MAX_QUESTIONS
        ):
            questions.append(Pointer(thought.id, line))

    portrait: str | None = None
    if draft.portrait:
        cited = [t for h in draft.portrait_handles if (t := find(h)) is not None]
        text = _short(draft.portrait, LINE_CHARS)
        if len({t.id for t in cited}) >= MIN_THEME_SIZE and _grounded(text, cited):
            portrait = text

    return Mind(
        portrait=portrait,
        themes=tuple(themes),
        links=tuple(links),
        shifts=tuple(shifts),
        quote=quote,
        next_step=next_step,
        questions=tuple(questions),
    )


@dataclass(frozen=True, slots=True)
class KindCount:
    kind: str
    count: int


@dataclass(frozen=True, slots=True)
class MindStats:
    """What the app shows from the data itself, never from the model."""

    thoughts: int
    kinds: tuple[KindCount, ...] = field(default=())


def stats(thoughts: Sequence[Thought]) -> MindStats:
    counts: dict[str, int] = {}
    for thought in thoughts:
        counts[thought.kind] = counts.get(thought.kind, 0) + 1
    ordered = sorted(counts.items(), key=lambda item: (-item[1], item[0]))
    return MindStats(len(thoughts), tuple(KindCount(kind, count) for kind, count in ordered))


def revisit(thoughts: Sequence[Thought], today: date, *, count: int = 3) -> list[Thought]:
    """Open thoughts old enough to have been forgotten, a different few each day."""
    waiting = [
        thought
        for thought in thoughts
        if (thought.kind in _OPEN_KINDS or thought.kind == MemoryType.OPEN_LOOP.value)
        and not thought.done
        and (today - thought.created_at.date()).days >= _REVISIT_AFTER_DAYS
    ]
    return sorted(
        waiting, key=lambda thought: hashlib.sha256(f"{today}{thought.id}".encode()).hexdigest()
    )[:count]

