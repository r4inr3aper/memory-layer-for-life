"""Reading a calendar event back from the text the sync wrote."""

from datetime import date, datetime, time
from zoneinfo import ZoneInfo

from app.services.source_sync import CalendarEvent, event_memory
from app.services.usual_week import DayEvent, read_event

UTC = ZoneInfo("UTC")


def _event(start: datetime | date, location: str | None = None) -> str:
    event = CalendarEvent(
        id="1", summary="Dentist (new clinic)", start=start, location=location, updated="x"
    )
    return event_memory(event, UTC)[0]


def test_a_timed_event_reads_back_with_its_start() -> None:
    text = _event(datetime(2026, 11, 3, 14, 30, tzinfo=UTC), "Room 2")
    assert read_event(text) == DayEvent("Dentist (new clinic)", time(14, 30))


def test_an_all_day_event_has_no_start() -> None:
    assert read_event(_event(date(2026, 11, 3))) == DayEvent("Dentist (new clinic)", None)


def test_other_text_is_not_an_event() -> None:
    assert read_event("Call the dentist at 14:30") is None


def test_an_event_near_midnight_stays_inside_the_day() -> None:
    block = DayEvent("Late call", time(23, 30)).as_block()
    assert block is not None
    assert block.ends_at == time(23, 59)
