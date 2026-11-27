"""Shopping: products reach the user only through a check, and replies are held for one."""

from collections.abc import Mapping
from datetime import UTC, datetime

from app.domain.enums import LlmCallOrigin, LlmOperation
from app.domain.grounding import REMOVED_NOTE
from app.domain.skills import Skill
from app.integrations.assistant.base import ToolDefinition, UserText
from app.integrations.llm_calls import LlmCallContext
from app.services.assistant.agent import STEP_BUDGET_NOTE, AssistantAgent
from app.services.assistant.context import TextDelta, ToolStarted, TurnContext
from app.services.assistant.offer_tools import MAX_OFFERS, ReportOfferTool
from app.services.assistant.skill_catalog import load_skill_catalog
from app.services.assistant.tool_base import ToolOutput
from tests.support.assistant import ScriptedAssistantModel, call, new_principal, say

NOW = datetime(2026, 11, 6, 12, 0, tzinfo=UTC)
URL = "https://www.amazon.in/dp/B09XS7JWHH"
PAGE = "Sony WH-1000XM5 Wireless Headphones. ₹24,990. Add to Cart."


def shop() -> Skill:
    skill = load_skill_catalog().find("shop")
    assert skill is not None
    return skill


def new_turn(*, attachments: bool = False) -> TurnContext:
    return TurnContext(
        principal=new_principal(),
        timezone_name="UTC",
        original_prompt="hi",
        skill=shop(),
        has_attachments=attachments,
    )


def read_page(turn: TurnContext) -> TurnContext:
    turn.evidence.add("page", PAGE, url=URL, title="Sony WH-1000XM5")
    return turn


async def report(turn: TurnContext, **arguments: object) -> ToolOutput:
    return await ReportOfferTool(clock=lambda: NOW).run(arguments, turn)


# --- report_offer ----------------------------------------------------------------------


async def test_a_price_on_the_page_becomes_a_card_with_stock_from_the_page() -> None:
    turn = read_page(new_turn())

    output = await report(turn, product="Sony WH-1000XM5", url=URL, price="₹24,990", pick=True)

    assert not output.is_error
    offer = turn.offers[0]
    assert (offer.price, offer.seller, offer.availability) == ("₹24,990", "amazon.in", "in_stock")
    assert (offer.source, offer.checked_at, offer.pick) == ("page", NOW, True)


async def test_a_price_not_on_the_page_is_refused_and_no_card_appears() -> None:
    turn = read_page(new_turn())

    output = await report(turn, product="Sony WH-1000XM5", url=URL, price="₹19,990")

    assert output.is_error
    assert "not on that page" in output.content
    assert turn.offers == []


async def test_the_model_cannot_borrow_a_price_from_another_page() -> None:
    turn = read_page(new_turn())
    turn.evidence.add("page", "Bose QC45. ₹19,990.", url="https://flipkart.com/bose", title="Bose")

    output = await report(turn, product="Sony WH-1000XM5", url=URL, price="₹19,990")

    assert output.is_error


async def test_a_page_nobody_read_is_refused() -> None:
    turn = read_page(new_turn())

    output = await report(
        turn, product="Sony WH-1000XM5", url="https://flipkart.com/x", price="₹24,990"
    )

    assert output.is_error
    assert turn.offers == []


async def test_the_wrong_product_for_a_page_is_refused() -> None:
    turn = read_page(new_turn())

    output = await report(turn, product="Bose QuietComfort Ultra", url=URL, price="₹24,990")

    assert output.is_error
    assert "name is not on that page" in output.content


async def test_a_price_can_be_left_out_when_it_could_not_be_confirmed() -> None:
    turn = read_page(new_turn())

    output = await report(turn, product="Sony WH-1000XM5", url=URL)

    assert not output.is_error
    assert turn.offers[0].price is None


async def test_something_that_is_not_a_price_is_refused() -> None:
    output = await report(read_page(new_turn()), product="Sony", url=URL, price="cheap")

    assert output.is_error


async def test_a_page_with_no_stock_words_is_unknown_never_assumed() -> None:
    turn = new_turn()
    turn.evidence.add("page", "Sony WH-1000XM5. ₹24,990.", url=URL, title="Sony")

    await report(turn, product="Sony WH-1000XM5", url=URL, price="₹24,990")

    assert turn.offers[0].availability == "unknown"


async def test_a_search_snippet_is_marked_as_one() -> None:
    turn = new_turn()
    turn.evidence.add("search", "Sony WH-1000XM5 from ₹24,990", url=URL, title="Sony")

    await report(turn, product="Sony WH-1000XM5", url=URL, price="₹24,990")

    assert turn.offers[0].source == "search"


async def test_a_screenshot_price_needs_a_screenshot() -> None:
    assert (await report(new_turn(), product="Sony", price="₹899")).is_error


async def test_a_screenshot_price_is_marked_and_counts_for_the_reply() -> None:
    turn = new_turn(attachments=True)

    output = await report(turn, product="Sony headphones", price="₹899")

    assert not output.is_error
    assert (turn.offers[0].source, turn.offers[0].availability) == ("screenshot", "unknown")


async def test_reporting_the_same_product_twice_replaces_it() -> None:
    turn = read_page(new_turn())

    await report(turn, product="Sony WH-1000XM5", url=URL, price="₹24,990")
    await report(turn, product="Sony WH-1000XM5", url=URL, price="₹24,990", pick=True)

    assert len(turn.offers) == 1
    assert turn.offers[0].pick


async def test_the_number_of_cards_has_a_limit() -> None:
    turn = new_turn()
    for index in range(MAX_OFFERS + 1):
        url = f"https://a.in/{index}"
        turn.evidence.add("page", "Sony ₹100", url=url, title="Sony")
        output = await report(turn, product="Sony", url=url, price="₹100")

    assert output.is_error
    assert len(turn.offers) == MAX_OFFERS


async def test_outside_a_fact_checking_skill_the_tool_refuses() -> None:
    turn = TurnContext(principal=new_principal(), timezone_name="UTC", original_prompt="hi")

    assert (await report(turn, product="Sony", url=URL)).is_error


# --- Held, checked replies -------------------------------------------------------------


class Reader:
    label = "Reading"
    definition = ToolDefinition(name="read_url", description="", input_schema={"type": "object"})

    async def run(self, arguments: Mapping[str, object], turn: TurnContext) -> ToolOutput:
        turn.evidence.add("page", PAGE, url=URL, title="Sony WH-1000XM5")
        return ToolOutput(PAGE)


class Recorder:
    def __init__(self) -> None:
        self.events: list[object] = []

    async def __call__(self, event: object) -> None:
        self.events.append(event)

    @property
    def shown(self) -> str:
        return "".join(event.text for event in self.events if isinstance(event, TextDelta))


async def run_turn(model: ScriptedAssistantModel, *, max_steps: int = 6) -> tuple[str, Recorder]:
    recorder = Recorder()
    turn = TurnContext(
        principal=new_principal(),
        timezone_name="UTC",
        original_prompt="hi",
        emit=recorder,
        skill=shop(),
    )
    result = await AssistantAgent(model, max_steps=max_steps).run(
        instructions="be helpful",
        context="now",
        history=[UserText("Should I buy the Sony?")],
        tools=[Reader()],
        turn=turn,
        operation=LlmOperation.CHAT,
        call_context=LlmCallContext(origin=LlmCallOrigin.ASSISTANT),
    )
    return result.text, recorder


async def test_a_true_reply_reaches_the_user_unchanged() -> None:
    model = ScriptedAssistantModel(call("read_url", {"url": URL}), say("Buy it at ₹24,990."))

    text, recorder = await run_turn(model)

    assert text == "Buy it at ₹24,990."
    assert recorder.shown == text


async def test_nothing_is_shown_until_the_reply_has_been_checked() -> None:
    model = ScriptedAssistantModel(
        call("read_url", {"url": URL}, text="Let me look that up"),
        say("Buy it at ₹24,990.", "Buy it ", "at ₹24,990."),
    )

    _, recorder = await run_turn(model)

    deltas = [event for event in recorder.events if isinstance(event, TextDelta)]
    assert [event.text for event in deltas] == ["Buy it at ₹24,990."]


async def test_an_invented_price_goes_back_and_the_corrected_reply_is_shown() -> None:
    model = ScriptedAssistantModel(
        call("read_url", {"url": URL}),
        say("Buy it at ₹19,990."),
        say("Buy it at ₹24,990."),
    )

    text, recorder = await run_turn(model)

    assert text == "Buy it at ₹24,990."
    assert "19,990" not in recorder.shown
    correction = model.requests[-1].transcript[-1]
    assert isinstance(correction, UserText)
    assert "₹19,990" in correction.text
    assert any(isinstance(event, ToolStarted) for event in recorder.events)


async def test_a_model_that_keeps_inventing_never_gets_it_past_the_check() -> None:
    model = ScriptedAssistantModel(
        call("read_url", {"url": URL}),
        say("It is ₹19,990. It is light."),
        say("It is ₹18,990. It is light."),
        say("It is ₹17,990. It is light."),
    )

    text, recorder = await run_turn(model)

    assert "990" not in text
    assert text == f"It is light.\n\n{REMOVED_NOTE}"
    assert recorder.shown == text


async def test_running_out_of_steps_cannot_slip_a_claim_through() -> None:
    model = ScriptedAssistantModel(
        call("read_url", {"url": URL}, text="It is ₹19,990, I think."),
        call("read_url", {"url": URL}, text="It is ₹19,990, I think."),
    )

    text, recorder = await run_turn(model, max_steps=2)

    assert "19,990" not in text
    assert "19,990" not in recorder.shown
    assert STEP_BUDGET_NOTE in text


async def test_a_skill_that_does_not_verify_still_streams() -> None:
    model = ScriptedAssistantModel(say("Hello there.", "Hello", " there."))
    recorder = Recorder()
    turn = TurnContext(
        principal=new_principal(), timezone_name="UTC", original_prompt="hi", emit=recorder
    )

    await AssistantAgent(model, max_steps=3).run(
        instructions="be helpful",
        context="now",
        history=[UserText("hi")],
        tools=[],
        turn=turn,
        operation=LlmOperation.CHAT,
        call_context=LlmCallContext(origin=LlmCallOrigin.ASSISTANT),
    )

    deltas = [event for event in recorder.events if isinstance(event, TextDelta)]
    assert [event.text for event in deltas] == ["Hello", " there."]


def test_the_shopping_skill_turns_the_check_on_and_only_reads() -> None:
    skill = shop()

    assert skill.verifies_facts
    assert "report_offer" in skill.allowed_tools
    assert "run_app_tool" not in skill.allowed_tools
    assert "never broken" in skill.instructions
