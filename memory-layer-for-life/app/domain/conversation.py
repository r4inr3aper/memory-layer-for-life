"""Rules for chats with the assistant that need no database and no model (ADR-048).

* Admission: whether a line the user wrote can carry something to remember. Greetings,
  thanks, and approvals ("yes, send it") cannot on their own, but they still give the
  lines around them their meaning, so they travel with a captured segment as context.
  A line said again within a day (a resend) is dropped. Whether a request to the
  assistant ("can you find flights") holds a memory is the extractor's call, made with
  the assistant's reply in view: a word list cannot tell "find flights" from "find
  flights for my sister's wedding on the 12th".
* Segments: what the user said since the last capture, read once the chat goes quiet,
  in order, each line with the assistant message that came before it.
* Titles: a side chat is named from its first message at once, and later by the
  extractor from the conversation.
"""

import re
import uuid
from collections.abc import Collection, Sequence
from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum
from typing import Final
from urllib.parse import urlparse

from app.domain.enums import ChatRole
from app.domain.memory_policy import clean_title

MIN_WORDS: Final = 3
# How much of the assistant message before a line travels with it as context.
ASSISTANT_CONTEXT_CHARS: Final = 600
CHAT_TITLE_MAX_CHARS: Final = 48

_ACK_TERMS: Final[frozenset[str]] = frozenset(
    {
        "ok",
        "okay",
        "thanks",
        "thank",
        "you",
        "thx",
        "ty",
        "cool",
        "great",
        "nice",
        "good",
        "got",
        "it",
        "done",
        "sure",
        "yep",
        "yup",
        "yes",
        "no",
        "alright",
        "perfect",
        "awesome",
        "a",
        "lot",
        "so",
        "much",
        "this",
        "is",
    }
)
_APPROVAL_PREFIXES: Final = (
    "yes",
    "yep",
    "yeah",
    "ok",
    "okay",
    "confirm",
    "approved",
    "proceed",
    "go ahead",
    "do it",
    "send it",
    "create it",
)
# A whole word: "yesterday" is not "yes", and "okra" is not "ok".
_APPROVAL: Final = re.compile(rf"(?:{'|'.join(_APPROVAL_PREFIXES)})\b")
_APPROVAL_BLOCKERS: Final = ("?", " not ", " don't", " dont", " stop", " cancel")
_EDGE_PUNCTUATION: Final = ".,;:!?\"'()[]{}"

_URL: Final = re.compile(r"https?://[^\s<>\"')\]]+", re.IGNORECASE)
_FILLER: Final = re.compile(
    r"^(?:"
    r"(?:hey|hi|hello|yo|so|um|uh|ok|okay)\b[\s,!.]*"
    r"|(?:please|pls|plz|kindly)\b[\s,]*"
    r"|(?:can|could|would|will) you\b\s*(?:please\b\s*)?"
    r"|i (?:want|need) you to\b\s*"
    r")",
    re.IGNORECASE,
)


# Provider key shapes, and a word that says what follows is a credential. A wifi password
# is left alone: it is low stakes, and being asked for it later is the point of a memory.
_WIFI: Final = re.compile(r"\bwi-?fi\b", re.IGNORECASE)
_SECRETS: Final = (
    re.compile(r"\bsk-[A-Za-z0-9_-]{16,}"),
    re.compile(r"\b(?:ghp|gho|ghs|github_pat)_[A-Za-z0-9_]{16,}"),
    re.compile(r"\b(?:AKIA|ASIA)[A-Z0-9]{16}\b"),
    re.compile(r"\bAIza[A-Za-z0-9_-]{30,}"),
    re.compile(r"\bxox[abprs]-[A-Za-z0-9-]{10,}"),
    re.compile(r"\beyJ[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\."),
    re.compile(
        r"\b(?:pass\s?word|passcode|pwd|otp|api[\s_-]?key|secret[\s_-]?key)\b\s*(?:is|:|=|-)\s*\S+",
        re.IGNORECASE,
    ),
    re.compile(r"\bpin\b\s*(?:is|:|=)\s*\d{4}\b", re.IGNORECASE),
)


class Admission(StrEnum):
    # Says something that may be worth remembering; the extractor decides.
    CAPTURE = "capture"
    # Context only.
    TOO_SHORT = "too_short"
    ACKNOWLEDGEMENT = "acknowledgement"
    APPROVAL = "approval"
    # Said already within the window: dropped.
    REPEAT = "repeat"
    # A key, a password, or a one-time code: never read, never kept as a memory.
    SECRET = "secret"


def is_explicit_approval(text: str) -> bool:
    """True when a short line reads as a go-ahead, which gives memory nothing to keep.

    This only sorts chat lines for memory. It approves nothing: an action runs when the
    user taps Approve on its card (ADR-058).
    """
    cleaned = re.sub(r"\s+", " ", text.strip().lower())
    if not cleaned or len(cleaned) > 80:
        return False
    framed = f" {cleaned} "
    if any(blocker in framed for blocker in _APPROVAL_BLOCKERS):
        return False
    return _APPROVAL.match(cleaned) is not None


def repeat_key(text: str) -> str:
    """The form two lines must share to count as the same line said again."""
    return " ".join(text.lower().split()).strip(_EDGE_PUNCTUATION + " ")


def looks_like_secret(text: str) -> bool:
    """A credential dropped into the chat. People paste these to themselves, and a memory
    would hand it to the model on every later search."""
    if not _WIFI.search(text) and any(pattern.search(text) for pattern in _SECRETS):
        return True
    return _is_random_token(text.strip())


def _is_random_token(text: str) -> bool:
    """One unbroken string mixing every kind of character, the way passwords do."""
    if len(text) < 10 or len(text) > 128 or any(char.isspace() for char in text) or "://" in text:
        return False
    return (
        any(char.islower() for char in text)
        and any(char.isupper() for char in text)
        and any(char.isdigit() for char in text)
        and any(not char.isalnum() for char in text)
    )


def admission(text: str, *, said_recently: Collection[str] = ()) -> Admission:
    """Whether a line the user wrote can carry a memory. ``said_recently`` holds the
    ``repeat_key`` of lines already captured within the window."""
    if looks_like_secret(text):
        return Admission.SECRET
    words = text.split()
    if len(words) < MIN_WORDS:
        return Admission.TOO_SHORT
    tokens = [word.lower().strip(_EDGE_PUNCTUATION) for word in words]
    if all(token in _ACK_TERMS for token in tokens if token):
        return Admission.ACKNOWLEDGEMENT
    if is_explicit_approval(text) and len(words) <= 6:
        return Admission.APPROVAL
    if repeat_key(text) in said_recently:
        return Admission.REPEAT
    return Admission.CAPTURE


# --- Segments ----------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class ChatLine:
    """A stored chat message as the capture reads it. ``text`` is what the user typed;
    empty for a message that only carried files."""

    id: uuid.UUID
    role: ChatRole
    text: str
    created_at: datetime


@dataclass(frozen=True, slots=True)
class CapturedLine:
    line: ChatLine
    # The assistant message just before it, shortened; context, never evidence.
    assistant_before: str | None
    admission: Admission


@dataclass(frozen=True, slots=True)
class SegmentPlan:
    # The user's lines to capture, in order. Repeats and file-only messages are left out.
    lines: tuple[CapturedLine, ...]
    # The new capture watermark: the time of the last message read. None: nothing read.
    through: datetime | None

    @property
    def worth_extracting(self) -> bool:
        """At least one line can carry a memory; otherwise no model call is spent."""
        return any(captured.admission is Admission.CAPTURE for captured in self.lines)


def plan_segment(
    lines: Sequence[ChatLine],
    *,
    previous_assistant: str | None,
    said_recently: Collection[str],
    max_user_lines: int,
) -> SegmentPlan:
    """Read a chat's messages since the last capture, oldest first, into one segment of at
    most ``max_user_lines`` user lines. Lines past that are left for the next segment."""
    assistant_before = _shorten(previous_assistant)
    seen = set(said_recently)
    captured: list[CapturedLine] = []
    through: datetime | None = None
    for line in lines:
        if line.role is ChatRole.ASSISTANT:
            assistant_before = _shorten(line.text)
            through = line.created_at
            continue
        if len(captured) >= max_user_lines:
            break
        through = line.created_at
        text = line.text.strip()
        if not text:
            continue
        decision = admission(text, said_recently=seen)
        seen.add(repeat_key(text))
        if decision in (Admission.REPEAT, Admission.SECRET):
            continue
        captured.append(CapturedLine(line, assistant_before, decision))
    return SegmentPlan(tuple(captured), through)


def _shorten(text: str | None) -> str | None:
    if text is None or not text.strip():
        return None
    line = " ".join(text.split())
    if len(line) <= ASSISTANT_CONTEXT_CHARS:
        return line
    return line[: ASSISTANT_CONTEXT_CHARS - 1] + "…"


# --- Titles ------------------------------------------------------------------------


def heuristic_title(text: str) -> str:
    """A side chat's name from its first message, until the extractor names it: links
    become what they are ("LinkedIn post"), polite openings go. Empty when nothing is
    left."""
    labels: list[str] = []

    def label_link(match: re.Match[str]) -> str:
        labels.append(_link_label(match.group(0)))
        return " "

    body = " ".join(_URL.sub(label_link, text).split())
    while (stripped := _FILLER.sub("", body, count=1)) != body:
        body = stripped
    body = body.strip(_EDGE_PUNCTUATION + " -")
    if not body:
        body = labels[0] if labels else ""
    elif labels and len(body.split()) <= 3:
        body = f"{body} ({labels[0]})"
    return clean_title(body, max_chars=CHAT_TITLE_MAX_CHARS) if body else ""


def conversation_title(text: str | None) -> str | None:
    """The extractor's name for a conversation, cleaned; None when it gave none."""
    if text is None:
        return None
    title = clean_title(text, max_chars=CHAT_TITLE_MAX_CHARS)
    return title or None


def _link_label(url: str) -> str:
    host = (urlparse(url).hostname or "").lower().removeprefix("www.")
    if "linkedin" in host or host == "lnkd.in":
        return "LinkedIn post"
    if "youtube" in host or host == "youtu.be":
        return "YouTube video"
    if "github" in host:
        return "GitHub link"
    return f"{host} link" if host else "Link"
