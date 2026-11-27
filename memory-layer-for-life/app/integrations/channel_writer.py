"""The two model calls behind a channel (ADR-070): planning searches from what the user asked
for, and writing a few cards from the pages those searches found. Both answer through one
forced tool; `app.domain.channels` keeps only what the pages support.
"""

from collections.abc import Mapping, Sequence
from datetime import date
from typing import TYPE_CHECKING, Any, Final, Protocol, cast

import anthropic

from app.domain.channels import CARDS_PER_DAY, MAX_QUERIES, Source
from app.domain.enums import LlmOperation
from app.domain.errors import ChannelUnavailableError
from app.integrations.anthropic_calls import PROVIDER_NAME, AnthropicCallObserver
from app.integrations.anthropic_errors import describe_provider_failure
from app.integrations.llm_calls import LlmCallContext, LlmCallSpec

if TYPE_CHECKING:
    from anthropic.types import ToolParam

CHANNEL_PROMPT_VERSION: Final = "1.1"
_MAX_TOKENS: Final = 1_500
_PAGE_CHARS: Final = 5_000

_PLAN_INSTRUCTIONS: Final = (
    "A person describes a small daily feed they would enjoy. Give it a short name (2 to 4 "
    "words) and the web searches that would find today's material for it: at most "
    f"{MAX_QUERIES}, in plain words, each a few words long, with no search operators (no "
    "site:, OR, or quotes). When they ask for more than one thing, give each thing its own "
    "search. Prefer searches likely to find good pages: encyclopedias, museums, science "
    "news, reputable magazines. Answer only by calling plan_channel."
)

_WRITE_INSTRUCTIONS: Final = (
    "You write a small daily feed for one person, from pages read for it today. Each page is "
    "numbered (p1, p2...). Write at most "
    f"{CARDS_PER_DAY} cards that fit what they asked for. Each card has a short title (at "
    "most 70 characters) and a body of two or three sentences (at most 300 characters), and "
    "cites the one page it comes from.\n\n"
    "Rules:\n"
    "- Use only what the cited page says. No outside facts, no guesses.\n"
    "- Copy every number exactly as the page has it, or leave it out.\n"
    '- Say "today" or "on this day" only for something the page dates to today.\n'
    "- Dry, curious, unhurried. No advice, no money tips, no news about prices.\n"
    '- State things plainly; never mention "the page", "the article", or "the site".\n'
    "- When they asked for more than one thing, cover each thing the pages support.\n"
    "- Skip a page with nothing good on it; fewer cards beat weak ones.\n"
    "Answer only by calling post_cards."
)

_PLAN_TOOL: Final[dict[str, Any]] = {
    "name": "plan_channel",
    "description": "Name the feed and list the searches for today's material.",
    "input_schema": {
        "type": "object",
        "properties": {
            "title": {"type": "string"},
            "queries": {"type": "array", "items": {"type": "string"}, "maxItems": MAX_QUERIES},
        },
        "required": ["title", "queries"],
    },
}

_WRITE_TOOL: Final[dict[str, Any]] = {
    "name": "post_cards",
    "description": "Post today's cards.",
    "input_schema": {
        "type": "object",
        "properties": {
            "cards": {
                "type": "array",
                "maxItems": CARDS_PER_DAY,
                "items": {
                    "type": "object",
                    "properties": {
                        "title": {"type": "string"},
                        "body": {"type": "string"},
                        "source": {"type": "string", "pattern": "^p[0-9]+$"},
                    },
                    "required": ["title", "body", "source"],
                },
            }
        },
        "required": ["cards"],
    },
}


class ChannelWriter(Protocol):
    async def plan(self, prompt: str, *, context: LlmCallContext) -> Mapping[str, Any]: ...

    async def write(
        self, prompt: str, sources: Sequence[Source], *, today: date, context: LlmCallContext
    ) -> Mapping[str, Any]: ...


def source_lines(sources: Sequence[Source]) -> str:
    return "\n\n".join(
        f"{source.handle} — {source.title or source.url}\n{source.text[:_PAGE_CHARS]}"
        for source in sources
    )


class AnthropicChannelWriter:
    def __init__(
        self, client: anthropic.AsyncAnthropic, *, model: str, observer: AnthropicCallObserver
    ) -> None:
        self._client = client
        self._model = model
        self._observer = observer

    async def _call(
        self, system: str, tool: dict[str, Any], content: str, context: LlmCallContext
    ) -> Mapping[str, Any]:
        spec = LlmCallSpec(
            provider=PROVIDER_NAME,
            operation=LlmOperation.SYNTHESIS,
            requested_model=self._model,
            prompt_version=f"channel-{CHANNEL_PROMPT_VERSION}",
            max_tokens=_MAX_TOKENS,
            context=context,
        )
        async with self._observer.observe(spec) as call:
            try:
                message = await self._client.messages.create(
                    model=self._model,
                    max_tokens=_MAX_TOKENS,
                    system=system,
                    tools=[cast("ToolParam", tool)],
                    tool_choice={"type": "tool", "name": tool["name"]},
                    messages=[{"role": "user", "content": content}],
                )
            except (anthropic.APIConnectionError, anthropic.APIStatusError) as error:
                failure = describe_provider_failure(error, model=self._model)
                raise ChannelUnavailableError(failure.message) from error
            call.answered(message)
            for block in message.content:
                if block.type == "tool_use" and isinstance(block.input, Mapping):
                    return block.input
        raise ChannelUnavailableError("Today's cards could not be written. Try again later.")

    async def plan(self, prompt: str, *, context: LlmCallContext) -> Mapping[str, Any]:
        return await self._call(_PLAN_INSTRUCTIONS, _PLAN_TOOL, prompt, context)

    async def write(
        self, prompt: str, sources: Sequence[Source], *, today: date, context: LlmCallContext
    ) -> Mapping[str, Any]:
        content = (
            f"Today is {today.isoformat()}. They asked for: {prompt}\n\n{source_lines(sources)}"
        )
        return await self._call(_WRITE_INSTRUCTIONS, _WRITE_TOOL, content, context)
