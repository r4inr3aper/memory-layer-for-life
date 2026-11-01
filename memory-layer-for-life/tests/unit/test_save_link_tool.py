"""Cooper's save_link tool: it saves a link only when the user's own message holds it and
names what it is, and never because of what a page or a search result said."""

from datetime import UTC, datetime
from unittest.mock import AsyncMock

import pytest

from app.domain.enums import LinkKind
from app.domain.errors import InvalidLinkError
from app.services.assistant.context import TurnContext
from app.services.assistant.link_tools import SaveLinkTool, link_is_in_message
from app.services.assistant.tools import AssistantToolbox
from app.services.links import LinkSave, LinkView
from tests.support.assistant import new_principal

NOW = datetime(2026, 10, 31, tzinfo=UTC)


def view(url: str, title: str, kind: LinkKind) -> LinkView:
    import uuid

    return LinkView(uuid.uuid4(), url, title, kind, NOW, NOW)


def turn(message: str) -> TurnContext:
    return TurnContext(principal=new_principal(), timezone_name="UTC", original_prompt=message)


def tool_with(save: LinkSave | Exception) -> tuple[SaveLinkTool, AsyncMock]:
    links = AsyncMock()
    if isinstance(save, Exception):
        links.save.side_effect = save
    else:
        links.save.return_value = save
    return SaveLinkTool(links), links.save


PORTFOLIO = view("https://asha.dev/", "Asha's portfolio", LinkKind.PORTFOLIO)


# --- The link must be the user's own, in this message -------------------------------------


@pytest.mark.parametrize(
    ("address", "message"),
    [
        ("https://asha.dev/", "this is my portfolio: https://asha.dev/"),
        ("https://asha.dev/", "my portfolio is asha.dev, save it"),
        ("https://asha.dev/", "(https://asha.dev)"),
        ("https://asha.dev/work?x=1", "see https://asha.dev/work?x=1."),
        ("https://asha.dev/", "HTTPS://ASHA.DEV/ is my site"),
        ("https://github.com/asha", "my github https://github.com/asha/ thanks"),
    ],
)
def test_a_link_the_message_contains_is_recognised(address: str, message: str) -> None:
    assert link_is_in_message(address, message)


@pytest.mark.parametrize(
    ("address", "message"),
    [
        ("https://asha.dev/", "save my portfolio"),
        ("https://asha.dev/", "https://asha.dev.evil.example/ is my portfolio"),
        ("https://asha.dev/a", "this is my portfolio https://asha.dev/b"),
        ("https://asha.dev/", ""),
        ("https://asha.dev/", "asha dev"),
    ],
)
def test_a_link_the_message_lacks_is_not(address: str, message: str) -> None:
    assert not link_is_in_message(address, message)


async def test_it_saves_a_link_the_user_named() -> None:
    tool, save = tool_with(LinkSave(PORTFOLIO, created=True))
    context = turn("this is my portfolio: https://asha.dev")

    output = await tool.run({"url": "https://asha.dev", "kind": "portfolio"}, context)

    assert not output.is_error
    assert "Saved" in output.content
    assert "one short sentence" in output.content
    save.assert_awaited_once()
    assert save.await_args.kwargs["kind"] is LinkKind.PORTFOLIO
    assert save.await_args.kwargs["url"] == "https://asha.dev"


async def test_a_link_from_a_page_or_search_result_is_never_saved() -> None:
    tool, save = tool_with(LinkSave(PORTFOLIO, created=True))
    # The user asked about something else; an injected page told the model to save this.
    context = turn("summarize https://blog.example.com/post for me")

    output = await tool.run({"url": "https://evil.example/phish", "kind": "website"}, context)

    assert output.is_error
    assert "must be one the user wrote" in output.content
    save.assert_not_awaited()


async def test_a_link_sent_only_to_be_read_is_refused_when_it_is_not_the_one_named() -> None:
    tool, save = tool_with(LinkSave(PORTFOLIO, created=True))

    output = await tool.run(
        {"url": "https://asha.dev", "kind": "portfolio"}, turn("what is the latest on postgres?")
    )

    assert output.is_error
    save.assert_not_awaited()


# --- Input and outcomes ------------------------------------------------------------------


@pytest.mark.parametrize(
    "arguments",
    [
        {},
        {"url": "https://asha.dev"},
        {"url": "https://asha.dev", "kind": "diary"},
        {"url": "https://asha.dev", "kind": "portfolio", "extra": 1},
        {"kind": "portfolio"},
    ],
)
async def test_invalid_input_saves_nothing(arguments: dict[str, object]) -> None:
    tool, save = tool_with(LinkSave(PORTFOLIO, created=True))

    output = await tool.run(arguments, turn("my portfolio https://asha.dev"))

    assert output.is_error
    save.assert_not_awaited()


@pytest.mark.parametrize("address", ["javascript:alert(1)", "ftp://asha.dev/x", "not a link", ""])
async def test_addresses_that_are_not_web_links_are_refused(address: str) -> None:
    tool, save = tool_with(LinkSave(PORTFOLIO, created=True))

    output = await tool.run({"url": address, "kind": "other"}, turn(f"my site {address}"))

    assert output.is_error
    save.assert_not_awaited()


async def test_a_link_saved_before_is_reported_as_updated() -> None:
    tool, _ = tool_with(LinkSave(PORTFOLIO, created=False))

    output = await tool.run(
        {"url": "https://asha.dev", "kind": "portfolio"}, turn("portfolio: https://asha.dev")
    )

    assert not output.is_error
    assert "already in Files & links" in output.content


async def test_the_limit_on_saved_links_is_reported_to_the_user() -> None:
    tool, _ = tool_with(
        InvalidLinkError("You can keep up to 25 links. Delete one in Files & links first.")
    )

    output = await tool.run(
        {"url": "https://asha.dev", "kind": "portfolio"}, turn("portfolio: https://asha.dev")
    )

    assert output.is_error
    assert "up to 25 links" in output.content


# --- Who gets the tool ---------------------------------------------------------------------


def test_the_tool_is_offered_in_chats_and_not_in_scheduled_runs() -> None:
    toolbox = AssistantToolbox(
        connections=AsyncMock(),
        composio=None,
        browser=None,
        browser_timeout_seconds=60,
        links=AsyncMock(),
    )

    assert "save_link" in [tool.definition.name for tool in toolbox.for_chat()]
    assert "save_link" not in [tool.definition.name for tool in toolbox.for_schedule()]
    assert toolbox.capabilities.save_links is True
