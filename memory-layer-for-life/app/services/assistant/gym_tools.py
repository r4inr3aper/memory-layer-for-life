"""The assistant's workout tools (ADR-077).

``log_workout`` records what the user says they did, and ``workout_progress`` hands over
what the numbers show. Both answer with figures worked out in `app.domain.gym`, so the model
explains the user's training and does not guess at it.
"""

from collections.abc import Mapping, Sequence
from datetime import date, timedelta
from typing import Final, Literal, Self

from pydantic import Field, ValidationError, model_validator

from app.domain.errors import DomainError
from app.domain.gym import Lift, LoggedSet, Note, place_name, sets_summary
from app.integrations.assistant.base import ToolDefinition
from app.schemas.message_metadata import WorkoutNote, WorkoutNoteLine
from app.services.assistant.context import TurnContext
from app.services.assistant.tool_base import ToolInput, ToolOutput, invalid_input
from app.services.gym import DayEntry, ExerciseEntry, GymOverview, GymService, SavedWorkout

_LB_TO_KG: Final = 0.45359237
_MAX_LIFTS_LISTED: Final = 12
_MAX_POINTS_LISTED: Final = 12
_WEEKS_LISTED: Final = 8


class SetInput(ToolInput):
    reps: int | None = Field(default=None, ge=1, le=1000)
    weight: float | None = Field(default=None, ge=0, le=2200)
    unit: Literal["kg", "lb"] = "kg"
    rpe: float | None = Field(default=None, ge=1, le=10)
    seconds: int | None = Field(default=None, ge=1, le=86400)
    km: float | None = Field(default=None, gt=0, le=1000)

    @model_validator(mode="after")
    def has_a_measure(self) -> Self:
        if self.reps is None and self.seconds is None and self.km is None:
            raise ValueError("A set needs reps, seconds, or km.")
        return self

    def to_logged(self) -> LoggedSet:
        weight = self.weight
        if weight is not None and self.unit == "lb":
            weight = round(weight * _LB_TO_KG, 2)
        return LoggedSet(
            reps=self.reps,
            weight_kg=weight,
            rpe=self.rpe,
            duration_seconds=self.seconds,
            distance_m=round(self.km * 1000) if self.km is not None else None,
        )


class ExerciseInput(ToolInput):
    name: str = Field(min_length=1, max_length=80)
    sets: list[SetInput] = Field(min_length=1, max_length=40)


class LogWorkoutInput(ToolInput):
    date: str | None = None
    exercises: list[ExerciseInput] = Field(default_factory=list, max_length=30)
    replace: bool = False
    feel: Literal["strong", "okay", "rough"] | None = None
    note: str | None = Field(default=None, max_length=500)
    body_weight_kg: float | None = Field(default=None, ge=20, le=400)
    height_cm: float | None = Field(default=None, ge=50, le=260)


class LogWorkoutTool:
    label = "Logging your workout"
    definition = ToolDefinition(
        name="log_workout",
        description=(
            "Record training the user says they did, in the Gym tab: every exercise and every "
            "set. '3x8 at 80' is three separate sets of 8 at 80 kg. Anything logged for a day "
            "joins that day's session. To correct something, send that exercise's right sets "
            "with replace=true. Also records their body weight and height. Needs no "
            "confirmation."
        ),
        input_schema={
            "type": "object",
            "properties": {
                "date": {
                    "type": "string",
                    "description": "YYYY-MM-DD, only if it was not today.",
                },
                "exercises": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "name": {"type": "string", "description": "'Bench press', 'Run'."},
                            "sets": {
                                "type": "array",
                                "items": {
                                    "type": "object",
                                    "properties": {
                                        "reps": {"type": "integer"},
                                        "weight": {
                                            "type": "number",
                                            "description": (
                                                "Leave out for bodyweight work. For dumbbells, "
                                                "one dumbbell: '5kg each' or two 5s is 5."
                                            ),
                                        },
                                        "unit": {"type": "string", "enum": ["kg", "lb"]},
                                        "rpe": {
                                            "type": "number",
                                            "description": "1 to 10, only if they said it.",
                                        },
                                        "seconds": {
                                            "type": "integer",
                                            "description": "A hold, or the length of cardio.",
                                        },
                                        "km": {"type": "number", "description": "Distance."},
                                    },
                                },
                            },
                        },
                        "required": ["name", "sets"],
                    },
                },
                "replace": {
                    "type": "boolean",
                    "description": "True when correcting: replaces those exercises that day.",
                },
                "feel": {
                    "type": "string",
                    "enum": ["strong", "okay", "rough"],
                    "description": "Only if they said how it felt.",
                },
                "note": {"type": "string", "description": "An injury or anything worth keeping."},
                "body_weight_kg": {"type": "number"},
                "height_cm": {"type": "number"},
            },
        },
    )

    def __init__(self, gym: GymService) -> None:
        self._gym = gym

    async def run(self, arguments: Mapping[str, object], turn: TurnContext) -> ToolOutput:
        try:
            parsed = LogWorkoutInput.model_validate(arguments)
            on = date.fromisoformat(parsed.date) if parsed.date else None
        except ValidationError as error:
            return invalid_input(error)
        except ValueError:
            return ToolOutput("The date must be YYYY-MM-DD.", is_error=True)
        if not parsed.exercises and parsed.body_weight_kg is None and parsed.height_cm is None:
            return ToolOutput("Nothing to log: no exercises and no body numbers.", is_error=True)
        entry = DayEntry(
            exercises=tuple(
                ExerciseEntry(
                    name=exercise.name, sets=tuple(item.to_logged() for item in exercise.sets)
                )
                for exercise in parsed.exercises
            ),
            feel=parsed.feel,
            note=parsed.note,
        )
        try:
            saved = await self._gym.log_from_chat(
                turn.principal,
                on=on,
                entry=entry,
                replace=parsed.replace,
                body_weight_kg=parsed.body_weight_kg,
                height_cm=parsed.height_cm,
            )
        except DomainError as error:
            return ToolOutput(error.message, is_error=True)
        if saved.day.exercises:
            turn.workout_note = _note_for(saved)
        return ToolOutput(_saved_text(saved, parsed.body_weight_kg))


def _note_for(saved: SavedWorkout) -> WorkoutNote:
    lifts = {lift.key: lift for lift in saved.logged}
    next_up = next(
        (lifts[item.key].next for item in saved.day.exercises if lifts[item.key].next), None
    )
    first = saved.day.exercises[0].name if saved.day.exercises else ""
    return WorkoutNote(
        on=saved.day.on,
        title=saved.day.title or "Session",
        exercises=[
            WorkoutNoteLine(name=item.name, summary=sets_summary(item.sets))
            for item in saved.day.exercises
        ],
        records=[f"{record.name}: {record.label}" for record in saved.day.records],
        next=f"{first}: {next_up.text}" if next_up is not None else None,
    )


def _saved_text(saved: SavedWorkout, body_weight: float | None) -> str:
    lines = []
    if saved.day.exercises:
        lines.append(f"Saved to {saved.day.on:%a %d %b}, a {saved.day.title} session. That day:")
        lines += [f"- {item.name}: {sets_summary(item.sets)}" for item in saved.day.exercises]
    if body_weight is not None:
        lines.append(f"Body weight recorded: {body_weight:g} kg.")
    if saved.day.records:
        lines.append(
            "New personal bests: "
            + "; ".join(f"{record.name} {record.label}" for record in saved.day.records)
        )
    targets = [
        f"- {lift.name}: {lift.next.text}. {lift.next.why}"
        for lift in saved.logged
        if lift.next is not None
    ]
    if targets:
        lines.append("Next time:\n" + "\n".join(targets))
    if saved.notes:
        lines.append(f"Most useful advice right now: {_note_text(saved.notes[0])}")
    lines.append(
        "The app shows a card with the sets, so do not list them. Reply in a line or two: name "
        "any personal best, then one next step. Use only these numbers."
    )
    return "\n".join(lines)


def _note_text(note: Note) -> str:
    return f"{note.title}. {note.detail}"


class WorkoutProgressInput(ToolInput):
    exercise: str | None = Field(default=None, max_length=80)


class WorkoutProgressTool:
    label = "Checking your training"
    definition = ToolDefinition(
        name="workout_progress",
        description=(
            "How the user's training is going, from what they logged: sessions per week, each "
            "lift's trend and best, what to aim for next time, and advice worked out from the "
            "numbers. Call it before answering anything about their workouts, a lift, a "
            "plateau, or what to do next. Give an exercise for its full history."
        ),
        input_schema={
            "type": "object",
            "properties": {
                "exercise": {
                    "type": "string",
                    "description": "One exercise, only if they asked about one.",
                },
            },
        },
    )

    def __init__(self, gym: GymService) -> None:
        self._gym = gym

    async def run(self, arguments: Mapping[str, object], turn: TurnContext) -> ToolOutput:
        try:
            parsed = WorkoutProgressInput.model_validate(arguments)
        except ValidationError as error:
            return invalid_input(error)
        overview = await self._gym.overview(turn.principal)
        if not overview.sessions:
            return ToolOutput(
                "Nothing is logged yet. Say so, and offer to log their next session here."
            )
        if parsed.exercise:
            try:
                detail = await self._gym.exercise(turn.principal, parsed.exercise)
            except DomainError:
                names = ", ".join(lift.name for lift in overview.lifts[:_MAX_LIFTS_LISTED])
                return ToolOutput(f"That exercise is not logged. Logged: {names}.")
            return ToolOutput(_exercise_text(overview, detail.lift))
        return ToolOutput(_overview_text(overview))


def _lift_line(lift: Lift) -> str:
    change = f", {lift.change_label} over 8 weeks" if lift.change_label else ""
    target = f" Next: {lift.next.text}." if lift.next is not None else ""
    return (
        f"- {lift.name}: last {lift.last_day:%d %b} ({sets_summary(lift.last_sets)}), "
        f"best {lift.best_label}{change}, {lift.sessions} sessions.{target}"
    )


def _advice(notes: Sequence[Note]) -> str:
    if not notes:
        return "Advice: nothing stands out."
    return "Advice from the numbers:\n" + "\n".join(f"- {_note_text(note)}" for note in notes)


_GROUND_RULE: Final = (
    "These are worked out from what they logged. Quote only these numbers, and if something "
    "they ask about is not here, say it is not logged. End with one concrete next step."
)


def _overview_text(overview: GymOverview) -> str:
    weeks = []
    monday = overview.today - timedelta(days=overview.today.weekday())
    for offset in range(_WEEKS_LISTED):
        start = monday - timedelta(days=7 * offset)
        end = start + timedelta(days=6)
        inside = [item for item in overview.sessions if start <= item.day <= end]
        weeks.append(
            f"- Week of {start:%d %b}: {len(inside)} sessions, "
            f"{sum(item.set_count for item in inside)} sets"
        )
    parts = [
        f"Today is {overview.today:%A %d %B %Y}. {len(overview.sessions)} sessions logged in "
        f"all, {overview.week.weeks_running} weeks running.",
        "Weeks, newest first:\n" + "\n".join(weeks),
        "Lifts, most recent first:\n"
        + "\n".join(_lift_line(lift) for lift in overview.lifts[:_MAX_LIFTS_LISTED]),
        _advice(overview.notes),
    ]
    if overview.height_cm is not None:
        parts.append(f"Height: {overview.height_cm:g} cm.")
    if overview.body is not None:
        change = f", {overview.body.change_label} in 30 days" if overview.body.change_label else ""
        parts.append(f"Body weight: {overview.body.latest_kg:g} kg{change}.")
    parts.append(_GROUND_RULE)
    return "\n\n".join(parts)


def _exercise_text(overview: GymOverview, lift: Lift) -> str:
    points = "\n".join(
        f"- {point.day:%d %b}: {point.label} (done {place_name(point.order)} that day)"
        for point in lift.points[-_MAX_POINTS_LISTED:]
    )
    estimate = (
        f" Estimated one-rep max: {lift.estimated_max_kg:g} kg."
        if lift.estimated_max_kg is not None
        else ""
    )
    return "\n\n".join(
        [
            f"Today is {overview.today:%A %d %B %Y}.",
            _lift_line(lift) + estimate,
            f"Best set of each session, oldest first:\n{points}",
            f"Why that target: {lift.next.why}" if lift.next is not None else "No target yet.",
            _advice([note for note in overview.notes if note.exercise_key in (None, lift.key)]),
            _GROUND_RULE,
        ]
    )
