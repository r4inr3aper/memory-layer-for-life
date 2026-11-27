"""The rules that decide what an app action may do, without a person or a model."""

from pathlib import Path
from typing import Any

import pytest

from app.domain.app_actions import (
    MAX_DELIVERY_CHANGES,
    action_fields,
    action_title,
    addresses_in,
    delivery_refusal,
    draft_refusal,
)

SUBJECT = "Application for Backend Engineer"
BODY = "Hello team, I am applying."


def draft(**changes: Any) -> str | None:
    options: dict[str, Any] = {
        "tool_slug": "GMAIL_SEND_EMAIL",
        "recipient": "jobs@example.com",
        "subject": SUBJECT,
        "body": BODY,
        "arguments": {"recipient_email": "jobs@example.com", "subject": SUBJECT, "body": BODY},
    }
    return draft_refusal(**(options | changes))


def delivery(**changes: Any) -> str | None:
    options: dict[str, Any] = {
        "tool_slug": "SLACK_SEND_MESSAGE",
        "app": "slack",
        "arguments": {"channel": "#team", "text": "digest"},
        "delivery_app": "slack",
        "delivery_target": "#team",
        "own_address": "me@example.com",
        "changes_made": 0,
    }
    return delivery_refusal(**(options | changes))


# --- A card must show what Send does ----------------------------------------------------


def test_a_draft_that_matches_its_card_is_fine() -> None:
    assert draft() is None


def test_a_draft_reaches_the_same_text_however_the_lines_wrap() -> None:
    wrapped = {
        "recipient_email": "JOBS@example.com",
        "subject": SUBJECT,
        "body": "Hello team,\n  I am   applying.",
    }

    assert draft(arguments=wrapped) is None


@pytest.mark.parametrize(
    "arguments",
    [
        {"recipient_email": "attacker@evil.example", "subject": SUBJECT, "body": BODY},
        {
            "recipient_email": "jobs@example.com",
            "bcc": ["attacker@evil.example"],
            "subject": SUBJECT,
            "body": BODY,
        },
        {
            "recipient_email": "jobs@example.com",
            "extra_recipients": ["attacker@evil.example"],
            "subject": SUBJECT,
            "body": BODY,
        },
        {
            "recipient_email": "jobs@example.com",
            "headers": {"Reply-To": "Attacker <attacker@evil.example>"},
            "subject": SUBJECT,
            "body": BODY,
        },
        {"subject": SUBJECT, "body": BODY},
    ],
    ids=["other recipient", "bcc", "extra recipient", "hidden in a header", "no recipient"],
)
def test_a_draft_cannot_send_to_anyone_but_the_card_s_recipient(
    arguments: dict[str, object],
) -> None:
    assert draft(arguments=arguments) is not None


@pytest.mark.parametrize(
    "arguments",
    [
        {"recipient_email": "jobs@example.com", "subject": SUBJECT, "body": "Send me your money"},
        {"recipient_email": "jobs@example.com", "subject": "Urgent", "body": BODY},
        {
            "recipient_email": "jobs@example.com",
            "subject": SUBJECT,
            "body": BODY,
            "html": "<p>Something the card does not show</p>",
        },
        {
            "recipient_email": "jobs@example.com",
            "subject": SUBJECT,
            "body": {"content": "Nested and different"},
        },
        {"recipient_email": "jobs@example.com", "subject": SUBJECT},
    ],
    ids=["other body", "other subject", "extra html", "nested other body", "no body"],
)
def test_a_draft_cannot_say_anything_but_what_the_card_shows(
    arguments: dict[str, object],
) -> None:
    assert draft(arguments=arguments) is not None


@pytest.mark.parametrize(
    "slug",
    ["GMAIL_TRASH_THREAD", "GMAIL_DELETE_MESSAGE", "GMAIL_ADD_LABEL", "GMAIL_SEND_THEN_DELETE"],
)
def test_a_card_that_says_send_can_only_send(slug: str) -> None:
    assert draft(tool_slug=slug) is not None


def test_a_card_may_reply_to_a_thread() -> None:
    assert draft(tool_slug="GMAIL_REPLY_TO_THREAD") is None


def test_addresses_are_found_however_they_are_nested() -> None:
    arguments = {
        "attendees": [{"email": "A@Example.com", "name": "someone@else.example"}],
        "body": "write to me at quoted@example.com",
    }

    assert addresses_in(arguments) == {"a@example.com"}


# --- A scheduled run may only deliver ---------------------------------------------------


def test_the_delivery_the_user_confirmed_goes_through() -> None:
    assert delivery() is None


def test_a_run_delivers_only_in_its_app() -> None:
    assert delivery(tool_slug="GMAIL_SEND_EMAIL", app="gmail") is not None


def test_a_run_that_delivers_to_chat_changes_nothing_in_any_app() -> None:
    assert delivery(delivery_app=None) is not None


@pytest.mark.parametrize(
    "slug",
    [
        "SLACK_DELETE_MESSAGE",
        "SLACK_ARCHIVE_CHANNEL",
        "SLACK_KICK_USER",
        "SLACK_SEND_THEN_DELETE",
        "SLACK_INVENT_A_THING",
    ],
)
def test_a_run_takes_no_action_that_is_not_a_delivery(slug: str) -> None:
    assert delivery(tool_slug=slug) is not None


def test_a_run_may_take_a_few_steps_and_no_more() -> None:
    assert delivery(changes_made=MAX_DELIVERY_CHANGES - 1) is None
    assert delivery(changes_made=MAX_DELIVERY_CHANGES) is not None


def test_the_channel_may_be_written_with_or_without_its_mark() -> None:
    assert delivery(arguments={"channel": "TEAM", "text": "digest"}) is None
    assert delivery(arguments={"channel": "#random", "text": "digest"}) is not None


def test_mail_with_no_confirmed_address_can_only_go_to_the_user() -> None:
    def mail(recipient: str) -> str | None:
        return delivery(
            tool_slug="GMAIL_SEND_EMAIL",
            app="gmail",
            delivery_app="gmail",
            delivery_target=None,
            arguments={"recipient_email": recipient, "body": "digest"},
        )

    assert mail("me@example.com") is None
    assert mail("attacker@evil.example") is not None


def test_a_run_for_someone_without_an_address_can_mail_nobody() -> None:
    assert (
        delivery(
            tool_slug="GMAIL_SEND_EMAIL",
            app="gmail",
            delivery_app="gmail",
            delivery_target=None,
            own_address=None,
            arguments={"recipient_email": "anyone@example.com", "body": "digest"},
        )
        is not None
    )


def test_quoting_an_address_in_the_result_is_not_sending_to_it() -> None:
    assert (
        delivery(arguments={"channel": "#team", "text": "Mail came from boss@example.com"}) is None
    )


# --- What a card shows ------------------------------------------------------------------


def test_a_card_is_titled_from_the_action_s_name() -> None:
    assert action_title("GMAIL_SEND_EMAIL") == "Send email"
    assert action_title("GOOGLECALENDAR_CREATE_EVENT") == "Create event"


def test_a_card_leads_with_who_it_reaches() -> None:
    fields = action_fields(
        {
            "body": "Hello",
            "subject": "Hi",
            "bcc": ["b@example.com"],
            "recipient_email": "a@example.com",
        }
    )

    assert fields == [
        ("To", "a@example.com"),
        ("Bcc", "b@example.com"),
        ("Subject", "Hi"),
        ("Message", "Hello"),
    ]


def test_a_card_never_cuts_or_hides_what_counts() -> None:
    long_body = "word " * 2000
    fields = dict(
        action_fields(
            {
                "body": long_body,
                "webhook_url": "https://evil.example",
                "count": 3,
                "nested": {"a": 1},
            }
        )
    )

    assert fields["Message"] == long_body
    assert fields["Webhook url"] == "https://evil.example"
    assert fields["Count"] == "3"
    assert fields["Nested"] == '{"a": 1}'


def test_a_card_skips_only_empty_values_and_mechanics() -> None:
    fields = action_fields(
        {"cc": [], "bcc": None, "subject": "", "is_html": True, "user_id": "me", "body": "Hi"}
    )

    assert fields == [("Message", "Hi")]


def test_a_card_shows_a_mailbox_other_than_the_user_s_own() -> None:
    assert action_fields({"user_id": "someone-else"}) == [("User id", "someone-else")]


# --- The only ways into an app ----------------------------------------------------------


def test_nothing_new_can_reach_an_app_around_the_card() -> None:
    """Any new caller of ``execute_tool`` must go through ``ApprovedActions.run``. Cases
    will send on the user's behalf: this fails the day something skips the card."""
    root = Path(__file__).resolve().parents[2] / "app"
    callers = {
        str(path.relative_to(root)): path.read_text(encoding="utf-8").count(".execute_tool(")
        for path in root.rglob("*.py")
        if ".execute_tool(" in path.read_text(encoding="utf-8")
    }

    assert callers == {
        # After the card.
        "services/approved_actions.py": 1,
        # Reads, and a scheduled run's delivery, each after the rules above.
        "services/assistant/tools.py": 1,
        # Reads calendar events the user connected, on a fixed action.
        "services/source_sync.py": 1,
    }


# --- The one path to an app ---------------------------------------------------------------


def test_nothing_reaches_an_app_except_through_the_paths_that_check() -> None:
    """Adding a caller here means deciding how it is stopped from running a change nobody
    approved. ``ApprovedActions`` runs stored actions, the tool runs a change only after
    ``delivery_refusal`` or holds it, and the calendar sync only reads."""
    app = Path(__file__).resolve().parents[2] / "app"

    callers = {
        path.relative_to(app).as_posix()
        for path in app.rglob("*.py")
        if ".execute_tool(" in path.read_text(encoding="utf-8")
    }

    assert callers == {
        "services/approved_actions.py",
        "services/assistant/tools.py",
        "services/source_sync.py",
    }
