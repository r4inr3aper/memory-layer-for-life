"""The day's hand, end to end against PostgreSQL."""

from typing import Any

from tests.integration.conftest import AssistantHarness
from tests.support.app_api import API
from tests.support.assistant import new_principal


async def hand(harness: AssistantHarness, headers: dict[str, str]) -> dict[str, Any]:
    response = await harness.client.get(f"{API}/moves", headers=headers)
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    return body


async def test_moves_need_a_sign_in(assistant_api: AssistantHarness) -> None:
    assert (await assistant_api.client.get(f"{API}/moves")).status_code == 401


async def test_a_new_user_gets_a_full_hand_with_no_memories_at_all(
    assistant_api: AssistantHarness,
) -> None:
    body = await hand(assistant_api, assistant_api.sign_in(new_principal()))

    assert (len(body["cards"]), body["dealt"], body["played"]) == (5, 5, 0)
    assert body["has_played_before"] is False
    assert body["spark"]["kind"] == "spark"
    assert body["more_sparks"]
    assert {picks["mood"] for picks in body["moods"]} == {
        "bored",
        "five_minutes",
        "unwind",
        "curious",
    }
    assert assistant_api.model.requests == []


async def test_a_card_once_played_or_skipped_leaves_the_hand(
    assistant_api: AssistantHarness,
) -> None:
    headers = assistant_api.sign_in(new_principal())
    first, second, *_ = (await hand(assistant_api, headers))["cards"]

    played = await assistant_api.client.post(f"{API}/moves/{first['id']}/played", headers=headers)
    skipped = await assistant_api.client.post(
        f"{API}/moves/{second['id']}/skipped", headers=headers
    )

    assert (played.status_code, skipped.status_code) == (204, 204)
    body = await hand(assistant_api, headers)
    assert len(body["cards"]) == 3
    assert (body["played"], body["has_played_before"]) == (1, True)
    assert {first["id"], second["id"]}.isdisjoint(card["id"] for card in body["cards"])


async def test_the_hand_ends_and_a_new_one_comes_the_next_day(
    assistant_api: AssistantHarness,
) -> None:
    headers = assistant_api.sign_in(new_principal())
    dealt = (await hand(assistant_api, headers))["cards"]
    for card in dealt:
        await assistant_api.client.post(f"{API}/moves/{card['id']}/skipped", headers=headers)

    assert (await hand(assistant_api, headers))["cards"] == []

    assistant_api.clock.advance(days=1)

    tomorrow = await hand(assistant_api, headers)
    assert len(tomorrow["cards"]) == 5
    assert {card["id"] for card in tomorrow["cards"]} != {card["id"] for card in dealt}


async def test_a_card_not_in_todays_hand_cannot_be_recorded(
    assistant_api: AssistantHarness,
) -> None:
    headers = assistant_api.sign_in(new_principal())

    response = await assistant_api.client.post(
        f"{API}/moves/not-a-real-card/played", headers=headers
    )

    assert response.status_code == 404


async def test_one_person_s_answers_do_not_touch_another_s_hand(
    assistant_api: AssistantHarness,
) -> None:
    mine = assistant_api.sign_in(new_principal())
    theirs = assistant_api.sign_in(new_principal())
    for card in (await hand(assistant_api, mine))["cards"]:
        await assistant_api.client.post(f"{API}/moves/{card['id']}/skipped", headers=mine)

    assert len((await hand(assistant_api, theirs))["cards"]) == 5


async def test_the_week_poster_only_says_what_is_true(assistant_api: AssistantHarness) -> None:
    headers = assistant_api.sign_in(new_principal())
    [card, *_] = (await hand(assistant_api, headers))["cards"]
    await assistant_api.client.post(f"{API}/moves/{card['id']}/played", headers=headers)

    response = await assistant_api.client.get(f"{API}/moves/week", headers=headers)

    assert response.status_code == 200, response.text
    week = response.json()
    assert (week["done"], week["moves_played"]) == (0, 1)
    assert (week["person"], week["theme"]) == (None, None)
    assert week["title"] == "The Quiet Week"
