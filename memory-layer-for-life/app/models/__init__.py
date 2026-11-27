"""SQLAlchemy models. Importing this package registers every table on ``Base.metadata``."""

from app.models.allowed_email import AllowedEmail
from app.models.analytics_event import AnalyticsEvent
from app.models.app_user import AppUser
from app.models.channel import Channel, ChannelCard
from app.models.chat_import import ChatImport
from app.models.chat_message import ChatMessage
from app.models.chat_thread import ChatThread
from app.models.daily_usage import DailyUsage
from app.models.day_plan import DayPlan
from app.models.document import Document
from app.models.document_chunk import DocumentChunk
from app.models.document_file import DocumentFile
from app.models.entity import Entity
from app.models.entity_mention import EntityMention
from app.models.evaluation import EvaluationCaseResult, EvaluationRun
from app.models.extraction_result import ExtractionResult
from app.models.feedback import Feedback
from app.models.follow_up import FollowUp
from app.models.insight_feedback import InsightFeedback
from app.models.llm_call import LlmCall
from app.models.memory import Memory
from app.models.memory_embedding import MemoryEmbedding
from app.models.memory_entity import MemoryEntity
from app.models.memory_event import MemoryEvent
from app.models.memory_relation import MemoryRelation
from app.models.memory_source import MemorySource
from app.models.mind_map import MindMap
from app.models.move_event import MoveEvent
from app.models.playground_run import PlaygroundRun
from app.models.processing_run import ProcessingRun
from app.models.processing_run_event import ProcessingRunEvent
from app.models.processing_run_message import ProcessingRunMessage
from app.models.push_token import PushToken
from app.models.raw_message import RawMessage
from app.models.saved_link import SavedLink
from app.models.scheduled_task import ScheduledTask
from app.models.scheduled_task_run import ScheduledTaskRun
from app.models.synced_item import SyncedItem
from app.models.tool_connection import ToolConnection
from app.models.usual_block import UsualBlock
from app.models.workout import BodyWeight, Workout, WorkoutSet

__all__ = [
    "AllowedEmail",
    "AnalyticsEvent",
    "AppUser",
    "BodyWeight",
    "Channel",
    "ChannelCard",
    "ChatImport",
    "ChatMessage",
    "ChatThread",
    "DailyUsage",
    "DayPlan",
    "Document",
    "DocumentChunk",
    "DocumentFile",
    "Entity",
    "EntityMention",
    "EvaluationCaseResult",
    "EvaluationRun",
    "ExtractionResult",
    "Feedback",
    "FollowUp",
    "InsightFeedback",
    "LlmCall",
    "Memory",
    "MemoryEmbedding",
    "MemoryEntity",
    "MemoryEvent",
    "MemoryRelation",
    "MemorySource",
    "MindMap",
    "MoveEvent",
    "PlaygroundRun",
    "ProcessingRun",
    "ProcessingRunEvent",
    "ProcessingRunMessage",
    "PushToken",
    "RawMessage",
    "SavedLink",
    "ScheduledTask",
    "ScheduledTaskRun",
    "SyncedItem",
    "ToolConnection",
    "UsualBlock",
    "Workout",
    "WorkoutSet",
]
