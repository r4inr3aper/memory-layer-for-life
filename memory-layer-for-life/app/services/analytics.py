# ruff: noqa: E501  (the SQL reads better on long lines than wrapped)
"""Product analytics (ADR-066): storing what the app sends, and reading it back for the
operator's dashboard.

A person is counted by their user id once signed in, and by their install before. Days are
UTC days. Everything here reads `analytics_events` only: no message, memory, or file is ever
joined in, so the dashboard cannot show what anyone wrote.
"""

import asyncio
import uuid
from collections import defaultdict
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import TYPE_CHECKING, Any, Final

from sqlalchemy import text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.clock import Clock, utc_now
from app.db.session import transaction
from app.domain.principal import Principal
from app.models.analytics_event import AnalyticsEvent
from app.schemas.analytics import AnalyticsBatch

if TYPE_CHECKING:
    from collections.abc import Awaitable, Callable, Sequence

_OWNER_VIEW_KEPT: Final = timedelta(seconds=120)

# A device clock can be wrong; an event's time is kept within this reach of its arrival.
_FUTURE_SLACK: Final = timedelta(minutes=5)
_PAST_REACH: Final = timedelta(days=30)

ACTOR: Final = "coalesce(user_id::text, 'install:' || install_id)"


@dataclass(frozen=True, slots=True)
class Feature:
    key: str
    label: str
    # SQL condition on one event that means the feature was used.
    condition: str


FEATURES: Final[tuple[Feature, ...]] = (
    Feature("chat", "Sent a message", "name = 'message_sent'"),
    Feature("skills", "Used a skill", "name = 'message_sent' AND properties->>'skill' IS NOT NULL"),
    Feature("today", "Opened Today", "name = 'screen_view' AND screen = 'feed'"),
    Feature(
        "today_tap", "Tapped a Today tile", "name = 'tap' AND properties->>'label' LIKE 'today.%'"
    ),
    Feature("moves", "Decided on a card", "name = 'move_decided'"),
    Feature("moods", "Picked a mood", "name = 'mood_picked'"),
    Feature("mind", "Opened Your mind", "name = 'screen_view' AND screen = 'mind'"),
    Feature("look_back", "Searched Look back", "name = 'look_back_search'"),
    Feature("tasks", "Ticked or moved a to-do", "name = 'todo_action'"),
    Feature(
        "routines", "Opened Routines", "name = 'segment' AND properties->>'value' = 'schedules'"
    ),
    Feature("on_it", "Opened On it", "name = 'segment' AND properties->>'value' = 'onit'"),
    Feature("approvals", "Approved or declined an action", "name = 'app_action_decided'"),
    Feature("appearance", "Changed the appearance", "name = 'appearance_changed'"),
    Feature("channels", "Made a channel", "name = 'channel_created'"),
    Feature("gym", "Logged a workout", "name = 'gym_saved'"),
)

# Ordered steps; a person reaches a step by doing it after the one before.
FUNNELS: Final[dict[str, tuple[tuple[str, str], ...]]] = {
    "Activation": (
        ("Opened the app", "name = 'app_open'"),
        ("Sent a message", "name = 'message_sent'"),
        ("Got a reply", "name = 'reply_finished' AND properties->>'ok' = 'true'"),
        ("Sent a second message", "name = 'message_sent'"),
    ),
    "Moves": (
        ("Opened Moves", "name = 'screen_view' AND screen = 'moves'"),
        ("Decided on a card", "name = 'move_decided'"),
        ("Played a card", "name = 'move_decided' AND properties->>'decision' = 'played'"),
        ("Finished the hand", "name = 'move_decided' AND properties->>'last' = 'true'"),
    ),
    "Your mind": (
        ("Opened Moves", "name = 'screen_view' AND screen = 'moves'"),
        ("Opened Your mind", "name = 'screen_view' AND screen = 'mind'"),
        ("Acted on it", "name = 'tap' AND screen = 'mind' AND properties->>'kind' = 'chip'"),
    ),
}


def _clamp(at: datetime, received: datetime) -> datetime:
    if at.tzinfo is None:
        at = at.replace(tzinfo=UTC)
    return min(max(at, received - _PAST_REACH), received + _FUTURE_SLACK)


def _percent(part: float, whole: float) -> float:
    return round(100 * part / whole, 1) if whole else 0.0


class AnalyticsService:
    def __init__(
        self, session_factory: async_sessionmaker[AsyncSession], *, clock: Clock = utc_now
    ) -> None:
        self._session_factory = session_factory
        self._clock = clock
        self._owner_views: dict[tuple[str, int], tuple[datetime, dict[str, Any]]] = {}

    # --- Storing ------------------------------------------------------------------------

    async def ingest(self, principal: Principal | None, batch: AnalyticsBatch) -> int:
        now = self._clock()
        context = batch.context
        rows = [
            {
                "id": event.id,
                "user_id": principal.id if principal else None,
                "install_id": context.install_id,
                "session_id": event.session_id,
                "name": event.name,
                "screen": event.screen,
                "properties": event.props,
                "occurred_at": _clamp(event.at, now),
                "received_at": now,
                "app_version": context.app_version,
                "build": context.build,
                "platform": context.platform,
                "os_version": context.os_version,
                "device": context.device,
                "locale": context.locale,
                "timezone": context.timezone,
                "network": context.network,
            }
            for event in batch.events
        ]
        async with transaction(self._session_factory) as session:
            result = await session.execute(
                insert(AnalyticsEvent).values(rows).on_conflict_do_nothing(index_elements=["id"])
            )
        return int(getattr(result, "rowcount", 0) or 0)

    # --- Reading, for the operator ------------------------------------------------------

    async def _rows(self, sql: str, **params: Any) -> list[dict[str, Any]]:
        async with self._session_factory() as session:
            result = await session.execute(text(sql), params)
            return [dict(row._mapping) for row in result]

    def _since(self, days: int) -> datetime:
        today = self._clock().astimezone(UTC).date()
        return datetime.combine(today - timedelta(days=days - 1), datetime.min.time(), UTC)

    async def overview(self, days: int) -> dict[str, Any]:
        since = self._since(days)
        daily = await self._rows(
            f"""
            WITH recent AS (
              SELECT (occurred_at AT TIME ZONE 'UTC')::date AS day, {ACTOR} AS actor, session_id, name
              FROM analytics_events WHERE occurred_at >= :since
            ),
            per_person AS (
              SELECT day, actor, count(*) AS events,
                     count(*) FILTER (WHERE name = 'message_sent') AS messages,
                     count(*) FILTER (WHERE name = 'move_decided') AS moves
              FROM recent GROUP BY day, actor
            ),
            day_sessions AS (
              SELECT day, count(DISTINCT session_id) AS sessions FROM recent GROUP BY day
            ),
            first_seen AS (
              SELECT {ACTOR} AS actor, min((occurred_at AT TIME ZONE 'UTC')::date) AS day
              FROM analytics_events GROUP BY 1
            )
            SELECT p.day,
                   count(*) AS active,
                   max(s.sessions) AS sessions,
                   sum(p.events) AS events,
                   sum(p.messages) AS messages,
                   sum(p.moves) AS moves,
                   count(*) FILTER (WHERE f.day = p.day) AS new_people
            FROM per_person p
            JOIN first_seen f ON f.actor = p.actor
            JOIN day_sessions s ON s.day = p.day
            GROUP BY p.day ORDER BY p.day
            """,
            since=since,
        )
        by_day = {row["day"]: row for row in daily}
        series: list[dict[str, Any]] = []
        for offset in range(days):
            day = since.date() + timedelta(days=offset)
            row = by_day.get(day, {})
            series.append(
                {
                    "day": day.isoformat(),
                    "active": int(row.get("active", 0)),
                    "sessions": int(row.get("sessions", 0)),
                    "events": int(row.get("events", 0)),
                    "messages": int(row.get("messages", 0)),
                    "moves": int(row.get("moves", 0)),
                    "new_people": int(row.get("new_people", 0)),
                }
            )
        windows = await self._rows(
            f"""
            SELECT
              count(DISTINCT {ACTOR}) FILTER (WHERE occurred_at >= :day) AS dau,
              count(DISTINCT {ACTOR}) FILTER (WHERE occurred_at >= :week) AS wau,
              count(DISTINCT {ACTOR}) FILTER (WHERE occurred_at >= :month) AS mau
            FROM analytics_events WHERE occurred_at >= :month
            """,
            day=self._since(1),
            week=self._since(7),
            month=self._since(30),
        )
        sessions = await self._rows(
            """
            SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY seconds) AS median,
                   avg(seconds) AS mean, count(*) AS count
            FROM (
              SELECT session_id, extract(epoch FROM max(occurred_at) - min(occurred_at)) AS seconds
              FROM analytics_events WHERE occurred_at >= :since GROUP BY session_id
            ) s
            """,
            since=since,
        )
        window = windows[0] if windows else {"dau": 0, "wau": 0, "mau": 0}
        last_week = series[-7:]
        mean_active = sum(int(item["active"]) for item in last_week) / max(1, len(last_week))
        session = sessions[0] if sessions else {}
        return {
            "days": days,
            "series": series,
            "dau": int(window["dau"] or 0),
            "wau": int(window["wau"] or 0),
            "mau": int(window["mau"] or 0),
            "stickiness": _percent(mean_active, float(window["mau"] or 0)),
            "sessions": int(session.get("count") or 0),
            "session_median_seconds": round(float(session.get("median") or 0)),
            "session_mean_seconds": round(float(session.get("mean") or 0)),
        }

    async def retention(self, weeks: int) -> dict[str, Any]:
        rows = await self._rows(
            f"""
            WITH activity AS (
              SELECT DISTINCT {ACTOR} AS actor,
                     date_trunc('week', occurred_at AT TIME ZONE 'UTC')::date AS week
              FROM analytics_events
            ),
            cohorts AS (SELECT actor, min(week) AS cohort FROM activity GROUP BY actor)
            SELECT c.cohort, ((a.week - c.cohort) / 7) AS offset_weeks, count(DISTINCT a.actor) AS people
            FROM cohorts c JOIN activity a ON a.actor = c.actor
            WHERE c.cohort >= :since
            GROUP BY 1, 2 ORDER BY 1, 2
            """,
            since=(self._clock().astimezone(UTC).date() - timedelta(weeks=weeks)),
        )
        cohorts: dict[date, dict[int, int]] = defaultdict(dict)
        for row in rows:
            cohorts[row["cohort"]][int(row["offset_weeks"])] = int(row["people"])
        table = []
        for cohort in sorted(cohorts):
            counts = cohorts[cohort]
            size = counts.get(0, 0)
            table.append(
                {
                    "cohort": cohort.isoformat(),
                    "size": size,
                    "weeks": [
                        _percent(counts.get(offset, 0), size)
                        for offset in range(0, max(counts) + 1)
                    ],
                }
            )
        day_rows = await self._rows(
            f"""
            WITH activity AS (
              SELECT DISTINCT {ACTOR} AS actor, (occurred_at AT TIME ZONE 'UTC')::date AS day
              FROM analytics_events
            ),
            firsts AS (SELECT actor, min(day) AS first_day FROM activity GROUP BY actor)
            SELECT
              count(*) AS people,
              count(*) FILTER (WHERE EXISTS (SELECT 1 FROM activity a WHERE a.actor = f.actor AND a.day = f.first_day + 1)) AS d1,
              count(*) FILTER (WHERE EXISTS (SELECT 1 FROM activity a WHERE a.actor = f.actor AND a.day BETWEEN f.first_day + 1 AND f.first_day + 7)) AS d7,
              count(*) FILTER (WHERE EXISTS (SELECT 1 FROM activity a WHERE a.actor = f.actor AND a.day BETWEEN f.first_day + 8 AND f.first_day + 30)) AS d30,
              count(*) FILTER (WHERE f.first_day <= :d1_cut) AS d1_base,
              count(*) FILTER (WHERE f.first_day <= :d7_cut) AS d7_base,
              count(*) FILTER (WHERE f.first_day <= :d30_cut) AS d30_base
            FROM firsts f
            """,
            d1_cut=self._clock().astimezone(UTC).date() - timedelta(days=1),
            d7_cut=self._clock().astimezone(UTC).date() - timedelta(days=7),
            d30_cut=self._clock().astimezone(UTC).date() - timedelta(days=30),
        )
        days_row = day_rows[0] if day_rows else {}
        return {
            "cohorts": table,
            "day1": _percent(days_row.get("d1") or 0, days_row.get("d1_base") or 0),
            "day7": _percent(days_row.get("d7") or 0, days_row.get("d7_base") or 0),
            "day30": _percent(days_row.get("d30") or 0, days_row.get("d30_base") or 0),
            "people": int(days_row.get("people") or 0),
        }

    async def features(self, days: int) -> dict[str, Any]:
        since = self._since(days)
        active = await self._rows(
            f"SELECT count(DISTINCT {ACTOR}) AS people FROM analytics_events WHERE occurred_at >= :since",
            since=since,
        )
        total = int(active[0]["people"] or 0) if active else 0
        selects = ",\n".join(
            f'count(DISTINCT {ACTOR}) FILTER (WHERE {feature.condition}) AS "{feature.key}_people", '
            f'count(*) FILTER (WHERE {feature.condition}) AS "{feature.key}_events"'
            for feature in FEATURES
        )
        counts = (
            await self._rows(
                f"SELECT {selects} FROM analytics_events WHERE occurred_at >= :since", since=since
            )
        )[0]
        features = [
            {
                "key": feature.key,
                "label": feature.label,
                "people": int(counts[f"{feature.key}_people"] or 0),
                "events": int(counts[f"{feature.key}_events"] or 0),
                "adoption": _percent(int(counts[f"{feature.key}_people"] or 0), total),
            }
            for feature in FEATURES
        ]
        screens = await self._rows(
            f"""
            SELECT screen,
                   count(*) FILTER (WHERE name = 'screen_view') AS views,
                   count(DISTINCT {ACTOR}) FILTER (WHERE name = 'screen_view') AS people,
                   coalesce(sum((properties->>'seconds')::numeric) FILTER (WHERE name = 'screen_left'), 0) AS seconds
            FROM analytics_events
            WHERE occurred_at >= :since AND screen IS NOT NULL AND name IN ('screen_view', 'screen_left')
            GROUP BY screen ORDER BY views DESC LIMIT 30
            """,
            since=since,
        )
        taps = await self._rows(
            f"""
            SELECT screen, properties->>'kind' AS kind, properties->>'label' AS label,
                   count(*) AS taps, count(DISTINCT {ACTOR}) AS people
            FROM analytics_events
            WHERE occurred_at >= :since AND name = 'tap'
            GROUP BY 1, 2, 3 ORDER BY taps DESC LIMIT 40
            """,
            since=since,
        )
        events = await self._rows(
            f"""
            SELECT name, count(*) AS events, count(DISTINCT {ACTOR}) AS people
            FROM analytics_events WHERE occurred_at >= :since
            GROUP BY name ORDER BY events DESC LIMIT 40
            """,
            since=since,
        )
        return {
            "active_people": total,
            "features": features,
            "screens": [
                {
                    "screen": row["screen"],
                    "views": int(row["views"]),
                    "people": int(row["people"]),
                    "minutes": round(float(row["seconds"]) / 60, 1),
                }
                for row in screens
            ],
            "taps": [
                {
                    "screen": row["screen"],
                    "kind": row["kind"],
                    "label": row["label"],
                    "taps": int(row["taps"]),
                    "people": int(row["people"]),
                }
                for row in taps
            ],
            "events": [
                {"name": row["name"], "events": int(row["events"]), "people": int(row["people"])}
                for row in events
            ],
        }

    async def funnels(self, days: int) -> list[dict[str, Any]]:
        since = self._since(days)
        result = []
        for title, steps in FUNNELS.items():
            # Each person's events of any step, in time order; walked in Python, as a person
            # reaches step n only by doing it after step n - 1.
            union = " OR ".join(f"({condition})" for _, condition in steps)
            rows = await self._rows(
                f"""
                SELECT {ACTOR} AS actor, occurred_at, name,
                       ARRAY[{", ".join(f"CASE WHEN {condition} THEN true ELSE false END" for _, condition in steps)}] AS matches
                FROM analytics_events
                WHERE occurred_at >= :since AND ({union})
                ORDER BY actor, occurred_at
                """,
                since=since,
            )
            reached: dict[str, int] = {}
            for row in rows:
                actor = row["actor"]
                step = reached.get(actor, -1)
                matches: Sequence[bool] = row["matches"]
                if step + 1 < len(steps) and matches[step + 1]:
                    reached[actor] = step + 1
            counts = [
                sum(1 for value in reached.values() if value >= index)
                for index in range(len(steps))
            ]
            result.append(
                {
                    "title": title,
                    "steps": [
                        {
                            "label": label,
                            "people": counts[index],
                            "of_start": _percent(counts[index], counts[0]),
                            "of_previous": _percent(counts[index], counts[index - 1])
                            if index
                            else 100.0,
                        }
                        for index, (label, _) in enumerate(steps)
                    ],
                }
            )
        return result

    async def performance(self, days: int) -> dict[str, Any]:
        since = self._since(days)
        requests = await self._rows(
            """
            SELECT properties->>'method' AS method, properties->>'path' AS path, count(*) AS calls,
                   count(*) FILTER (WHERE properties->>'ok' = 'false') AS failures,
                   percentile_cont(0.5) WITHIN GROUP (ORDER BY (properties->>'ms')::numeric) AS p50,
                   percentile_cont(0.95) WITHIN GROUP (ORDER BY (properties->>'ms')::numeric) AS p95
            FROM analytics_events
            WHERE occurred_at >= :since AND name = 'api_request' AND properties ? 'ms'
            GROUP BY 1, 2 ORDER BY calls DESC LIMIT 40
            """,
            since=since,
        )
        replies = await self._rows(
            """
            SELECT count(*) AS replies,
                   count(*) FILTER (WHERE properties->>'ok' = 'false') AS failures,
                   percentile_cont(0.5) WITHIN GROUP (ORDER BY (properties->>'first_words_ms')::numeric) AS first_p50,
                   percentile_cont(0.95) WITHIN GROUP (ORDER BY (properties->>'first_words_ms')::numeric) AS first_p95,
                   percentile_cont(0.5) WITHIN GROUP (ORDER BY (properties->>'total_ms')::numeric) AS total_p50,
                   percentile_cont(0.95) WITHIN GROUP (ORDER BY (properties->>'total_ms')::numeric) AS total_p95
            FROM analytics_events
            WHERE occurred_at >= :since AND name = 'reply_finished'
            """,
            since=since,
        )
        errors = await self._rows(
            f"""
            SELECT properties->>'where' AS "where", properties->>'error' AS error,
                   properties->>'message' AS message, properties->>'frame' AS frame,
                   count(*) AS count, count(DISTINCT {ACTOR}) AS people, max(occurred_at) AS last_seen,
                   min(app_version) AS first_version, max(app_version) AS last_version
            FROM analytics_events
            WHERE occurred_at >= :since AND name = 'app_error'
            GROUP BY 1, 2, 3, 4 ORDER BY count DESC LIMIT 30
            """,
            since=since,
        )
        networks = await self._rows(
            """
            SELECT coalesce(network, 'unknown') AS network, count(*) AS calls,
                   count(*) FILTER (WHERE properties->>'ok' = 'false') AS failures,
                   percentile_cont(0.5) WITHIN GROUP (ORDER BY (properties->>'ms')::numeric) AS p50
            FROM analytics_events
            WHERE occurred_at >= :since AND name = 'api_request' AND properties ? 'ms'
            GROUP BY 1 ORDER BY calls DESC
            """,
            since=since,
        )
        screens = await self._rows(
            """
            SELECT properties->>'screen' AS screen, count(*) AS loads,
                   count(*) FILTER (WHERE properties->>'from_cache' = 'true') AS from_cache,
                   percentile_cont(0.5) WITHIN GROUP (ORDER BY (properties->>'ms')::numeric) AS p50,
                   percentile_cont(0.95) WITHIN GROUP (ORDER BY (properties->>'ms')::numeric) AS p95
            FROM analytics_events
            WHERE occurred_at >= :since AND name = 'screen_ready'
            GROUP BY 1 ORDER BY loads DESC
            """,
            since=since,
        )
        reply = replies[0] if replies else {}

        def ms(value: Any) -> int | None:
            return None if value is None else round(float(value))

        return {
            "requests": [
                {
                    "method": row["method"],
                    "path": row["path"],
                    "calls": int(row["calls"]),
                    "failure_rate": _percent(int(row["failures"]), int(row["calls"])),
                    "p50_ms": ms(row["p50"]),
                    "p95_ms": ms(row["p95"]),
                }
                for row in requests
            ],
            "replies": {
                "count": int(reply.get("replies") or 0),
                "failure_rate": _percent(
                    int(reply.get("failures") or 0), int(reply.get("replies") or 0)
                ),
                "first_words_p50_ms": ms(reply.get("first_p50")),
                "first_words_p95_ms": ms(reply.get("first_p95")),
                "total_p50_ms": ms(reply.get("total_p50")),
                "total_p95_ms": ms(reply.get("total_p95")),
            },
            "errors": [
                {
                    "where": row["where"],
                    "error": row["error"],
                    "message": row["message"],
                    "frame": row["frame"],
                    "count": int(row["count"]),
                    "people": int(row["people"]),
                    "last_seen": row["last_seen"].isoformat() if row["last_seen"] else None,
                    "versions": f"{row['first_version']} to {row['last_version']}",
                }
                for row in errors
            ],
            "networks": [
                {
                    "network": row["network"],
                    "calls": int(row["calls"]),
                    "failure_rate": _percent(int(row["failures"]), int(row["calls"])),
                    "p50_ms": ms(row["p50"]),
                }
                for row in networks
            ],
            "screens": [
                {
                    "screen": row["screen"],
                    "loads": int(row["loads"]),
                    "from_cache": _percent(int(row["from_cache"]), int(row["loads"])),
                    "p50_ms": ms(row["p50"]),
                    "p95_ms": ms(row["p95"]),
                }
                for row in screens
            ],
        }

    async def people(self, days: int) -> list[dict[str, Any]]:
        since = self._since(days)
        rows = await self._rows(
            f"""
            SELECT {ACTOR} AS actor, e.user_id, u.email, u.display_name,
                   min(e.occurred_at) AS first_seen, max(e.occurred_at) AS last_seen,
                   count(DISTINCT (e.occurred_at AT TIME ZONE 'UTC')::date) AS days_active,
                   count(DISTINCT e.session_id) AS sessions,
                   count(*) AS events,
                   count(*) FILTER (WHERE e.name = 'message_sent') AS messages,
                   count(*) FILTER (WHERE e.name = 'move_decided') AS moves,
                   count(*) FILTER (WHERE e.name = 'app_error') AS errors,
                   max(e.platform) AS platform, max(e.app_version) AS app_version,
                   max(e.device) AS device
            FROM analytics_events e LEFT JOIN app_users u ON u.id = e.user_id
            WHERE e.occurred_at >= :since
            GROUP BY 1, 2, 3, 4 ORDER BY last_seen DESC LIMIT 200
            """,
            since=since,
        )
        return [
            {
                "actor": row["actor"],
                "user_id": str(row["user_id"]) if row["user_id"] else None,
                "name": row["display_name"] or row["email"] or "Not signed in",
                "email": row["email"],
                "first_seen": row["first_seen"].isoformat(),
                "last_seen": row["last_seen"].isoformat(),
                "days_active": int(row["days_active"]),
                "sessions": int(row["sessions"]),
                "events": int(row["events"]),
                "messages": int(row["messages"]),
                "moves": int(row["moves"]),
                "errors": int(row["errors"]),
                "platform": row["platform"],
                "app_version": row["app_version"],
                "device": row["device"],
            }
            for row in rows
        ]

    async def timeline(self, actor: str, limit: int) -> list[dict[str, Any]]:
        if actor.startswith("install:"):
            condition, value = (
                "install_id = :value AND user_id IS NULL",
                actor.removeprefix("install:"),
            )
        else:
            condition, value = "user_id = :value", str(uuid.UUID(actor))
        rows = await self._rows(
            f"""
            SELECT occurred_at, name, screen, properties, session_id, network, app_version
            FROM analytics_events WHERE {condition}
            ORDER BY occurred_at DESC LIMIT :limit
            """,
            value=value,
            limit=limit,
        )
        return [
            {
                "at": row["occurred_at"].isoformat(),
                "name": row["name"],
                "screen": row["screen"],
                "props": row["properties"],
                "session": row["session_id"][:8],
                "network": row["network"],
                "app_version": row["app_version"],
            }
            for row in rows
        ]

    async def _kept(
        self, key: tuple[str, int], load: "Callable[[], Awaitable[dict[str, Any]]]"
    ) -> dict[str, Any]:
        """The owner opens this over and over; the numbers barely move within a minute or two."""
        now = self._clock()
        kept = self._owner_views.get(key)
        if kept is not None and kept[0] > now:
            return kept[1]
        value = await load()
        self._owner_views[key] = (now + _OWNER_VIEW_KEPT, value)
        return value

    async def owner_summary(self, days: int) -> dict[str, Any]:
        """The top of the owner's dashboard, on its own so it can draw first (ADR-082)."""

        async def load() -> dict[str, Any]:
            overview, retention = await asyncio.gather(self.overview(days), self.retention(8))
            return {
                "overview": overview,
                "retention": {key: retention[key] for key in ("day1", "day7", "day30", "people")},
            }

        return await self._kept(("summary", days), load)

    async def owner_details(self, days: int) -> dict[str, Any]:
        """The rest of it, without anything tied to one person."""

        async def load() -> dict[str, Any]:
            features, funnels, performance, insights = await asyncio.gather(
                self.features(days),
                self.funnels(days),
                self.performance(min(days, 30)),
                self.insights(),
            )
            return {
                "features": features["features"],
                "funnels": funnels,
                "replies": performance["replies"],
                "slow_requests": sorted(
                    performance["requests"], key=lambda row: row["p95_ms"] or 0, reverse=True
                )[:5],
                "errors": [
                    {key: row[key] for key in ("where", "error", "count", "people")}
                    for row in performance["errors"][:5]
                ],
                "insights": insights,
            }

        return await self._kept(("details", days), load)

    async def insights(self) -> list[dict[str, str]]:
        """What changed or stands out, in plain words, from the numbers above."""
        found: list[dict[str, str]] = []
        overview = await self.overview(14)
        series = overview["series"]
        this_week = series[-7:]
        last_week = series[:7]

        def mean(items: list[dict[str, Any]], key: str) -> float:
            return float(sum(float(item[key]) for item in items)) / max(1, len(items))

        for key, label in (
            ("active", "Daily active people"),
            ("messages", "Messages a day"),
            ("moves", "Cards decided a day"),
        ):
            now_value, before = mean(this_week, key), mean(last_week, key)
            if before >= 1 and abs(now_value - before) / before >= 0.2:
                direction = "up" if now_value > before else "down"
                found.append(
                    {
                        "severity": "good" if direction == "up" else "warning",
                        "title": f"{label} {direction} {abs(round(100 * (now_value - before) / before))}% on last week",
                        "detail": f"{before:.1f} → {now_value:.1f} a day.",
                    }
                )
        performance = await self.performance(7)
        slow = [
            row
            for row in performance["requests"]
            if (row["p95_ms"] or 0) > 2500 and row["calls"] >= 5
        ]
        if slow:
            worst = max(slow, key=lambda row: row["p95_ms"] or 0)
            found.append(
                {
                    "severity": "warning",
                    "title": f"{worst['method']} {worst['path']} is slow",
                    "detail": f"95% of calls finish within {worst['p95_ms']} ms; {worst['calls']} calls this week.",
                }
            )
        failing = [
            row
            for row in performance["requests"]
            if row["failure_rate"] >= 5 and row["calls"] >= 10
        ]
        for row in failing[:3]:
            found.append(
                {
                    "severity": "bad",
                    "title": f"{row['failure_rate']}% of {row['method']} {row['path']} calls fail",
                    "detail": f"{row['calls']} calls this week. Check the network breakdown before the server.",
                }
            )
        if performance["errors"]:
            top = performance["errors"][0]
            found.append(
                {
                    "severity": "bad",
                    "title": f"Most common app error: {top['error']}",
                    "detail": f"{top['count']} times for {top['people']} people. {top['message']}",
                }
            )
        replies = performance["replies"]
        if replies["count"] >= 5 and (replies["first_words_p50_ms"] or 0) > 4000:
            found.append(
                {
                    "severity": "warning",
                    "title": "Zoop is slow to start answering",
                    "detail": f"Half of replies take over {round((replies['first_words_p50_ms'] or 0) / 1000, 1)} s to show their first words.",
                }
            )
        features = await self.features(14)
        unused = [
            item
            for item in features["features"]
            if features["active_people"] >= 3 and item["adoption"] < 20
        ]
        if unused:
            names = ", ".join(item["label"].lower() for item in unused[:4])
            found.append(
                {
                    "severity": "info",
                    "title": "Features few people find",
                    "detail": f"Under 1 in 5 active people did these in two weeks: {names}.",
                }
            )
        for funnel in await self.funnels(14):
            steps = funnel["steps"]
            if steps[0]["people"] >= 3:
                drop = min(steps[1:], key=lambda step: step["of_previous"])
                if drop["of_previous"] < 50:
                    found.append(
                        {
                            "severity": "warning",
                            "title": f"{funnel['title']}: most people stop before “{drop['label']}”",
                            "detail": f"Only {drop['of_previous']}% of those who got there took this step.",
                        }
                    )
        if not found:
            found.append(
                {
                    "severity": "info",
                    "title": "Nothing stands out yet",
                    "detail": "Insights appear once a few people have used the app for a week or two.",
                }
            )
        return found
