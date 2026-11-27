"""Searching the web for the assistant, free and open source first.

The assistant needs to find things, not only read a link it was given. Three providers sit
behind one interface and are tried in order until one answers:

1. **SearXNG**: an open-source metasearch engine you run yourself (``compose.yaml`` starts
   one). It asks many search engines at once and returns one list as JSON. This is the
   route to the whole web, and the only one that is both free and unlimited. Public
   SearXNG servers usually switch JSON off and rate-limit visitors, so none is assumed.
2. **Brave Search API**: optional, used only when a key is configured.
3. **Claude's web search tool** (``app.integrations.claude_search``): the whole web with only
   the Anthropic key the assistant already has, at $0.01 a search.
4. **Wikipedia**: Wikimedia's official search API, no key. It is not the whole web, but it
   means search still answers factual questions when everything above is down.

A provider that fails or finds nothing hands over to the next; the answer says which one
answered. Only documented APIs are used: results are never scraped from a search engine's
web page.

Results are text written by strangers. Titles and snippets are stripped of markup and
clipped, and non-web addresses are dropped, before the assistant sees them.
"""

import html
import re
from dataclasses import dataclass
from typing import Any, Final, Protocol
from urllib.parse import quote

import httpx
import structlog

from app.domain.brand import PRODUCT_NAME

logger = structlog.get_logger(__name__)

# Wikimedia refuses clients that do not say who they are and how to reach them (403, "please
# respect our robot policy"), so the agent names the project.
CONTACT_URL: Final = "https://github.com/r4inr3aper/memory-layer-for-life"
USER_AGENT: Final = f"{PRODUCT_NAME}Assistant/1.0 ({CONTACT_URL}; assistant web search)"
MAX_TITLE_CHARS: Final = 160
MAX_SNIPPET_CHARS: Final = 320
# What each provider is asked for, whatever the model requested.
MAX_RESULTS: Final = 10

RECENCIES: Final = ("any", "day", "week", "month", "year")

# Highlighting tags join the text around them ("<b>changed</b>." is "changed."); any other
# tag separates it.
_INLINE_TAGS = re.compile(r"</?(?:b|i|em|strong|mark|span|u|small)(?:\s[^>]*)?>", re.IGNORECASE)
_TAGS = re.compile(r"<[^>]+>")
_SPACES = re.compile(r"\s+")


@dataclass(frozen=True, slots=True)
class SearchHit:
    title: str
    url: str
    snippet: str
    published: str | None = None


@dataclass(frozen=True, slots=True)
class SearchResults:
    provider: str
    hits: tuple[SearchHit, ...]


class SearchUnavailableError(Exception):
    """No provider could answer. ``message`` is written for the assistant to relay."""

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


class SearchProvider(Protocol):
    name: str

    async def search(self, query: str, *, limit: int, recency: str) -> list[SearchHit]: ...


# --- Providers -------------------------------------------------------------------------


class SearxngProvider:
    name = "SearXNG"

    def __init__(self, http: httpx.AsyncClient, *, base_url: str) -> None:
        self._http = http
        self._base_url = base_url.rstrip("/")

    async def search(self, query: str, *, limit: int, recency: str) -> list[SearchHit]:
        params = {"q": query, "format": "json", "safesearch": "1"}
        # SearXNG has day, month, and year; a week is the closest of the three above it.
        time_range = {"day": "day", "week": "month", "month": "month", "year": "year"}.get(recency)
        if time_range:
            params["time_range"] = time_range
        response = await self._http.get(
            f"{self._base_url}/search", params=params, headers={"User-Agent": USER_AGENT}
        )
        response.raise_for_status()
        return clean_hits(
            (
                item.get("title"),
                item.get("url"),
                item.get("content"),
                item.get("publishedDate"),
            )
            for item in _list(_object(response.json()).get("results"))
            if isinstance(item, dict)
        )[:limit]


class BraveProvider:
    name = "Brave Search"
    _URL: Final = "https://api.search.brave.com/res/v1/web/search"

    def __init__(self, http: httpx.AsyncClient, *, api_key: str) -> None:
        self._http = http
        self._api_key = api_key

    async def search(self, query: str, *, limit: int, recency: str) -> list[SearchHit]:
        params: dict[str, str | int] = {
            "q": query,
            "count": min(limit, 20),
            "safesearch": "moderate",
        }
        freshness = {"day": "pd", "week": "pw", "month": "pm", "year": "py"}.get(recency)
        if freshness:
            params["freshness"] = freshness
        response = await self._http.get(
            self._URL,
            params=params,
            headers={
                "Accept": "application/json",
                "X-Subscription-Token": self._api_key,
                "User-Agent": USER_AGENT,
            },
        )
        response.raise_for_status()
        web = _object(_object(response.json()).get("web"))
        return clean_hits(
            (item.get("title"), item.get("url"), item.get("description"), item.get("page_age"))
            for item in _list(web.get("results"))
            if isinstance(item, dict)
        )[:limit]


class WikipediaProvider:
    name = "Wikipedia"
    _URL: Final = "https://en.wikipedia.org/w/api.php"

    def __init__(self, http: httpx.AsyncClient) -> None:
        self._http = http

    async def search(self, query: str, *, limit: int, recency: str) -> list[SearchHit]:
        response = await self._http.get(
            self._URL,
            params={
                "action": "query",
                "list": "search",
                "srsearch": query,
                "srlimit": limit,
                "format": "json",
                "utf8": 1,
            },
            headers={"User-Agent": USER_AGENT},
        )
        response.raise_for_status()
        found = _list(_object(_object(response.json()).get("query")).get("search"))
        return clean_hits(
            (
                item.get("title"),
                _wikipedia_url(str(item.get("title", ""))),
                item.get("snippet"),
                item.get("timestamp"),
            )
            for item in found
            if isinstance(item, dict) and item.get("title")
        )[:limit]


# --- The searcher ----------------------------------------------------------------------


class WebSearch:
    def __init__(self, providers: list[SearchProvider]) -> None:
        self._providers = providers

    @property
    def provider_names(self) -> list[str]:
        return [provider.name for provider in self._providers]

    async def search(self, query: str, *, limit: int = 5, recency: str = "any") -> SearchResults:
        """The first provider's answer that has results. Raises ``SearchUnavailableError``
        when every provider failed, and answers with no hits when one worked and found none."""
        limit = max(1, min(limit, MAX_RESULTS))
        answered: str | None = None
        for provider in self._providers:
            try:
                hits = await provider.search(query, limit=limit, recency=recency)
            except (httpx.HTTPError, ValueError) as error:
                logger.warning(
                    "web_search_provider_failed", provider=provider.name, error=str(error)
                )
                continue
            answered = provider.name
            if hits:
                return SearchResults(provider.name, tuple(hits))
        if answered is None:
            raise SearchUnavailableError(
                "Web search is not reachable right now. Say so, and answer from what you know "
                "only if you are sure; otherwise offer to try again later."
            )
        return SearchResults(answered, ())


def _wikipedia_url(title: str) -> str:
    return f"https://en.wikipedia.org/wiki/{quote(title.replace(' ', '_'))}"


# --- Cleaning --------------------------------------------------------------------------


def clean_text(value: object, limit: int) -> str:
    """Plain, single-spaced text from a snippet that may hold markup or entities."""
    if not isinstance(value, str):
        return ""
    text = html.unescape(_TAGS.sub(" ", _INLINE_TAGS.sub("", value)))
    text = _SPACES.sub(" ", text).strip()
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def clean_hits(rows: Any) -> list[SearchHit]:
    """Hits from (title, url, snippet, published) rows: web addresses only, no repeats."""
    seen: set[str] = set()
    hits: list[SearchHit] = []
    for title, url, snippet, published in rows:
        if not isinstance(url, str) or not url.startswith(("http://", "https://")):
            continue
        key = url.split("#", 1)[0].rstrip("/")
        if key in seen:
            continue
        seen.add(key)
        hits.append(
            SearchHit(
                title=clean_text(title, MAX_TITLE_CHARS) or url,
                url=url,
                snippet=clean_text(snippet, MAX_SNIPPET_CHARS),
                published=published if isinstance(published, str) and published else None,
            )
        )
    return hits


def _object(value: object) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _list(value: object) -> list[Any]:
    return value if isinstance(value, list) else []
