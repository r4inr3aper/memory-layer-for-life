"""A thought reads like a thought, not like a row in a filing system."""

import uuid
from datetime import UTC, date, datetime, timedelta

import pytest

from app.domain.memory_policy import display_title
from app.domain.mind import Thought, revisit

TODAY = date(2026, 11, 10)


@pytest.mark.parametrize(
    ("title", "shown"),
    [
        ("Idea: dynamic shopping list", "Dynamic shopping list"),
        ("idea - a grocery app that sorts by aisle", "A grocery app that sorts by aisle"),
        ("Thought: cities feel smaller at night", "Cities feel smaller at night"),
        ("Note: gate 14", "Gate 14"),
        ("Ideas about life", "Ideas about life"),
        ("Plan B for the launch", "Plan B for the launch"),
    ],
)
def test_a_label_for_its_kind_is_not_part_of_the_title(title: str, shown: str) -> None:
    assert display_title("anything", {"title": title}) == shown


def thought(kind: str, days_ago: int, *, done: bool = False) -> Thought:
    return Thought(
        id=uuid.uuid4(),
        kind=kind,
        text="x",
        title="x",
        created_at=datetime.combine(TODAY, datetime.min.time(), tzinfo=UTC)
        - timedelta(days=days_ago),
        done=done,
    )


def test_coming_back_means_open_old_things() -> None:
    old_idea = thought("idea", 30)
    assert revisit([old_idea, thought("idea", 2), thought("idea", 40, done=True)], TODAY) == [
        old_idea
    ]
    assert revisit([thought("preference", 40)], TODAY) == []


def test_the_same_few_all_day_and_different_ones_tomorrow() -> None:
    many = [thought("idea", 30 + index) for index in range(30)]
    assert revisit(many, TODAY) == revisit(list(reversed(many)), TODAY)
    assert len(revisit(many, TODAY)) == 3
    assert revisit(many, TODAY) != revisit(many, TODAY + timedelta(days=1))
