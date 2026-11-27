"""The usual week and the notifications the phone is left to fire (ADR-079)."""

from dataclasses import replace
from datetime import timedelta

from app.integrations.assistant.base import ToolResults
from app.services.notifications import PushNotice
from tests.integration.conftest import AssistantHarness
from tests.support.app_api import API, main_thread, stream
from tests.support.assistant import call, say
from tests.support.memories_api import sign_up

WEEK = f"{API}/me/usual-week"
WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday"]
OFFICE = {"label": "Office", "start": "10:00", "end": "17:00", "days": WEEKDAYS}


async def test_a_week_is_saved_whole_and_read_back_in_order(
    assistant_api: AssistantHarness,
) -> None:
    _, headers = await sign_up(assistant_api)
    work = {"label": "Work", "start": "17:30", "end": "21:00", "days": WEEKDAYS}

    saved = await assistant_api.client.put(WEEK, headers=headers, json={"blocks": [work, OFFICE]})
    assert saved.status_code == 200, saved.text
    assert [block["label"] for block in saved.json()["blocks"]] == ["Office", "Work"]

    await assistant_api.client.put(WEEK, headers=headers, json={"blocks": [OFFICE]})
    read = (await assistant_api.client.get(WEEK, headers=headers)).json()
    assert [block["label"] for block in read["blocks"]] == ["Office"]


async def test_a_block_must_end_after_it_starts(assistant_api: AssistantHarness) -> None:
    _, headers = await sign_up(assistant_api)
    response = await assistant_api.client.put(
        WEEK, headers=headers, json={"blocks": [{**OFFICE, "start": "18:00", "end": "09:00"}]}
    )
    assert response.status_code == 422
    assert response.json()["message"] == "Office has to end after it starts."


async def test_a_week_described_in_chat_is_saved(assistant_api: AssistantHarness) -> None:
    _, headers = await sign_up(assistant_api)
    thread = await main_thread(assistant_api, headers)
    assistant_api.model.script(
        call(
            "set_usual_week",
            {
                "blocks": [
                    OFFICE,
                    {"label": "Commute", "start": "17:00", "end": "17:30", "days": WEEKDAYS},
                    {"label": "Work", "start": "17:30", "end": "21:00", "days": WEEKDAYS},
                ]
            },
        ),
        say("Saved."),
    )

    await stream(assistant_api, headers, thread, "office 10 to 5, half an hour home, work till 9")

    read = (await assistant_api.client.get(WEEK, headers=headers)).json()
    assert [block["label"] for block in read["blocks"]] == ["Office", "Commute", "Work"]


async def test_a_phone_that_fires_its_own_reminders_is_not_pushed_them_too(
    assistant_api: AssistantHarness,
) -> None:
    principal, headers = await sign_up(assistant_api)
    await assistant_api.client.post(
        f"{API}/me/push-tokens",
        headers=headers,
        json={"token": "ExponentPushToken[own]", "platform": "android", "local_reminders": True},
    )
    reminder = PushNotice(
        user_id=principal.id, title="Call Mum", body="Now", data={}, is_reminder=True
    )
    await assistant_api.container.push_service.notify(reminder)
    assert assistant_api.push.sent == []

    await assistant_api.container.push_service.notify(replace(reminder, is_reminder=False))
    assert [message.token for message in assistant_api.push.sent] == ["ExponentPushToken[own]"]


async def test_a_routine_tells_the_phone_its_next_runs(assistant_api: AssistantHarness) -> None:
    _, headers = await sign_up(assistant_api)
    created = await assistant_api.client.post(
        f"{API}/schedules",
        headers=headers,
        json={
            "title": "News",
            "task": "Summarize the news",
            "frequency": "daily",
            "local_time": "08:00",
            "timezone": "UTC",
            "delivery": "chat",
        },
    )
    assert created.status_code == 201, created.text
    runs = created.json()["upcoming_runs"]
    assert len(runs) == 8
    assert runs[0] == created.json()["next_run_at"]
    assert (assistant_api.clock() + timedelta(days=9)).isoformat() > runs[-1]


TODAY = "2026-10-01"  # a Thursday, on the harness's clock


async def test_a_holiday_clears_that_day_and_only_that_day(
    assistant_api: AssistantHarness,
) -> None:
    _, headers = await sign_up(assistant_api)
    await assistant_api.client.put(WEEK, headers=headers, json={"blocks": [OFFICE]})
    thread = await main_thread(assistant_api, headers)
    assistant_api.model.script(
        call("set_day_plan", {"date": TODAY, "free": True}),
        say("Enjoy it."),
    )

    await stream(assistant_api, headers, thread, "today is a holiday")

    week = (await assistant_api.client.get(WEEK, headers=headers)).json()
    assert [block["label"] for block in week["blocks"]] == ["Office"]
    assert week["days"] == [{"on": TODAY, "blocks": []}]

    cleared = await assistant_api.client.delete(f"{API}/me/day-plan/{TODAY}", headers=headers)
    assert cleared.status_code == 204
    assert (await assistant_api.client.get(WEEK, headers=headers)).json()["days"] == []


async def test_zoop_knows_when_the_user_is_free(assistant_api: AssistantHarness) -> None:
    _, headers = await sign_up(assistant_api)
    await assistant_api.client.put(WEEK, headers=headers, json={"blocks": [OFFICE]})
    thread = await main_thread(assistant_api, headers)
    assistant_api.model.script(call("my_free_time", {"date": TODAY}), say("Try a walk."))

    await stream(assistant_api, headers, thread, "what can I do with my free time today?")

    transcript = assistant_api.model.requests[-1].transcript
    [results] = [item for item in transcript if isinstance(item, ToolResults)][-1:]
    text = results.results[0].content
    assert "Office 10:00-17:00" in text
    assert "06:00-10:00, 17:00-24:00" in text


async def test_one_day_can_run_past_midnight(assistant_api: AssistantHarness) -> None:
    _, headers = await sign_up(assistant_api)
    saved = await assistant_api.client.put(
        f"{API}/me/day-plan/{TODAY}",
        headers=headers,
        json={"blocks": [{"label": "Movie", "start": "22:00", "end": "01:00"}]},
    )
    assert saved.status_code == 200, saved.text
    thread = await main_thread(assistant_api, headers)
    assistant_api.model.script(call("my_free_time", {"date": TODAY}), say("Late one."))

    await stream(assistant_api, headers, thread, "am I free tonight?")

    transcript = assistant_api.model.requests[-1].transcript
    [results] = [item for item in transcript if isinstance(item, ToolResults)][-1:]
    text = results.results[0].content
    assert "Movie 22:00-01:00" in text
    assert "Free: 06:00-22:00" in text


async def test_a_block_with_no_length_is_refused(assistant_api: AssistantHarness) -> None:
    _, headers = await sign_up(assistant_api)
    response = await assistant_api.client.put(
        f"{API}/me/day-plan/{TODAY}",
        headers=headers,
        json={"blocks": [{"label": "Movie", "start": "22:00", "end": "22:00"}]},
    )
    assert response.status_code == 422
    assert "same time" in response.json()["message"]
