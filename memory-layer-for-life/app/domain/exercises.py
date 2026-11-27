"""The exercises Zoop knows (ADR-077): the names people say, what each trains, how it is
measured, and the smallest jump in weight a gym usually offers.

"db bench", "flat bench" and "Bench Press" have to be one lift, or its history falls apart,
so every name goes through ``exercise_key``, which also mends the usual spellings ("dumbell",
"pecdeck"). A name that is not here is still recorded as its own exercise: how it is
measured is read from the sets logged for it, and what it trains from the words in its name,
so "other" is only for a name that says nothing about the body.
"""

import re
from dataclasses import dataclass
from enum import StrEnum
from typing import Final


class Measure(StrEnum):
    WEIGHT = "weight"  # kilos and reps
    BODY = "body"  # reps, perhaps with weight added
    TIME = "time"  # seconds held
    CARDIO = "cardio"  # minutes, perhaps kilometres


class Group(StrEnum):
    PUSH = "push"
    PULL = "pull"
    LEGS = "legs"
    CORE = "core"
    CARDIO = "cardio"
    OTHER = "other"


LEG_MUSCLES: Final = frozenset({"quads", "hamstrings", "glutes", "calves"})
# The parts of the body a person thinks in, and the app draws an icon for.
AREAS: Final = ("chest", "back", "shoulders", "arms", "legs", "core")
_AREA_OF_MUSCLE: Final = {
    "chest": "chest",
    "back": "back",
    "shoulders": "shoulders",
    "biceps": "arms",
    "triceps": "arms",
    "quads": "legs",
    "hamstrings": "legs",
    "glutes": "legs",
    "calves": "legs",
    "core": "core",
    "cardio": "cardio",
}
_DEFAULT_STEP_KG: Final = 2.5
NAME_MAX: Final = 80

_ABBREVIATIONS: Final = {
    "db": "dumbbell",
    "dbs": "dumbbell",
    "bb": "barbell",
    "kb": "kettlebell",
    "ohp": "overhead press",
    "rdl": "romanian deadlift",
    "rdls": "romanian deadlift",
    "sldl": "stiff leg deadlift",
    "pullup": "pull up",
    "pullups": "pull up",
    "pushup": "push up",
    "pushups": "push up",
    "chinup": "chin up",
    "chinups": "chin up",
    "situp": "sit up",
    "situps": "sit up",
    "pulldown": "pull down",
    "pulldowns": "pull down",
    "pushdown": "push down",
    "pushdowns": "push down",
    "flye": "fly",
    "flyes": "fly",
    "flies": "fly",
    "deadlifts": "deadlift",
    # The ways it gets typed on a phone between sets.
    "dumbell": "dumbbell",
    "dumbells": "dumbbell",
    "dumbel": "dumbbell",
    "dumbels": "dumbbell",
    "dumbbells": "dumbbell",
    "benchpress": "bench press",
    "pecdeck": "pec deck",
    "peck": "pec",
    "chestpress": "chest press",
    "shoulderpress": "shoulder press",
    "legpress": "leg press",
    "latpulldown": "lat pull down",
    "crossover": "cross over",
    "crossovers": "cross over",
    "triceps": "tricep",
    "biceps": "bicep",
    "tri": "tricep",
    "bi": "bicep",
    "hi": "high",
}
_DROPPED_WHEN_UNKNOWN: Final = frozenset({"barbell", "machine", "flat", "standing", "seated"})


def _singular(word: str) -> str:
    if len(word) > 3 and word.endswith("s") and not word.endswith("ss"):
        return word[:-1]
    return word


def exercise_key(name: str) -> str:
    """One spelling for every way of saying a name; what history is grouped by."""
    words: list[str] = []
    for word in re.sub(r"[^a-z0-9]+", " ", name.lower()).split():
        words.extend(_singular(part) for part in _ABBREVIATIONS.get(word, word).split())
    return " ".join(words)[:NAME_MAX].strip()


@dataclass(frozen=True, slots=True)
class Exercise:
    key: str
    name: str
    measure: Measure
    group: Group
    muscles: tuple[str, ...]
    step_kg: float = _DEFAULT_STEP_KG
    # Read from the words of a name that is not in the catalogue. How it is measured then
    # comes from the sets logged for it.
    inferred: bool = False

    @property
    def area(self) -> str:
        """The part of the body it mostly trains, from its first listed muscle."""
        return _AREA_OF_MUSCLE.get(self.muscles[0], "other") if self.muscles else "other"

    @property
    def paired(self) -> bool:
        """Done with a dumbbell in each hand. Its weight is one dumbbell's, as gyms label them
        and people say it ("5 kg each"), so what was actually moved is twice that."""
        if self.name in _PAIRED:
            return True
        words = set(self.key.split())
        return self.inferred and "dumbbell" in words and not words & _ONE_DUMBBELL

    @property
    def trains_legs(self) -> bool:
        return self.group is Group.LEGS or bool(LEG_MUSCLES.intersection(self.muscles))


_PAIRED: Final = frozenset(
    {
        "Dumbbell bench press",
        "Incline dumbbell press",
        "Dumbbell fly",
        "Incline dumbbell fly",
        "Dumbbell shoulder press",
        "Arnold press",
        "Dumbbell curl",
        "Hammer curl",
        "Dumbbell tricep extension",
    }
)
_ONE_DUMBBELL: Final = frozenset({"goblet", "one", "single", "row"})


def _row(
    name: str,
    measure: Measure,
    group: Group,
    muscles: str,
    step: float = _DEFAULT_STEP_KG,
    aliases: str = "",
) -> tuple[Exercise, tuple[str, ...]]:
    exercise = Exercise(exercise_key(name), name, measure, group, tuple(muscles.split()), step)
    return exercise, tuple(alias.strip() for alias in aliases.split(",") if alias.strip())


_W, _B, _T, _C = Measure.WEIGHT, Measure.BODY, Measure.TIME, Measure.CARDIO
_PUSH, _PULL, _LEGS, _CORE, _CARDIO = Group.PUSH, Group.PULL, Group.LEGS, Group.CORE, Group.CARDIO

_ROWS: Final = (
    # Pushing
    _row("Bench press", _W, _PUSH, "chest triceps shoulders", 2.5, "bench, flat bench"),
    _row(
        "Incline bench press",
        _W,
        _PUSH,
        "chest shoulders triceps",
        2.5,
        "incline bench, incline press",
    ),
    _row("Decline bench press", _W, _PUSH, "chest triceps", 2.5, "decline bench, decline press"),
    _row(
        "Dumbbell bench press",
        _W,
        _PUSH,
        "chest triceps shoulders",
        2,
        "dumbbell bench, dumbbell press, dumbbell chest press",
    ),
    _row(
        "Incline dumbbell press",
        _W,
        _PUSH,
        "chest shoulders triceps",
        2,
        "incline dumbbell, incline dumbbell bench",
    ),
    _row("Machine chest press", _W, _PUSH, "chest triceps", 5, "chest press"),
    _row("Chest fly", _W, _PUSH, "chest", 2.5, "fly, chest fly machine"),
    _row(
        "Pec deck fly",
        _W,
        _PUSH,
        "chest",
        5,
        "pec deck, pec fly, pec deck machine, butterfly, machine fly, machine chest fly",
    ),
    _row(
        "Cable fly",
        _W,
        _PUSH,
        "chest",
        2.5,
        "cable chest fly, cable cross over, cross over, standing cable fly",
    ),
    _row(
        "High to low cable fly",
        _W,
        _PUSH,
        "chest",
        2.5,
        "high cable fly, high cable chest fly, high to low fly, high to low chest fly, "
        "high to low cross over, decline cable fly",
    ),
    _row(
        "Low to high cable fly",
        _W,
        _PUSH,
        "chest",
        2.5,
        "low cable fly, low cable chest fly, low to high fly, low to high chest fly, "
        "incline cable fly",
    ),
    _row("Dumbbell fly", _W, _PUSH, "chest", 2, "dumbbell chest fly, flat dumbbell fly"),
    _row("Incline dumbbell fly", _W, _PUSH, "chest", 2),
    _row(
        "Incline machine press",
        _W,
        _PUSH,
        "chest shoulders triceps",
        5,
        "incline chest press, incline machine chest press",
    ),
    _row("Smith machine bench press", _W, _PUSH, "chest triceps", 2.5, "smith bench"),
    _row("Close grip bench press", _W, _PUSH, "triceps chest", 2.5, "close grip bench"),
    _row(
        "Overhead press",
        _W,
        _PUSH,
        "shoulders triceps",
        2.5,
        "military press, barbell shoulder press, standing press",
    ),
    _row(
        "Dumbbell shoulder press",
        _W,
        _PUSH,
        "shoulders triceps",
        2,
        "shoulder press, seated dumbbell press",
    ),
    _row("Arnold press", _W, _PUSH, "shoulders triceps", 2),
    _row("Machine shoulder press", _W, _PUSH, "shoulders triceps", 5),
    _row("Upright row", _W, _PUSH, "shoulders", 2.5),
    _row(
        "Lateral raise",
        _W,
        _PUSH,
        "shoulders",
        1,
        "side raise, lat raise, dumbbell lateral raise, cable lateral raise",
    ),
    _row("Front raise", _W, _PUSH, "shoulders", 1),
    _row(
        "Tricep pushdown",
        _W,
        _PUSH,
        "triceps",
        2.5,
        "push down, rope push down, cable push down, tricep push down, rope pushdown",
    ),
    _row(
        "Overhead tricep extension",
        _W,
        _PUSH,
        "triceps",
        2.5,
        "tricep extension, overhead extension, cable overhead tricep extension",
    ),
    _row(
        "Dumbbell tricep extension",
        _W,
        _PUSH,
        "triceps",
        1,
        "dumbbell tricep, dumbbell overhead extension, dumbbell overhead tricep extension, "
        "single arm tricep extension, one arm tricep extension",
    ),
    _row(
        "Tricep kickback",
        _W,
        _PUSH,
        "triceps",
        1,
        "kickback, dumbbell kickback, cable kickback, cable tricep kickback",
    ),
    _row("Skull crusher", _W, _PUSH, "triceps", 2.5, "lying tricep extension"),
    _row("Dip", _B, _PUSH, "chest triceps", 2.5, "tricep dip, chest dip, parallel bar dip"),
    _row("Push up", _B, _PUSH, "chest triceps", 2.5, "press up"),
    # Pulling
    _row(
        "Deadlift", _W, _PULL, "back glutes hamstrings", 5, "conventional deadlift, sumo deadlift"
    ),
    _row("Barbell row", _W, _PULL, "back biceps", 2.5, "bent over row, pendlay row"),
    _row(
        "Dumbbell row",
        _W,
        _PULL,
        "back biceps",
        2,
        "one arm row, single arm row, one arm dumbbell row",
    ),
    _row("Seated cable row", _W, _PULL, "back biceps", 5, "cable row, seated row, low row"),
    _row("T-bar row", _W, _PULL, "back biceps", 2.5),
    _row("Machine row", _W, _PULL, "back biceps", 5, "chest supported row"),
    _row("Straight arm pulldown", _W, _PULL, "back", 2.5, "straight arm pull down, lat prayer"),
    _row("Close grip pulldown", _W, _PULL, "back biceps", 5, "close grip lat pull down"),
    _row("Pullover", _W, _PULL, "back chest", 2.5, "dumbbell pullover, cable pullover"),
    _row("Back extension", _B, _PULL, "back glutes", 2.5, "hyperextension, hyper extension"),
    _row("Rack pull", _W, _PULL, "back glutes", 5),
    _row("Inverted row", _B, _PULL, "back biceps", 2.5, "body row, australian pull up"),
    _row(
        "Lat pulldown", _W, _PULL, "back biceps", 5, "pull down, lat pull down, wide grip pull down"
    ),
    _row("Pull up", _B, _PULL, "back biceps", 2.5, "wide grip pull up, assisted pull up"),
    _row("Chin up", _B, _PULL, "back biceps", 2.5),
    _row("Face pull", _W, _PULL, "shoulders back", 2.5),
    _row("Rear delt fly", _W, _PULL, "shoulders back", 1, "reverse fly, reverse pec deck"),
    _row("Shrug", _W, _PULL, "back", 2.5, "dumbbell shrug, barbell shrug"),
    _row("Barbell curl", _W, _PULL, "biceps", 2.5, "curl, bicep curl, ez bar curl"),
    _row("Dumbbell curl", _W, _PULL, "biceps", 1, "incline curl, incline dumbbell curl"),
    _row("Hammer curl", _W, _PULL, "biceps", 1, "dumbbell hammer curl"),
    _row("Preacher curl", _W, _PULL, "biceps", 2.5),
    _row("Cable curl", _W, _PULL, "biceps", 2.5),
    _row("Concentration curl", _W, _PULL, "biceps", 1),
    _row("Machine curl", _W, _PULL, "biceps", 2.5, "bicep curl machine"),
    _row("Reverse curl", _W, _PULL, "biceps", 1),
    # Legs
    _row("Squat", _W, _LEGS, "quads glutes", 5, "back squat, barbell squat"),
    _row("Front squat", _W, _LEGS, "quads glutes", 2.5),
    _row("Hack squat", _W, _LEGS, "quads glutes", 5),
    _row("Goblet squat", _W, _LEGS, "quads glutes", 2),
    _row("Leg press", _W, _LEGS, "quads glutes", 5),
    _row("Bulgarian split squat", _W, _LEGS, "quads glutes", 2, "split squat"),
    _row("Lunge", _W, _LEGS, "quads glutes", 2, "walking lunge, dumbbell lunge"),
    _row("Romanian deadlift", _W, _LEGS, "hamstrings glutes", 2.5, "stiff leg deadlift"),
    _row("Hip thrust", _W, _LEGS, "glutes hamstrings", 5, "glute bridge, barbell hip thrust"),
    _row("Leg extension", _W, _LEGS, "quads", 5),
    _row("Leg curl", _W, _LEGS, "hamstrings", 5, "lying leg curl, seated leg curl, hamstring curl"),
    _row("Calf raise", _W, _LEGS, "calves", 5, "standing calf raise, seated calf raise"),
    _row("Smith machine squat", _W, _LEGS, "quads glutes", 2.5, "smith squat"),
    _row("Step up", _W, _LEGS, "quads glutes", 2),
    _row("Hip abduction", _W, _LEGS, "glutes", 5, "abductor, abductor machine"),
    _row("Hip adduction", _W, _LEGS, "quads", 5, "adductor, adductor machine"),
    _row("Glute kickback", _W, _LEGS, "glutes", 2.5, "cable glute kickback"),
    _row("Good morning", _W, _LEGS, "hamstrings glutes", 2.5),
    # Core
    _row("Plank", _T, _CORE, "core", 2.5, "forearm plank"),
    _row("Side plank", _T, _CORE, "core"),
    _row("Hanging leg raise", _B, _CORE, "core", 2.5, "leg raise, hanging knee raise, knee raise"),
    _row("Crunch", _B, _CORE, "core", 2.5, "sit up"),
    _row("Cable crunch", _W, _CORE, "core", 5),
    _row("Russian twist", _B, _CORE, "core"),
    _row("Ab wheel", _B, _CORE, "core", 2.5, "ab rollout, ab wheel rollout"),
    _row("Mountain climber", _B, _CORE, "core"),
    _row("Bicycle crunch", _B, _CORE, "core"),
    # Cardio
    _row("Run", _C, _CARDIO, "cardio", 2.5, "running, jog, jogging, treadmill, treadmill run"),
    _row("Walk", _C, _CARDIO, "cardio", 2.5, "walking, incline walk, treadmill walk"),
    _row("Cycling", _C, _CARDIO, "cardio", 2.5, "bike, cycle, stationary bike, spin, spinning"),
    _row("Rowing machine", _C, _CARDIO, "cardio", 2.5, "rower, erg, rowing"),
    _row("Stair climber", _C, _CARDIO, "cardio", 2.5, "stairmaster, stair, stair master"),
    _row("Elliptical", _C, _CARDIO, "cardio", 2.5, "cross trainer"),
    _row("Swimming", _C, _CARDIO, "cardio", 2.5, "swim"),
    _row("Skipping", _C, _CARDIO, "cardio", 2.5, "jump rope, skipping rope"),
    _row("Badminton", _C, _CARDIO, "cardio"),
    _row("Football", _C, _CARDIO, "cardio", 2.5, "soccer"),
    _row("Cricket", _C, _CARDIO, "cardio"),
    _row("Tennis", _C, _CARDIO, "cardio"),
    _row("Basketball", _C, _CARDIO, "cardio"),
)

CATALOG: Final[tuple[Exercise, ...]] = tuple(exercise for exercise, _ in _ROWS)

_BY_NAME: Final[dict[str, Exercise]] = {}
for _exercise, _aliases in _ROWS:
    _BY_NAME[_exercise.key] = _exercise
    for _alias in _aliases:
        _BY_NAME[exercise_key(_alias)] = _exercise


# What a name that is not in the catalogue trains, from its words. First match wins, so a
# named muscle comes before a movement: "tricep cable row" is triceps, not back.
_NAME_RULES: Final = (
    (frozenset({"tricep"}), _PUSH, "triceps"),
    (frozenset({"bicep"}), _PULL, "biceps"),
    (frozenset({"squat", "lunge"}), _LEGS, "quads glutes"),
    (frozenset({"hamstring", "nordic"}), _LEGS, "hamstrings glutes"),
    (frozenset({"glute", "hip"}), _LEGS, "glutes hamstrings"),
    (frozenset({"calf", "calve"}), _LEGS, "calves"),
    (frozenset({"quad", "leg"}), _LEGS, "quads"),
    (frozenset({"deadlift"}), _PULL, "back glutes hamstrings"),
    (frozenset({"chest", "pec", "bench"}), _PUSH, "chest triceps"),
    (frozenset({"shoulder", "delt", "overhead", "military", "arnold"}), _PUSH, "shoulders triceps"),
    (frozenset({"lateral", "raise"}), _PUSH, "shoulders"),
    (frozenset({"lat", "back", "row", "pull", "chin", "shrug"}), _PULL, "back biceps"),
    (frozenset({"curl"}), _PULL, "biceps"),
    (frozenset({"fly"}), _PUSH, "chest"),
    (frozenset({"push", "kickback", "skull", "dip"}), _PUSH, "triceps"),
    (frozenset({"press"}), _PUSH, "chest triceps"),
    (frozenset({"ab", "abs", "core", "oblique", "crunch", "plank", "twist"}), _CORE, "core"),
    (
        frozenset({"run", "jog", "walk", "cycle", "bike", "swim", "treadmill", "cardio", "hiit"}),
        _CARDIO,
        "cardio",
    ),
)


def _inferred(name: str, key: str) -> Exercise | None:
    words = set(key.replace("chest supported", " ").split())
    for wanted, group, muscles in _NAME_RULES:
        if words & wanted:
            return Exercise(key, tidy_name(name), _W, group, tuple(muscles.split()), inferred=True)
    return None


def find_exercise(name: str) -> Exercise | None:
    """The exercise a name means. One outside the catalogue is read from the words in it;
    None is for a name that says nothing about what it trains."""
    key = exercise_key(name)
    found = _BY_NAME.get(key)
    if found is not None:
        return found
    kept = " ".join(word for word in key.split() if word not in _DROPPED_WHEN_UNKNOWN)
    return (_BY_NAME.get(kept) if kept else None) or _inferred(name, key)


def tidy_name(name: str) -> str:
    """How a name Zoop has not met is shown: as said, with a capital and single spaces."""
    text = " ".join(name.split())[:NAME_MAX]
    return text[:1].upper() + text[1:]
