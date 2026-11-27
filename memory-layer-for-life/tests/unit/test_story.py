"""Your story: what the user did, read back from their own words, with nothing made up."""

from datetime import date, timedelta

import pytest

from app.domain.story import Moment, build_story, category_of

TODAY = date(2026, 11, 9)


def moment(title: str, days_ago: int = 0, *, kind: str = "episodic_event", people=()) -> Moment:
    return Moment(
        id=title,
        title=title,
        content=title,
        day=TODAY - timedelta(days=days_ago),
        kind=kind,
        people=tuple(people),
    )


@pytest.mark.parametrize(
    ("text", "category"),
    [
        ("Watched Dil Chahta Hai", "film"),
        ("Biryani dinner at Paradise", "food"),
        ("Went for a morning run", "move"),
        ("Finished the pitch deck", "made"),
        ("Visited Goa with friends", "place"),
        ("Met Priya", "moment"),
    ],
)
def test_a_moment_finds_its_kind(text: str, category: str) -> None:
    assert category_of(text) == category


def test_the_days_run_newest_first_and_a_month_is_summed_up() -> None:
    story = build_story(
        [
            moment("Watched Dil Chahta Hai", people=["Priya"]),
            moment("Biryani dinner at Paradise", 1, people=["Priya", "Rohan"]),
            moment("Watched Inception", 2),
            moment("Finished the pitch deck", 45),
        ],
        TODAY,
    )
    assert story.days[0].day == TODAY
    assert story.count == 3
    assert story.days_with_moments == 3
    assert story.people[0] == "Priya"
    assert story.summary == "2 films, 1 good meal."
    assert story.headline == "A good stretch."


def test_a_feeling_is_a_feeling_whatever_it_mentions() -> None:
    assert moment("Loved Dil Chahta Hai", kind="reflection").category == "feeling"


def test_a_week_ago_comes_back() -> None:
    old = moment("Watched Dil Chahta Hai", 7)
    story = build_story([moment("Met Rohan"), old], TODAY)
    assert story.on_this_day == old


def test_nothing_told_means_nothing_claimed() -> None:
    story = build_story([], TODAY)
    assert story.headline == "Tell Zoop about your day."
    assert story.summary is None
    assert story.on_this_day is None
