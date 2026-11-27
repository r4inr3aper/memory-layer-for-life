"""Searching the whole web through Claude's own web search tool.

SearXNG needs a server and Brave needs a key; this needs only the Anthropic key the
assistant already has, so search reaches the whole web from the first deploy. One small
model call runs one search (``max_uses=1``) and the hits are read from the tool's result
block: titles, addresses, and page dates. Snippets come back encrypted, so a hit has none;
the assistant reads the page itself when it needs more. Each search is $0.01 on top of a
few hundred tokens, and is written to the call log like any other model call.
"""

from typing import TYPE_CHECKING, Any, Final, cast

import anthropic
import structlog

from app.domain.enums import LlmCallOrigin, LlmOperation
from app.integrations.anthropic_calls import PROVIDER_NAME, AnthropicCallObserver
from app.integrations.llm_calls import LlmCallContext, LlmCallSpec
from app.integrations.web_search import SearchHit, clean_hits

if TYPE_CHECKING:
    from anthropic.types import ToolUnionParam

logger = structlog.get_logger(__name__)

PROMPT_VERSION: Final = "claude-search-1.0"
_MAX_TOKENS: Final = 256
_RECENCY_HINTS: Final = {
    "day": " Prefer pages from the last day.",
    "week": " Prefer pages from the last week.",
    "month": " Prefer pages from the last month.",
    "year": " Prefer pages from the last year.",
}
_INSTRUCTIONS: Final = (
    "You run exactly one web search for the query you are given, using the web_search tool, "
    "with the query as written. Then reply with the single word: done."
)
_CONTEXT: Final = LlmCallContext(origin=LlmCallOrigin.ASSISTANT)


class ClaudeSearchProvider:
    name = "Claude web search"

    def __init__(
        self, client: anthropic.AsyncAnthropic, *, model: str, observer: AnthropicCallObserver
    ) -> None:
        self._client = client
        self._model = model
        self._observer = observer

    async def search(self, query: str, *, limit: int, recency: str) -> list[SearchHit]:
        spec = LlmCallSpec(
            provider=PROVIDER_NAME,
            operation=LlmOperation.WEB_SEARCH,
            requested_model=self._model,
            prompt_version=PROMPT_VERSION,
            max_tokens=_MAX_TOKENS,
            context=_CONTEXT,
        )
        tool = {"type": "web_search_20250305", "name": "web_search", "max_uses": 1}
        async with self._observer.observe(spec) as call:
            try:
                message = await self._client.messages.create(
                    model=self._model,
                    max_tokens=_MAX_TOKENS,
                    system=_INSTRUCTIONS,
                    tools=[cast("ToolUnionParam", tool)],
                    messages=[
                        {
                            "role": "user",
                            "content": f"Query: {query}{_RECENCY_HINTS.get(recency, '')}",
                        }
                    ],
                )
            except (anthropic.APIConnectionError, anthropic.APIStatusError) as error:
                # The searcher moves on to the next provider on a ValueError.
                raise ValueError(f"Claude web search failed: {type(error).__name__}") from error
            call.answered(message)
        return hits_from(message.content)[:limit]


def hits_from(blocks: Any) -> list[SearchHit]:
    """The search results in a response's ``web_search_tool_result`` blocks. A result that
    is an error object (rate limits, a query too long) gives no hits, and so does a reply in
    which the model did not search."""
    rows: list[tuple[object, object, object, object]] = []
    for block in blocks:
        if getattr(block, "type", None) != "web_search_tool_result":
            continue
        content = getattr(block, "content", None)
        if not isinstance(content, list):
            logger.warning(
                "claude_search_error", error_code=getattr(content, "error_code", "unknown")
            )
            continue
        for result in content:
            rows.append(
                (
                    getattr(result, "title", None),
                    getattr(result, "url", None),
                    None,
                    getattr(result, "page_age", None),
                )
            )
    return clean_hits(rows)
