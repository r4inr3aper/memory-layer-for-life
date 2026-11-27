"""Skills: playbooks for specific jobs, the same for every user.

A skill is one ``SKILL.md`` file in the Agent Skills format (agentskills.io): YAML
frontmatter, then the instructions. This module holds the rules and touches no files;
``app.services.assistant.skill_catalog`` reads them. Adding a skill means adding a file:
the app lists whatever the API serves, so no app release is needed.
"""

import re
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from datetime import datetime
from typing import Final

import yaml

MAX_DESCRIPTION_CHARS: Final = 240
# The most a skill's instructions can add to a request; every step of a turn pays for them.
MAX_INSTRUCTION_CHARS: Final = 6_000
# The message field shows it on one line, beside two buttons, on the narrowest phone.
MAX_PLACEHOLDER_CHARS: Final = 32
# Examples wrap in cards above the keyboard: this keeps each to about two lines.
MAX_EXAMPLE_CHARS: Final = 60
USE_SKILL_TOOL: Final = "use_skill"

_FRONTMATTER: Final = re.compile(r"\A---\n(.*?)\n---\n(.*)\Z", re.DOTALL)
_SLUG: Final = re.compile(r"[a-z][a-z0-9-]{0,31}")
_COMMAND: Final = re.compile(r"/([a-z][a-z0-9-]{0,31})(?:\s+|$)", re.IGNORECASE)
_LIST_SEPARATOR: Final = "|"
_DEFAULT_ORDER: Final = 1000


class InvalidSkillError(ValueError):
    """A ``SKILL.md`` file breaks the format. Raised at startup, never during a request."""


@dataclass(frozen=True, slots=True)
class Skill:
    slug: str
    title: str
    tagline: str
    # What the assistant reads when it decides whether a request fits this skill.
    description: str
    icon: str
    placeholder: str
    examples: tuple[str, ...]
    # Catalog slugs of the apps that make the skill better. None of them is required.
    apps: tuple[str, ...]
    allowed_tools: frozenset[str]
    instructions: str
    order: int = _DEFAULT_ORDER
    # Its replies are held back and checked against what the turn read (domain.grounding).
    verifies_facts: bool = False

    @property
    def command(self) -> str:
        return f"/{self.slug}"

    def allows(self, tool: str) -> bool:
        return tool == USE_SKILL_TOOL or tool in self.allowed_tools


@dataclass(frozen=True, slots=True)
class SkillCommand:
    """A message split into the skill it starts with and the rest of its text."""

    skill: Skill
    text: str


class SkillCatalog:
    """The skills in display order. Built once at startup and never changed."""

    def __init__(self, skills: Iterable[Skill] = ()) -> None:
        self._skills = tuple(sorted(skills, key=lambda skill: (skill.order, skill.slug)))
        self._by_slug = {skill.slug: skill for skill in self._skills}

    def __iter__(self) -> Iterator[Skill]:
        return iter(self._skills)

    def __len__(self) -> int:
        return len(self._skills)

    def find(self, slug: str | None) -> Skill | None:
        """``None`` also for a skill that was removed after a thread started using it."""
        return self._by_slug.get(slug.lower()) if slug else None

    def parse_command(self, text: str) -> SkillCommand | None:
        """``/refund the airline lost my bag`` as a skill and its text. Anything else that
        starts with a slash is an ordinary message."""
        match = _COMMAND.match(text)
        skill = self.find(match.group(1)) if match else None
        if match is None or skill is None:
            return None
        return SkillCommand(skill, text[match.end() :].strip())


def active_slug(slug: str | None, active_until: datetime | None, now: datetime) -> str | None:
    """The skill a thread is in right now. It lapses on its own, because the main thread
    never ends and yesterday's skill must not colour today's message."""
    if slug is None or active_until is None or active_until <= now:
        return None
    return slug


def parse_skill(text: str, *, directory: str) -> Skill:
    """Read one ``SKILL.md``. ``directory`` is the folder it sits in, which must match its
    name, as the format requires."""
    match = _FRONTMATTER.match(text.replace("\r\n", "\n"))
    if match is None:
        raise InvalidSkillError(f"{directory}: no frontmatter")
    try:
        header = yaml.safe_load(match.group(1))
    except yaml.YAMLError as error:
        raise InvalidSkillError(f"{directory}: frontmatter is not YAML") from error
    if not isinstance(header, dict):
        raise InvalidSkillError(f"{directory}: frontmatter is not a mapping")
    metadata = header.get("metadata")
    if not isinstance(metadata, dict):
        raise InvalidSkillError(f"{directory}: metadata is missing")

    slug = _required(header, "name", directory)
    if slug != directory or _SLUG.fullmatch(slug) is None:
        raise InvalidSkillError(f"{directory}: name must be the folder's name, in lowercase")
    description = _required(header, "description", directory)
    if len(description) > MAX_DESCRIPTION_CHARS:
        raise InvalidSkillError(f"{directory}: description over {MAX_DESCRIPTION_CHARS} chars")
    instructions = match.group(2).strip()
    if not instructions:
        raise InvalidSkillError(f"{directory}: no instructions")
    if len(instructions) > MAX_INSTRUCTION_CHARS:
        raise InvalidSkillError(f"{directory}: instructions over {MAX_INSTRUCTION_CHARS} chars")
    placeholder = _required(metadata, "placeholder", directory)
    if len(placeholder) > MAX_PLACEHOLDER_CHARS:
        raise InvalidSkillError(f"{directory}: placeholder over {MAX_PLACEHOLDER_CHARS} chars")
    allowed = _required(header, "allowed-tools", directory).split()
    examples = _list(_required(metadata, "examples", directory))
    if not examples:
        raise InvalidSkillError(f"{directory}: no examples")
    if any(len(example) > MAX_EXAMPLE_CHARS for example in examples):
        raise InvalidSkillError(f"{directory}: an example is over {MAX_EXAMPLE_CHARS} chars")

    return Skill(
        slug=slug,
        title=_required(metadata, "title", directory),
        tagline=_required(metadata, "tagline", directory),
        description=description,
        icon=_required(metadata, "icon", directory),
        placeholder=placeholder,
        examples=examples,
        apps=tuple(str(metadata.get("apps", "")).split()),
        allowed_tools=frozenset(allowed),
        instructions=instructions,
        order=_order(metadata.get("order"), directory),
        verifies_facts=str(metadata.get("verify", "")).strip() == "facts",
    )


def _required(section: dict[object, object], key: str, directory: str) -> str:
    value = section.get(key)
    if not isinstance(value, str) or not value.strip():
        raise InvalidSkillError(f"{directory}: {key} is missing")
    return " ".join(value.split())


def _list(value: str) -> tuple[str, ...]:
    return tuple(item.strip() for item in value.split(_LIST_SEPARATOR) if item.strip())


def _order(value: object, directory: str) -> int:
    if value is None:
        return _DEFAULT_ORDER
    try:
        return int(str(value))
    except ValueError as error:
        raise InvalidSkillError(f"{directory}: order is not a number") from error
