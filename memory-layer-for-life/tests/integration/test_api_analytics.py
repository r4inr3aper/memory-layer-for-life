"""Usage events and the operator's dashboard, end to end against PostgreSQL (ADR-066)."""

import uuid
from datetime import timedelta
from typing import Any

from sqlalchemy import func, select

from app.models.analytics_event import AnalyticsEvent
from tests.integration.conftest import AssistantHarness
from tests.support.app_api import API
from tests.support.assistant import new_principal

EVENTS = f"{API}/analytics/events"
CONSOLE = f"{API}/console/analytics"
CONTEXT = {
    "install_id": "install-0001",
    "app_version": "1.0.0",
    "platform": "android",
    "os_version": "35",
    "device": "Pixel 9",
    "locale": "en-IN",
    "timezone": "Asia/Kolkata",
    "network": "wifi",
}


def event(
    name: str,
    harness: AssistantHarness,
    *,
    screen: str | None = None,
    session: str = "session-01",
    **props: Any,
) -> dict[str, Any]:
    return {
        "id": str(uuid.uuid4()),
        "name": name,
        "screen": screen,
        "props": props,
        "at": harness.clock().isoformat(),
        "session_id": session,
    }


async def send(
    harness: AssistantHarness,
    events: list[dict[str, Any]],
    headers: dict[str, str] | None = None,
    **context: str,
) -> int:
    response = await harness.client.post(
        EVENTS, json={"context": {**CONTEXT, **context}, "events": events}, headers=headers or {}
    )
    assert response.status_code == 202, response.text
    accepted: int = response.json()["accepted"]
    return accepted


async def count(harness: AssistantHarness) -> int:
    async with harness.container.session_factory() as session:
        return int(await session.scalar(select(func.count()).select_from(AnalyticsEvent)) or 0)


async def test_events_are_stored_once_signed_in_or_not(assistant_api: AssistantHarness) -> None:
    before = [event("app_open", assistant_api, cold=True)]
    headers = assistant_api.sign_in(new_principal())
    after = [event("message_sent", assistant_api, screen="chat", length="1-20", files=0)]

    assert await send(assistant_api, before) == 1
    assert await send(assistant_api, before) == 0
    assert await send(assistant_api, after, headers) == 1

    async with assistant_api.container.session_factory() as session:
        rows = (await session.scalars(select(AnalyticsEvent).order_by(AnalyticsEvent.name))).all()
    assert [(row.name, row.user_id is None) for row in rows] == [
        ("app_open", True),
        ("message_sent", False),
    ]
    assert rows[1].properties == {"length": "1-20", "files": 0}


async def test_an_event_may_not_carry_more_than_short_flat_properties(
    assistant_api: AssistantHarness,
) -> None:
    nested = event("tap", assistant_api)
    nested["props"] = {"label": {"text": "what I wrote"}}
    bad_name = event("Bad Name!", assistant_api)
    long_text = event("tap", assistant_api, label="x" * 500)

    for payload in (nested, bad_name):
        response = await assistant_api.client.post(
            EVENTS, json={"context": CONTEXT, "events": [payload]}
        )
        assert response.status_code == 422, response.text
    assert await send(assistant_api, [long_text]) == 1
    async with assistant_api.container.session_factory() as session:
        stored = await session.scalar(select(AnalyticsEvent))
    assert stored is not None and len(stored.properties["label"]) == 80


async def test_a_device_clock_far_off_is_brought_back_to_when_the_event_arrived(
    assistant_api: AssistantHarness,
) -> None:
    future = event("app_open", assistant_api)
    future["at"] = (assistant_api.clock() + timedelta(days=400)).isoformat()

    await send(assistant_api, [future])

    async with assistant_api.container.session_factory() as session:
        stored = await session.scalar(select(AnalyticsEvent))
    assert stored is not None
    assert stored.occurred_at - stored.received_at <= timedelta(minutes=5)


async def test_closing_the_account_keeps_its_events(assistant_api: AssistantHarness) -> None:
    headers = assistant_api.sign_in(new_principal())
    await send(assistant_api, [event("app_open", assistant_api)], headers)

    response = await assistant_api.client.delete(f"{API}/me", headers=headers)

    assert response.status_code in (200, 202, 204), response.text
    assert await count(assistant_api) == 1


async def test_the_dashboard_reads_people_features_funnels_and_speed(
    assistant_api: AssistantHarness,
) -> None:
    meera = assistant_api.sign_in(new_principal())
    karan = assistant_api.sign_in(new_principal())
    await send(
        assistant_api,
        [
            event("app_open", assistant_api),
            event("screen_view", assistant_api, screen="moves"),
            event(
                "move_decided",
                assistant_api,
                screen="moves",
                kind="spark",
                decision="played",
                last=False,
            ),
            event("message_sent", assistant_api, screen="chat", length="1-20"),
            event(
                "reply_finished",
                assistant_api,
                screen="chat",
                ok=True,
                first_words_ms=900,
                total_ms=4200,
                tools=1,
            ),
            event(
                "api_request",
                assistant_api,
                path="/me/today",
                method="GET",
                status=200,
                ms=180,
                ok=True,
            ),
            event(
                "api_request",
                assistant_api,
                path="/me/today",
                method="GET",
                status=0,
                ms=20000,
                ok=False,
                error_code="timeout",
            ),
            event(
                "app_error",
                assistant_api,
                where="uncaught",
                error="TypeError",
                message="x is undefined",
                frame="at Today",
            ),
        ],
        meera,
    )
    await send(
        assistant_api,
        [event("app_open", assistant_api, session="session-02")],
        karan,
        install_id="install-0002",
    )

    overview = (await assistant_api.client.get(f"{CONSOLE}/overview?days=7")).json()
    features = (await assistant_api.client.get(f"{CONSOLE}/features?days=7")).json()
    funnels = (await assistant_api.client.get(f"{CONSOLE}/funnels?days=7")).json()
    performance = (await assistant_api.client.get(f"{CONSOLE}/performance?days=7")).json()
    people = (await assistant_api.client.get(f"{CONSOLE}/people?days=7")).json()
    insights = await assistant_api.client.get(f"{CONSOLE}/insights")
    retention = await assistant_api.client.get(f"{CONSOLE}/retention")

    assert (overview["dau"], overview["series"][-1]["messages"]) == (2, 1)
    chat = next(item for item in features["features"] if item["key"] == "chat")
    assert (chat["people"], chat["adoption"]) == (1, 50.0)
    activation = next(item for item in funnels if item["title"] == "Activation")
    assert [step["people"] for step in activation["steps"]] == [2, 1, 1, 0]
    today = next(row for row in performance["requests"] if row["path"] == "/me/today")
    assert (today["calls"], today["failure_rate"]) == (2, 50.0)
    assert performance["replies"]["first_words_p50_ms"] == 900
    assert performance["errors"][0]["error"] == "TypeError"
    assert {person["messages"] for person in people} == {0, 1}
    assert insights.status_code == 200 and insights.json()
    assert retention.status_code == 200

    actor = next(person["actor"] for person in people if person["messages"] == 1)
    timeline = (await assistant_api.client.get(f"{CONSOLE}/people/{actor}/timeline")).json()
    assert len(timeline) == 8
