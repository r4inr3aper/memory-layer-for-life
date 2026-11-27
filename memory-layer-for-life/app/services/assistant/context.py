"""State shared by the tools of one assistant turn or scheduled run, and the events a
turn streams to the app."""

import enum
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field

from app.domain.grounding import Evidence
from app.domain.principal import Principal
from app.domain.skills import Skill
from app.models.chat_message import ChatMessage
from app.schemas.message_metadata import (
    AppAction,
    BrowserPreview,
    ConnectLink,
    FollowUpNote,
    JobApplicationDraft,
    OfferNote,
    ScheduleProposal,
    WorkoutNote,
)


@dataclass(frozen=True, slots=True)
class TextDelta:
    text: str


@dataclass(frozen=True, slots=True)
class ToolStarted:
    tool: str
    label: str


@dataclass(frozen=True, slots=True)
class BrowserUpdate:
    preview: BrowserPreview


@dataclass(frozen=True, slots=True)
class ConnectLinkShown:
    link: ConnectLink


@dataclass(frozen=True, slots=True)
class TurnStarted:
    user_message: ChatMessage


@dataclass(frozen=True, slots=True)
class TurnFinished:
    message: ChatMessage


@dataclass(frozen=True, slots=True)
class TurnFailed:
    error_code: str
    message: str


ProgressEvent = TextDelta | ToolStarted | BrowserUpdate | ConnectLinkShown
TurnEvent = TurnStarted | ProgressEvent | TurnFinished | TurnFailed
EventSink = Callable[[ProgressEvent], Awaitable[None]]


async def discard_event(event: ProgressEvent) -> None:
    """Sink for runs nobody watches, such as scheduled runs."""
    return None


class WritePolicy(enum.Enum):
    """What happens when the assistant calls an app action that changes data (ADR-058).

    In chat it is held on a card, and only the user's tap runs it. Nothing the model does
    or says can run it, and neither can a typed "yes": the model writes the question, so
    the words of a reply cannot stand for agreeing to the card. A scheduled run has nobody
    to ask, so it may only deliver its result (``app.domain.app_actions``).
    """

    HOLD_FOR_APPROVAL = "hold_for_approval"
    DELIVERY_ONLY = "delivery_only"


@dataclass
class TurnContext:
    principal: Principal
    timezone_name: str
    # The user's message that started the turn, kept on a schedule proposal.
    original_prompt: str
    emit: EventSink = discard_event
    allow_proposals: bool = True
    write_policy: WritePolicy = WritePolicy.HOLD_FOR_APPROVAL
    # The app a scheduled run may change data in, and where it confirmed the result goes.
    # No app means none may change.
    delivery_app: str | None = None
    delivery_target: str | None = None
    # The skill in force: the one the turn started in, or one the assistant opened.
    skill: Skill | None = None
    # Whether the message that started the turn carried files only the model can read.
    has_attachments: bool = False
    # What the turn really read, and the products checked against it.
    evidence: Evidence = field(default_factory=Evidence)
    offers: list[OfferNote] = field(default_factory=list)
    # Outcomes the tools leave for the caller.
    browser_preview: BrowserPreview | None = None
    connect_link: ConnectLink | None = None
    job_application_draft: JobApplicationDraft | None = None
    held_actions: list[AppAction] = field(default_factory=list)
    follow_up_note: FollowUpNote | None = None
    workout_note: WorkoutNote | None = None
    # A reply's thread, so a follow-up knows where it started.
    thread_id: uuid.UUID | None = None
    # During a check: the follow-up it is about, and whether it found anything to tell.
    follow_up_id: uuid.UUID | None = None
    follow_up_news: bool = False
    proposal: ScheduleProposal | None = None
    # Successful app tool calls, as (app, tool slug).
    executed: list[tuple[str, str]] = field(default_factory=list)
    # Whether this turn read the user's apps. From then on an address the model composed
    # could carry their data out, so only links with a known origin may be opened.
    read_app_data: bool = False
    # Links web_search returned in this turn: opening one sends nothing of the user's.
    search_urls: set[str] = field(default_factory=set)
    # Per-turn caches of Composio lookups.
    app_sessions: dict[str, str] = field(default_factory=dict)
    active_accounts: dict[str, list[str]] | None = None
