"""Which chat lines are go-aheads, which memory skips. None of this approves an action."""

from app.domain.conversation import is_explicit_approval


def test_short_explicit_approval_is_accepted() -> None:
    assert is_explicit_approval("Yes, go ahead") is True
    assert is_explicit_approval("confirm") is True


def test_questions_or_negations_are_not_approvals() -> None:
    assert is_explicit_approval("yes?") is False
    assert is_explicit_approval("do not send it") is False
    assert is_explicit_approval("cancel") is False


def test_long_or_unrelated_text_is_not_treated_as_approval() -> None:
    long_text = "yes " + ("please " * 20)
    assert is_explicit_approval(long_text) is False
    assert is_explicit_approval("what should we do next") is False


def test_a_word_that_only_starts_like_an_approval_is_not_one() -> None:
    """These lines used to be dropped as approvals, so memory never saw them."""
    assert not is_explicit_approval("yesterday I met Priya at work")
    assert not is_explicit_approval("okra is on sale near my place")
    assert not is_explicit_approval("confirmation came through for the visa")
    assert not is_explicit_approval("proceeding with the move next month")
