"""The arithmetic of training (ADR-077): what was lifted, whether it is going up, and what
to do next.

Everything a person reads about their training is worked out here, from the sets they
logged, with no model. The assistant is handed these results and may only explain them, so
a personal best or a plateau is never something it imagined.

Progress on a lift is one number per session: for weights the estimated one-rep max (Epley,
weight x (1 + reps / 30)), which makes 80 x 8 and 90 x 5 comparable. The next target is
double progression: reach the top of the rep range on every working set, then add the
smallest jump the gym offers.
"""

from collections import Counter, defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, replace
from datetime import date, timedelta
from statistics import median, median_low
from typing import Final

from app.domain.enums import WorkoutFeel
from app.domain.exercises import AREAS, Exercise, Group, Measure, find_exercise

# Sets at this share of the day's top weight are working sets; lighter ones are warm-ups.
_WORK_RATIO: Final = 0.95
# Beyond this many reps the estimate stops meaning much; more reps stop raising it.
_ESTIMATE_REP_CAP: Final = 15
_ADDED_KG_PER_REP: Final = 2.5
_HARD_RPE: Final = 9.5
_BODY_REPS_BEFORE_WEIGHT: Final = 15
_HOLD_STEP_SECONDS: Final = 5

# The marks a person reads: a times sign, a range, and a true minus.
TIMES: Final = "\u00d7"
EN_DASH: Final = "\u2013"
MINUS: Final = "\u2212"

MAX_NOTES: Final = 3
# A day is called Chest when this share of its sets was chest.
_ONE_AREA_SHARE: Final = 0.7
_COMEBACK_DAYS: Final = 10
_DAYS_WITHOUT_REST: Final = 6
_ROUGH_IN_A_ROW: Final = 3
_PLATEAU_WINDOW: Final = timedelta(days=42)
_PLATEAU_SESSIONS: Final = 4
_PLATEAU_RECENT: Final = 3
_PLATEAU_MIN_DAYS: Final = 14
_PLATEAU_GAIN: Final = 1.01
_DIP_RATIO: Final = 0.95
_RECENT: Final = timedelta(days=14)
_BALANCE_MIN_SETS: Final = 10
_BALANCE_RATIO: Final = 1.5
_GAP_MIN_SESSIONS: Final = 3
_WEEKLY_MUSCLE_SETS: Final = 10
_LOW_MUSCLE_SETS: Final = 6
_LOW_VOLUME_MIN_SESSIONS: Final = 3
_LOW_VOLUME_MUSCLES: Final = ("chest", "back", "quads")
_PROGRESS_WINDOW: Final = timedelta(days=56)
_PROGRESS_GAIN: Final = 1.03
_NO_CHANGE: Final = frozenset({"0 kg", "0 reps", "0 s", "0 min"})
# Places in a session, counting from 0. Done this much later than usual, a weaker day says
# more about tired muscles than about the lift.
_LATER_BY: Final = 2
_ORDER_WINDOW: Final = timedelta(days=84)
_ORDER_EARLY: Final = 1
_ORDER_LATE: Final = 3
_ORDER_MIN_EACH: Final = 2
_ORDER_GAIN: Final = 1.05
_PLACES: Final = ("first", "second", "third", "fourth", "fifth", "sixth")


@dataclass(frozen=True, slots=True)
class LoggedSet:
    reps: int | None = None
    weight_kg: float | None = None
    rpe: float | None = None
    duration_seconds: int | None = None
    distance_m: int | None = None


@dataclass(frozen=True, slots=True)
class ExerciseLog:
    key: str
    name: str
    sets: tuple[LoggedSet, ...]
    # Its place in the session, counting from 0: the last exercise has less left in the tank.
    order: int = 0


@dataclass(frozen=True, slots=True)
class Session:
    day: date
    feel: str | None
    exercises: tuple[ExerciseLog, ...]

    @property
    def set_count(self) -> int:
        return sum(len(exercise.sets) for exercise in self.exercises)


@dataclass(frozen=True, slots=True)
class Target:
    """What to aim for next, in words and as numbers the logger can fill in."""

    text: str
    why: str
    sets: int
    weight_kg: float | None = None
    reps: int | None = None
    duration_seconds: int | None = None
    distance_m: int | None = None


@dataclass(frozen=True, slots=True)
class Point:
    day: date
    value: float
    label: str
    order: int = 0


@dataclass(frozen=True, slots=True)
class Lift:
    key: str
    name: str
    measure: Measure
    group: Group
    points: tuple[Point, ...]
    best_label: str
    best_day: date
    estimated_max_kg: float | None
    change_label: str | None
    change_ratio: float | None
    last_day: date
    last_sets: tuple[LoggedSet, ...]
    next: Target | None
    sessions: int
    area: str = "other"


@dataclass(frozen=True, slots=True)
class Note:
    """One piece of advice: what to do, and why, from the numbers."""

    kind: str
    title: str
    detail: str
    prompt: str
    exercise_key: str | None = None


@dataclass(frozen=True, slots=True)
class Record:
    key: str
    name: str
    label: str


@dataclass(frozen=True, slots=True)
class WeekDay:
    day: date
    trained: bool
    is_today: bool


@dataclass(frozen=True, slots=True)
class WeekTotal:
    start: date
    sessions: int
    sets: int
    volume_kg: float


@dataclass(frozen=True, slots=True)
class Week:
    days: tuple[WeekDay, ...]
    sessions: int
    sets: int
    volume_kg: float
    # Against the same days of last week, so a Tuesday is not compared with a whole week.
    volume_change_percent: int | None
    weeks_running: int


def format_kg(value: float) -> str:
    return f"{round(value, 2):g}"


def _minutes(seconds: int) -> str:
    return f"{round(seconds / 60):g}"


def _distance(meters: int) -> str:
    return f"{round(meters / 1000, 2):g}"


def set_label(item: LoggedSet) -> str:
    if item.reps is not None and item.weight_kg:
        return f"{format_kg(item.weight_kg)} kg {TIMES} {item.reps}"
    if item.reps is not None:
        return f"{item.reps} reps"
    parts = []
    if item.duration_seconds is not None:
        parts.append(
            f"{_minutes(item.duration_seconds)} min"
            if item.duration_seconds >= 120
            else f"{item.duration_seconds} s"
        )
    if item.distance_m is not None:
        parts.append(f"{_distance(item.distance_m)} km")
    return " · ".join(parts)


def sets_summary(sets: Sequence[LoggedSet]) -> str:
    """'80 kg x 8, 8, 6' when the weight is the same; each set in full when it is not."""
    weights = {item.weight_kg for item in sets}
    reps = [item.reps for item in sets]
    if len(sets) > 1 and len(weights) == 1 and None not in reps:
        weight = next(iter(weights))
        joined = ", ".join(str(rep) for rep in reps)
        return f"{format_kg(weight)} kg {TIMES} {joined}" if weight else f"{joined} reps"
    return ", ".join(set_label(item) for item in sets)


def estimated_max(weight_kg: float, reps: int) -> float:
    if reps <= 1:
        return weight_kg
    return weight_kg * (1 + min(reps, _ESTIMATE_REP_CAP) / 30)


def measure_of(found: Exercise | None, sets: Iterable[LoggedSet]) -> Measure:
    """The catalogue's word for it, or what the sets themselves show for a new exercise."""
    if found is not None and not found.inferred:
        return found.measure
    logged = list(sets)
    if any(item.distance_m is not None for item in logged):
        return Measure.CARDIO
    if any(item.reps is None and item.duration_seconds is not None for item in logged):
        longest = max((item.duration_seconds or 0) for item in logged)
        return Measure.CARDIO if longest >= 300 else Measure.TIME
    if any(item.weight_kg for item in logged):
        return Measure.WEIGHT
    return Measure.BODY


def _score(measure: Measure, sets: Sequence[LoggedSet]) -> tuple[float, LoggedSet] | None:
    """A session's one number for a lift, and the set that earned it."""
    if measure is Measure.CARDIO:
        total = sum(item.duration_seconds or 0 for item in sets)
        return (
            (total / 60, max(sets, key=lambda item: item.duration_seconds or 0)) if total else None
        )
    if measure is Measure.TIME:
        timed = [item for item in sets if item.duration_seconds]
        if not timed:
            return None
        best = max(timed, key=lambda item: item.duration_seconds or 0)
        return float(best.duration_seconds or 0), best
    with_reps = [item for item in sets if item.reps]
    if not with_reps:
        return None
    if measure is Measure.BODY:
        best = max(
            with_reps, key=lambda item: (item.reps or 0) + (item.weight_kg or 0) / _ADDED_KG_PER_REP
        )
        return (best.reps or 0) + (best.weight_kg or 0) / _ADDED_KG_PER_REP, best
    weighted = [item for item in with_reps if item.weight_kg]
    if not weighted:
        return None
    best = max(weighted, key=lambda item: estimated_max(item.weight_kg or 0, item.reps or 0))
    return estimated_max(best.weight_kg or 0, best.reps or 0), best


def _step_up(weight: float, step: float) -> float:
    return round((weight + step) * 2) / 2


def _round_to_step(weight: float, step: float) -> float:
    return round(round(weight / step) * step, 2)


def _rep_range(reps: int) -> tuple[int, int]:
    if reps <= 5:
        return 3, 5
    if reps <= 8:
        return 6, 8
    if reps <= 12:
        return 8, 12
    return 12, 20


def next_target(
    measure: Measure, sets: Sequence[LoggedSet], *, step_kg: float, rough: bool
) -> Target | None:
    if measure is Measure.CARDIO:
        return _next_cardio(sets)
    if measure is Measure.TIME:
        timed = [item.duration_seconds for item in sets if item.duration_seconds]
        if not timed:
            return None
        goal = max(timed) + _HOLD_STEP_SECONDS
        return Target(
            text=f"{goal} s",
            why=f"Your longest was {max(timed)} s.",
            sets=len(timed),
            duration_seconds=goal,
        )
    if measure is Measure.BODY:
        return _next_body(sets, step_kg)
    return _next_weight(sets, step_kg=step_kg, rough=rough)


def _next_weight(sets: Sequence[LoggedSet], *, step_kg: float, rough: bool) -> Target | None:
    weighted = [item for item in sets if item.weight_kg and item.reps]
    if not weighted:
        return None
    top = max(item.weight_kg or 0 for item in weighted)
    work = [item for item in weighted if (item.weight_kg or 0) >= top * _WORK_RATIO]
    reps = [item.reps or 0 for item in work]
    low, high = _rep_range(reps[0])
    last_set_hard = (work[-1].rpe or 0) >= _HARD_RPE
    done = ", ".join(str(rep) for rep in reps)
    if min(reps) >= high and not rough and not last_set_hard:
        goal = _step_up(top, step_kg)
        return Target(
            text=f"{format_kg(goal)} kg {TIMES} {low}{EN_DASH}{high}",
            why=f"You got {high} on every set at {format_kg(top)} kg.",
            sets=len(work),
            weight_kg=goal,
            reps=low,
        )
    if rough or last_set_hard:
        why = "It was a hard one last time, so match it before adding anything."
        goal_reps = max(reps)
    else:
        count = "both" if len(work) == 2 else f"all {len(work)}"
        why = (
            f"Last time: {done}. Get {high} on {count} sets, then add weight."
            if len(work) > 1
            else f"Last time you got {reps[0]}. Get {high}, then add weight."
        )
        goal_reps = high
    return Target(
        text=f"{format_kg(top)} kg {TIMES} {goal_reps}",
        why=why,
        sets=len(work),
        weight_kg=top,
        reps=goal_reps,
    )


def _next_body(sets: Sequence[LoggedSet], step_kg: float) -> Target | None:
    with_reps = [item for item in sets if item.reps]
    if not with_reps:
        return None
    reps = [item.reps or 0 for item in with_reps]
    added = max(item.weight_kg or 0 for item in with_reps)
    if not added and min(reps) >= _BODY_REPS_BEFORE_WEIGHT:
        return Target(
            text=f"+{format_kg(step_kg)} kg {TIMES} 8",
            why=f"{min(reps)} reps on every set is plenty. Add a little weight.",
            sets=len(with_reps),
            weight_kg=step_kg,
            reps=8,
        )
    goal = max(reps) + 1
    return Target(
        text=f"{goal} reps" + (f" with +{format_kg(added)} kg" if added else ""),
        why=f"Your best set was {max(reps)}. One more.",
        sets=len(with_reps),
        weight_kg=added or None,
        reps=goal,
    )


def _next_cardio(sets: Sequence[LoggedSet]) -> Target | None:
    seconds = sum(item.duration_seconds or 0 for item in sets)
    meters = sum(item.distance_m or 0 for item in sets)
    if meters and seconds:
        return Target(
            text=f"{_distance(meters)} km in under {_minutes(seconds)} min",
            why="Same distance, a little quicker.",
            sets=1,
            duration_seconds=seconds,
            distance_m=meters,
        )
    if seconds:
        goal = int(seconds * 1.1 / 60 + 0.999) * 60
        return Target(
            text=f"{_minutes(goal)} min",
            why=f"Last time was {_minutes(seconds)} min.",
            sets=1,
            duration_seconds=goal,
        )
    return None


def _change_label(measure: Measure, change: float) -> str:
    sign = "+" if change >= 0 else MINUS
    amount = abs(change)
    if measure is Measure.WEIGHT:
        return f"{sign}{format_kg(round(amount * 2) / 2)} kg"
    if measure is Measure.BODY:
        return f"{sign}{round(amount):g} reps"
    if measure is Measure.TIME:
        return f"{sign}{round(amount):g} s"
    return f"{sign}{round(amount):g} min"


def build_lifts(sessions: Sequence[Session]) -> list[Lift]:
    """Each exercise ever logged, most recently trained first. Sessions run oldest first."""
    by_key: dict[str, list[tuple[Session, ExerciseLog]]] = defaultdict(list)
    for session in sessions:
        for log in session.exercises:
            by_key[log.key].append((session, log))
    lifts = []
    for key, entries in by_key.items():
        last_session, last = entries[-1]
        found = find_exercise(last.name)
        measure = measure_of(found, (item for _, log in entries for item in log.sets))
        points: list[Point] = []
        best: tuple[float, LoggedSet, date] | None = None
        for session, log in entries:
            scored = _score(measure, log.sets)
            if scored is None:
                continue
            value, top = scored
            points.append(Point(session.day, round(value, 1), set_label(top), log.order))
            if best is None or value > best[0]:
                best = (value, top, session.day)
        if best is None:
            continue
        change_label: str | None = None
        change_ratio: float | None = None
        if len(points) >= 2:
            start = points[-1].day - _PROGRESS_WINDOW
            first = next(point for point in points if point.day >= start)
            if first is not points[-1] and first.value > 0:
                change_label = _change_label(measure, points[-1].value - first.value)
                change_ratio = points[-1].value / first.value
                # "+0 kg" says nothing a flat line does not.
                if change_label[1:] in _NO_CHANGE:
                    change_label = None
        lifts.append(
            Lift(
                key=key,
                name=found.name if found is not None else last.name,
                measure=measure,
                group=found.group if found is not None else _custom_group(measure),
                points=tuple(points),
                best_label=set_label(best[1]),
                best_day=best[2],
                estimated_max_kg=round(best[0], 1) if measure is Measure.WEIGHT else None,
                change_label=change_label,
                change_ratio=change_ratio,
                last_day=last_session.day,
                last_sets=last.sets,
                next=next_target(
                    measure,
                    last.sets,
                    step_kg=found.step_kg if found is not None else 2.5,
                    rough=last_session.feel == WorkoutFeel.ROUGH,
                ),
                sessions=len(entries),
                area=found.area if found is not None else _custom_area(measure),
            )
        )
    lifts.sort(key=lambda lift: (lift.last_day, lift.sessions), reverse=True)
    return lifts


def _custom_area(measure: Measure) -> str:
    return "cardio" if measure is Measure.CARDIO else "other"


def _custom_group(measure: Measure) -> Group:
    return Group.CARDIO if measure is Measure.CARDIO else Group.OTHER


def records_on(sessions: Sequence[Session], day: date) -> list[Record]:
    """Personal bests set on a day. A first attempt is not a record: there is nothing to beat."""
    lifts = {lift.key: lift for lift in build_lifts(sessions)}
    records = []
    for session in sessions:
        if session.day != day:
            continue
        for log in session.exercises:
            lift = lifts.get(log.key)
            if lift is None or lift.measure is Measure.CARDIO:
                continue
            today = [point for point in lift.points if point.day == day]
            before = [point.value for point in lift.points if point.day < day]
            if today and before and today[0].value > max(before):
                records.append(Record(log.key, lift.name, today[0].label))
    return records


def build_week(sessions: Sequence[Session], today: date) -> Week:
    monday = today - timedelta(days=today.weekday())
    by_day = {session.day: session for session in sessions}
    days = tuple(
        WeekDay(
            monday + timedelta(days=offset),
            monday + timedelta(days=offset) in by_day,
            monday + timedelta(days=offset) == today,
        )
        for offset in range(7)
    )
    this_week = [session for session in sessions if monday <= session.day <= today]
    last_monday = monday - timedelta(days=7)
    same_days_last_week = [
        session for session in sessions if last_monday <= session.day <= today - timedelta(days=7)
    ]
    volume = _volume(this_week)
    before = _volume(same_days_last_week)
    return Week(
        days=days,
        sessions=len(this_week),
        sets=sum(session.set_count for session in this_week),
        volume_kg=round(volume),
        volume_change_percent=round((volume - before) / before * 100) if before > 0 else None,
        weeks_running=_weeks_running(sessions, monday),
    )


def _volume(sessions: Iterable[Session]) -> float:
    return sum(
        (item.weight_kg or 0) * (item.reps or 0) * _hands(log)
        for session in sessions
        for log in session.exercises
        for item in log.sets
    )


def _hands(log: ExerciseLog) -> int:
    found = find_exercise(log.name)
    return 2 if found is not None and found.paired else 1


def _weeks_running(sessions: Sequence[Session], monday: date) -> int:
    trained = {session.day - timedelta(days=session.day.weekday()) for session in sessions}
    start = monday if monday in trained else monday - timedelta(days=7)
    count = 0
    while start - timedelta(days=7 * count) in trained:
        count += 1
    return count


def session_title(session: Session) -> str:
    """A name for the day from what it trained: Chest when nearly all of it was chest,
    else Push, Pull, Legs, Upper, or Full body."""
    areas = session_areas(session)
    if areas:
        top, sets = areas[0]
        total = sum(count for _, count in areas)
        if top in AREAS and sets / total >= _ONE_AREA_SHARE:
            return top.capitalize()
    groups: Counter[Group] = Counter()
    for log in session.exercises:
        found = find_exercise(log.name)
        groups[found.group if found is not None else Group.OTHER] += len(log.sets)
    worked = {group for group, sets in groups.items() if sets and group is not Group.CORE}
    named = worked - {Group.OTHER}
    if not named:
        return "Core" if groups.get(Group.CORE) and not worked else "Session"
    if named == {Group.CARDIO}:
        return "Cardio"
    named.discard(Group.CARDIO)
    if named == {Group.PUSH}:
        return "Push"
    if named == {Group.PULL}:
        return "Pull"
    if named == {Group.LEGS}:
        return "Legs"
    if named == {Group.PUSH, Group.PULL}:
        return "Upper"
    return "Full body"


def session_areas(session: Session) -> list[tuple[str, int]]:
    """What a session trained, most sets first."""
    counts: Counter[str] = Counter()
    for log in session.exercises:
        found = find_exercise(log.name)
        counts[found.area if found is not None else "other"] += len(log.sets)
    return counts.most_common()


def area_sets(sessions: Sequence[Session], since: date) -> list[tuple[str, int]]:
    """Sets for each part of the body since a day, in a fixed order, untrained ones too."""
    counts: Counter[str] = Counter()
    for session in sessions:
        if session.day >= since:
            counts.update(dict(session_areas(session)))
    return [(area, counts[area]) for area in AREAS]


def build_weeks(sessions: Sequence[Session], today: date, *, count: int = 8) -> list[WeekTotal]:
    """The last weeks, oldest first, this one included."""
    monday = today - timedelta(days=today.weekday())
    totals = []
    for offset in range(count - 1, -1, -1):
        start = monday - timedelta(days=7 * offset)
        inside = [item for item in sessions if start <= item.day < start + timedelta(days=7)]
        totals.append(
            WeekTotal(
                start=start,
                sessions=len(inside),
                sets=sum(item.set_count for item in inside),
                volume_kg=round(_volume(inside)),
            )
        )
    return totals


def session_volume(session: Session) -> float:
    return round(_volume([session]))


def _sets_since(sessions: Sequence[Session], since: date) -> list[tuple[ExerciseLog, Exercise]]:
    known = []
    for session in sessions:
        if session.day < since:
            continue
        for log in session.exercises:
            found = find_exercise(log.name)
            if found is not None:
                known.append((log, found))
    return known


def coach(sessions: Sequence[Session], lifts: Sequence[Lift], today: date) -> list[Note]:
    """What to do about the numbers, most pressing first, at most ``MAX_NOTES``. Recovery
    comes before progress: advice to add weight is no use to someone who needs a day off."""
    if not sessions:
        return []
    candidates: list[Note] = [
        *_recovery_notes(sessions, today),
        *_lift_notes(lifts, today),
        *_balance_notes(sessions, today),
        *_order_notes(lifts, today),
        *_progress_notes(lifts, today),
    ]
    seen: set[str] = set()
    notes = []
    for note in candidates:
        if note.kind in seen:
            continue
        seen.add(note.kind)
        notes.append(note)
    return notes[:MAX_NOTES]


def _recovery_notes(sessions: Sequence[Session], today: date) -> list[Note]:
    notes = []
    gap = (today - sessions[-1].day).days
    if gap >= _COMEBACK_DAYS and len(sessions) >= 2:
        notes.append(
            Note(
                "comeback",
                "Ease back in",
                f"{gap} days since your last session. Start at about 90% of your usual "
                "weights and build back over two sessions.",
                f"I haven't trained in {gap} days. How should I start back?",
            )
        )
    days = {session.day for session in sessions}
    run = 0
    cursor = today if today in days else today - timedelta(days=1)
    while cursor - timedelta(days=run) in days:
        run += 1
    if run >= _DAYS_WITHOUT_REST:
        notes.append(
            Note(
                "no_rest",
                "Take a rest day",
                f"{run} days in a row. Muscle is built on the days off, so take one before "
                "your next session.",
                f"I've trained {run} days in a row. Should I rest?",
            )
        )
    latest = sessions[-_ROUGH_IN_A_ROW:]
    if len(latest) == _ROUGH_IN_A_ROW and all(item.feel == WorkoutFeel.ROUGH for item in latest):
        notes.append(
            Note(
                "rough",
                "Take a lighter week",
                f"Your last {_ROUGH_IN_A_ROW} sessions felt rough. Keep the weights and do one "
                "set fewer of each exercise this week.",
                "My last few sessions felt rough. What should I change this week?",
            )
        )
    return notes


def _lift_notes(lifts: Sequence[Lift], today: date) -> list[Note]:
    notes = []
    measured = [lift for lift in lifts if lift.measure is Measure.WEIGHT]
    # A stalled lateral raise is not news. Only the lifts that carry a program are.
    compound = [lift for lift in measured if _is_compound(lift)]
    for lift in sorted(compound, key=lambda item: item.sessions, reverse=True):
        recent = [point for point in lift.points if point.day >= today - _PLATEAU_WINDOW]
        if len(recent) < _PLATEAU_SESSIONS or lift.next is None:
            continue
        latest = recent[-_PLATEAU_RECENT:]
        earlier = recent[:-_PLATEAU_RECENT]
        if (latest[-1].day - latest[0].day).days < _PLATEAU_MIN_DAYS:
            continue
        previous_best = max(point.value for point in earlier)
        if max(point.value for point in latest) <= previous_best * _PLATEAU_GAIN:
            if median_low(p.order for p in latest) >= median_low(p.order for p in earlier) + (
                _LATER_BY
            ):
                notes.append(_moved_later_note(lift, earlier, latest))
                break
            reached = next(
                point.day for point in lift.points if point.value >= previous_best / _PLATEAU_GAIN
            )
            notes.append(_plateau_note(lift, previous_best, (lift.last_day - reached).days))
            break
    for lift in sorted(measured, key=lambda item: item.sessions, reverse=True):
        if len(lift.points) < 4 or (today - lift.last_day) > _RECENT:
            continue
        last = lift.points[-1].value
        before = max(point.value for point in lift.points[-4:-1])
        if last < before * _DIP_RATIO:
            drop = round((1 - last / before) * 100)
            usual = median_low(point.order for point in lift.points[-4:-1])
            if lift.points[-1].order >= usual + _LATER_BY:
                notes.append(_done_later_note(lift, drop, usual))
                break
            notes.append(
                Note(
                    "dip",
                    f"{lift.name} dipped {drop}%",
                    "One off day means nothing. Repeat your last good weights next time "
                    "before adding any.",
                    f"My {lift.name.lower()} dropped {drop}% last session. What should I do?",
                    lift.key,
                )
            )
            break
    return notes


def with_places(logs: Iterable[ExerciseLog]) -> tuple[ExerciseLog, ...]:
    """Each exercise's place in the session. Cardio takes no place: a treadmill warm-up does
    not tire the chest."""
    placed = []
    place = 0
    for log in logs:
        placed.append(replace(log, order=place))
        if measure_of(find_exercise(log.name), log.sets) is not Measure.CARDIO:
            place += 1
    return tuple(placed)


def place_name(order: int) -> str:
    """'first' for the exercise that opened the session."""
    return _PLACES[order] if 0 <= order < len(_PLACES) else f"{order + 1}th"


def _done_later_note(lift: Lift, drop: int, usual: int) -> Note:
    place = place_name(lift.points[-1].order)
    return Note(
        "order",
        f"{lift.name} came {place} this time",
        f"You usually do it {place_name(usual)}, so {drop}% down is more likely tired muscles "
        "than lost strength. Do it earlier next time before judging it.",
        f"My {lift.name.lower()} was {drop}% down after I did it later than usual. "
        "Should I change my order?",
        lift.key,
    )


def _moved_later_note(lift: Lift, earlier: Sequence[Point], latest: Sequence[Point]) -> Note:
    was = place_name(median_low(point.order for point in earlier))
    now = place_name(median_low(point.order for point in latest))
    return Note(
        "order",
        f"{lift.name} has moved later",
        f"It used to come {was} and now comes {now}, which can hide progress. Put it back "
        "early for two weeks before changing anything else.",
        f"My {lift.name.lower()} stopped improving since I moved it later. What should I do?",
        lift.key,
    )


def _order_notes(lifts: Sequence[Lift], today: date) -> list[Note]:
    """A compound lift that is clearly stronger early in a session than late in one."""
    since = today - _ORDER_WINDOW
    found: list[tuple[float, Lift]] = []
    for lift in lifts:
        if lift.measure is not Measure.WEIGHT or not _is_compound(lift):
            continue
        recent = [point for point in lift.points if point.day >= since]
        early = [point.value for point in recent if point.order <= _ORDER_EARLY]
        late = [point.value for point in recent if point.order >= _ORDER_LATE]
        if len(early) < _ORDER_MIN_EACH or len(late) < _ORDER_MIN_EACH:
            continue
        ratio = median(early) / median(late)
        if ratio >= _ORDER_GAIN:
            found.append((ratio, lift))
    if not found:
        return []
    ratio, lift = max(found, key=lambda item: item[0])
    percent = round((ratio - 1) * 100)
    return [
        Note(
            "order",
            f"{lift.name} is stronger early",
            f"About {percent}% stronger when it comes first or second than when it comes "
            "later. If you want this lift to grow, start with it.",
            f"I'm {percent}% stronger on {lift.name.lower()} early in a session. "
            "How should I order my workouts?",
            lift.key,
        )
    ]


def _is_compound(lift: Lift) -> bool:
    found = find_exercise(lift.name)
    return found is not None and len(found.muscles) >= 2


def _plateau_note(lift: Lift, previous_best: float, span: int) -> Note:
    weeks = max(2, round(span / 7))
    found = find_exercise(lift.name)
    step = found.step_kg if found is not None else 2.5
    usual_reps = max((item.reps or 0) for item in lift.last_sets)
    if usual_reps >= 8:
        load = _round_to_step(previous_best * 0.87, step)
        change = f"Try 4 sets of 5 at {format_kg(load)} kg for two weeks"
    else:
        load = _round_to_step(previous_best * 0.75, step)
        change = f"Try 3 sets of 10 at {format_kg(load)} kg for two weeks"
    return Note(
        "plateau",
        f"{lift.name} has stalled",
        f"No gain in {weeks} weeks. {change}, then come back to your usual sets.",
        f"My {lift.name.lower()} has stalled for {weeks} weeks. What should I change?",
        lift.key,
    )


def _balance_notes(sessions: Sequence[Session], today: date) -> list[Note]:
    notes = []
    since = today - _RECENT
    recent = _sets_since(sessions, since)
    sessions_recent = sum(1 for session in sessions if session.day >= since)
    groups: Counter[Group] = Counter()
    legs = 0
    for log, found in recent:
        groups[found.group] += len(log.sets)
        if found.trains_legs:
            legs += len(log.sets)
    if sessions_recent >= _GAP_MIN_SESSIONS and legs == 0:
        notes.append(
            Note(
                "no_legs",
                "Legs are missing",
                f"{sessions_recent} sessions in two weeks, none for legs. Add squats or leg "
                "press next time.",
                "I haven't trained legs in two weeks. What should I add?",
            )
        )
    push, pull = groups[Group.PUSH], groups[Group.PULL]
    if push + pull >= _BALANCE_MIN_SETS and min(push, pull) * _BALANCE_RATIO <= max(push, pull):
        more, less, add = (
            ("push", "pull", "two rows or pull-ups")
            if push > pull
            else ("pull", "push", "a bench or overhead press")
        )
        notes.append(
            Note(
                "balance",
                f"More {less} work",
                f"{max(push, pull)} sets of {more} to {min(push, pull)} of {less} in two weeks. "
                f"Add {add} next session to even out your shoulders.",
                "Is my push and pull balance a problem? What should I change?",
            )
        )
    week_since = today - timedelta(days=6)
    week_sessions = sum(1 for session in sessions if session.day >= week_since)
    if week_sessions >= _LOW_VOLUME_MIN_SESSIONS:
        muscles: Counter[str] = Counter()
        for log, found in _sets_since(sessions, week_since):
            for muscle in found.muscles:
                muscles[muscle] += len(log.sets)
        low = sorted(
            (muscle for muscle in _LOW_VOLUME_MUSCLES if 0 < muscles[muscle] < _LOW_MUSCLE_SETS),
            key=lambda muscle: muscles[muscle],
        )
        if low:
            muscle = low[0]
            notes.append(
                Note(
                    "low_volume",
                    f"{muscle.capitalize()} could use more",
                    f"{muscles[muscle]} sets in the last 7 days. About {_WEEKLY_MUSCLE_SETS} "
                    "a week is where growth becomes reliable.",
                    f"How should I get more {muscle} volume into my week?",
                )
            )
    return notes


def _progress_notes(lifts: Sequence[Lift], today: date) -> list[Note]:
    climbing = [
        lift
        for lift in lifts
        if lift.change_ratio is not None
        and lift.change_ratio >= _PROGRESS_GAIN
        and lift.change_label
        and (today - lift.last_day) <= _RECENT
        and lift.measure is not Measure.CARDIO
    ]
    if not climbing:
        return []
    best = max(climbing, key=lambda lift: lift.change_ratio or 0)
    return [
        Note(
            "progress",
            f"{best.name} is climbing",
            f"{best.change_label} in the last 8 weeks. Keep doing what you are doing.",
            f"My {best.name.lower()} is going up. How do I keep it going?",
            best.key,
        )
    ]
