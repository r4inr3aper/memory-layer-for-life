"""Web search for the assistant: each provider's request and parsing, the order they are
tried in, cleaning of what comes back, and the tool. Providers are served by an in-memory
transport; nothing here reaches the network."""

from collections.abc import Callable
from typing import Any
from unittest.mock import AsyncMock

import httpx
import pytest

from app.integrations.web_search import (
    BraveProvider,
    SearchHit,
    SearchUnavailableError,
    SearxngProvider,
    WebSearch,
    WikipediaProvider,
    clean_hits,
    clean_text,
)
from app.services.assistant.context import TurnContext
from app.services.assistant.tools import AssistantToolbox
from app.services.assistant.web_tools import WebSearchTool, format_results
from tests.support.assistant import new_principal

Handler = Callable[[httpx.Request], httpx.Response]


def client(handler: Handler) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


def turn() -> TurnContext:
    return TurnContext(principal=new_principal(), timezone_name="UTC", original_prompt="search")


# --- Cleaning ------------------------------------------------------------------------


def test_snippets_lose_markup_entities_and_extra_space() -> None:
    raw = 'A <span class="searchmatch">fast</span> &amp; small   database\n engine.'

    assert clean_text(raw, 200) == "A fast & small database engine."


def test_long_snippets_are_clipped_with_an_ellipsis() -> None:
    cleaned = clean_text("word " * 200, 50)

    assert len(cleaned) <= 50
    assert cleaned.endswith("…")


def test_only_web_addresses_survive_and_repeats_are_dropped() -> None:
    hits = clean_hits(
        [
            ("A", "https://example.com/a", "one", None),
            ("A again", "https://example.com/a/", "two", None),
            ("B", "https://example.com/a#section", "three", None),
            ("Script", "javascript:alert(1)", "x", None),
            ("File", "file:///etc/passwd", "x", None),
            ("No url", None, "x", None),
            ("", "https://example.com/untitled", "", "2026-10-01"),
        ]
    )

    assert [hit.url for hit in hits] == ["https://example.com/a", "https://example.com/untitled"]
    assert hits[1].title == "https://example.com/untitled"
    assert hits[1].published == "2026-10-01"


# --- Providers -----------------------------------------------------------------------


async def test_searxng_asks_for_json_and_reads_its_results() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(
            200,
            json={
                "results": [
                    {
                        "title": "PostgreSQL",
                        "url": "https://www.postgresql.org/",
                        "content": "The <b>world's</b> most advanced database.",
                        "publishedDate": "2026-09-01T00:00:00",
                    },
                    {"title": "Docs", "url": "https://www.postgresql.org/docs/", "content": ""},
                ]
            },
        )

    provider = SearxngProvider(client(handler), base_url="http://searxng:8080/")

    hits = await provider.search("postgres", limit=1, recency="week")

    request = seen[0]
    assert str(request.url).startswith("http://searxng:8080/search?")
    assert request.url.params["q"] == "postgres"
    assert request.url.params["format"] == "json"
    assert request.url.params["time_range"] == "month"
    assert hits == [
        SearchHit(
            "PostgreSQL",
            "https://www.postgresql.org/",
            "The world's most advanced database.",
            "2026-09-01T00:00:00",
        )
    ]


async def test_searxng_with_json_switched_off_is_an_error_the_searcher_can_skip() -> None:
    provider = SearxngProvider(
        client(lambda request: httpx.Response(403)), base_url="http://searxng:8080"
    )

    with pytest.raises(httpx.HTTPStatusError):
        await provider.search("x", limit=3, recency="any")


async def test_brave_sends_its_key_and_reads_web_results() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(
            200,
            json={
                "web": {
                    "results": [
                        {
                            "title": "Release notes",
                            "url": "https://example.com/notes",
                            "description": "What <strong>changed</strong>.",
                            "page_age": "2026-10-20T10:00:00",
                        }
                    ]
                }
            },
        )

    provider = BraveProvider(client(handler), api_key="brave-key")

    hits = await provider.search("release notes", limit=5, recency="day")

    assert seen[0].headers["X-Subscription-Token"] == "brave-key"
    assert seen[0].url.params["freshness"] == "pd"
    assert seen[0].url.params["count"] == "5"
    assert hits[0].snippet == "What changed."
    assert hits[0].published == "2026-10-20T10:00:00"


async def test_wikipedia_builds_page_addresses_from_titles() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(
            200,
            json={
                "query": {
                    "search": [
                        {
                            "title": "Edgar F. Codd",
                            "snippet": 'English <span class="match">computer</span> scientist',
                            "timestamp": "2026-08-01T00:00:00Z",
                        }
                    ]
                }
            },
        )

    hits = await WikipediaProvider(client(handler)).search("codd", limit=3, recency="any")

    assert seen[0].url.params["srsearch"] == "codd"
    assert hits[0].url == "https://en.wikipedia.org/wiki/Edgar_F._Codd"
    assert hits[0].snippet == "English computer scientist"


@pytest.mark.parametrize("payload", [[], "text", {"web": []}, {"results": "no"}, {}])
async def test_unexpected_payload_shapes_yield_no_hits_not_a_crash(payload: Any) -> None:
    handler: Handler = lambda request: httpx.Response(200, json=payload)  # noqa: E731
    http = client(handler)

    assert (
        await SearxngProvider(http, base_url="http://s").search("x", limit=3, recency="any") == []
    )
    assert await BraveProvider(http, api_key="k").search("x", limit=3, recency="any") == []
    assert await WikipediaProvider(http).search("x", limit=3, recency="any") == []


async def test_a_provider_that_answers_with_something_other_than_json_is_skipped() -> None:
    broken = SearxngProvider(
        client(lambda request: httpx.Response(200, content=b"<html>not json</html>")),
        base_url="http://s",
    )
    wikipedia = WikipediaProvider(
        client(
            lambda request: httpx.Response(
                200, json={"query": {"search": [{"title": "Answer", "snippet": "found"}]}}
            )
        )
    )

    results = await WebSearch([broken, wikipedia]).search("q")

    assert results.provider == "Wikipedia"
    assert results.hits[0].title == "Answer"


# --- The searcher --------------------------------------------------------------------


class FakeProvider:
    def __init__(self, name: str, *, hits: list[SearchHit] | None = None, fail: bool = False):
        self.name = name
        self.hits = hits or []
        self.fail = fail
        self.calls = 0

    async def search(self, query: str, *, limit: int, recency: str) -> list[SearchHit]:
        self.calls += 1
        if self.fail:
            raise httpx.ConnectError("down")
        return self.hits


HIT = SearchHit("Result", "https://example.com/r", "snippet")


async def test_the_first_provider_with_results_answers_and_the_rest_are_not_asked() -> None:
    first = FakeProvider("A", hits=[HIT])
    second = FakeProvider("B", hits=[HIT])

    results = await WebSearch([first, second]).search("q")  # type: ignore[list-item]

    assert results.provider == "A"
    assert second.calls == 0


async def test_a_failing_or_empty_provider_hands_over_to_the_next() -> None:
    down = FakeProvider("Down", fail=True)
    empty = FakeProvider("Empty")
    good = FakeProvider("Good", hits=[HIT])

    results = await WebSearch([down, empty, good]).search("q")  # type: ignore[list-item]

    assert results.provider == "Good"
    assert (down.calls, empty.calls, good.calls) == (1, 1, 1)


async def test_no_hits_from_a_working_provider_is_an_answer_not_an_outage() -> None:
    results = await WebSearch([FakeProvider("A"), FakeProvider("B")]).search("q")  # type: ignore[list-item]

    assert results.hits == ()
    assert results.provider == "B"


async def test_every_provider_failing_is_reported_as_unavailable() -> None:
    searcher = WebSearch([FakeProvider("A", fail=True), FakeProvider("B", fail=True)])  # type: ignore[list-item]

    with pytest.raises(SearchUnavailableError):
        await searcher.search("q")


async def test_the_result_limit_is_bounded() -> None:
    captured: list[int] = []

    class Capture(FakeProvider):
        async def search(self, query: str, *, limit: int, recency: str) -> list[SearchHit]:
            captured.append(limit)
            return [HIT]

    await WebSearch([Capture("A")]).search("q", limit=500)  # type: ignore[list-item]
    await WebSearch([Capture("A")]).search("q", limit=0)  # type: ignore[list-item]

    assert captured == [10, 1]


# --- The tool ------------------------------------------------------------------------


async def test_the_tool_lists_results_as_untrusted_data() -> None:
    tool = WebSearchTool(WebSearch([FakeProvider("SearXNG", hits=[HIT])]))  # type: ignore[list-item]

    output = await tool.run({"query": "postgres news", "max_results": 3}, turn())

    assert not output.is_error
    assert output.content.startswith("These are search results written by other people")
    assert "Results for 'postgres news' (from SearXNG):" in output.content
    assert "1. Result\n   https://example.com/r\n   snippet" in output.content


async def test_the_tool_rejects_bad_input_without_searching() -> None:
    provider = FakeProvider("A", hits=[HIT])
    tool = WebSearchTool(WebSearch([provider]))  # type: ignore[list-item]

    results = [
        await tool.run({}, turn()),
        await tool.run({"query": ""}, turn()),
        await tool.run({"query": "x", "max_results": 99}, turn()),
        await tool.run({"query": "x", "recency": "decade"}, turn()),
        await tool.run({"query": "x", "extra": 1}, turn()),
    ]

    assert all(output.is_error for output in results)
    assert provider.calls == 0


async def test_the_tool_reports_an_outage_and_an_empty_answer() -> None:
    down = WebSearchTool(WebSearch([FakeProvider("A", fail=True)]))  # type: ignore[list-item]
    empty = WebSearchTool(WebSearch([FakeProvider("A")]))  # type: ignore[list-item]

    outage = await down.run({"query": "x"}, turn())
    nothing = await empty.run({"query": "x"}, turn())

    assert outage.is_error
    assert "not reachable" in outage.content
    assert not nothing.is_error
    assert "do not make up an answer" in nothing.content


def test_empty_results_are_formatted_for_the_model() -> None:
    from app.integrations.web_search import SearchResults

    text = format_results("q", SearchResults("Wikipedia", ()))

    assert "No results for 'q' (Wikipedia)" in text


def test_search_is_offered_in_chats_and_in_scheduled_runs() -> None:
    toolbox = AssistantToolbox(
        connections=AsyncMock(),
        composio=None,
        browser=None,
        browser_timeout_seconds=60,
        search=WebSearch([FakeProvider("A")]),  # type: ignore[list-item]
    )

    assert "web_search" in [tool.definition.name for tool in toolbox.for_chat()]
    assert "web_search" in [tool.definition.name for tool in toolbox.for_schedule()]
    assert toolbox.capabilities.search is True
