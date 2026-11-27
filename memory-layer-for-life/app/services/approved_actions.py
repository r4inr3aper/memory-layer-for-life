"""Running what the user approved, and nothing else (ADR-058).

``ApprovedActions.run`` is the one way a change reaches an app on behalf of a person who
said yes. Its callers are the two cards a user can tap: the action card
(``app.services.app_actions``) and the job application draft (``app.services.chat``). It
takes a stored action, never anything the model is saying right now.
"""

import asyncio
from collections.abc import Mapping

from app.domain.errors import (
    ActionOutcomeUnknownError,
    AppActionError,
    AttachmentUnavailableError,
    IntegrationNotConfiguredError,
)
from app.domain.principal import Principal
from app.domain.tool_catalog import find_tool
from app.integrations.composio import SERVICE_NAME, ComposioClient, ComposioExecution
from app.services.attachments import AppAttachments, references
from app.services.tool_connections import ToolConnectionService


class ApprovedActions:
    """Runs a stored action in the user's app, as the user's account."""

    def __init__(
        self,
        composio: ComposioClient | None,
        connections: ToolConnectionService | None,
        attachments: AppAttachments | None,
    ) -> None:
        self._composio = composio
        self._connections = connections
        self._attachments = attachments

    async def run(
        self,
        principal: Principal,
        *,
        app: str,
        tool_slug: str,
        arguments: Mapping[str, object],
    ) -> ComposioExecution:
        composio = self._composio
        if composio is None or self._connections is None:
            raise IntegrationNotConfiguredError(SERVICE_NAME, "COMPOSIO_API_KEY")
        spec = find_tool(app)
        if spec is None:
            raise AppActionError(f"Unknown app '{app}' in this action.")
        if not tool_slug.lower().startswith(f"{spec.slug}_"):
            raise AppActionError(f"This action does not belong to {spec.name}.")
        accounts = (await self._connections.active_accounts(principal)).get(spec.slug, [])
        if not accounts:
            raise AppActionError(f"{spec.name} is not connected. Connect it and try again.")
        prepared = dict(arguments)
        if references(prepared):
            # The files the card showed, staged for this run; a deleted one stops it.
            if self._attachments is None:
                raise AttachmentUnavailableError("Files cannot be attached right now.")
            prepared = await self._attachments.stage(
                principal.id, prepared, toolkit=spec.slug, tool_slug=tool_slug
            )
        session_id = await composio.create_session(str(principal.id), spec.slug, accounts)
        try:
            return await composio.execute_tool(session_id, tool_slug, prepared)
        except asyncio.CancelledError:
            raise
        except Exception as error:
            raise ActionOutcomeUnknownError(spec.name) from error
