"""The Gym tab and the assistant's workout tools (ADR-077).

A day has one session, whether it was logged in the app, in chat, or in both, so a line in
chat after the gym adds to what the app already holds. All advice comes from
`app.domain.gym`: this service only stores what was done and hands it over.
"""

import uuid
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal
from typing import Final

from sqlalchemy import delete, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import selectinload

from app.core.clock import Clock, utc_now
from app.db.session import transaction
from app.domain.enums import WorkoutSource
from app.domain.errors import InvalidWorkoutError, RecordNotFoundError
from app.domain.exercises import Measure, exercise_key, find_exercise, tidy_name
from app.domain.gym import (
    MINUS,
    ExerciseLog,
    Lift,
    LoggedSet,
    Note,
    Record,
    Session,
    Week,
    build_lifts,
    build_week,
    coach,
    format_kg,
    measure_of,
    records_on,
    session_title,
    with_places,
)
from app.domain.principal import Principal
from app.models.app_user import AppUser
from app.models.workout import BodyWeight, Workout, WorkoutSet
from app.repositories.user_repository import UserRepository
from app.services.life_state import user_timezone

_MAX_SETS_A_DAY: Final = 150
_OLDEST_DAYS: Final = 3660
_BODY_WINDOW: Final = timedelta(days=90)
_BODY_CHANGE_WINDOW: Final = timedelta(days=30)
_STARTS: Final = 3


@dataclass(frozen=True, slots=True)
class ExerciseEntry:
    name: str
    sets: tuple[LoggedSet, ...]


@dataclass(frozen=True, slots=True)
class DayEntry:
    exercises: tuple[ExerciseEntry, ...]
    feel: str | None = None
    note: str | None = None


@dataclass(frozen=True, slots=True)
class BodyTrend:
    latest_kg: float
    latest_on: date
    change_label: str | None
    points: tuple[tuple[date, float], ...]


@dataclass(frozen=True, slots=True)
class GymOverview:
    today: date
    week: Week
    notes: tuple[Note, ...]
    lifts: tuple[Lift, ...]
    sessions: tuple[Session, ...]
    body: BodyTrend | None
    height_cm: float | None = None


@dataclass(frozen=True, slots=True)
class DayExercise:
    key: str
    name: str
    measure: Measure
    sets: tuple[LoggedSet, ...]
    area: str = "other"


@dataclass(frozen=True, slots=True)
class GymDay:
    on: date
    title: str | None
    exercises: tuple[DayExercise, ...]
    feel: str | None
    note: str | None
    body_weight_kg: float | None
    records: tuple[Record, ...]
    # What the logger offers: everything trained before, and the last few sessions to repeat.
    lifts: tuple[Lift, ...]
    starts: tuple[Session, ...]
    current: Session | None = None


@dataclass(frozen=True, slots=True)
class ExerciseDetail:
    lift: Lift
    history: tuple[tuple[Session, ExerciseLog], ...]


@dataclass(frozen=True, slots=True)
class SavedWorkout:
    """What the assistant is told after logging, all of it worked out here."""

    day: GymDay
    logged: tuple[Lift, ...]
    notes: tuple[Note, ...]


class GymService:
    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        *,
        default_timezone: str,
        clock: Clock = utc_now,
    ) -> None:
        self._session_factory = session_factory
        self._default_timezone = default_timezone
        self._clock = clock

    async def _today(self, session: AsyncSession, principal: Principal) -> date:
        user = await UserRepository(session).get(principal.id)
        return self._clock().astimezone(user_timezone(user, self._default_timezone)).date()

    async def _sessions(self, session: AsyncSession, principal: Principal) -> tuple[Session, ...]:
        rows = await session.scalars(
            select(Workout)
            .where(Workout.user_id == principal.id)
            .options(selectinload(Workout.sets))
            .order_by(Workout.performed_on)
        )
        return tuple(_to_session(row) for row in rows if row.sets)

    async def _body_weights(self, session: AsyncSession, principal: Principal) -> list[BodyWeight]:
        rows = await session.scalars(
            select(BodyWeight)
            .where(BodyWeight.user_id == principal.id)
            .order_by(BodyWeight.measured_on)
        )
        return list(rows)

    async def overview(self, principal: Principal) -> GymOverview:
        async with self._session_factory() as session:
            user = await UserRepository(session).get(principal.id)
            today = self._clock().astimezone(user_timezone(user, self._default_timezone)).date()
            sessions = await self._sessions(session, principal)
            weights = await self._body_weights(session, principal)
        height = user.height_cm if user is not None else None
        lifts = build_lifts(sessions)
        return GymOverview(
            today=today,
            week=build_week(sessions, today),
            notes=tuple(coach(sessions, lifts, today)),
            lifts=tuple(lifts),
            sessions=sessions,
            body=_body_trend(weights),
            height_cm=float(height) if height is not None else None,
        )

    async def day(self, principal: Principal, on: date) -> GymDay:
        async with self._session_factory() as session:
            return await self._day(session, principal, on)

    async def _day(self, session: AsyncSession, principal: Principal, on: date) -> GymDay:
        sessions = await self._sessions(session, principal)
        row = await session.scalar(
            select(Workout).where(Workout.user_id == principal.id, Workout.performed_on == on)
        )
        weight = await session.scalar(
            select(BodyWeight.weight_kg).where(
                BodyWeight.user_id == principal.id, BodyWeight.measured_on == on
            )
        )
        current = next((item for item in sessions if item.day == on), None)
        earlier = [item for item in sessions if item.day < on]
        known = build_lifts(earlier)
        return GymDay(
            on=on,
            title=session_title(current) if current is not None else None,
            exercises=_day_exercises(current),
            feel=row.feel if row is not None else None,
            note=row.note if row is not None else None,
            body_weight_kg=float(weight) if weight is not None else None,
            records=tuple(records_on(sessions, on)),
            lifts=tuple(known),
            starts=_starts(earlier),
            current=current,
        )

    async def exercise(self, principal: Principal, key: str) -> ExerciseDetail:
        async with self._session_factory() as session:
            sessions = await self._sessions(session, principal)
        wanted = exercise_key(key)
        found = find_exercise(key)
        keys = {wanted} | ({found.key} if found is not None else set())
        lift = next((item for item in build_lifts(sessions) if item.key in keys), None)
        if lift is None:
            raise RecordNotFoundError("Exercise", key)
        history = tuple(
            (item, log)
            for item in reversed(sessions)
            for log in item.exercises
            if log.key == lift.key
        )
        return ExerciseDetail(lift=lift, history=history)

    async def save_day(self, principal: Principal, on: date, entry: DayEntry) -> GymDay:
        """Replaces the day with what the logger holds. A day with no sets is no workout."""
        rows = _rows(entry.exercises)
        async with transaction(self._session_factory) as session:
            self._check(await self._today(session, principal), on, len(rows))
            if not rows:
                await session.execute(
                    delete(Workout).where(
                        Workout.user_id == principal.id, Workout.performed_on == on
                    )
                )
                return await self._day(session, principal, on)
            workout = await self._workout(session, principal, on, WorkoutSource.APP)
            await session.execute(delete(WorkoutSet).where(WorkoutSet.workout_id == workout.id))
            workout.feel = entry.feel
            workout.note = _clean_note(entry.note)
            session.add_all(_set_rows(workout, principal.id, rows, start=0))
            await session.flush()
            session.expire_all()
            return await self._day(session, principal, on)

    async def log_from_chat(
        self,
        principal: Principal,
        *,
        on: date | None,
        entry: DayEntry,
        replace: bool,
        body_weight_kg: float | None,
        height_cm: float | None = None,
    ) -> SavedWorkout:
        """Adds to the day. With ``replace``, the exercises named lose their earlier sets
        that day first, which is how a correction in chat works."""
        rows = _rows(entry.exercises)
        async with transaction(self._session_factory) as session:
            today = await self._today(session, principal)
            day = on or today
            if rows:
                workout = await self._workout(session, principal, day, WorkoutSource.CHAT)
                existing = list(
                    await session.scalars(
                        select(WorkoutSet).where(WorkoutSet.workout_id == workout.id)
                    )
                )
                keys = {exercise_key_of(row) for row in rows}
                if replace:
                    await session.execute(
                        delete(WorkoutSet).where(
                            WorkoutSet.workout_id == workout.id,
                            WorkoutSet.exercise_key.in_(keys),
                        )
                    )
                    existing = [row for row in existing if row.exercise_key not in keys]
                self._check(today, day, len(existing) + len(rows))
                start = max((row.position for row in existing), default=-1) + 1
                session.add_all(_set_rows(workout, principal.id, rows, start=start))
                if entry.feel is not None:
                    workout.feel = entry.feel
                if entry.note:
                    workout.note = _clean_note(entry.note)
            else:
                self._check(today, day, 0)
            if body_weight_kg is not None:
                await self._set_body_weight(session, principal, day, body_weight_kg)
            if height_cm is not None:
                await session.execute(
                    update(AppUser)
                    .where(AppUser.id == principal.id)
                    .values(height_cm=_decimal(height_cm))
                )
            await session.flush()
            session.expire_all()
            saved = await self._day(session, principal, day)
            sessions = await self._sessions(session, principal)
        lifts = build_lifts(sessions)
        logged_keys = {item.key for item in saved.exercises}
        return SavedWorkout(
            day=saved,
            logged=tuple(lift for lift in lifts if lift.key in logged_keys),
            notes=tuple(coach(sessions, lifts, today)),
        )

    async def delete_day(self, principal: Principal, on: date) -> None:
        async with transaction(self._session_factory) as session:
            await session.execute(
                delete(Workout).where(Workout.user_id == principal.id, Workout.performed_on == on)
            )

    async def record_body_weight(
        self, principal: Principal, on: date, weight_kg: float | None
    ) -> None:
        async with transaction(self._session_factory) as session:
            self._check(await self._today(session, principal), on, 0)
            if weight_kg is None:
                await session.execute(
                    delete(BodyWeight).where(
                        BodyWeight.user_id == principal.id, BodyWeight.measured_on == on
                    )
                )
                return
            await self._set_body_weight(session, principal, on, weight_kg)

    async def set_height(self, principal: Principal, height_cm: float | None) -> None:
        async with transaction(self._session_factory) as session:
            await session.execute(
                update(AppUser)
                .where(AppUser.id == principal.id)
                .values(height_cm=_decimal(height_cm))
            )

    async def _set_body_weight(
        self, session: AsyncSession, principal: Principal, on: date, weight_kg: float
    ) -> None:
        amount = Decimal(str(round(weight_kg, 2)))
        statement = insert(BodyWeight).values(
            user_id=principal.id, measured_on=on, weight_kg=amount
        )
        await session.execute(
            statement.on_conflict_do_update(
                constraint="uq_body_weights_user_id_measured_on",
                set_={"weight_kg": amount, "updated_at": self._clock()},
            )
        )

    async def _workout(
        self, session: AsyncSession, principal: Principal, on: date, source: WorkoutSource
    ) -> Workout:
        await session.execute(
            insert(Workout)
            .values(user_id=principal.id, performed_on=on, source=source.value)
            .on_conflict_do_nothing(constraint="uq_workouts_user_id_performed_on")
        )
        workout = await session.scalar(
            select(Workout)
            .where(Workout.user_id == principal.id, Workout.performed_on == on)
            .with_for_update()
        )
        assert workout is not None  # inserted just above, or already there
        return workout

    def _check(self, today: date, on: date, sets: int) -> None:
        # A day ahead is allowed: the phone and the server can disagree about midnight.
        if on > today + timedelta(days=1):
            raise InvalidWorkoutError("That date is still to come.")
        if on < today - timedelta(days=_OLDEST_DAYS):
            raise InvalidWorkoutError("That date is too long ago to record.")
        if sets > _MAX_SETS_A_DAY:
            raise InvalidWorkoutError(f"A day can hold at most {_MAX_SETS_A_DAY} sets.")


@dataclass(frozen=True, slots=True)
class _NewSet:
    key: str
    name: str
    item: LoggedSet


def exercise_key_of(row: _NewSet) -> str:
    return row.key


def _rows(exercises: Sequence[ExerciseEntry]) -> list[_NewSet]:
    rows: list[_NewSet] = []
    for exercise in exercises:
        found = find_exercise(exercise.name)
        key = found.key if found is not None else exercise_key(exercise.name)
        if not key:
            continue
        name = found.name if found is not None else tidy_name(exercise.name)
        rows.extend(_NewSet(key, name, item) for item in exercise.sets)
    return rows


def _set_rows(
    workout: Workout, user_id: uuid.UUID, rows: Sequence[_NewSet], *, start: int
) -> list[WorkoutSet]:
    return [
        WorkoutSet(
            workout_id=workout.id,
            user_id=user_id,
            position=start + index,
            exercise_key=row.key,
            exercise_name=row.name,
            reps=row.item.reps,
            weight_kg=_decimal(row.item.weight_kg),
            rpe=_decimal(row.item.rpe),
            duration_seconds=row.item.duration_seconds,
            distance_m=row.item.distance_m,
        )
        for index, row in enumerate(rows)
    ]


def _decimal(value: float | None) -> Decimal | None:
    return Decimal(str(round(value, 2))) if value is not None else None


def _clean_note(note: str | None) -> str | None:
    text = " ".join((note or "").split())
    return text[:500] or None


def _current_key(name: str) -> str:
    """A set is read under what its name means now, not the key it was stored with. Matching
    improves over time ("dumbell" became "dumbbell"), and old sets must follow, or a lift
    splits in two and links to the old spelling find nothing."""
    found = find_exercise(name)
    return found.key if found is not None else exercise_key(name)


def _current_name(name: str) -> str:
    found = find_exercise(name)
    return found.name if found is not None else name


def _to_session(row: Workout) -> Session:
    grouped: dict[str, list[WorkoutSet]] = defaultdict(list)
    for item in row.sets:
        grouped[_current_key(item.exercise_name)].append(item)
    return Session(
        day=row.performed_on,
        feel=row.feel,
        exercises=with_places(
            ExerciseLog(
                key=key,
                name=_current_name(items[0].exercise_name),
                sets=tuple(
                    LoggedSet(
                        reps=item.reps,
                        weight_kg=float(item.weight_kg) if item.weight_kg is not None else None,
                        rpe=float(item.rpe) if item.rpe is not None else None,
                        duration_seconds=item.duration_seconds,
                        distance_m=item.distance_m,
                    )
                    for item in items
                ),
            )
            for key, items in grouped.items()
        ),
    )


def _day_exercises(session: Session | None) -> tuple[DayExercise, ...]:
    if session is None:
        return ()
    return tuple(
        DayExercise(
            key=log.key,
            name=log.name,
            measure=measure_of(find_exercise(log.name), log.sets),
            sets=log.sets,
            area=_area_of(log.name),
        )
        for log in session.exercises
    )


def _area_of(name: str) -> str:
    found = find_exercise(name)
    return found.area if found is not None else "other"


def _starts(sessions: Sequence[Session]) -> tuple[Session, ...]:
    """The last few sessions that differ from one another, to start today from."""
    found: list[Session] = []
    seen: set[frozenset[str]] = set()
    for session in reversed(sessions):
        keys = frozenset(log.key for log in session.exercises)
        if keys in seen:
            continue
        seen.add(keys)
        found.append(session)
        if len(found) == _STARTS:
            break
    return tuple(found)


def _body_trend(rows: Sequence[BodyWeight]) -> BodyTrend | None:
    if not rows:
        return None
    latest = rows[-1]
    window = [row for row in rows if row.measured_on >= latest.measured_on - _BODY_WINDOW]
    compare = [
        row
        for row in rows
        if row.measured_on >= latest.measured_on - _BODY_CHANGE_WINDOW and row is not latest
    ]
    change: str | None = None
    if compare:
        amount = float(latest.weight_kg) - float(compare[0].weight_kg)
        sign = "+" if amount >= 0 else MINUS
        change = f"{sign}{format_kg(abs(round(amount, 1)))} kg"
    return BodyTrend(
        latest_kg=float(latest.weight_kg),
        latest_on=latest.measured_on,
        change_label=change,
        points=tuple((row.measured_on, float(row.weight_kg)) for row in window),
    )
