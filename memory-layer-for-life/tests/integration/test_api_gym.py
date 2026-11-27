# ruff: noqa: RUF001
"""The Gym tab and logging a workout in chat (ADR-077)."""

from typing import Any

from sqlalchemy import update

from app.integrations.assistant.base import ToolResults
from app.models.workout import WorkoutSet
from tests.integration.conftest import AssistantHarness
from tests.support.app_api import API, main_thread, stream
from tests.support.assistant import call, say
from tests.support.memories_api import sign_up

GYM = f"{API}/gym"
# The clock the harness runs on, a Thursday.
TODAY = "2026-10-01"


async def put_day(
    harness: AssistantHarness, headers: dict[str, str], on: str, body: dict[str, Any]
) -> dict[str, Any]:
    response = await harness.client.put(f"{GYM}/days/{on}", headers=headers, json=body)
    assert response.status_code == 200, response.text
    data: dict[str, Any] = response.json()
    return data


def bench(*reps: int, weight: float = 80) -> dict[str, Any]:
    return {
        "name": "bench",
        "sets": [{"reps": rep, "weight_kg": weight} for rep in reps],
    }


async def test_a_day_saved_in_the_app_comes_back_with_what_it_means(
    assistant_api: AssistantHarness,
) -> None:
    _, headers = await sign_up(assistant_api)

    await put_day(assistant_api, headers, "2026-09-24", {"exercises": [bench(8, 8, 6)]})
    day = await put_day(
        assistant_api,
        headers,
        TODAY,
        {"exercises": [bench(8, 8, 8, weight=82.5)], "feel": "strong", "note": "  felt  easy "},
    )

    assert day["title"] == "Chest"
    assert day["areas"] == ["chest"]
    assert day["set_count"] == 3
    assert day["feel"] == "strong"
    assert day["note"] == "felt easy"
    assert day["exercises"][0]["name"] == "Bench press"
    assert [item["reps"] for item in day["exercises"][0]["sets"]] == [8, 8, 8]
    assert [record["label"] for record in day["records"]] == ["82.5 kg × 8"]

    tab = (await assistant_api.client.get(GYM, headers=headers)).json()
    assert tab["total_sessions"] == 2
    assert tab["week"]["sessions"] == 1
    assert tab["week"]["volume_kg"] == 1980
    assert tab["recent"][0]["title"] == "Chest"
    assert tab["recent"][0]["areas"] == ["chest"]
    assert {item["area"]: item["sets"] for item in tab["areas"]}["chest"] == 3
    assert tab["weeks"][-1]["sets"] == 3
    lift = tab["lifts"][0]
    assert lift["best_label"] == "82.5 kg × 8"
    assert lift["last_summary"] == "82.5 kg × 8, 8, 8"
    assert lift["next"]["text"] == "85 kg × 6–8"
    assert lift["improving"] is True


async def test_saving_a_day_twice_changes_nothing_and_emptying_it_removes_it(
    assistant_api: AssistantHarness,
) -> None:
    _, headers = await sign_up(assistant_api)
    body = {"exercises": [bench(8, 8)]}

    await put_day(assistant_api, headers, TODAY, body)
    day = await put_day(assistant_api, headers, TODAY, body)
    assert len(day["exercises"][0]["sets"]) == 2

    emptied = await put_day(assistant_api, headers, TODAY, {"exercises": []})
    assert emptied["exercises"] == []
    tab = (await assistant_api.client.get(GYM, headers=headers)).json()
    assert tab["total_sessions"] == 0


async def test_a_workout_cannot_be_dated_in_the_future(assistant_api: AssistantHarness) -> None:
    _, headers = await sign_up(assistant_api)
    response = await assistant_api.client.put(
        f"{GYM}/days/2026-10-09", headers=headers, json={"exercises": [bench(8)]}
    )
    assert response.status_code == 422
    assert response.json()["message"] == "That date is still to come."


async def test_logging_in_chat_joins_the_day_and_draws_a_card(
    assistant_api: AssistantHarness,
) -> None:
    _, headers = await sign_up(assistant_api)
    await put_day(assistant_api, headers, TODAY, {"exercises": [bench(8, 8)]})
    thread = await main_thread(assistant_api, headers)
    assistant_api.model.script(
        call(
            "log_workout",
            {
                "exercises": [
                    {"name": "treadmill", "sets": [{"seconds": 1200, "km": 3}]},
                    {"name": "curls", "sets": [{"reps": 10, "weight": 25, "unit": "lb"}]},
                ],
                "feel": "okay",
                "body_weight_kg": 78.4,
            },
        ),
        say("Logged."),
    )

    await stream(assistant_api, headers, thread, "20 min run, 3k, and some curls")

    day = (await assistant_api.client.get(f"{GYM}/days/{TODAY}", headers=headers)).json()
    assert [item["name"] for item in day["exercises"]] == ["Bench press", "Run", "Barbell curl"]
    assert day["exercises"][2]["sets"][0]["weight_kg"] == 11.34
    assert day["exercises"][1]["sets"][0]["distance_m"] == 3000
    assert day["feel"] == "okay"
    assert day["body_weight_kg"] == 78.4

    messages = (
        await assistant_api.client.get(f"{API}/threads/{thread}/messages", headers=headers)
    ).json()["items"]
    card = next(item for item in messages if item["role"] == "assistant")["metadata"]["workout"]
    assert card["on"] == TODAY
    assert [line["name"] for line in card["exercises"]] == ["Bench press", "Run", "Barbell curl"]
    assert card["exercises"][0]["summary"] == "80 kg × 8, 8"


async def test_a_correction_in_chat_replaces_only_that_exercise(
    assistant_api: AssistantHarness,
) -> None:
    _, headers = await sign_up(assistant_api)
    await put_day(
        assistant_api,
        headers,
        TODAY,
        {
            "exercises": [
                bench(8, 8),
                {"name": "squat", "sets": [{"reps": 5, "weight_kg": 100}]},
            ]
        },
    )
    thread = await main_thread(assistant_api, headers)
    assistant_api.model.script(
        call(
            "log_workout",
            {
                "exercises": [{"name": "bench press", "sets": [{"reps": 8, "weight": 85}]}],
                "replace": True,
            },
        ),
        say("Fixed."),
    )

    await stream(assistant_api, headers, thread, "bench was 85 for one set of 8")

    day = (await assistant_api.client.get(f"{GYM}/days/{TODAY}", headers=headers)).json()
    sets = {item["name"]: item["sets"] for item in day["exercises"]}
    assert [(item["reps"], item["weight_kg"]) for item in sets["Bench press"]] == [(8, 85)]
    assert len(sets["Squat"]) == 1


async def test_a_question_about_training_is_answered_from_the_logs(
    assistant_api: AssistantHarness,
) -> None:
    _, headers = await sign_up(assistant_api)
    await put_day(assistant_api, headers, "2026-09-24", {"exercises": [bench(8, 8, 8)]})
    thread = await main_thread(assistant_api, headers)
    assistant_api.model.script(call("workout_progress", {"exercise": "bench"}), say("Going well."))

    await stream(assistant_api, headers, thread, "how is my bench?")

    transcript = assistant_api.model.requests[-1].transcript
    [results] = [str(item) for item in transcript if isinstance(item, ToolResults)][-1:]
    assert "Bench press" in results
    assert "80 kg × 8, 8, 8" in results
    assert "82.5 kg × 6–8" in results


async def test_body_weight_shows_its_change_and_can_be_cleared(
    assistant_api: AssistantHarness,
) -> None:
    _, headers = await sign_up(assistant_api)
    for on, weight in (("2026-09-20", 80.0), (TODAY, 78.5)):
        response = await assistant_api.client.put(
            f"{GYM}/body-weight/{on}", headers=headers, json={"weight_kg": weight}
        )
        assert response.status_code == 204

    body = (await assistant_api.client.get(GYM, headers=headers)).json()["body"]
    assert body["latest_kg"] == 78.5
    assert body["change_label"] == "−1.5 kg"

    await assistant_api.client.put(
        f"{GYM}/body-weight/{TODAY}", headers=headers, json={"weight_kg": None}
    )
    body = (await assistant_api.client.get(GYM, headers=headers)).json()["body"]
    assert body["latest_kg"] == 80.0


async def test_one_lift_over_time(assistant_api: AssistantHarness) -> None:
    _, headers = await sign_up(assistant_api)
    await put_day(assistant_api, headers, "2026-09-24", {"exercises": [bench(8, 8)]})
    await put_day(assistant_api, headers, TODAY, {"exercises": [bench(8, 8, weight=85)]})

    found = await assistant_api.client.get(f"{GYM}/exercises/bench press", headers=headers)
    assert found.status_code == 200
    detail = found.json()
    assert [point["label"] for point in detail["lift"]["points"]] == ["80 kg × 8", "85 kg × 8"]
    assert detail["history"][0]["summary"] == "85 kg × 8, 8"

    missing = await assistant_api.client.get(f"{GYM}/exercises/snatch", headers=headers)
    assert missing.status_code == 404


async def test_one_person_never_sees_another_persons_training(
    assistant_api: AssistantHarness,
) -> None:
    _, first = await sign_up(assistant_api)
    await put_day(assistant_api, first, TODAY, {"exercises": [bench(8)]})
    _, second = await sign_up(assistant_api, "Grace")
    tab = (await assistant_api.client.get(GYM, headers=second)).json()
    assert tab["total_sessions"] == 0


async def test_height_is_kept_beside_body_weight(assistant_api: AssistantHarness) -> None:
    _, headers = await sign_up(assistant_api)
    response = await assistant_api.client.put(
        f"{GYM}/height", headers=headers, json={"height_cm": 178}
    )
    assert response.status_code == 204
    tab = (await assistant_api.client.get(GYM, headers=headers)).json()
    assert tab["height_cm"] == 178
    await assistant_api.client.put(f"{GYM}/height", headers=headers, json={"height_cm": None})
    tab = (await assistant_api.client.get(GYM, headers=headers)).json()
    assert tab["height_cm"] is None


async def test_a_lift_logged_under_an_old_spelling_still_opens(
    assistant_api: AssistantHarness,
) -> None:
    _, headers = await sign_up(assistant_api)
    exercise = {"name": "Dumbbell tricep extension", "sets": [{"reps": 12, "weight_kg": 5}]}
    await put_day(assistant_api, headers, "2026-09-24", {"exercises": [exercise]})
    # As it was stored before "dumbell" was understood.
    async with assistant_api.container.session_factory() as session, session.begin():
        await session.execute(
            update(WorkoutSet).values(
                exercise_key="dumbell tricep extension", exercise_name="Dumbell tricep extension"
            )
        )
    await put_day(assistant_api, headers, TODAY, {"exercises": [exercise]})

    tab = (await assistant_api.client.get(GYM, headers=headers)).json()
    [lift] = tab["lifts"]
    assert (lift["key"], lift["name"], lift["sessions"]) == (
        "dumbbell tricep extension",
        "Dumbbell tricep extension",
        2,
    )
    for key in ("dumbbell tricep extension", "dumbell tricep extension"):
        opened = await assistant_api.client.get(f"{GYM}/exercises/{key}", headers=headers)
        assert opened.status_code == 200, opened.text
        assert len(opened.json()["history"]) == 2
