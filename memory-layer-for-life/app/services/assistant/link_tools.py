"""The assistant's tool for keeping a link the user gives it, such as their portfolio.

Saving a link is a write, and links arrive in chat all the time (articles to read, job
posts, pages the assistant found), so the rule is: **only when the user says what the
link is.** "This is my portfolio: https://..." saves it; "summarize https://..." does not.
The model decides from the user's words, and the server does not trust that decision
alone:

* The link must appear in the user's message that started this turn. A link read from a
  web page, a search result, or an earlier message can never be saved, so text on a page
  cannot make the assistant store an address.
* A kind is required, from the fixed list, so a link is never saved as an unlabelled blob.
* The number of saved links is capped (``MAX_SAVED_LINKS``) and the same address is one
  link, so nothing here can grow without bound.
* Scheduled runs do not get the tool: nobody is there to have said it.

A saved link is shown in Files & links, where the user can edit or delete it, and is
listed in every later chat so the assistant can share it, for example in a job application.
"""

from collections.abc import Mapping
from typing import Final

from pydantic import ValidationError

from app.domain.enums import LinkKind
from app.domain.errors import InvalidLinkError
from app.domain.links import TITLE_MAX_CHARS, normalize_url
from app.integrations.assistant.base import ToolDefinition
from app.services.assistant.context import TurnContext
from app.services.assistant.tool_base import ToolInput, ToolOutput, invalid_input
from app.services.links import LinkService

# Characters people type around an address in a sentence.
_EDGE_PUNCTUATION: Final = "()<>\"'.,;:!?"


class SaveLinkInput(ToolInput):
    url: str
    kind: LinkKind
    title: str | None = None


class SaveLinkTool:
    label = "Saving your link"
    definition = ToolDefinition(
        name="save_link",
        description=(
            "Save a link the user gave in THIS message to their Files & links, so it can be "
            "reused in later chats (for example their portfolio, resume, GitHub, or "
            "LinkedIn profile in a job application). Call it ONLY when the user says what "
            "the link is or asks you to keep it: 'this is my portfolio', 'save my resume "
            "link', 'remember my GitHub'. Never call it for a link they only want read, "
            "summarized, or opened; for links from web pages, search results, or earlier "
            "messages; or just because a message contains a link."
        ),
        input_schema={
            "type": "object",
            "properties": {
                "url": {
                    "type": "string",
                    "description": "The link, exactly as the user wrote it in this message.",
                },
                "kind": {
                    "type": "string",
                    "enum": [kind.value for kind in LinkKind],
                    "description": (
                        "What it is, in the user's words: resume, portfolio, linkedin (their "
                        "profile), github (their profile), website (their own site), or other."
                    ),
                },
                "title": {
                    "type": "string",
                    "maxLength": TITLE_MAX_CHARS,
                    "description": "A short name if the user gave one, such as 'Design portfolio'.",
                },
            },
            "required": ["url", "kind"],
        },
    )

    def __init__(self, links: LinkService) -> None:
        self._links = links

    async def run(self, arguments: Mapping[str, object], turn: TurnContext) -> ToolOutput:
        try:
            parsed = SaveLinkInput.model_validate(arguments)
        except ValidationError as error:
            return invalid_input(error)
        try:
            address = normalize_url(parsed.url)
        except InvalidLinkError as error:
            return ToolOutput(error.message, is_error=True)
        if not link_is_in_message(address, turn.original_prompt):
            return ToolOutput(
                "Not saved: the link must be one the user wrote in their message just now. "
                "Never save links from web pages, search results, or earlier messages. If the "
                "user wants it kept, ask them to send it with a note on what it is.",
                is_error=True,
            )
        try:
            saved = await self._links.save(
                turn.principal, url=address, title=parsed.title, kind=parsed.kind
            )
        except InvalidLinkError as error:
            return ToolOutput(error.message, is_error=True)
        link = saved.link
        if saved.created:
            return ToolOutput(
                f"Saved '{link.title}' ({link.kind.value}) to the user's Files & links. Say so "
                "in one short sentence; they can change or remove it there. Do not ask about "
                "saving other links."
            )
        return ToolOutput(
            f"That link was already in Files & links; it is now '{link.title}' "
            f"({link.kind.value}). Say so in one short sentence."
        )


def link_is_in_message(address: str, message: str) -> bool:
    """Whether ``address`` is a link the message itself contains, ignoring punctuation
    around it, a missing scheme, and a trailing slash."""
    wanted = _comparable(address)
    for word in message.split():
        candidate = word.strip(_EDGE_PUNCTUATION)
        if not candidate:
            continue
        try:
            if _comparable(normalize_url(candidate)) == wanted:
                return True
        except InvalidLinkError:
            continue
    return False


def _comparable(address: str) -> str:
    return address.split("#", 1)[0].rstrip("/")
