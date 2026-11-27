"""What the Gym tab reads and writes (ADR-077)."""

from datetime import date, timedelta
from typing import Annotated, Final

from pydantic import BaseModel, ConfigDict, Field

from app.domain.enums import WorkoutFeel
from app.domain.exercises import CATALOG
from app.domain.gym import (
    Lift,
    LoggedSet,
    Note,
    Record,
    Session,
    Target,
    Week,
    area_sets,
    build_weeks,
    session_areas,
    session_title,
    session_volume,
    sets_summary,
)
from app.services.gym import BodyTrend, DayEntry, ExerciseDetail, ExerciseEntry, GymDay, GymOverview

_MAX_LIFTS: Final = 6
_MAX_RECENT: Final = 8
_MAX_HISTORY: Final = 40
_MAX_POINTS: Final = 40
_SPARK_POINTS: Final = 12
_LISTED_NAMES: Final = 2


class WorkoutSetBody(BaseModel):
    model_config = ConfigDict(extra="forbid", from_attributes=True)

    reps: Annotated[int, Field(ge=1, le=1000)] | None = None
    weight_kg: Annotated[float, Field(ge=0, le=1000)] | None = None
    rpe: Annotated[float, Field(ge=1, le=10)] | None = None
    duration_seconds: Annotated[int, Field(ge=1, le=86400)] | None = None
    distance_m: Annotated[int, Field(ge=1, le=1000000)] | None = None


class WorkoutExerciseBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=80)
    sets: list[WorkoutSetBody] = Field(max_length=60)


class SaveDayRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    exercises: list[WorkoutExerciseBody] = Field(max_length=40)
    feel: WorkoutFeel | None = None
    note: str | None = Field(default=None, max_length=500)

    def to_entry(self) -> DayEntry:
        return DayEntry(
            exercises=tuple(
                ExerciseEntry(
                    name=exercise.name,
                    sets=tuple(
                        LoggedSet(**item.model_dump())
                        for item in exercise.sets
                        if item.reps is not None
                        or item.duration_seconds is not None
                        or item.distance_m is not None
                    ),
                )
                for exercise in self.exercises
            ),
            feel=self.feel.value if self.feel is not None else None,
            note=self.note,
        )


class BodyWeightRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    weight_kg: Annotated[float, Field(ge=20, le=400)] | None


class HeightRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    height_cm: Annotated[float, Field(ge=50, le=260)] | None


class ApiModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class TargetResponse(ApiModel):
    text: str
    why: str
    sets: int
    weight_kg: float | None
    reps: int | None
    duration_seconds: int | None
    distance_m: int | None


class IdentifiedExerciseResponse(BaseModel):
    key: str
    name: str
    measure: str
    area: str


class PointResponse(ApiModel):
    day: date
    value: float
    label: str
    order: int = Field(default=0, description="Its place in that session, counting from 0.")


class LiftResponse(BaseModel):
    key: str
    name: str
    measure: str
    points: list[PointResponse]
    best_label: str
    best_day: date
    estimated_max_kg: float | None
    change_label: str | None
    # Whether the change is an improvement, for the app to colour it.
    improving: bool | None
    last_day: date
    last_summary: str
    next: TargetResponse | None
    sessions: int
    area: str


class NoteResponse(ApiModel):
    kind: str
    title: str
    detail: str
    prompt: str
    exercise_key: str | None


class WeekDayResponse(ApiModel):
    day: date
    trained: bool
    is_today: bool


class WeekResponse(ApiModel):
    days: list[WeekDayResponse]
    sessions: int
    sets: int
    volume_kg: float
    volume_change_percent: int | None
    weeks_running: int


class WeekTotalResponse(ApiModel):
    start: date
    sessions: int
    sets: int
    volume_kg: float


class AreaResponse(BaseModel):
    area: str
    sets: int


class SessionSummary(BaseModel):
    on: date
    title: str
    summary: str
    exercises: int
    sets: int
    feel: str | None
    areas: list[str]


class BodyWeightPoint(BaseModel):
    day: date
    weight_kg: float


class BodyWeightTrend(BaseModel):
    latest_kg: float
    latest_on: date
    change_label: str | None
    points: list[BodyWeightPoint]


class GymOverviewResponse(BaseModel):
    today: date
    week: WeekResponse
    notes: list[NoteResponse]
    lifts: list[LiftResponse]
    recent: list[SessionSummary]
    total_sessions: int
    body: BodyWeightTrend | None
    height_cm: float | None
    weeks: list[WeekTotalResponse]
    areas: list[AreaResponse]


class DayExerciseResponse(BaseModel):
    key: str
    name: str
    measure: str
    area: str
    sets: list[WorkoutSetBody]
    summary: str


class RecordResponse(ApiModel):
    key: str
    name: str
    label: str


class KnownLift(BaseModel):
    key: str
    name: str
    measure: str
    area: str
    last_day: date
    last_summary: str
    next: TargetResponse | None


class CatalogExercise(BaseModel):
    key: str
    name: str
    measure: str
    group: str
    area: str


class StartResponse(BaseModel):
    on: date
    title: str
    summary: str
    keys: list[str]
    names: list[str]


class GymDayResponse(BaseModel):
    on: date
    title: str | None
    areas: list[str]
    volume_kg: float
    set_count: int
    exercises: list[DayExerciseResponse]
    feel: str | None
    note: str | None
    body_weight_kg: float | None
    records: list[RecordResponse]
    known: list[KnownLift]
    starts: list[StartResponse]
    catalog: list[CatalogExercise]


class ExerciseHistoryEntry(BaseModel):
    on: date
    summary: str
    best_label: str | None
    feel: str | None


class ExerciseDetailResponse(BaseModel):
    lift: LiftResponse
    history: list[ExerciseHistoryEntry]


def _names(session: Session) -> str:
    names = [log.name for log in session.exercises]
    shown = ", ".join(names[:_LISTED_NAMES])
    extra = len(names) - _LISTED_NAMES
    return f"{shown} +{extra}" if extra > 0 else shown


def _target(target: Target | None) -> TargetResponse | None:
    return TargetResponse.model_validate(target) if target is not None else None


def _lift(lift: Lift, *, points: int) -> LiftResponse:
    return LiftResponse(
        key=lift.key,
        name=lift.name,
        measure=lift.measure.value,
        points=[PointResponse.model_validate(point) for point in lift.points[-points:]],
        best_label=lift.best_label,
        best_day=lift.best_day,
        estimated_max_kg=lift.estimated_max_kg,
        change_label=lift.change_label,
        improving=None if lift.change_ratio is None else lift.change_ratio > 1,
        last_day=lift.last_day,
        last_summary=sets_summary(lift.last_sets),
        next=_target(lift.next),
        sessions=lift.sessions,
        area=lift.area,
    )


def _top_lifts(overview: GymOverview) -> list[Lift]:
    """The lifts that matter now: those trained most in the last eight weeks."""
    since = overview.today - timedelta(days=56)
    active = [lift for lift in overview.lifts if lift.last_day >= since]
    active.sort(
        key=lambda lift: (sum(1 for point in lift.points if point.day >= since), lift.last_day),
        reverse=True,
    )
    return active[:_MAX_LIFTS]


def _body(body: BodyTrend | None) -> BodyWeightTrend | None:
    if body is None:
        return None
    return BodyWeightTrend(
        latest_kg=body.latest_kg,
        latest_on=body.latest_on,
        change_label=body.change_label,
        points=[BodyWeightPoint(day=day, weight_kg=weight) for day, weight in body.points],
    )


def to_gym_overview(overview: GymOverview) -> GymOverviewResponse:
    week: Week = overview.week
    notes: tuple[Note, ...] = overview.notes
    return GymOverviewResponse(
        today=overview.today,
        week=WeekResponse.model_validate(week),
        notes=[NoteResponse.model_validate(note) for note in notes],
        lifts=[_lift(lift, points=_SPARK_POINTS) for lift in _top_lifts(overview)],
        recent=[
            SessionSummary(
                on=session.day,
                title=session_title(session),
                summary=_names(session),
                exercises=len(session.exercises),
                sets=session.set_count,
                feel=session.feel,
                areas=[area for area, _ in session_areas(session)],
            )
            for session in reversed(overview.sessions[-_MAX_RECENT:])
        ],
        total_sessions=len(overview.sessions),
        body=_body(overview.body),
        height_cm=overview.height_cm,
        weeks=[
            WeekTotalResponse.model_validate(item)
            for item in build_weeks(overview.sessions, overview.today)
        ],
        areas=[
            AreaResponse(area=area, sets=sets)
            for area, sets in area_sets(overview.sessions, overview.today - timedelta(days=6))
        ],
    )


def _record(record: Record) -> RecordResponse:
    return RecordResponse.model_validate(record)


def to_gym_day(day: GymDay) -> GymDayResponse:
    return GymDayResponse(
        on=day.on,
        title=day.title,
        areas=[area for area, _ in session_areas(day.current)] if day.current else [],
        volume_kg=session_volume(day.current) if day.current else 0,
        set_count=day.current.set_count if day.current else 0,
        exercises=[
            DayExerciseResponse(
                key=item.key,
                name=item.name,
                measure=item.measure.value,
                area=item.area,
                sets=[WorkoutSetBody.model_validate(entry) for entry in item.sets],
                summary=sets_summary(item.sets),
            )
            for item in day.exercises
        ],
        feel=day.feel,
        note=day.note,
        body_weight_kg=day.body_weight_kg,
        records=[_record(record) for record in day.records],
        known=[
            KnownLift(
                key=lift.key,
                name=lift.name,
                measure=lift.measure.value,
                area=lift.area,
                last_day=lift.last_day,
                last_summary=sets_summary(lift.last_sets),
                next=_target(lift.next),
            )
            for lift in day.lifts
        ],
        starts=[
            StartResponse(
                on=session.day,
                title=session_title(session),
                summary=_names(session),
                keys=[log.key for log in session.exercises],
                names=[log.name for log in session.exercises],
            )
            for session in day.starts
        ],
        catalog=[
            CatalogExercise(
                key=exercise.key,
                name=exercise.name,
                measure=exercise.measure.value,
                group=exercise.group.value,
                area=exercise.area,
            )
            for exercise in CATALOG
        ],
    )


def to_exercise_detail(detail: ExerciseDetail) -> ExerciseDetailResponse:
    points = {point.day: point for point in detail.lift.points}
    return ExerciseDetailResponse(
        lift=_lift(detail.lift, points=_MAX_POINTS),
        history=[
            ExerciseHistoryEntry(
                on=session.day,
                summary=sets_summary(log.sets),
                best_label=points[session.day].label if session.day in points else None,
                feel=session.feel,
            )
            for session, log in detail.history[:_MAX_HISTORY]
        ],
    )
