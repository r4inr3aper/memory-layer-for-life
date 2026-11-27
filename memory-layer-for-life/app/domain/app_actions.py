"""What an action in one of the user's apps does, and who may run it (ADR-058).

The assistant's instructions cannot be the safeguard: a model that reads an email can be
talked into anything by that email. So these rules sit outside the model and look only at
an action's name and arguments:

* Reading runs freely. An action counts as reading only when its name proves it. Anything
  else, a new or unusual verb included, counts as changing data, so a mistake here costs a
  tap on a card and never an email nobody approved.
* In chat, the assistant can only propose a change. The action is held on a card built from
  its real arguments, and it runs when the user taps Approve (``app.services.app_actions``).
* A scheduled run has nobody to ask, so it may only deliver its result: a few additions in
  the delivery app, to the destination the user confirmed, and nothing that removes data.

An email address outside the text of a message is treated as someone receiving it. That
covers more than the To line: a calendar event's attendees get the event, description
included.
"""

import json
import re
from collections.abc import Iterator, Mapping
from datetime import timedelta
from typing import Final

# How long a held action can be approved. After that the moment has passed: ask again.
APPROVAL_WINDOW: Final = timedelta(hours=24)
# Held on one reply. More than this is the assistant working through a list without the
# user, which is what approvals exist to stop.
MAX_HELD_ACTIONS: Final = 3
# Changes a scheduled run may make. A delivery can take a step or two: a Notion page, then
# its content.
MAX_DELIVERY_CHANGES: Final = 3

_READ_VERBS: Final = frozenset(
    {
        "COUNT", "DESCRIBE", "DOWNLOAD", "EXPORT", "FETCH", "FIND", "GET", "HISTORY", "INFO",
        "LIST", "LOOKUP", "QUERY", "READ", "RETRIEVE", "SEARCH", "VIEW",
    }
)  # fmt: skip
_WRITE_VERBS: Final = frozenset(
    {
        "ACCEPT", "ADD", "ANSWER", "APPEND", "APPROVE", "ARCHIVE", "ASSIGN", "BAN", "BLOCK",
        "BOOK", "CANCEL", "CHANGE", "CLEAR", "CLOSE", "COMMENT", "COMPLETE", "CONFIRM", "COPY",
        "CREATE", "CREATES", "DECLINE", "DELETE", "DELETES", "DISABLE", "DISMISS", "DUPLICATE",
        "EDIT", "EMPTY", "ENABLE", "EXECUTE", "FOLLOW", "FORWARD", "HIDE", "IMPORT", "INSERT",
        "INVITE", "JOIN", "KICK", "LEAVE", "LIKE", "LOCK", "MARK", "MERGE", "MODIFY", "MOVE",
        "MUTE", "PATCH", "PAY", "PIN", "POST", "POSTS", "PUBLISH", "PUT", "REACT", "REJECT",
        "RELEASE", "REMOVE", "RENAME", "REOPEN", "REPLACE", "REPLY", "REQUEST", "RESCHEDULE",
        "RESET", "RESPOND", "RESTORE", "REVOKE", "RSVP", "RUN", "SAVE", "SCHEDULE", "SEND",
        "SENDS", "SET", "SHARE", "STAR", "START", "STOP", "SUBMIT", "SUBSCRIBE", "TRANSFER",
        "TRASH", "TRIGGER", "UNARCHIVE", "UNBLOCK", "UNFOLLOW", "UNPIN", "UNSTAR",
        "UNSUBSCRIBE", "UPDATE", "UPDATES", "UPLOAD", "UPSERT", "VOTE", "WATCH", "WRITE",
    }
)  # fmt: skip
# Words that are nouns once a reading verb came first: GET_POST, LIST_PULL_REQUESTS.
_ALSO_NOUNS: Final = frozenset(
    {
        "BLOCK", "COMMENT", "FOLLOW", "INVITE", "LIKE", "LOCK", "PIN", "POST", "POSTS", "REACT",
        "REPLY", "REQUEST", "SCHEDULE", "SHARE", "STAR", "WATCH",
    }
)  # fmt: skip
_DELIVERY_VERBS: Final = frozenset(
    {"ADD", "APPEND", "CREATE", "CREATES", "INSERT", "POST", "POSTS", "PUBLISH", "SEND", "SENDS"}
)
_EMAIL_VERBS: Final = frozenset({"REPLY", "SEND", "SENDS"})

# Arguments that hold what a message says, rather than where it goes.
_CONTENT_KEYS: Final = frozenset(
    {
        "blocks", "body", "children", "content", "content_blocks", "description", "html",
        "html_body", "markdown", "markdown_text", "message", "name", "notes", "properties",
        "subject", "summary", "text", "title",
    }
)  # fmt: skip
# Where Slack is told the channel. Other apps name a destination by an internal id that a
# schedule does not store, so only Slack's can be compared with what the user confirmed.
_NAMED_DESTINATION_APPS: Final = frozenset({"slack"})

_ADDRESS: Final = re.compile(r"[^\s<>\"',;:()\[\]]+@[^\s<>\"',;:()\[\]]+\.[A-Za-z]{2,}")

# Shown first on a card, in this order: who it reaches, then what it says.
_FIELD_LABELS: Final[dict[str, str]] = {
    "to": "To",
    "to_email": "To",
    "recipient": "To",
    "recipient_email": "To",
    "recipients": "To",
    "extra_recipients": "Also to",
    "attendees": "Guests",
    "cc": "Cc",
    "cc_emails": "Cc",
    "bcc": "Bcc",
    "bcc_emails": "Bcc",
    "channel": "Channel",
    "subject": "Subject",
    "title": "Title",
    "summary": "Title",
    "start_datetime": "Starts",
    "end_datetime": "Ends",
    "body": "Message",
    "text": "Message",
    "message": "Message",
    "content": "Message",
}
_FIELD_ORDER: Final[dict[str, int]] = {key: rank for rank, key in enumerate(_FIELD_LABELS)}
# How a tool call is made rather than what it does. Everything else is shown.
_MECHANICS: Final = frozenset({"is_html"})


def _words(tool_slug: str) -> list[str]:
    """The slug's words after the app's name: every app in the catalog is one word."""
    return tool_slug.upper().split("_")[1:]


def _first_verb(words: list[str]) -> str | None:
    return next((word for word in words if word in _READ_VERBS or word in _WRITE_VERBS), None)


def changes_data(tool_slug: str) -> bool:
    """False only for an action whose name proves that it just reads."""
    words = _words(tool_slug)
    if _first_verb(words) not in _READ_VERBS:
        return True
    return any(word in _WRITE_VERBS - _ALSO_NOUNS for word in words)


def _only_uses(tool_slug: str, verbs: frozenset[str]) -> bool:
    """Whether the action starts with one of ``verbs`` and does nothing else on the way."""
    words = _words(tool_slug)
    if _first_verb(words) not in verbs:
        return False
    return not any(word in _WRITE_VERBS - verbs - _ALSO_NOUNS for word in words)


def _texts(value: object, *, content: bool = False) -> Iterator[tuple[str, bool]]:
    """Every text in ``value``, and whether it is part of what a message says. Whatever
    sits under a content argument is content, however deep."""
    if isinstance(value, str):
        yield value, content
    elif isinstance(value, Mapping):
        for key, item in value.items():
            yield from _texts(item, content=content or str(key).lower() in _CONTENT_KEYS)
    elif isinstance(value, list):
        for item in value:
            yield from _texts(item, content=content)


def _addresses(text: str) -> set[str]:
    return {address.lower() for address in _ADDRESS.findall(text)}


def addresses_in(arguments: Mapping[str, object]) -> set[str]:
    """Every email address an action sends to or involves, in lowercase."""
    found: set[str] = set()
    for text, is_content in _texts(arguments):
        if not is_content:
            found |= _addresses(text)
    return found


def _plain(text: str) -> str:
    return " ".join(text.split())


def draft_refusal(
    *,
    tool_slug: str,
    recipient: str,
    subject: str,
    body: str,
    arguments: Mapping[str, object],
) -> str | None:
    """Why an email card cannot be trusted to show what Send does, or None.

    The card shows ``recipient``, ``subject``, and ``body``, while Send runs ``tool_slug``
    with ``arguments``. The model writes both, so they have to be held to each other: a
    card reading "To: hr@company.com" must not be able to send anywhere else, or do
    anything but send.
    """
    if not _only_uses(tool_slug, _EMAIL_VERBS):
        return f"{tool_slug} does not send an email, so it cannot be used for this card."
    if addresses_in(arguments) != {recipient.strip().lower()}:
        return (
            "send_arguments must send to recipient_email and to nobody else, with no other "
            "address in cc, bcc, or any other field."
        )
    sent = {_plain(text) for text, is_content in _texts(arguments) if is_content and text.strip()}
    if sent != {_plain(subject), _plain(body)}:
        return "send_arguments must carry the same subject and body as the card, and no other text."
    return None


def delivery_refusal(
    *,
    tool_slug: str,
    app: str,
    arguments: Mapping[str, object],
    delivery_app: str | None,
    delivery_target: str | None,
    own_address: str | None,
    changes_made: int,
) -> str | None:
    """Why a scheduled run may not take this action, or None when it is its delivery."""
    if app != delivery_app:
        return "A scheduled run may only change data in the app it delivers to."
    if not _only_uses(tool_slug, _DELIVERY_VERBS):
        return f"A scheduled run may only deliver its result, and {tool_slug} does more than that."
    if changes_made >= MAX_DELIVERY_CHANGES:
        return "This run already delivered its result."

    # With no address confirmed, the only person a result can go to is the user.
    allowed = _addresses(delivery_target or "") or _addresses(own_address or "")
    strangers = addresses_in(arguments) - allowed
    if strangers:
        return (
            f"A scheduled run may only reach the destination the user confirmed, not "
            f"{', '.join(sorted(strangers))}."
        )
    if (
        app in _NAMED_DESTINATION_APPS
        and delivery_target
        and not _names(arguments, delivery_target)
    ):
        return f"Use the destination exactly as the user confirmed it: {delivery_target}."
    return None


def _names(arguments: Mapping[str, object], target: str) -> bool:
    def bare(text: str) -> str:
        return text.strip().lstrip("#@").lower()

    wanted = bare(target)
    return any(not is_content and bare(text) == wanted for text, is_content in _texts(arguments))


def action_title(tool_slug: str) -> str:
    """What the action does, from its name: ``GMAIL_SEND_EMAIL`` is "Send email"."""
    return " ".join(_words(tool_slug)).capitalize()


def _shown(value: object) -> str:
    if isinstance(value, str):
        return value
    if isinstance(value, list) and all(isinstance(item, str) for item in value):
        return ", ".join(str(item) for item in value)
    return json.dumps(value, ensure_ascii=False, default=str)


def _is_empty(value: object) -> bool:
    return value is None or value == "" or value == [] or value == {}


def action_fields(arguments: Mapping[str, object]) -> list[tuple[str, str]]:
    """The arguments as a card shows them: (label, value), most telling first.

    Every argument that affects the result appears, in full. A card that hides or cuts
    part of an action cannot be approved honestly (ADR-054).
    """
    shown = [
        (key, value)
        for key, value in arguments.items()
        if key not in _MECHANICS
        and not _is_empty(value)
        and not (key == "user_id" and value == "me")
    ]
    shown.sort(key=lambda item: _FIELD_ORDER.get(item[0].lower(), len(_FIELD_ORDER)))
    return [
        (
            _FIELD_LABELS.get(key.lower(), key.replace("_", " ").capitalize()),
            _shown(value),
        )
        for key, value in shown
    ]
