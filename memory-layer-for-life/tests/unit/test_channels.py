"""The rules that keep a channel's cards to the pages read for them (ADR-070)."""

from app.domain.channels import (
    DraftCard,
    Source,
    clean_queries,
    ground_cards,
    interleave,
    parse_cards,
)

PAGES = [
    Source(
        "p1",
        "https://www.britannica.com/topic/roman-roads",
        "Roman roads",
        "The Romans built over 400,000 km of roads, about 80,500 km of them paved.",
    ),
    Source(
        "p2",
        "https://example.org/octopus",
        "Octopus hearts",
        "An octopus has three hearts and blue blood.",
    ),
]


def test_a_card_must_cite_a_page_read_in_this_run() -> None:
    cards = ground_cards(
        [
            DraftCard("Roads that lasted", "Rome paved about 80,500 km of road.", "p1"),
            DraftCard("Made up", "Something nobody read.", "p9"),
            DraftCard("No handle", "Something.", "britannica"),
        ],
        PAGES,
    )
    assert [card.title for card in cards] == ["Roads that lasted"]
    assert (cards[0].url, cards[0].site) == (
        "https://www.britannica.com/topic/roman-roads",
        "britannica.com",
    )


def test_a_number_must_be_on_the_page() -> None:
    cards = ground_cards(
        [
            DraftCard("Three hearts", "An octopus has 3 hearts.", "p2"),
            DraftCard("Hearts and blood", "An octopus has three hearts and blue blood.", "p2"),
        ],
        PAGES,
    )
    assert [card.title for card in cards] == ["Hearts and blood"]


def test_cards_are_short_have_no_links_and_stop_at_three() -> None:
    drafts = [DraftCard(f"Card {letter} https://x.example", "x " * 400, "p1") for letter in "abcde"]
    cards = ground_cards(drafts, PAGES)
    assert len(cards) == 3
    assert "http" not in cards[0].title
    assert len(cards[0].body) <= 320


def test_the_models_answer_is_read_carefully() -> None:
    assert parse_cards(
        {"cards": [{"title": "A", "body": "B", "source": " P1 "}, "junk", {"title": 3}]}
    ) == [DraftCard("A", "B", "p1")]
    assert clean_queries(["roman roads", "Roman  roads", "", 7, "octopus", "cats", "dogs"]) == [
        "roman roads",
        "octopus",
        "cats",
    ]


def test_searches_lose_their_operators_and_repeats() -> None:
    queries = clean_queries(
        [
            "Roman history site:britannica.com OR site:history.com",
            '"odd science" fact',
            "odd science fact",
            "x",
            "y",
        ]
    )

    assert queries == ["Roman history", "odd science fact", "x"]


def test_pages_are_read_taking_each_search_in_turn() -> None:
    order = interleave(
        [
            [("https://a.org/1", None), ("https://a.org/2", None)],
            [("https://b.org/1", "B")],
            [("https://a.org/1/", None), ("https://c.org/1", None)],
        ]
    )

    assert [url for url, _ in order] == [
        "https://a.org/1",
        "https://b.org/1",
        "https://a.org/2",
        "https://c.org/1",
    ]
