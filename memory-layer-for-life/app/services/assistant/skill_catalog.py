"""Reads the skills from ``app/skills/<slug>/SKILL.md``."""

from pathlib import Path
from typing import Final

from app.domain.skills import SkillCatalog, parse_skill

SKILLS_DIRECTORY: Final = Path(__file__).resolve().parents[2] / "skills"


def load_skill_catalog(directory: Path = SKILLS_DIRECTORY) -> SkillCatalog:
    """Raises ``InvalidSkillError`` for a broken file, so a bad skill stops the deploy
    instead of failing in a user's chat."""
    return SkillCatalog(
        parse_skill(path.read_text(encoding="utf-8"), directory=path.parent.name)
        for path in sorted(directory.glob("*/SKILL.md"))
    )
