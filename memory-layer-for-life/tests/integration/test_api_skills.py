"""Skills through the real API: the catalog, starting, continuing, lapsing, and ending."""

from typing import Any

import pytest

from app.integrations.assistant.base import UserText
from app.integrations.web_reader import WebPage, WebReader
from app.services.assistant.prompts import skill_instructions
from tests.integration.conftest import AssistantHarness
from tests.support.app_api import API, main_thread, stream
from tests.support.assistant import call, new_principal, say


def final_message(events: list[dict[str, Any]]) -> dict[str, Any]:
    return next(event for event in events if event["type"] == "final")["message"]


def user_message(events: list[dict[str, Any]]) -> dict[str, Any]:
    return next(event for event in events if event["type"] == "turn_started")["user_message"]


def playbook(harness: AssistantHarness, slug: str) -> str:
    skill = harness.container.skill_catalog.find(slug)
    assert skill is not None
    return skill_instructions(skill)


async def active_skill(harness: AssistantHarness, headers: dict[str, str], thread: str) -> Any:
    response = await harness.client.get(f"{API}/threads/{thread}", headers=headers)
    return response.json()["active_skill"]


async def test_the_catalog_needs_a_sign_in_and_lists_every_skill_in_order(
    assistant_api: AssistantHarness,
) -> None:
    refused = await assistant_api.client.get(f"{API}/skills")
    headers = assistant_api.sign_in(new_principal())

    response = await assistant_api.client.get(f"{API}/skills", headers=headers)

    assert refused.status_code == 401
    body = response.json()
    assert [item["slug"] for item in body][:3] == ["reply", "explain", "decide"]
    assert len(body) == 14
    refund = next(item for item in body if item["slug"] == "refund")
    assert refund["title"] == "Get My Money Back"
    assert refund["apps"] == ["Gmail", "Outlook"]
    assert refund["examples"]
    assert "instructions" not in refund


async def test_a_picked_skill_shapes_the_turn_and_follow_ups_keep_it(
    assistant_api: AssistantHarness,
) -> None:
    headers = assistant_api.sign_in(new_principal())
    thread = await main_thread(assistant_api, headers)
    assistant_api.model.script(say("Here's your case."), say("Shorter version."))

    first = await stream(assistant_api, headers, thread, "Refund me", skill="refund")
    second = await stream(assistant_api, headers, thread, "make it shorter")

    expected = playbook(assistant_api, "refund")
    requests = assistant_api.model.requests
    assert [item.request.skill_instructions for item in requests] == [expected, expected]
    assert "A job application always uses apply" in requests[0].request.instructions
    note = {"slug": "refund", "title": "Get My Money Back"}
    assert user_message(first)["metadata"]["skill"] == note
    assert final_message(first)["metadata"]["skill"] == note
    assert final_message(second)["metadata"]["skill"] == note
    assert await active_skill(assistant_api, headers, thread) == "refund"


async def test_a_message_without_a_skill_is_unchanged(assistant_api: AssistantHarness) -> None:
    headers = assistant_api.sign_in(new_principal())
    thread = await main_thread(assistant_api, headers)
    assistant_api.model.script(say("Hi."))

    events = await stream(assistant_api, headers, thread, "Hello")

    assert assistant_api.model.requests[0].request.skill_instructions == ""
    assert final_message(events)["metadata"]["skill"] is None
    assert await active_skill(assistant_api, headers, thread) is None


async def test_picking_only_a_skill_lets_the_assistant_open_the_conversation(
    assistant_api: AssistantHarness,
) -> None:
    headers = assistant_api.sign_in(new_principal())
    side = (await assistant_api.client.post(f"{API}/threads", json={}, headers=headers)).json()
    assistant_api.model.script(say("Who are you dreading talking to?"))

    events = await stream(assistant_api, headers, side["id"], "", skill="hardtalk")

    assert user_message(events)["content"] == "/hardtalk"
    thread = await assistant_api.client.get(f"{API}/threads/{side['id']}", headers=headers)
    assert thread.json()["title"] == "We Need to Talk"


async def test_a_skill_sent_alone_reaches_the_model_with_its_playbook_and_is_marked_on_the_message(
    assistant_api: AssistantHarness,
) -> None:
    headers = assistant_api.sign_in(new_principal())
    thread = await main_thread(assistant_api, headers)
    assistant_api.model.script(say("You said you'd start the gym 3 times."))

    events = await stream(assistant_api, headers, thread, "", skill="receipts")

    request = assistant_api.model.requests[0]
    assert request.request.skill_instructions == playbook(assistant_api, "receipts")
    assert "If their message is only /receipts" in request.request.skill_instructions
    assert request.transcript == (UserText("/receipts"),)
    assert user_message(events)["metadata"]["skill"] == {
        "slug": "receipts",
        "title": "Reality Check",
    }
    stored = await assistant_api.client.get(f"{API}/threads/{thread}/messages", headers=headers)
    assert stored.json()["items"][0]["metadata"]["skill"]["slug"] == "receipts"


async def test_a_skill_request_is_kept_as_feedback(assistant_api: AssistantHarness) -> None:
    headers = assistant_api.sign_in(new_principal())

    response = await assistant_api.client.post(
        f"{API}/feedback", json={"message": "Skill request: plan my trip"}, headers=headers
    )

    assert response.status_code == 201


async def test_a_typed_command_starts_the_skill_and_leaves_the_command_out(
    assistant_api: AssistantHarness,
) -> None:
    headers = assistant_api.sign_in(new_principal())
    thread = await main_thread(assistant_api, headers)
    assistant_api.model.script(say("That is a scam."))

    events = await stream(assistant_api, headers, thread, "/scam they want my OTP")

    assert user_message(events)["content"] == "they want my OTP"
    assert assistant_api.model.requests[0].request.skill_instructions == playbook(
        assistant_api, "scam"
    )


async def test_an_unknown_skill_is_refused_and_nothing_is_stored(
    assistant_api: AssistantHarness,
) -> None:
    headers = assistant_api.sign_in(new_principal())
    thread = await main_thread(assistant_api, headers)

    response = await assistant_api.client.post(
        f"{API}/threads/{thread}/messages",
        json={"content": "hi", "skill": "nope"},
        headers=headers,
    )

    assert response.status_code == 422
    assert response.json()["error_code"] == "UNKNOWN_SKILL"
    messages = await assistant_api.client.get(f"{API}/threads/{thread}/messages", headers=headers)
    assert messages.json()["total"] == 0


async def test_a_skill_lapses_after_two_idle_hours_and_each_message_extends_it(
    assistant_api: AssistantHarness,
) -> None:
    headers = assistant_api.sign_in(new_principal())
    thread = await main_thread(assistant_api, headers)
    assistant_api.model.script(say("One."), say("Two."), say("Three."))

    await stream(assistant_api, headers, thread, "Refund me", skill="refund")
    assistant_api.clock.advance(minutes=90)
    await stream(assistant_api, headers, thread, "they replied")
    assistant_api.clock.advance(minutes=90)
    assert await active_skill(assistant_api, headers, thread) == "refund"

    assistant_api.clock.advance(minutes=31)
    assert await active_skill(assistant_api, headers, thread) is None

    await stream(assistant_api, headers, thread, "what's the weather")
    assert assistant_api.model.requests[-1].request.skill_instructions == ""


async def test_ending_a_skill_returns_the_thread_to_the_plain_assistant(
    assistant_api: AssistantHarness,
) -> None:
    headers = assistant_api.sign_in(new_principal())
    thread = await main_thread(assistant_api, headers)
    assistant_api.model.script(say("One."), say("Two."))
    await stream(assistant_api, headers, thread, "Refund me", skill="refund")

    response = await assistant_api.client.delete(f"{API}/threads/{thread}/skill", headers=headers)
    await stream(assistant_api, headers, thread, "Thanks")

    assert response.status_code == 204
    assert await active_skill(assistant_api, headers, thread) is None
    assert assistant_api.model.requests[-1].request.skill_instructions == ""


async def test_clearing_a_thread_ends_its_skill(assistant_api: AssistantHarness) -> None:
    headers = assistant_api.sign_in(new_principal())
    thread = await main_thread(assistant_api, headers)
    assistant_api.model.script(say("One."))
    await stream(assistant_api, headers, thread, "Refund me", skill="refund")

    await assistant_api.client.delete(f"{API}/threads/{thread}/messages", headers=headers)

    assert await active_skill(assistant_api, headers, thread) is None


async def test_another_user_cannot_end_a_thread_s_skill(assistant_api: AssistantHarness) -> None:
    headers = assistant_api.sign_in(new_principal())
    thread = await main_thread(assistant_api, headers)
    stranger = assistant_api.sign_in(new_principal("Eve"))

    response = await assistant_api.client.delete(f"{API}/threads/{thread}/skill", headers=stranger)

    assert response.status_code == 404


async def test_the_assistant_can_open_a_skill_and_follow_ups_keep_it(
    assistant_api: AssistantHarness,
) -> None:
    headers = assistant_api.sign_in(new_principal())
    thread = await main_thread(assistant_api, headers)
    assistant_api.model.script(
        call("use_skill", {"skill": "negotiate"}), say("Here is your plan."), say("Practice time.")
    )

    events = await stream(assistant_api, headers, thread, "They offered me 18 LPA")
    await stream(assistant_api, headers, thread, "Let's practise")

    assert final_message(events)["metadata"]["skill"]["slug"] == "negotiate"
    assert user_message(events)["metadata"]["skill"] is None
    assert await active_skill(assistant_api, headers, thread) == "negotiate"
    assert assistant_api.model.requests[-1].request.skill_instructions == playbook(
        assistant_api, "negotiate"
    )


# --- Shopping: nothing invented reaches the user ----------------------------------------

PRODUCT_URL = "https://www.amazon.in/dp/B09XS7JWHH"


@pytest.fixture
def product_page(monkeypatch: pytest.MonkeyPatch) -> None:
    async def read(self: WebReader, url: str) -> WebPage:
        return WebPage(
            url=url,
            title="Sony WH-1000XM5",
            site="Amazon",
            author=None,
            published=None,
            text="Sony WH-1000XM5 Wireless Headphones. ₹24,990. Add to Cart.",
            preview_only=False,
            truncated=False,
        )

    monkeypatch.setattr(WebReader, "read", read)


async def test_a_checked_product_reaches_the_user_as_a_card(
    assistant_api: AssistantHarness, product_page: None
) -> None:
    headers = assistant_api.sign_in(new_principal())
    thread = await main_thread(assistant_api, headers)
    assistant_api.model.script(
        call("read_url", {"url": PRODUCT_URL}),
        call(
            "report_offer",
            {"product": "Sony WH-1000XM5", "url": PRODUCT_URL, "price": "₹24,990", "pick": True},
        ),
        say("**My pick:** the Sony at ₹24,990."),
    )

    events = await stream(assistant_api, headers, thread, "Should I buy this?", skill="shop")

    message = final_message(events)
    assert message["content"] == "**My pick:** the Sony at ₹24,990."
    offer = message["metadata"]["offers"][0]
    assert (offer["price"], offer["seller"], offer["availability"], offer["pick"]) == (
        "₹24,990",
        "amazon.in",
        "in_stock",
        True,
    )
    stored = await assistant_api.client.get(f"{API}/threads/{thread}/messages", headers=headers)
    assert stored.json()["items"][1]["metadata"]["offers"][0]["source"] == "page"


async def test_a_refused_price_never_becomes_a_card(
    assistant_api: AssistantHarness, product_page: None
) -> None:
    headers = assistant_api.sign_in(new_principal())
    thread = await main_thread(assistant_api, headers)
    assistant_api.model.script(
        call("read_url", {"url": PRODUCT_URL}),
        call(
            "report_offer",
            {"product": "Sony WH-1000XM5", "url": PRODUCT_URL, "price": "₹19,990"},
        ),
        say("I could not confirm a price."),
    )

    events = await stream(assistant_api, headers, thread, "Should I buy this?", skill="shop")

    assert final_message(events)["metadata"]["offers"] is None


async def test_an_invented_price_is_never_streamed_or_stored(
    assistant_api: AssistantHarness, product_page: None
) -> None:
    headers = assistant_api.sign_in(new_principal())
    thread = await main_thread(assistant_api, headers)
    assistant_api.model.script(
        call("read_url", {"url": PRODUCT_URL}),
        say("Grab it at ₹19,990. It is very light."),
        say("Grab it at ₹18,990. It is very light."),
        say("Grab it at ₹17,990. It is very light."),
    )

    events = await stream(assistant_api, headers, thread, "Should I buy this?", skill="shop")

    streamed = "".join(event["text"] for event in events if event["type"] == "text_delta")
    assert "990" not in streamed
    assert "990" not in final_message(events)["content"]
    stored = await assistant_api.client.get(f"{API}/threads/{thread}/messages", headers=headers)
    assert "990" not in stored.json()["items"][1]["content"]
