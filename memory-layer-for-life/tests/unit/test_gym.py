# ruff: noqa: RUF001
"""The arithmetic behind the Gym tab: every number and piece of advice comes from here."""

from datetime import date, timedelta

import pytest

from app.domain.enums import WorkoutFeel
from app.domain.exercises import Measure, exercise_key, find_exercise
from app.domain.gym import (
    ExerciseLog,
    LoggedSet,
    Session,
    build_lifts,
    build_week,
    coach,
    estimated_max,
    measure_of,
    next_target,
    records_on,
    session_areas,
    session_title,
    session_volume,
    sets_summary,
    with_places,
)

MONDAY = date(2026, 11, 9)


def sets(weight: float, *reps: int) -> tuple[LoggedSet, ...]:
    return tuple(LoggedSet(reps=rep, weight_kg=weight) for rep in reps)


def session(
    day: date, *logs: tuple[str, tuple[LoggedSet, ...]], feel: str | None = None
) -> Session:
    return Session(
        day=day,
        feel=feel,
        exercises=tuple(
            ExerciseLog(key=exercise_key(name), name=name, sets=items) for name, items in logs
        ),
    )


@pytest.mark.parametrize(
    ("said", "means"),
    [
        ("db bench", "Dumbbell bench press"),
        ("Flat Bench", "Bench press"),
        ("OHP", "Overhead press"),
        ("RDLs", "Romanian deadlift"),
        ("pullups", "Pull up"),
        ("Barbell Squats", "Squat"),
        ("lat pulldowns", "Lat pulldown"),
        ("treadmill", "Run"),
    ],
)
def test_the_ways_people_say_a_lift_are_one_lift(said: str, means: str) -> None:
    found = find_exercise(said)
    assert found is not None
    assert found.name == means


def test_an_exercise_nobody_listed_is_still_its_own_exercise() -> None:
    assert find_exercise("Zumba on a Sunday") is None
    assert exercise_key("Zottman Curls") == exercise_key("zottman curl")


def test_the_estimate_makes_different_rep_counts_comparable() -> None:
    assert estimated_max(100, 1) == 100
    assert estimated_max(80, 8) == pytest.approx(101.33, abs=0.01)
    assert estimated_max(80, 30) == estimated_max(80, 15)


def weight_target(*reps: int, weight: float = 80, rough: bool = False, step: float = 2.5):
    target = next_target(Measure.WEIGHT, sets(weight, *reps), step_kg=step, rough=rough)
    assert target is not None
    return target


def test_every_set_at_the_top_of_the_range_earns_more_weight() -> None:
    target = weight_target(8, 8, 8)
    assert (target.weight_kg, target.reps, target.sets) == (82.5, 6, 3)
    assert target.text == "82.5 kg × 6–8"
    assert "8 on every set" in target.why


def test_a_missed_set_keeps_the_weight_and_names_the_gap() -> None:
    target = weight_target(8, 8, 6)
    assert (target.weight_kg, target.reps) == (80, 8)
    assert "8, 8, 6" in target.why


def test_a_rough_session_holds_even_when_the_reps_were_there() -> None:
    target = weight_target(8, 8, 8, rough=True)
    assert target.weight_kg == 80
    assert "hard one" in target.why


def test_warm_ups_do_not_count_as_working_sets() -> None:
    logged = (*sets(40, 10), *sets(60, 8), *sets(80, 8, 8))
    target = next_target(Measure.WEIGHT, logged, step_kg=2.5, rough=False)
    assert target is not None
    assert (target.weight_kg, target.sets) == (82.5, 2)


def test_bodyweight_work_adds_a_rep_then_weight() -> None:
    logged = tuple(LoggedSet(reps=rep) for rep in (10, 9))
    target = next_target(Measure.BODY, logged, step_kg=2.5, rough=False)
    assert target is not None
    assert (target.reps, target.text) == (11, "11 reps")
    strong = tuple(LoggedSet(reps=15) for _ in range(3))
    target = next_target(Measure.BODY, strong, step_kg=2.5, rough=False)
    assert target is not None
    assert target.weight_kg == 2.5


def test_cardio_aims_for_the_same_distance_quicker() -> None:
    target = next_target(
        Measure.CARDIO,
        (LoggedSet(duration_seconds=1680, distance_m=5000),),
        step_kg=2.5,
        rough=False,
    )
    assert target is not None
    assert target.text == "5 km in under 28 min"


def test_the_summary_reads_like_a_gym_notebook() -> None:
    assert sets_summary(sets(80, 8, 8, 6)) == "80 kg × 8, 8, 6"
    assert sets_summary((*sets(80, 8), *sets(85, 5))) == "80 kg × 8, 85 kg × 5"
    assert sets_summary((LoggedSet(reps=12), LoggedSet(reps=10))) == "12, 10 reps"


def test_a_lift_keeps_its_trend_and_best_set() -> None:
    sessions = [
        session(MONDAY - timedelta(days=21), ("Bench press", sets(70, 8, 8, 8))),
        session(MONDAY - timedelta(days=14), ("Bench press", sets(75, 8, 8, 8))),
        session(MONDAY - timedelta(days=7), ("Bench press", sets(80, 8, 8, 6))),
    ]
    lift = build_lifts(sessions)[0]
    assert lift.name == "Bench press"
    assert lift.best_label == "80 kg × 8"
    assert lift.change_label == "+12.5 kg"
    assert lift.next is not None and lift.next.text == "80 kg × 8"


def test_a_first_attempt_is_not_a_record_but_beating_it_is() -> None:
    first = session(MONDAY - timedelta(days=7), ("Squat", sets(100, 5)))
    assert records_on([first], first.day) == []
    second = session(MONDAY, ("Squat", sets(105, 5)))
    found = records_on([first, second], MONDAY)
    assert [(record.name, record.label) for record in found] == [("Squat", "105 kg × 5")]


def test_a_week_compares_against_the_same_days_of_last_week() -> None:
    wednesday = MONDAY + timedelta(days=2)
    sessions = [
        session(MONDAY - timedelta(days=7), ("Bench press", sets(100, 10))),
        # Later in last week than today is: not part of the comparison.
        session(MONDAY - timedelta(days=2), ("Bench press", sets(100, 10))),
        session(MONDAY, ("Bench press", sets(110, 10))),
    ]
    week = build_week(sessions, wednesday)
    assert week.sessions == 1
    assert week.volume_kg == 1100
    assert week.volume_change_percent == 10
    assert week.weeks_running == 2
    assert [day.trained for day in week.days][:3] == [True, False, False]
    assert week.days[2].is_today


@pytest.mark.parametrize(
    ("names", "title"),
    [
        (("Bench press", "Overhead press"), "Push"),
        (("Deadlift", "Barbell row"), "Back"),
        (("Barbell curl", "Face pull"), "Pull"),
        (("Bench press", "Chest fly", "Dumbbell bench press"), "Chest"),
        (("Squat", "Leg press"), "Legs"),
        (("Bench press", "Barbell row"), "Upper"),
        (("Bench press", "Squat"), "Full body"),
    ],
)
def test_a_session_is_named_by_what_it_trained(names: tuple[str, ...], title: str) -> None:
    built = session(MONDAY, *((name, sets(50, 8)) for name in names))
    assert session_title(built) == title


def kinds(sessions: list[Session], today: date) -> list[str]:
    return [note.kind for note in coach(sessions, build_lifts(sessions), today)]


def test_after_a_long_gap_the_advice_is_to_ease_back_in() -> None:
    sessions = [
        session(MONDAY - timedelta(days=30), ("Squat", sets(100, 5))),
        session(MONDAY - timedelta(days=14), ("Squat", sets(100, 5))),
    ]
    assert kinds(sessions, MONDAY)[0] == "comeback"


def test_days_without_rest_come_before_anything_about_progress() -> None:
    sessions = [
        session(MONDAY - timedelta(days=offset), ("Squat", sets(100 + (6 - offset), 5)))
        for offset in range(6, -1, -1)
    ]
    assert kinds(sessions, MONDAY)[0] == "no_rest"


def test_three_rough_sessions_mean_a_lighter_week() -> None:
    sessions = [
        session(MONDAY - timedelta(days=offset), ("Squat", sets(100, 5)), feel=WorkoutFeel.ROUGH)
        for offset in (6, 3, 0)
    ]
    assert "rough" in kinds(sessions, MONDAY)


def test_a_lift_that_has_not_moved_gets_a_concrete_change() -> None:
    sessions = [
        session(MONDAY - timedelta(days=offset), ("Bench press", sets(80, 8, 8)))
        for offset in (30, 21, 14, 7, 0)
    ]
    notes = coach(sessions, build_lifts(sessions), MONDAY)
    plateau = next(note for note in notes if note.kind == "plateau")
    assert plateau.title == "Bench press has stalled"
    assert "4 sets of 5 at 87.5 kg" in plateau.detail
    assert plateau.exercise_key == "bench press"


def test_two_weeks_of_pressing_without_pulling_is_called_out() -> None:
    sessions = [
        session(MONDAY - timedelta(days=offset), ("Bench press", sets(80, 8, 8, 8, 8)))
        for offset in (10, 5, 0)
    ]
    found = kinds(sessions, MONDAY)
    assert "no_legs" in found
    assert "balance" in found


def test_no_advice_is_made_up_from_nothing() -> None:
    assert kinds([], MONDAY) == []
    assert kinds([session(MONDAY, ("Bench press", sets(80, 8)))], MONDAY) == []


def test_at_most_three_notes_and_recovery_first() -> None:
    sessions = [
        session(
            MONDAY - timedelta(days=offset),
            ("Bench press", sets(80, 8, 8, 8, 8)),
            feel=WorkoutFeel.ROUGH,
        )
        for offset in range(6, -1, -1)
    ]
    found = kinds(sessions, MONDAY)
    assert len(found) == 3
    assert found[:2] == ["no_rest", "rough"]


def placed(day: date, weight: float, *names: str) -> Session:
    """A session of these exercises in this order; bench press lifts ``weight``."""
    return Session(
        day=day,
        feel=None,
        exercises=with_places(
            ExerciseLog(
                exercise_key(name),
                name,
                sets(weight if name == "Bench press" else 40, 8, 8),
            )
            for name in names
        ),
    )


def test_each_exercise_keeps_its_place_and_cardio_takes_none() -> None:
    logs = placed(MONDAY, 80, "Treadmill", "Bench press", "Squat", "Lat pulldown").exercises
    assert [log.order for log in logs] == [0, 0, 1, 2]


def test_a_lift_records_where_it_came_in_each_session() -> None:
    lifts = build_lifts(
        [
            placed(MONDAY - timedelta(days=7), 80, "Bench press", "Squat"),
            placed(MONDAY, 80, "Squat", "Lat pulldown", "Bench press"),
        ]
    )
    bench = next(lift for lift in lifts if lift.name == "Bench press")
    assert [point.order for point in bench.points] == [0, 2]


def test_a_dip_from_doing_it_late_is_not_called_a_dip() -> None:
    usual = [
        placed(MONDAY - timedelta(days=21 - 7 * week), 80, "Bench press", "Squat")
        for week in range(3)
    ]
    late = placed(MONDAY, 70, "Squat", "Lat pulldown", "Deadlift", "Bench press")
    history = [*usual, late]
    notes = coach(history, build_lifts(history), MONDAY)
    kinds = {note.kind for note in notes}
    assert "dip" not in kinds
    note = next(note for note in notes if note.kind == "order")
    assert note.title == "Bench press came fourth this time"
    assert "first" in note.detail


def test_a_dip_in_the_usual_place_is_still_a_dip() -> None:
    usual = [
        placed(MONDAY - timedelta(days=21 - 7 * week), 80, "Bench press", "Squat")
        for week in range(3)
    ]
    history = [*usual, placed(MONDAY, 70, "Bench press", "Squat")]
    kinds = {note.kind for note in coach(history, build_lifts(history), MONDAY)}
    assert "dip" in kinds


def test_a_lift_clearly_stronger_early_says_so() -> None:
    early = ("Bench press", "Squat", "Lat pulldown", "Deadlift")
    late = ("Squat", "Lat pulldown", "Deadlift", "Bench press")
    history = [
        placed(MONDAY - timedelta(days=21), 70, *late),
        placed(MONDAY - timedelta(days=16), 80, *early),
        placed(MONDAY - timedelta(days=11), 70, *late),
        placed(MONDAY - timedelta(days=6), 80, *early),
    ]
    note = next(n for n in coach(history, build_lifts(history), MONDAY) if n.kind == "order")
    assert note.title == "Bench press is stronger early"
    assert "14%" in note.detail


def test_order_says_nothing_without_enough_of_both() -> None:
    history = [
        placed(MONDAY - timedelta(days=7), 80, "Bench press", "Squat"),
        placed(MONDAY, 70, "Squat", "Lat pulldown", "Deadlift", "Bench press"),
    ]
    assert "order" not in {note.kind for note in coach(history, build_lifts(history), MONDAY)}


@pytest.mark.parametrize(
    ("typed", "name", "area"),
    [
        ("Benchpress", "Bench press", "chest"),
        ("machine chest Press", "Machine chest press", "chest"),
        ("Pecdeck fly", "Pec deck fly", "chest"),
        ("Pec deck fly", "Pec deck fly", "chest"),
        ("high to low cable fly", "High to low cable fly", "chest"),
        ("High cable chest fly", "High to low cable fly", "chest"),
        ("tricep pushdown", "Tricep pushdown", "arms"),
        ("triceps pushdown", "Tricep pushdown", "arms"),
        ("dumbell tricep extension", "Dumbbell tricep extension", "arms"),
        ("Dumbell tricep", "Dumbbell tricep extension", "arms"),
        ("Tricep cable row", "Tricep cable row", "arms"),
        ("Smith incline press", "Smith incline press", "chest"),
        ("Sissy squat", "Sissy squat", "legs"),
        ("Meadows row", "Meadows row", "back"),
        ("Reverse grip pulldown", "Reverse grip pulldown", "back"),
        ("Zumba class", "Zumba class", "other"),
        ("Bayesian cable curl", "Bayesian cable curl", "arms"),
        ("Egyptian lateral raise", "Egyptian lateral raise", "shoulders"),
        ("Weighted decline crunch", "Weighted decline crunch", "core"),
    ],
)
def test_a_lift_is_recognised_however_it_is_typed(typed: str, name: str, area: str) -> None:
    found = find_exercise(typed)
    if area == "other":
        assert found is None
        return
    assert found is not None
    assert (found.name, found.area) == (name, area)


def test_a_session_the_way_it_was_actually_logged_has_nothing_in_other() -> None:
    day = session(
        MONDAY,
        ("Benchpress", sets(25, 15)),
        ("Chest press", sets(40, 12)),
        ("High cable chest fly", sets(30, 12)),
        ("Pecdeck fly", sets(30, 8)),
        ("Tricep cable row", sets(25, 8)),
        ("Dumbell tricep", sets(5, 12)),
    )
    assert dict(session_areas(day)) == {"chest": 4, "arms": 2}
    assert session_title(day) == "Push"


def test_a_name_read_from_its_words_is_measured_from_its_sets() -> None:
    found = find_exercise("Weighted decline crunch")
    assert measure_of(found, [LoggedSet(reps=10)]) is Measure.BODY


def test_a_pair_of_dumbbells_counts_both_hands_in_volume() -> None:
    day = session(MONDAY, ("Dumbell tricep", sets(5, 12, 12, 12)))
    assert session_volume(day) == 360


def test_one_dumbbell_or_a_machine_counts_once() -> None:
    assert session_volume(session(MONDAY, ("Goblet squat", sets(20, 10)))) == 200
    assert session_volume(session(MONDAY, ("One arm dumbbell row", sets(20, 10)))) == 200
    assert session_volume(session(MONDAY, ("Machine chest press", sets(40, 10)))) == 400


def test_strength_compares_one_dumbbell_with_itself() -> None:
    lift = build_lifts([session(MONDAY, ("Dumbell tricep", sets(5, 12)))])[0]
    assert lift.best_label == "5 kg \u00d7 12"
