# ruff: noqa: RUF001
"""How a memory's text reads on screen."""

import pytest

from app.domain.memory_policy import display_text


@pytest.mark.parametrize(
    ("content", "expected"),
    [
        ("Joke: why did the chicken cross the road", "Why did the chicken cross the road"),
        ("Note to self - call Priya", "Call Priya"),
        ("Random thought: cities are loud", "Cities are loud"),
        ("Book: Sapiens by Harari", "Sapiens by Harari"),
        ("Quote – stay hungry", "Stay hungry"),
        ("Priya joked about the rent", "Priya joked about the rent"),
        ("Jokes are hard: timing matters", "Jokes are hard: timing matters"),
    ],
)
def test_display_text_has_no_label_in_front(content: str, expected: str) -> None:
    assert display_text(content) == expected
