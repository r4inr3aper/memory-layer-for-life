"""Channels against PostgreSQL, with stand-ins for the web and the model (ADR-070)."""

from collections.abc import Mapping, Sequence
from datetime import date
from typing import Any

import pytest

from app.domain.channels import Source
from app.domain.errors import ChannelLimitError, ChannelUnavailableError
from app.integrations.llm_calls import LlmCallContext
from app.integrations.web_reader import WebPage
from app.integrations.web_search import SearchHit, SearchResults
from app.services.channels import ChannelService
from tests.integration.conftest import AssistantHarness
from tests.support.app_api import API
from tests.support.assistant import new_principal

PAGE_TEXT = (
    "The Romans built over 400,000 km of roads, about 80,500 km of them paved. "
    "Many followed earlier tracks, and some are still in use. " * 3
)


class FakeSearch:
    def __init__(self) -> None:
        self.queries: list[str] = []

    async def search(self, query: str, *, limit: int = 5, recency: str = "any") -> SearchResults:
        self.queries.append(query)
        return SearchResults(
            provider="fake",
            hits=(
                SearchHit(
                    title="Roman roads", url="https://www.britannica.com/roman-roads", snippet=""
                ),
            ),
        )


class FakeReader:
    async def read(self, url: str) -> WebPage:
        return WebPage(
            url=url,
            title="Roman roads",
            site="britannica.com",
            author=None,
            published=None,
            text=PAGE_TEXT,
            preview_only=False,
            truncated=False,
        )


class FakeWriter:
    def __init__(self) -> None:
        self.writes = 0

    async def plan(self, prompt: str, *, context: LlmCallContext) -> Mapping[str, Any]:
        return {"title": "Rome, daily", "queries": ["roman roads", "roman engineering"]}

    async def write(
        self, prompt: str, sources: Sequence[Source], *, today: date, context: LlmCallContext
    ) -> Mapping[str, Any]:
        self.writes += 1
        return {
            "cards": [
                {
                    "title": "Roads that lasted",
                    "body": "Rome paved about 80,500 km of road.",
                    "source": "p1",
                },
                {"title": "Invented", "body": "Rome built 9 million bridges.", "source": "p1"},
                {"title": "Unread", "body": "From a page nobody read.", "source": "p7"},
            ]
        }


def service(harness: AssistantHarness, writer: FakeWriter) -> ChannelService:
    return ChannelService(
        harness.container.session_factory,
        writer=writer,
        search=FakeSearch(),  # type: ignore[arg-type]
        reader=FakeReader(),  # type: ignore[arg-type]
        default_timezone="UTC",
        clock=harness.clock,
    )


async def signed_up(harness: AssistantHarness):  # type: ignore[no-untyped-def]
    principal = new_principal()
    response = await harness.client.get(f"{API}/me", headers=harness.sign_in(principal))
    assert response.status_code == 200
    return principal


async def test_a_channel_is_filled_once_a_day_with_cards_that_rest_on_pages(
    assistant_api: AssistantHarness,
) -> None:
    writer = FakeWriter()
    channels = service(assistant_api, writer)
    principal = await signed_up(assistant_api)

    made = await channels.create(principal, "A daily dose of Roman history")
    again = await channels.fill(principal, made.id)
    assistant_api.clock.advance(days=1)
    [stale] = await channels.list_for(principal)
    tomorrow = await channels.fill(principal, made.id)

    assert made.title == "Rome, daily"
    assert [card.title for card in made.cards] == ["Roads that lasted"]
    assert made.cards[0].url == "https://www.britannica.com/roman-roads"
    assert [card.title for card in again.cards] == ["Roads that lasted"]
    assert stale.stale is True
    assert writer.writes == 2
    assert tomorrow.stale is False


async def test_three_channels_at_most_and_each_is_the_users_own(
    assistant_api: AssistantHarness,
) -> None:
    channels = service(assistant_api, FakeWriter())
    principal = await signed_up(assistant_api)
    stranger = await signed_up(assistant_api)
    for index in range(3):
        await channels.create(principal, f"Feed number {index}")

    with pytest.raises(ChannelLimitError):
        await channels.create(principal, "One too many")
    assert await channels.list_for(stranger) == []


class EmptyWriter(FakeWriter):
    async def write(
        self, prompt: str, sources: Sequence[Source], *, today: date, context: LlmCallContext
    ) -> Mapping[str, Any]:
        self.writes += 1
        return {"cards": [{"title": "Invented", "body": "Rome had 9 moons.", "source": "p1"}]}


async def test_a_channel_with_nothing_to_show_exists_and_can_be_tried_again(
    assistant_api: AssistantHarness,
) -> None:
    writer = EmptyWriter()
    channels = service(assistant_api, writer)
    principal = await signed_up(assistant_api)

    made = await channels.create(principal, "A daily dose of Roman history")
    [listed] = await channels.list_for(principal)

    assert (made.cards, made.stale) == ((), True)
    assert listed.id == made.id
    with pytest.raises(ChannelUnavailableError):
        await channels.fill(principal, made.id)
    assert writer.writes == 2


async def test_channels_need_a_sign_in(assistant_api: AssistantHarness) -> None:
    assert (await assistant_api.client.get(f"{API}/channels")).status_code == 401
    headers = assistant_api.sign_in(new_principal())
    response = await assistant_api.client.get(f"{API}/channels", headers=headers)
    assert (response.status_code, response.json()) == (200, {"items": []})
