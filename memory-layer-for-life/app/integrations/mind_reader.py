"""Reading the user's thoughts together, for "Your mind" (ADR-063).

The model gets the thoughts as numbered lines (``t1 [idea, Oct 2026] ...``) and answers by
calling one tool, so its answer has a shape. What it says is a draft: ``app.domain.mind``
checks every item against the thoughts before anything is stored.
"""

from collections.abc import Mapping, Sequence
from typing import TYPE_CHECKING, Any, Final, Protocol, cast

import anthropic

from app.domain.enums import LlmOperation
from app.domain.errors import MindUnavailableError
from app.domain.mind import (
    THOUGHT_CHARS,
    DraftLink,
    DraftPointer,
    DraftShift,
    DraftTheme,
    MindDraft,
    Thought,
    handles,
)
from app.integrations.anthropic_calls import PROVIDER_NAME, AnthropicCallObserver
from app.integrations.anthropic_errors import describe_provider_failure
from app.integrations.llm_calls import LlmCallContext, LlmCallSpec

if TYPE_CHECKING:
    from anthropic.types import ToolParam

MIND_PROMPT_VERSION: Final = "1.0"
DEFAULT_MAX_TOKENS: Final = 2_000
_TOOL_NAME: Final = "map_mind"

_INSTRUCTIONS: Final = (
    "You read a person's own notes: ideas, opinions, decisions, plans, and questions they "
    "told their assistant over weeks. Show them what their thinking adds up to, the way a "
    "perceptive friend who has listened closely would. Be specific to their words. Dry and "
    "warm, never gushing.\n\n"
    "Rules:\n"
    "- Cite thoughts only by their handles (t1, t2...). Every claim must rest on the thoughts "
    "it cites; say nothing the notes do not show.\n"
    "- Never praise the person or describe their character. Describe patterns in what they "
    "said, not who they are.\n"
    "- No numbers, counts, or dates in anything you write: the app shows those itself.\n"
    "- No advice except the single next step. No therapy language. Nothing about money "
    "unless the notes are about it.\n"
    "- A theme groups at least two thoughts under a short name (2 to 4 words) and one line "
    "on what connects them. Each thought belongs to at most one theme. Prefer surprising "
    "groupings over obvious ones.\n"
    "- A link joins two thoughts from different themes that the person may not have "
    "connected, with one line on why they belong together.\n"
    "- A shift is two thoughts on the same subject where their view moved: the earlier one "
    "first, with one line on how it moved. Only include a real change.\n"
    "- The quote is the person's own words, copied exactly from one thought: the most "
    "striking line they said, 4 to 30 words.\n"
    "- The next step is the smallest real thing they could do this week about one open "
    "idea, goal, plan, or project, in one line starting with a verb.\n"
    "- Questions are things they keep turning over without an answer, in one line each.\n"
    "- The portrait is one sentence on the shape of their thinking overall, citing the "
    "thoughts it rests on.\n"
    "Leave out anything you are unsure of. Fewer, sharper items beat many."
)

_POINTER: Final[dict[str, Any]] = {
    "type": "object",
    "properties": {"thought": {"type": "string"}, "text": {"type": "string"}},
    "required": ["thought", "text"],
}

_TOOL: Final[dict[str, Any]] = {
    "name": _TOOL_NAME,
    "description": "Record what the person's thoughts add up to.",
    "input_schema": {
        "type": "object",
        "properties": {
            "portrait": {
                "type": "object",
                "properties": {
                    "text": {"type": "string"},
                    "thoughts": {"type": "array", "items": {"type": "string"}},
                },
                "required": ["text", "thoughts"],
            },
            "themes": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "name": {"type": "string"},
                        "line": {"type": "string"},
                        "thoughts": {"type": "array", "items": {"type": "string"}},
                    },
                    "required": ["name", "line", "thoughts"],
                },
            },
            "links": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "first": {"type": "string"},
                        "second": {"type": "string"},
                        "why": {"type": "string"},
                    },
                    "required": ["first", "second", "why"],
                },
            },
            "shifts": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "before": {"type": "string"},
                        "after": {"type": "string"},
                        "line": {"type": "string"},
                    },
                    "required": ["before", "after", "line"],
                },
            },
            "quote": _POINTER,
            "next_step": _POINTER,
            "questions": {"type": "array", "items": _POINTER},
        },
        "required": ["themes"],
    },
}


class MindReader(Protocol):
    async def read(self, thoughts: Sequence[Thought], *, context: LlmCallContext) -> MindDraft:
        """A draft map of ``thoughts``; raises ``MindUnavailableError``."""
        ...


def thought_lines(thoughts: Sequence[Thought]) -> str:
    """The thoughts as the model reads them, oldest first, one per line."""
    lines = []
    for handle, thought in handles(thoughts).items():
        when = thought.created_at.strftime("%b %Y")
        state = ", done" if thought.done else ""
        text = " ".join(thought.text.split())[:THOUGHT_CHARS]
        lines.append(f"{handle} [{thought.kind}{state}, {when}] {text}")
    return "\n".join(lines)


def _text(value: object) -> str:
    return value if isinstance(value, str) else ""


def _strings(value: object) -> tuple[str, ...]:
    return tuple(item for item in value if isinstance(item, str)) if isinstance(value, list) else ()


def _objects(value: object) -> list[Mapping[str, object]]:
    return [item for item in value if isinstance(item, Mapping)] if isinstance(value, list) else []


def _pointer(value: object) -> DraftPointer | None:
    if not isinstance(value, Mapping):
        return None
    handle, text = _text(value.get("thought")), _text(value.get("text"))
    return DraftPointer(handle, text) if handle and text else None


def parse_draft(data: Mapping[str, object]) -> MindDraft:
    """The tool call's input as a draft; anything of the wrong shape is skipped."""
    portrait = data.get("portrait")
    portrait_text = _text(portrait.get("text")) if isinstance(portrait, Mapping) else ""
    portrait_handles = _strings(portrait.get("thoughts")) if isinstance(portrait, Mapping) else ()
    return MindDraft(
        portrait=portrait_text or None,
        portrait_handles=portrait_handles,
        themes=tuple(
            DraftTheme(
                _text(item.get("name")), _text(item.get("line")), _strings(item.get("thoughts"))
            )
            for item in _objects(data.get("themes"))
        ),
        links=tuple(
            DraftLink(_text(item.get("first")), _text(item.get("second")), _text(item.get("why")))
            for item in _objects(data.get("links"))
        ),
        shifts=tuple(
            DraftShift(_text(item.get("before")), _text(item.get("after")), _text(item.get("line")))
            for item in _objects(data.get("shifts"))
        ),
        quote=_pointer(data.get("quote")),
        next_step=_pointer(data.get("next_step")),
        questions=tuple(p for item in _objects(data.get("questions")) if (p := _pointer(item))),
    )


class AnthropicMindReader:
    def __init__(
        self,
        client: anthropic.AsyncAnthropic,
        *,
        model: str,
        observer: AnthropicCallObserver,
        max_tokens: int = DEFAULT_MAX_TOKENS,
    ) -> None:
        self._client = client
        self._model = model
        self._observer = observer
        self._max_tokens = max_tokens

    async def read(self, thoughts: Sequence[Thought], *, context: LlmCallContext) -> MindDraft:
        spec = LlmCallSpec(
            provider=PROVIDER_NAME,
            operation=LlmOperation.SYNTHESIS,
            requested_model=self._model,
            prompt_version=MIND_PROMPT_VERSION,
            max_tokens=self._max_tokens,
            context=context,
        )
        async with self._observer.observe(spec) as call:
            try:
                message = await self._client.messages.create(
                    model=self._model,
                    max_tokens=self._max_tokens,
                    system=_INSTRUCTIONS,
                    tools=[cast("ToolParam", _TOOL)],
                    tool_choice={"type": "tool", "name": _TOOL_NAME},
                    messages=[{"role": "user", "content": thought_lines(thoughts)}],
                )
            except (anthropic.APIConnectionError, anthropic.APIStatusError) as error:
                failure = describe_provider_failure(error, model=self._model)
                raise MindUnavailableError(failure.message) from error
            call.answered(message)
            for block in message.content:
                if block.type == "tool_use" and block.name == _TOOL_NAME:
                    data = block.input
                    if isinstance(data, Mapping):
                        return parse_draft(data)
            raise MindUnavailableError("Your thoughts could not be read together right now.")
