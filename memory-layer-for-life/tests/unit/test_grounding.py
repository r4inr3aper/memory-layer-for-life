"""Tracing a reply's claims back to what the turn read."""

from decimal import Decimal

import pytest

from app.domain.grounding import (
    NOTHING_LEFT,
    REMOVED_NOTE,
    Evidence,
    Problem,
    all_numbers,
    availability_in,
    correction_message,
    find_problems,
    money_values,
    normalize_url,
    remove_problems,
)

PAGE = (
    "Sony WH-1000XM5 Wireless Headphones. Price: ₹24,990. Was ₹34,990, save 20%. "
    "Rated 4.5 out of 5. In stock. Free delivery by Tuesday. 30 hours battery."
)


def evidence() -> Evidence:
    found = Evidence()
    found.add("page", PAGE, url="https://www.amazon.in/dp/B09XS7JWHH", title="Sony WH-1000XM5")
    found.add("conversation", "my budget is 30k")
    return found


def kinds(reply: str) -> list[tuple[str, str]]:
    return [(problem.kind, problem.text) for problem in find_problems(reply, evidence())]


@pytest.mark.parametrize(
    ("written", "value"),
    [
        ("₹1,29,999", "129999"),
        ("₹ 54,999", "54999"),
        ("Rs. 1299/-", "1299"),
        ("Rs 1299", "1299"),
        ("INR 2,500", "2500"),
        ("₹1.2 lakh", "120000"),
        ("1.2 lakh rupees", "120000"),
        ("2 crore rupees", "20000000"),
        ("$12.99", "12.99"),
        ("€40", "40"),
        ("£1,250.50", "1250.5"),
        ("under 20k", "20000"),
        ("500 rupees", "500"),
        ("₹999.00", "999"),
    ],
)
def test_money_is_read_however_it_is_written(written: str, value: str) -> None:
    assert money_values(written) == [Decimal(value).normalize()]


def test_numbers_that_are_not_money_are_not_read_as_money() -> None:
    assert money_values("Model 1000 with 128 pages in 2026") == []


def test_every_way_of_writing_the_same_number_compares_equal() -> None:
    assert Decimal(129999) in all_numbers("Price 1,29,999")
    assert Decimal(129999) in all_numbers("Price 129999.00")
    assert Decimal(120000) in all_numbers("about 1.2 lakh")


def test_a_reply_that_only_repeats_its_sources_passes() -> None:
    assert not kinds(
        "**My pick:** Sony WH-1000XM5 at ₹24,990, down from ₹34,990, 20% off. Rated 4.5 out "
        "of 5, in stock with free delivery. https://amazon.in/dp/B09XS7JWHH"
    )


def test_a_price_nobody_read_is_caught() -> None:
    assert kinds("It costs ₹22,990 right now.") == [("price", "₹22,990")]


def test_a_price_in_another_notation_is_still_the_same_price() -> None:
    assert not kinds("Rs. 24990 is what it costs.")


def test_arithmetic_on_known_amounts_is_allowed() -> None:
    assert not kinds("That is ₹5,010 under your budget.")
    assert not kinds("You save ₹10,000 against the old price.")


def test_a_discount_worked_out_from_two_real_prices_is_allowed() -> None:
    assert not kinds("About 29% cheaper than the old price.")


def test_rounding_is_allowed_only_when_it_says_so() -> None:
    assert not kinds("It costs about ₹25k.")
    assert kinds("It costs ₹25k.") == [("price", "₹25k")]


def test_rounding_cannot_stretch_far() -> None:
    assert kinds("It costs about ₹28k.") == [("price", "₹28k")]


def test_a_discount_nobody_read_is_caught() -> None:
    assert kinds("That is 60% off.") == [("percent", "60%")]


def test_a_rating_nobody_read_is_caught() -> None:
    assert kinds("Rated 4.8 stars by buyers.") == [("rating", "4.8 stars")]


def test_a_link_nobody_read_is_caught() -> None:
    assert kinds("Buy it at https://flipkart.com/sony-xm5.") == [
        ("link", "https://flipkart.com/sony-xm5")
    ]


def test_the_same_link_written_differently_is_the_same_link() -> None:
    assert not kinds("See http://amazon.in/dp/B09XS7JWHH/")


def test_a_model_number_nobody_read_is_caught() -> None:
    assert kinds("The WH-1000XM6 is better.") == [("model", "WH-1000XM6")]


def test_a_spec_nobody_read_is_caught() -> None:
    assert kinds("It comes with 128GB storage.") == [("model", "128GB")]


@pytest.mark.parametrize("claim", ["out of stock", "only 3 left", "ships tomorrow"])
def test_a_stock_claim_nobody_read_is_caught(claim: str) -> None:
    assert kinds(f"Hurry, it is {claim}.")[0][0] == "stock"


@pytest.mark.parametrize("claim", ["all-time low", "lowest price"])
def test_a_deal_claim_nobody_read_is_caught(claim: str) -> None:
    assert kinds(f"This is the {claim}.") == [("stock", claim)]


def test_ordinary_words_with_numbers_are_left_alone() -> None:
    assert not kinds("On the 3rd, at 7pm, check 2 stores for 1 product.")


def test_what_the_user_said_counts_as_a_source() -> None:
    assert not kinds("Your 30k budget works.")


def test_screenshot_amounts_count_once_reported() -> None:
    found = evidence()
    found.trusted_amounts.add(Decimal(899))
    assert not find_problems("Your screenshot shows ₹899.", found)


def test_details_only_an_attached_image_can_show_are_not_called_invented() -> None:
    reply = "It has 128GB storage, rated 4.8 stars, and it is out of stock."

    assert find_problems(reply, evidence())
    assert not find_problems(reply, evidence(), has_attachments=True)


def test_prices_and_links_stay_checked_even_with_an_image() -> None:
    reply = "It costs ₹22,990 at https://flipkart.com/x."

    problems = find_problems(reply, evidence(), has_attachments=True)

    assert {problem.kind for problem in problems} == {"price", "link"}


def test_a_url_is_compared_without_noise() -> None:
    assert normalize_url("https://www.Amazon.in/dp/X/#reviews") == "amazon.in/dp/X"
    assert normalize_url("http://amazon.in/dp/X?a=1") == "amazon.in/dp/X?a=1"


def test_evidence_finds_the_fullest_thing_read_from_a_link() -> None:
    found = Evidence()
    found.add("search", "short", url="https://a.in/x")
    found.add("page", "the whole page", url="https://www.a.in/x/")
    source = found.for_url("https://a.in/x")
    assert source is not None
    assert source.kind == "page"


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Add to Cart. Buy Now.", "in_stock"),
        ("Currently unavailable.", "out_of_stock"),
        ("Sold out", "out_of_stock"),
        ("A nice product page.", "unknown"),
        ("In stock at other sellers. Currently unavailable here.", "unknown"),
    ],
)
def test_stock_is_read_from_the_page(text: str, expected: str) -> None:
    assert availability_in(text) == expected


def test_removal_takes_the_sentence_and_keeps_the_rest() -> None:
    reply = "It costs ₹22,990. It is very light."

    assert remove_problems(reply, [Problem("price", "₹22,990")]) == (
        f"It is very light.\n\n{REMOVED_NOTE}"
    )


def test_removal_takes_a_list_item_whole() -> None:
    reply = "Why:\n\n- Costs ₹22,990\n- Very light"

    text = remove_problems(reply, [Problem("price", "₹22,990")])

    assert "₹22,990" not in text
    assert "- Very light" in text


def test_removal_never_leaves_an_empty_label() -> None:
    reply = "**Better option:**\n\n- Costs ₹22,990\n\n**My pick:** the Sony."

    text = remove_problems(reply, [Problem("price", "₹22,990")])

    assert "Better option" not in text
    assert "**My pick:** the Sony." in text


def test_a_reply_with_nothing_left_says_so_honestly() -> None:
    assert remove_problems("₹22,990.", [Problem("price", "₹22,990")]) == NOTHING_LEFT


def test_a_clean_reply_is_not_touched() -> None:
    assert remove_problems("All fine.", []) == "All fine."


def test_the_correction_names_what_failed_and_forbids_repeating_it() -> None:
    message = correction_message([Problem("price", "₹22,990")])

    assert "₹22,990" in message
    assert "Do not repeat them from memory" in message
