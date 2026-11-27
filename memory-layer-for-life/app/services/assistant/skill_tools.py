"""``use_skill``: lets the assistant open a skill the user did not pick from the menu."""

from collections.abc import Mapping

from pydantic import ValidationError

from app.domain.skills import USE_SKILL_TOOL, SkillCatalog
from app.integrations.assistant.base import ToolDefinition
from app.services.assistant.context import TurnContext
from app.services.assistant.prompts import skill_instructions
from app.services.assistant.tool_base import ToolInput, ToolOutput, invalid_input


class UseSkillInput(ToolInput):
    skill: str


class UseSkillTool:
    label = "Opening a skill"

    def __init__(self, skills: SkillCatalog) -> None:
        self._skills = skills
        self.definition = ToolDefinition(
            name=USE_SKILL_TOOL,
            description=(
                "Open a skill: a playbook for a specific job. Returns its instructions, "
                "which you then follow. The user sees that the skill is on and can turn it "
                "off."
            ),
            input_schema={
                "type": "object",
                "properties": {
                    "skill": {
                        "type": "string",
                        "enum": [skill.slug for skill in skills],
                    }
                },
                "required": ["skill"],
            },
        )

    async def run(self, arguments: Mapping[str, object], turn: TurnContext) -> ToolOutput:
        try:
            parsed = UseSkillInput.model_validate(arguments)
        except ValidationError as error:
            return invalid_input(error)
        skill = self._skills.find(parsed.skill)
        if skill is None:
            return ToolOutput(f"There is no skill named {parsed.skill}.", is_error=True)
        if turn.skill is not None and turn.skill.slug == skill.slug:
            return ToolOutput(f"{skill.title} is already on. Keep following it.")
        turn.skill = skill
        return ToolOutput(skill_instructions(skill))
