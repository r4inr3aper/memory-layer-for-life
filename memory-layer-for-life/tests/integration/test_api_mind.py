"""Your mind, end to end against PostgreSQL, with a stand-in for the model (ADR-063)."""

from collections.abc import Sequence
from typing import Any

from app.domain.mind import DraftPointer, DraftShift, DraftTheme, MindDraft, Thought, handles
from app.integrations.llm_calls import LlmCallContext
from tests.integration.conftest import AssistantHarness, AssistantHarnessFactory
from tests.support.app_api import API
from tests.support.assistant import new_principal

MIND = f"{API}/mind"

THOUGHTS = [
    ("idea", "A rooftop film club for the building, one Friday a month."),
    ("goal", "I want to cook more for friends instead of eating out."),
    ("reflection", "Offices are a waste of everyone's commute."),
    ("idea", "A supper club where each guest brings one dish from home."),
    ("reflection", "Remote work is fine, but I miss learning by watching people."),
    ("open_loop", "Should I leave the agency for something smaller?"),
]


class FakeMindReader:
    """Groups the food thoughts, finds the shift about offices, and makes up one theme."""

    def __init__(self) -> None:
        self.calls: list[list[Thought]] = []

    async def read(self, thoughts: Sequence[Thought], *, context: LlmCallContext) -> MindDraft:
        self.calls.append(list(thoughts))
        named = {thought.text: handle for handle, thought in handles(thoughts).items()}

        def ref(fragment: str) -> str:
            return next(handle for text, handle in named.items() if fragment in text)

        return MindDraft(
            portrait="You keep turning work and food into ways of being with people.",
            portrait_handles=(ref("supper"), ref("watching")),
            themes=(
                DraftTheme(
                    "Feeding people", "Gatherings built around food.", (ref("cook"), ref("supper"))
                ),
                DraftTheme("Invented", "Rests on nothing.", ("t99", "t100")),
            ),
            shifts=(
                DraftShift(
                    ref("Offices"), ref("watching"), "From wasted commutes to missed learning."
                ),
            ),
            quote=DraftPointer(ref("watching"), "I miss learning by watching people."),
            next_step=DraftPointer(ref("supper"), "Text three friends a date for the first one."),
            questions=(DraftPointer(ref("agency"), "Big agency or small studio?"),),
        )


async def write(
    harness: AssistantHarness,
    headers: dict[str, str],
    kind: str,
    content: str,
    *,
    next_day: bool = True,
    **extra: Any,
) -> str:
    response = await harness.client.post(
        f"{API}/me/memories",
        json={"memory_type": kind, "content": content, **extra},
        headers=headers,
    )
    assert response.status_code == 201, response.text
    if next_day:
        # Each thought said a day after the last, so a shift can run forward in time.
        harness.clock.advance(days=1)
    return str(response.json()["id"])


async def mind(
    harness: AssistantHarness, headers: dict[str, str], *, refresh: bool = False
) -> dict[str, Any]:
    if refresh:
        response = await harness.client.post(f"{MIND}/refresh", headers=headers)
    else:
        response = await harness.client.get(MIND, headers=headers)
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    return body


async def test_your_mind_needs_a_sign_in(assistant_api: AssistantHarness) -> None:
    assert (await assistant_api.client.get(MIND)).status_code == 401


async def test_with_few_thoughts_there_is_nothing_to_read_yet(
    assistant_api_with: AssistantHarnessFactory,
) -> None:
    reader = FakeMindReader()
    async with assistant_api_with(mind_reader=reader) as harness:
        headers = harness.sign_in(new_principal())
        await write(harness, headers, "idea", "A rooftop film club.")
        await write(harness, headers, "semantic_fact", "Priya lives in Pune.")

        body = await mind(harness, headers, refresh=True)

    assert (body["enough"], body["thought_count"], body["themes"]) == (False, 1, [])
    assert reader.calls == []


async def test_the_map_keeps_only_what_rests_on_the_users_words(
    assistant_api_with: AssistantHarnessFactory,
) -> None:
    reader = FakeMindReader()
    async with assistant_api_with(mind_reader=reader) as harness:
        headers = harness.sign_in(new_principal())
        for kind, content in THOUGHTS:
            await write(harness, headers, kind, content)
        await write(harness, headers, "reflection", "My blood test came back fine.", sensitive=True)

        before = await mind(harness, headers)
        body = await mind(harness, headers, refresh=True)

    assert (before["enough"], before["stale"], before["themes"]) == (True, True, [])
    assert [theme["name"] for theme in body["themes"]] == ["Feeding people"]
    assert [t["title"] for t in body["themes"][0]["thoughts"]] == [
        "I want to cook more for friends instead of eating out",
        "A supper club where each guest brings one dish from home",
    ]
    assert body["shifts"][0]["line"] == "From wasted commutes to missed learning."
    assert body["quote"]["text"] == "I miss learning by watching people."
    assert body["next_step"]["thought"]["kind"] == "idea"
    assert body["questions"][0]["text"] == "Big agency or small studio?"
    assert body["portrait"].startswith("You keep turning")
    assert (body["stale"], body["thought_count"]) == (False, len(THOUGHTS))
    # The sensitive memory never reached the model.
    assert all("blood" not in thought.text for thought in reader.calls[0])


async def test_the_same_thoughts_are_never_read_twice(
    assistant_api_with: AssistantHarnessFactory,
) -> None:
    reader = FakeMindReader()
    async with assistant_api_with(mind_reader=reader) as harness:
        headers = harness.sign_in(new_principal())
        for kind, content in THOUGHTS:
            await write(harness, headers, kind, content)

        await mind(harness, headers, refresh=True)
        await mind(harness, headers, refresh=True)
        await write(harness, headers, "idea", "Swap books with the neighbours.", next_day=False)
        soon = await mind(harness, headers, refresh=True)
        harness.clock.advance(hours=1)
        later = await mind(harness, headers, refresh=True)

    assert len(reader.calls) == 2
    assert (soon["stale"], later["stale"]) == (True, False)


async def test_deleting_a_thought_takes_it_out_of_the_map(
    assistant_api_with: AssistantHarnessFactory,
) -> None:
    reader = FakeMindReader()
    async with assistant_api_with(mind_reader=reader) as harness:
        headers = harness.sign_in(new_principal())
        ids = [await write(harness, headers, kind, content) for kind, content in THOUGHTS]
        await mind(harness, headers, refresh=True)

        deleted = await harness.client.delete(f"{API}/me/memories/{ids[3]}", headers=headers)
        body = await mind(harness, headers)

    assert deleted.status_code == 200, deleted.text
    # The supper club is gone, and with it the only theme and the next step resting on it.
    assert body["themes"] == []
    assert body["next_step"] is None
    assert body["quote"]["text"] == "I miss learning by watching people."
    assert body["stale"] is True


async def test_a_thought_opens_with_what_is_known_about_it(
    assistant_api_with: AssistantHarnessFactory,
) -> None:
    reader = FakeMindReader()
    async with assistant_api_with(mind_reader=reader) as harness:
        headers = harness.sign_in(new_principal())
        ids = {content: await write(harness, headers, kind, content) for kind, content in THOUGHTS}
        await mind(harness, headers, refresh=True)
        supper = ids["A supper club where each guest brings one dish from home."]

        response = await harness.client.get(f"{MIND}/thoughts/{supper}", headers=headers)
        offices = await harness.client.get(
            f"{MIND}/thoughts/{ids["Offices are a waste of everyone's commute."]}",
            headers=headers,
        )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["text"].startswith("A supper club")
    assert [theme["name"] for theme in body["themes"]] == ["Feeding people"]
    shift = offices.json()["shifts"][0]
    assert (shift["line"], shift["moved_from"]) == (
        "From wasted commutes to missed learning.",
        False,
    )


async def test_a_thought_loses_its_label_on_its_page(
    assistant_api: AssistantHarness,
) -> None:
    headers = assistant_api.sign_in(new_principal())
    made = await write(assistant_api, headers, "idea", "Joke: a cat walks into a standup")

    body = (await assistant_api.client.get(f"{MIND}/thoughts/{made}", headers=headers)).json()

    assert body["text"] == "A cat walks into a standup"


async def test_a_sensitive_or_foreign_thought_cannot_be_opened(
    assistant_api: AssistantHarness,
) -> None:
    headers = assistant_api.sign_in(new_principal())
    other = assistant_api.sign_in(new_principal())
    private = await write(assistant_api, headers, "reflection", "Private.", sensitive=True)
    mine = await write(assistant_api, headers, "idea", "A rooftop film club.")

    hidden = await assistant_api.client.get(f"{MIND}/thoughts/{private}", headers=headers)
    foreign = await assistant_api.client.get(f"{MIND}/thoughts/{mine}", headers=other)

    assert (hidden.status_code, foreign.status_code) == (404, 404)
