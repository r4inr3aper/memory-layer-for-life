"""``report_offer``: how a product and its price reach the user.

The card under a reply is drawn from what this tool accepts, so a price is checked against
the page it came from before anyone sees it. Stock is read from the page by code; the model
has no say in it. The time on the card is the server's.
"""

from collections.abc import Mapping
from decimal import Decimal
from typing import Final

from pydantic import Field, ValidationError

from app.core.clock import Clock, utc_now
from app.domain.grounding import (
    all_numbers,
    availability_in,
    domain_of,
    money_values,
    to_value,
)
from app.integrations.assistant.base import ToolDefinition
from app.schemas.message_metadata import OfferNote
from app.services.assistant.context import TurnContext
from app.services.assistant.tool_base import ToolInput, ToolOutput, invalid_input

MAX_OFFERS: Final = 6
_MIN_WORD_CHARS: Final = 3
_MIN_NAME_MATCH: Final = 0.6
_NOT_A_SKILL: Final = "report_offer is only available in a skill that checks facts."
_NO_SOURCE: Final = (
    "That link is not something you read in this chat. Read it with read_url, or take it "
    "from web_search, then report it. Never report a product you did not find."
)
_PRICE_NOT_THERE: Final = (
    "That price is not on that page. Report only the price the page shows, or leave price "
    "out and say you could not confirm it. Do not guess or use what you remember."
)
_NAME_NOT_THERE: Final = (
    "That product name is not on that page, so this may be the wrong page or the wrong "
    "product. Use the name as the page writes it."
)
_NEEDS_SOURCE: Final = (
    "Give the url this came from. Only a price in a screenshot the user attached in this "
    "message can be reported without one."
)


class ReportOfferInput(ToolInput):
    product: str = Field(min_length=2, max_length=200)
    url: str | None = Field(default=None, max_length=2000)
    price: str | None = Field(default=None, max_length=40)
    pick: bool = False


def _parse_price(price: str) -> Decimal | None:
    written = money_values(price)
    if written:
        return written[0]
    return to_value(price.strip())


def _name_is_there(product: str, text: str) -> bool:
    words = [word for word in product.lower().split() if len(word) >= _MIN_WORD_CHARS]
    if not words:
        return True
    haystack = text.lower()
    found = sum(word in haystack for word in words)
    return found / len(words) >= _MIN_NAME_MATCH


class ReportOfferTool:
    label = "Checking the price"
    definition = ToolDefinition(
        name="report_offer",
        description=(
            "Show the user a product as a card with its price, seller, stock, and link. The "
            "price is checked against the page; a price that is not there is refused. Call "
            "it once for each product worth showing, after reading its page or finding it "
            "in search. Leave price out when you could not confirm one. Set pick on your "
            "recommendation. For a product in a screenshot the user attached, leave url out."
        ),
        input_schema={
            "type": "object",
            "properties": {
                "product": {"type": "string", "description": "As the source names it."},
                "url": {"type": "string", "description": "The page it came from."},
                "price": {"type": "string", "description": "As the source writes it."},
                "pick": {"type": "boolean", "description": "Your recommendation."},
            },
            "required": ["product"],
        },
    )

    def __init__(self, *, clock: Clock = utc_now) -> None:
        self._clock = clock

    async def run(self, arguments: Mapping[str, object], turn: TurnContext) -> ToolOutput:
        if turn.skill is None or not turn.skill.verifies_facts:
            return ToolOutput(_NOT_A_SKILL, is_error=True)
        try:
            parsed = ReportOfferInput.model_validate(arguments)
        except ValidationError as error:
            return invalid_input(error)
        if len(turn.offers) >= MAX_OFFERS:
            return ToolOutput(f"Only {MAX_OFFERS} products can be shown.", is_error=True)

        price = _parse_price(parsed.price) if parsed.price else None
        if parsed.price and price is None:
            return ToolOutput("That is not a price.", is_error=True)

        if parsed.url is None:
            if not turn.has_attachments:
                return ToolOutput(_NEEDS_SOURCE, is_error=True)
            if price is not None:
                turn.evidence.trusted_amounts.add(price)
            turn.evidence.add("screenshot", parsed.product)
            return self._accept(
                parsed, turn, source="screenshot", seller="", availability="unknown"
            )

        source = turn.evidence.for_url(parsed.url)
        if source is None:
            return ToolOutput(_NO_SOURCE, is_error=True)
        text = f"{source.title}\n{source.text}"
        if price is not None and price not in all_numbers(text):
            return ToolOutput(_PRICE_NOT_THERE, is_error=True)
        if not _name_is_there(parsed.product, text):
            return ToolOutput(_NAME_NOT_THERE, is_error=True)
        return self._accept(
            parsed,
            turn,
            source=source.kind,
            seller=domain_of(parsed.url),
            availability=availability_in(source.text),
        )

    def _accept(
        self,
        parsed: ReportOfferInput,
        turn: TurnContext,
        *,
        source: str,
        seller: str,
        availability: str,
    ) -> ToolOutput:
        offer = OfferNote(
            product=parsed.product,
            price=parsed.price,
            seller=seller,
            url=parsed.url,
            availability=availability,
            source=source,
            checked_at=self._clock(),
            pick=parsed.pick,
        )
        turn.offers = [
            item for item in turn.offers if (item.url, item.product) != (offer.url, offer.product)
        ]
        turn.offers.append(offer)
        return ToolOutput(
            f"Shown to the user: {parsed.product}. Stock on the card: {availability}. Do not "
            "say anything about stock or delivery beyond what your sources say."
        )
