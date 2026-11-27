"""Channels: a feed the user describes in their own words, filled from the web each day
(ADR-070).

"A daily dose of Roman history and one odd science fact." Zoop turns that into a few
searches, reads the pages it finds, and writes a few short cards from them. A model writing
facts is what ADR-060 keeps out of Moves, so here every card must rest on a page read in that
same run, and the rules are code, not instructions:

* A card cites one page by handle (``p1``, ``p2``...). A handle that was not read drops it.
* Every number in a card must appear in the page it cites.
* A card is short: a title and a few sentences. It links to its page, so the user can read the
  source itself.
* A user has at most three channels; each gets at most three cards a day.
"""

import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from typing import Any, Final
from urllib.parse import urlparse

MAX_CHANNELS: Final = 3
CARDS_PER_DAY: Final = 3
MAX_QUERIES: Final = 3
PROMPT_MAX: Final = 280
TITLE_MAX: Final = 70
BODY_MAX: Final = 320
CHANNEL_TITLE_MAX: Final = 40

_NUMBER: Final = re.compile(r"\d+(?:[.,]\d+)*")
_HANDLE: Final = re.compile(r"^p(\d+)$")
_LINK: Final = re.compile(r"https?://\S+")


@dataclass(frozen=True, slots=True)
class Source:
    """A page read for today's cards, as the model sees it: by handle."""

    handle: str
    url: str
    title: str | None
    text: str

    @property
    def site(self) -> str:
        host = urlparse(self.url).hostname or ""
        return host.removeprefix("www.")


@dataclass(frozen=True, slots=True)
class DraftCard:
    title: str
    body: str
    source: str


@dataclass(frozen=True, slots=True)
class Card:
    title: str
    body: str
    url: str
    source_title: str | None
    site: str


def _plain(text: str, limit: int) -> str:
    text = " ".join(_LINK.sub("", text).split())
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def _numbers(text: str) -> set[str]:
    return {number.replace(",", "") for number in _NUMBER.findall(text)}


def parse_cards(data: Mapping[str, Any]) -> list[DraftCard]:
    """The model's cards, skipping anything of the wrong shape."""
    value = data.get("cards")
    if not isinstance(value, list):
        return []
    cards: list[DraftCard] = []
    for item in value:
        if not isinstance(item, Mapping):
            continue
        title, body, source = item.get("title"), item.get("body"), item.get("source")
        if isinstance(title, str) and isinstance(body, str) and isinstance(source, str):
            cards.append(DraftCard(title=title, body=body, source=source.strip().lower()))
    return cards


def ground_cards(drafts: Iterable[DraftCard], sources: Iterable[Source]) -> list[Card]:
    """The cards that rest on a page read in this run, by the rules above."""
    by_handle = {source.handle: source for source in sources}
    cards: list[Card] = []
    seen: set[str] = set()
    for draft in drafts:
        source = by_handle.get(draft.source) if _HANDLE.match(draft.source) else None
        if source is None:
            continue
        title = _plain(draft.title, TITLE_MAX)
        body = _plain(draft.body, BODY_MAX)
        if not title or not body or title.lower() in seen:
            continue
        if not _numbers(f"{title} {body}") <= _numbers(f"{source.title or ''} {source.text}"):
            continue
        seen.add(title.lower())
        cards.append(
            Card(
                title=title, body=body, url=source.url, source_title=source.title, site=source.site
            )
        )
        if len(cards) == CARDS_PER_DAY:
            break
    return cards


# Search operators narrow a search to a few sites the engine may not index well, or that
# refuse to be read; a channel searches in plain words.
_OPERATORS: Final = re.compile(r'(?:\b(?:site|inurl|intitle|filetype):\S+|\bOR\b|\bAND\b|["()])')


def clean_queries(value: object) -> list[str]:
    """At most three short searches in plain words, each different."""
    if not isinstance(value, list):
        return []
    queries: list[str] = []
    for item in value:
        if isinstance(item, str):
            query = " ".join(_OPERATORS.sub(" ", item).split())[:120]
            if query and query.lower() not in (known.lower() for known in queries):
                queries.append(query)
    return queries[:MAX_QUERIES]


def interleave(
    per_query: Iterable[Iterable[tuple[str, str | None]]],
) -> list[tuple[str, str | None]]:
    """Each search's hits taken in turn (the first of each, then the second of each...), so
    the pages read cover every part of what was asked for, without repeats."""
    lists = [list(hits) for hits in per_query]
    order: list[tuple[str, str | None]] = []
    seen: set[str] = set()
    for rank in range(max((len(hits) for hits in lists), default=0)):
        for hits in lists:
            if rank < len(hits):
                url, title = hits[rank]
                key = url.split("#", 1)[0].rstrip("/")
                if key not in seen:
                    seen.add(key)
                    order.append((url, title))
    return order
