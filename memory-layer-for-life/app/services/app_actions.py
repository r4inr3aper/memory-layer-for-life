"""What the Approve and Decline buttons on an action card do (ADR-058).

Approving follows the three steps of the draft card. The first transaction moves the action
to running with its message locked, so two taps cannot both send. The app is called outside
any transaction, and the second one records how it went. An action that was interrupted
stays running and is never retried: it may already have gone out.
"""

import uuid
from datetime import datetime
from typing import Final

import structlog
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.clock import Clock, utc_now
from app.db.session import transaction
from app.domain.app_actions import APPROVAL_WINDOW
from app.domain.enums import AppActionStatus
from app.domain.errors import AppActionError, AttachmentUnavailableError
from app.domain.principal import Principal
from app.models.chat_message import ChatMessage
from app.repositories.chat_repository import ChatRepository
from app.schemas.message_metadata import AppAction, MessageMetadata
from app.services.approved_actions import ApprovedActions
from app.services.chat import existing_message, existing_thread

logger = structlog.get_logger(__name__)

_CAN_RUN: Final = frozenset({AppActionStatus.PENDING, AppActionStatus.FAILED})
_UNEXPECTED_FAILURE: Final = "Could not do this right now. Please try again."


class AppActionService:
    """What the Approve and Decline buttons on a card do."""

    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        actions: ApprovedActions,
        *,
        clock: Clock = utc_now,
    ) -> None:
        self._session_factory = session_factory
        self._actions = actions
        self._clock = clock

    async def approve(
        self,
        principal: Principal,
        thread_id: uuid.UUID,
        message_id: uuid.UUID,
        action_id: uuid.UUID,
    ) -> ChatMessage:
        """Run the stored action exactly as the card showed it.

        Nothing about the action comes from the request but its id, and an id only finds
        an action on the user's own message.
        """
        action = await self._claim(principal, thread_id, message_id, action_id)
        try:
            execution = await self._actions.run(
                principal,
                app=action.app,
                tool_slug=action.tool_slug,
                arguments=action.arguments,
            )
        except Exception as error:
            logger.warning(
                "app_action_failed",
                tool_slug=action.tool_slug,
                error_type=type(error).__name__,
            )
            return await self._settle(
                principal,
                thread_id,
                message_id,
                action_id,
                status=AppActionStatus.FAILED,
                error_message=_failure_message(error),
            )
        logger.info(
            "app_action_finished", tool_slug=action.tool_slug, successful=execution.successful
        )
        return await self._settle(
            principal,
            thread_id,
            message_id,
            action_id,
            status=AppActionStatus.DONE if execution.successful else AppActionStatus.FAILED,
            # Written here: a provider's own error text can echo the request.
            error_message=None
            if execution.successful
            else f"{action.app_name} could not do this. Check the details and try again.",
        )

    async def decline(
        self,
        principal: Principal,
        thread_id: uuid.UUID,
        message_id: uuid.UUID,
        action_id: uuid.UUID,
    ) -> ChatMessage:
        """Turn the action down. It can no longer be approved."""
        now = self._clock()
        async with transaction(self._session_factory) as session:
            message = await _locked_message(session, principal, thread_id, message_id)
            metadata = MessageMetadata.from_json(message.metadata_)
            action = _found(metadata, action_id)
            if action.status not in _CAN_RUN:
                raise AppActionError(f"This action was already {action.status.value}.")
            _replace(
                metadata,
                action.model_copy(
                    update={
                        "status": AppActionStatus.DECLINED,
                        "error_message": None,
                        "finished_at": now,
                    }
                ),
            )
            return _saved(message, metadata, now)

    async def _claim(
        self,
        principal: Principal,
        thread_id: uuid.UUID,
        message_id: uuid.UUID,
        action_id: uuid.UUID,
    ) -> AppAction:
        now = self._clock()
        expired = False
        async with transaction(self._session_factory) as session:
            message = await _locked_message(session, principal, thread_id, message_id)
            metadata = MessageMetadata.from_json(message.metadata_)
            action = _found(metadata, action_id)
            if action.status not in _CAN_RUN:
                raise AppActionError(f"This action was already {action.status.value}.")
            expired = now - action.created_at > APPROVAL_WINDOW
            claimed = action.model_copy(
                update={
                    "status": AppActionStatus.EXPIRED if expired else AppActionStatus.RUNNING,
                    "error_message": None,
                    "finished_at": now if expired else None,
                }
            )
            _replace(metadata, claimed)
            _saved(message, metadata, now)
        # Raised here so the expiry above is committed, and the card can show it.
        if expired:
            raise AppActionError("This is more than a day old. Ask again if you still want it.")
        return claimed

    async def _settle(
        self,
        principal: Principal,
        thread_id: uuid.UUID,
        message_id: uuid.UUID,
        action_id: uuid.UUID,
        *,
        status: AppActionStatus,
        error_message: str | None,
    ) -> ChatMessage:
        now = self._clock()
        async with transaction(self._session_factory) as session:
            message = await _locked_message(session, principal, thread_id, message_id)
            metadata = MessageMetadata.from_json(message.metadata_)
            _replace(
                metadata,
                _found(metadata, action_id).model_copy(
                    update={"status": status, "error_message": error_message, "finished_at": now}
                ),
            )
            return _saved(message, metadata, now)


async def _locked_message(
    session: AsyncSession,
    principal: Principal,
    thread_id: uuid.UUID,
    message_id: uuid.UUID,
) -> ChatMessage:
    chat = ChatRepository(session)
    await existing_thread(chat, principal, thread_id)
    return await existing_message(chat, thread_id, message_id)


def _found(metadata: MessageMetadata, action_id: uuid.UUID) -> AppAction:
    for action in metadata.app_actions or ():
        if action.id == action_id:
            return action
    raise AppActionError("This message has no such action.")


def _replace(metadata: MessageMetadata, updated: AppAction) -> None:
    metadata.app_actions = [
        updated if action.id == updated.id else action for action in metadata.app_actions or ()
    ]


def _saved(message: ChatMessage, metadata: MessageMetadata, now: datetime) -> ChatMessage:
    message.metadata_ = metadata.to_json()
    message.updated_at = now
    return message


def _failure_message(error: Exception) -> str:
    if isinstance(error, AppActionError | AttachmentUnavailableError):
        return error.message
    return _UNEXPECTED_FAILURE
