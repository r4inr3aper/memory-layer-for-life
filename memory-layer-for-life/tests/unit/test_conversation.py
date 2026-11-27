"""What in a chat can become a memory."""

import uuid
from datetime import UTC, datetime

import pytest

from app.domain.conversation import Admission, ChatLine, admission, plan_segment
from app.domain.enums import ChatRole


@pytest.mark.parametrize(
    "line",
    [
        "sk-or-v1-0000000000000000000000000000000000000000",
        "here is my key sk-ant-api03-abcdefghijklmnopqrstuvwx",
        "ghp_abcdefghijklmnopqrstuvwxyz012345",
        "password: hunter2",
        "api key = abc123",
        "Otp is 493021",
        "pin: 4821",
        "0%p32N!x89pY5",
    ],
)
def test_a_credential_is_never_read(line: str) -> None:
    assert admission(line) is Admission.SECRET


@pytest.mark.parametrize(
    "line",
    [
        "Wifi Password: airfryer lover",
        "https://github.com/Foo-Bar/repo_name?x=1",
        "idea: a password manager for families",
        "Tricep cable row",
        "pin: 560001",
    ],
)
def test_ordinary_lines_are_not_mistaken_for_one(line: str) -> None:
    assert admission(line) is not Admission.SECRET


def test_a_secret_is_left_out_of_what_the_extractor_reads() -> None:
    at = datetime(2026, 11, 9, 12, tzinfo=UTC)
    lines = [
        ChatLine(uuid.uuid4(), ChatRole.USER, "password: hunter2", at),
        ChatLine(uuid.uuid4(), ChatRole.USER, "Call the dentist tomorrow morning", at),
    ]
    plan = plan_segment(lines, previous_assistant=None, said_recently=(), max_user_lines=10)
    assert [item.line.text for item in plan.lines] == ["Call the dentist tomorrow morning"]
