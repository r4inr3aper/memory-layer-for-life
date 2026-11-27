from typing import Any

from fastapi import APIRouter

from app.api.dependencies import PrincipalDep, SkillCatalogDep
from app.api.v1.app_mappers import to_skill_response
from app.core.exceptions import ErrorResponse
from app.schemas.app import SkillResponse

router = APIRouter()

_AUTH: dict[int | str, dict[str, Any]] = {
    401: {"model": ErrorResponse, "description": "No valid access token"},
    503: {"model": ErrorResponse, "description": "User sign-in is not configured"},
}


@router.get(
    "",
    response_model=list[SkillResponse],
    responses=_AUTH,
    summary="List skills",
    description="Every skill, in the order to show them. The same for every user.",
)
async def list_skills(_: PrincipalDep, skills: SkillCatalogDep) -> list[SkillResponse]:
    return [to_skill_response(skill) for skill in skills]
