"""The rules that keep "Your mind" to what the user said (ADR-063)."""

import uuid
from datetime import UTC, datetime, timedelta

from app.domain.mind import (
    DraftLink,
    DraftPointer,
    DraftShift,
    DraftTheme,
    Mind,
    MindDraft,
    Thought,
    ground,
    signature,
    stats,
)
from app.integrations.mind_reader import parse_draft, thought_lines

START = datetime(2026, 9, 1, 9, tzinfo=UTC)


def thought(text: str, *, kind: str = "idea", days: int = 0, done: bool = False) -> Thought:
    return Thought(
        id=uuid.uuid4(),
        kind=kind,
        text=text,
        title=text[:40],
        created_at=START + timedelta(days=days),
        done=done,
    )


THOUGHTS = [
    thought("A rooftop film club for the building, one Friday a month.", days=0),
    thought("I want to cook more for friends instead of eating out.", kind="goal", days=3),
    thought(
        "Remote work is fine, but I miss learning by watching people.", kind="reflection", days=5
    ),
    thought("Offices are a waste of everyone's commute.", kind="reflection", days=1),
    thought("A supper club where each guest brings one dish from home.", days=8),
    thought("Should I leave the agency for something smaller?", kind="open_loop", days=9),
    thought("We decided to rent for two more years.", kind="decision", days=10, done=True),
]
T1, T2, T3, T4, T5, T6, T7 = (item.id for item in THOUGHTS)


def test_a_theme_needs_two_real_thoughts_and_takes_each_once() -> None:
    mind = ground(
        MindDraft(
            themes=(
                DraftTheme("Feeding people", "Gatherings around food.", ("t2", "t5", "t1")),
                DraftTheme("Taken twice", "Reuses a thought.", ("t1", "t5")),
                DraftTheme("Made up", "Cites nothing real.", ("t1", "t42", "note")),
            )
        ),
        THOUGHTS,
    )
    assert [theme.name for theme in mind.themes] == ["Feeding people"]
    assert mind.themes[0].thought_ids == (T2, T5, T1)


def test_a_shift_runs_forward_in_time() -> None:
    mind = ground(
        MindDraft(
            shifts=(
                DraftShift("t4", "t3", "From commutes wasted to learning missed."),
                DraftShift("t3", "t4", "Backwards: not a shift."),
            )
        ),
        THOUGHTS,
    )
    assert [(shift.before_id, shift.after_id) for shift in mind.shifts] == [(T4, T3)]


def test_a_quote_is_the_users_exact_words_or_nothing() -> None:
    exact = ground(
        MindDraft(quote=DraftPointer("t3", "“I miss learning by watching people.”")), THOUGHTS
    )
    reworded = ground(
        MindDraft(quote=DraftPointer("t3", "I miss learning from watching others.")), THOUGHTS
    )
    too_short = ground(MindDraft(quote=DraftPointer("t3", "watching people")), THOUGHTS)

    assert exact.quote is not None
    assert (exact.quote.thought_id, exact.quote.text) == (T3, "I miss learning by watching people.")
    assert reworded.quote is None
    assert too_short.quote is None


def test_a_number_must_come_from_the_thoughts_it_cites() -> None:
    mind = ground(
        MindDraft(
            links=(
                DraftLink("t1", "t5", "Both meet once a month."),
                DraftLink("t1", "t5", "Both would host 12 people."),
            )
        ),
        THOUGHTS,
    )
    assert [link.why for link in mind.links] == ["Both meet once a month."]


def test_a_next_step_is_only_for_something_still_open() -> None:
    open_idea = ground(
        MindDraft(next_step=DraftPointer("t5", "Text three friends a date.")), THOUGHTS
    )
    a_view = ground(MindDraft(next_step=DraftPointer("t4", "Work from home.")), THOUGHTS)
    done = ground(MindDraft(next_step=DraftPointer("t7", "Renew the lease.")), THOUGHTS)

    assert open_idea.next_step is not None and open_idea.next_step.thought_id == T5
    assert a_view.next_step is None
    assert done.next_step is None


def test_the_portrait_rests_on_two_thoughts() -> None:
    cited = ground(
        MindDraft(portrait="You think in gatherings.", portrait_handles=("t1", "t5")), THOUGHTS
    )
    alone = ground(
        MindDraft(portrait="You think in gatherings.", portrait_handles=("t1",)), THOUGHTS
    )
    assert cited.portrait == "You think in gatherings."
    assert alone.portrait is None


def test_a_stored_map_loses_what_rests_on_a_deleted_thought() -> None:
    mind = ground(
        MindDraft(
            themes=(DraftTheme("Feeding people", "Gatherings around food.", ("t2", "t5")),),
            quote=DraftPointer("t3", "I miss learning by watching people."),
            questions=(DraftPointer("t6", "Big agency or small studio?"),),
        ),
        THOUGHTS,
    )
    restored = Mind.from_json(mind.to_json())
    assert restored == mind

    trimmed = restored.without({T5, T3})
    assert trimmed.themes == ()
    assert trimmed.quote is None
    assert [question.thought_id for question in trimmed.questions] == [T6]


def test_the_signature_changes_when_a_thought_does() -> None:
    edited = [*THOUGHTS[:-1], thought("We decided to buy.", kind="decision")]
    assert signature(THOUGHTS) == signature(list(reversed(THOUGHTS)))
    assert signature(THOUGHTS) != signature(edited)


def test_counts_come_from_the_data() -> None:
    counted = stats(THOUGHTS)
    assert counted.thoughts == len(THOUGHTS)
    assert (counted.kinds[0].kind, counted.kinds[0].count) == ("idea", 2)


def test_the_model_sees_handles_and_words_only() -> None:
    lines = thought_lines(THOUGHTS)
    assert "t1" in lines and "rooftop film club" in lines
    assert str(T1) not in lines


def test_a_draft_of_the_wrong_shape_is_skipped_not_trusted() -> None:
    draft = parse_draft(
        {
            "themes": [{"name": "Food", "line": "x", "thoughts": ["t1", 7, None]}, "junk"],
            "links": "not a list",
            "quote": {"thought": "t3"},
        }
    )
    assert draft.themes == (DraftTheme("Food", "x", ("t1",)),)
    assert draft.links == ()
    assert draft.quote is None
