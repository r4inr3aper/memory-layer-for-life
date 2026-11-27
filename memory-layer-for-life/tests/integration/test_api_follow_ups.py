"""On it (ADR-061), end to end against PostgreSQL with a scripted model."""

from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.domain.follow_ups import MAX_CHECKS, MAX_OPEN
from app.models.follow_up import FollowUp
from tests.integration.conftest import AssistantHarness
from tests.support.app_api import API, main_thread, stream
from tests.support.assistant import call, new_principal, say

START = {
    "title": "Reply from Priya on the contract",
    "waiting_for": "Priya sends the signed contract back",
    "next_step": "Look for her reply in Gmail",
    "check_in_days": 3,
}
FETCH = {"app": "gmail", "tool_slug": "GMAIL_FETCH_EMAILS", "arguments": {}}
NUDGE = {
    "app": "gmail",
    "tool_slug": "GMAIL_SEND_EMAIL",
    "arguments": {"recipient_email": "priya@example.com", "subject": "Hi", "body": "Any news?"},
}


async def started(harness: AssistantHarness) -> tuple[dict[str, str], str, dict[str, Any]]:
    """A user with one open follow-up: headers, thread, and the reply that started it."""
    principal = new_principal()
    headers = harness.sign_in(principal)
    thread_id = await main_thread(harness, headers)
    harness.composio.add_account(principal.id, "gmail")
    harness.model.script(call("start_follow_up", START), say("I'll keep an eye on it."))
    events = await stream(harness, headers, thread_id, "Keep an eye on Priya's reply")
    return headers, thread_id, events[-1]["message"]


async def follow_ups(harness: AssistantHarness, headers: dict[str, str]) -> list[dict[str, Any]]:
    response = await harness.client.get(f"{API}/follow-ups", headers=headers)
    assert response.status_code == 200, response.text
    items: list[dict[str, Any]] = response.json()["items"]
    return items


async def messages(
    harness: AssistantHarness, headers: dict[str, str], thread_id: str
) -> list[dict[str, Any]]:
    response = await harness.client.get(f"{API}/threads/{thread_id}/messages", headers=headers)
    items: list[dict[str, Any]] = response.json()["items"]
    return items


async def run_due(harness: AssistantHarness) -> int:
    return await harness.container.follow_up_dispatcher.run_due()


async def test_the_assistant_can_stay_on_something_and_the_reply_says_when(
    assistant_api: AssistantHarness,
) -> None:
    headers, _, reply = await started(assistant_api)

    [item] = await follow_ups(assistant_api, headers)

    assert (item["title"], item["status"]) == (START["title"], "open")
    assert item["check_at"] is not None
    assert reply["metadata"]["follow_up"]["title"] == START["title"]


async def test_nothing_is_checked_before_its_day(assistant_api: AssistantHarness) -> None:
    await started(assistant_api)

    assert await run_due(assistant_api) == 0
    assert len(assistant_api.model.requests) == 2


async def test_a_check_that_finds_nothing_tells_nobody_and_looks_again_later(
    assistant_api: AssistantHarness,
) -> None:
    headers, thread_id, _ = await started(assistant_api)
    before = len(await messages(assistant_api, headers, thread_id))
    assistant_api.clock.advance(days=4)
    assistant_api.model.script(
        call("run_app_tool", FETCH),
        call("update_follow_up", {"latest": "No reply yet.", "check_in_days": 4}),
        say("Nothing yet."),
    )

    assert await run_due(assistant_api) == 1

    [item] = await follow_ups(assistant_api, headers)
    assert (item["status"], item["latest"]) == ("open", "No reply yet.")
    assert len(await messages(assistant_api, headers, thread_id)) == before
    assert assistant_api.push.sent == []


async def test_a_check_cannot_send_anything_it_only_leaves_a_card(
    assistant_api: AssistantHarness,
) -> None:
    """The same rule as a chat, with nobody watching (ADR-058)."""
    headers, thread_id, _ = await started(assistant_api)
    assistant_api.clock.advance(days=4)
    assistant_api.model.script(
        call("run_app_tool", FETCH),
        call("run_app_tool", NUDGE),
        call("update_follow_up", {"latest": "No reply in a week.", "worth_telling": True}),
        say("Still nothing from Priya. I've drafted a short nudge for you to approve."),
    )

    await run_due(assistant_api)

    assert [slug for _, slug, _ in assistant_api.composio.executions] == ["GMAIL_FETCH_EMAILS"]
    last = (await messages(assistant_api, headers, thread_id))[-1]
    assert last["role"] == "assistant"
    [action] = last["metadata"]["app_actions"]
    assert (action["tool_slug"], action["status"]) == ("GMAIL_SEND_EMAIL", "pending")

    approved = await assistant_api.client.post(
        f"{API}/threads/{thread_id}/messages/{last['id']}/actions/{action['id']}/approve",
        headers=headers,
    )

    assert approved.json()["metadata"]["app_actions"][0]["status"] == "done"
    assert [slug for _, slug, _ in assistant_api.composio.executions][-1] == "GMAIL_SEND_EMAIL"


async def test_a_check_closes_it_when_the_thing_has_happened(
    assistant_api: AssistantHarness,
) -> None:
    headers, thread_id, _ = await started(assistant_api)
    await assistant_api.client.post(
        f"{API}/me/push-tokens",
        json={"token": "ExponentPushToken[phone]", "platform": "android"},
        headers=headers,
    )
    assistant_api.clock.advance(days=4)
    assistant_api.model.script(
        call("run_app_tool", FETCH),
        call(
            "update_follow_up",
            {"status": "done", "latest": "Priya signed.", "worth_telling": True},
        ),
        say("Priya signed the contract."),
    )

    await run_due(assistant_api)

    [item] = await follow_ups(assistant_api, headers)
    assert (item["status"], item["check_at"]) == ("done", None)
    assert (await messages(assistant_api, headers, thread_id))[-1]["content"] == (
        "Priya signed the contract."
    )
    assert len(assistant_api.push.sent) == 1


async def test_a_check_can_only_touch_the_follow_up_it_is_checking(
    assistant_api: AssistantHarness,
) -> None:
    """Text read during a check can't talk it into closing something else."""
    headers, thread_id, _ = await started(assistant_api)
    assistant_api.model.script(
        call(
            "start_follow_up",
            {"title": "Other", "waiting_for": "x", "next_step": "y", "check_in_days": 30},
        ),
        say("On it."),
    )
    await stream(assistant_api, headers, thread_id, "And this")
    other = next(
        item for item in await follow_ups(assistant_api, headers) if item["title"] == "Other"
    )
    assistant_api.clock.advance(days=4)
    assistant_api.model.script(
        call("update_follow_up", {"follow_up_id": other["id"], "status": "dropped"}),
        say("Done."),
    )

    await run_due(assistant_api)

    still = next(
        item for item in await follow_ups(assistant_api, headers) if item["title"] == "Other"
    )
    assert still["status"] == "open"


async def test_a_crash_during_a_check_does_not_run_it_again_in_a_loop(
    assistant_api: AssistantHarness,
) -> None:
    await started(assistant_api)
    assistant_api.clock.advance(days=4)

    # Nothing scripted: the model call fails.
    assert await run_due(assistant_api) == 1
    assert await run_due(assistant_api) == 0


async def test_a_follow_up_that_goes_nowhere_stops_and_says_so(
    assistant_api: AssistantHarness,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    headers, thread_id, _ = await started(assistant_api)
    async with session_factory() as session, session.begin():
        row = await session.scalar(select(FollowUp))
        assert row is not None
        row.checks = MAX_CHECKS
    assistant_api.clock.advance(days=4)

    await run_due(assistant_api)

    [item] = await follow_ups(assistant_api, headers)
    assert item["status"] == "dropped"
    assert (
        "I've checked on this" in (await messages(assistant_api, headers, thread_id))[-1]["content"]
    )


async def test_the_user_can_finish_or_drop_one(assistant_api: AssistantHarness) -> None:
    headers, _, _ = await started(assistant_api)
    [item] = await follow_ups(assistant_api, headers)

    response = await assistant_api.client.post(
        f"{API}/follow-ups/{item['id']}/close", headers=headers, json={"outcome": "dropped"}
    )

    assert response.status_code == 200, response.text
    assert (response.json()["status"], response.json()["check_at"]) == ("dropped", None)
    assistant_api.clock.advance(days=30)
    assert await run_due(assistant_api) == 0


async def test_someone_else_cannot_see_or_close_yours(assistant_api: AssistantHarness) -> None:
    headers, _, _ = await started(assistant_api)
    [item] = await follow_ups(assistant_api, headers)
    stranger = assistant_api.sign_in(new_principal())

    closed = await assistant_api.client.post(
        f"{API}/follow-ups/{item['id']}/close", headers=stranger, json={"outcome": "done"}
    )

    assert await follow_ups(assistant_api, stranger) == []
    assert closed.status_code == 404
    assert (await follow_ups(assistant_api, headers))[0]["status"] == "open"


async def test_there_is_a_limit_on_how_much_one_account_can_keep_open(
    assistant_api: AssistantHarness,
) -> None:
    principal = new_principal()
    headers = assistant_api.sign_in(principal)
    thread_id = await main_thread(assistant_api, headers)
    service = assistant_api.container.follow_up_service
    from app.services.follow_ups import NewFollowUp

    for number in range(MAX_OPEN):
        await service.start(
            principal, NewFollowUp(title=f"Thing {number}", waiting_for="x", next_step="y")
        )
    assistant_api.model.script(call("start_follow_up", START), say("I can't take on more."))

    await stream(assistant_api, headers, thread_id, "One more")

    assert len(await follow_ups(assistant_api, headers)) == MAX_OPEN


async def test_follow_ups_leave_with_the_data_export(assistant_api: AssistantHarness) -> None:
    headers, _, _ = await started(assistant_api)

    exported = await assistant_api.client.get(f"{API}/me/export", headers=headers)

    assert exported.json()["follow_ups"][0]["title"] == START["title"]


async def test_on_it_can_be_added_from_the_app_and_a_close_undone(
    assistant_api: AssistantHarness,
) -> None:
    headers = assistant_api.sign_in(new_principal())

    created = await assistant_api.client.post(
        f"{API}/follow-ups", headers=headers, json={"title": "App Store review"}
    )
    item = created.json()
    closed = await assistant_api.client.post(
        f"{API}/follow-ups/{item['id']}/close", headers=headers, json={"outcome": "done"}
    )
    reopened = await assistant_api.client.post(
        f"{API}/follow-ups/{item['id']}/reopen", headers=headers
    )

    assert created.status_code == 201
    assert item["title"] == "App Store review"
    assert closed.json()["status"] == "done"
    assert reopened.json()["status"] == "open"
    assert reopened.json()["check_at"] is not None
    assert reopened.json()["closed_at"] is None
