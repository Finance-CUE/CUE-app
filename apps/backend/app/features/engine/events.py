"""The app's event log (v1.4 DATA-01): POST /events.

The phone sends events in batches of up to 100. Each is checked here: a known
name from the event taxonomy, and properties that are short codes, numbers or
booleans only, so no amount, name or note the user typed can reach the table.
An event that fails the check is dropped and counted, never stored, and the
rest of the batch still goes in: one bad event must not jam the phone's queue.
"""

import logging
import re
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.features.assessment.router import UserId
from app.features.auth.router import limiter
from app.features.engine.repository import EngineRepository

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/events", tags=["events"])

# The tech spec's taxonomy (14 Dec 2026), plus the tile range events and
# "Nothing today". Names are object_action, past tense.
EVENT_NAMES = frozenset({
    # Session
    "app_opened", "screen_viewed", "app_backgrounded",
    # Logging
    "log_sheet_opened", "entry_saved", "entry_edited", "entry_deleted", "entry_undone",
    "category_changed", "no_spend_day",
    # Assessment
    "question_answered", "assessment_completed", "result_viewed", "result_rated", "retake_started",
    # Insights
    "insight_shown", "insight_opened", "insight_dismissed", "insight_marked_not_accurate",
    "insight_action_taken",
    # Notifications
    "notification_scheduled", "notification_suppressed", "notification_sent", "notification_opened",
    "reminder_snoozed", "reminder_time_set", "reminder_declined",
    # Khata
    "reminder_prepared", "person_settled", "split_saved",
    # Performance
    "screen_loaded", "refresh_done", "request_failed",
    # Tile time ranges
    "range_picker_opened", "range_selected", "range_reset", "range_load_failed",
    # Privacy
    "consent_given", "data_exported",
})  # fmt: skip

MAX_PROPS = 12
# Codes only: letters, digits and _ - : / . [ ] ( ). No spaces, so no sentences.
_CODE = re.compile(r"^[A-Za-z0-9_\-:/.\[\]()]{0,64}$")
# How far an event's phone clock may be from the server's.
_FUTURE = timedelta(days=1)
_PAST = timedelta(days=60)


class EventIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: Annotated[str, StringConstraints(pattern=r"^[0-9a-fA-F-]{36}$")]
    name: Annotated[str, StringConstraints(max_length=60)]
    props: dict[str, Any] = Field(default_factory=dict)
    at: datetime
    session: Annotated[str, StringConstraints(pattern=r"^[0-9a-fA-F-]{36}$")]


class EventBatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    events: Annotated[list[EventIn], Field(max_length=100)]
    app_version: Annotated[str, StringConstraints(min_length=1, max_length=40)]
    platform: Literal["android", "ios", "web"]


class BatchResult(BaseModel):
    stored: int
    dropped: int


def clean_props(props: dict[str, Any]) -> dict[str, Any] | None:
    """The properties as stored, or None when any of them could carry free text."""
    if len(props) > MAX_PROPS:
        return None
    out: dict[str, Any] = {}
    for key, value in props.items():
        if not re.fullmatch(r"[a-z][a-z0-9_]{0,39}", key):
            return None
        if value is None or isinstance(value, bool):
            out[key] = value
        elif isinstance(value, (int, float)):
            if abs(value) > 1e9:
                return None
            out[key] = value
        elif isinstance(value, str) and _CODE.fullmatch(value):
            out[key] = value
        else:
            return None
    return out


def accept(event: EventIn, now: datetime) -> dict | None:
    """The row for a valid event, or None to drop it."""
    if event.name not in EVENT_NAMES:
        return None
    at = event.at if event.at.tzinfo else event.at.replace(tzinfo=UTC)
    if not now - _PAST <= at <= now + _FUTURE:
        return None
    props = clean_props(event.props)
    if props is None:
        return None
    return {
        "client_event_id": event.id.lower(),
        "name": event.name,
        "props": props,
        "occurred_at": at.isoformat(),
        "session_id": event.session.lower(),
    }


def get_engine_repo(request: Request) -> EngineRepository:
    return request.app.state.engine_repo


@router.post("", response_model=BatchResult)
@limiter.limit("60/minute")
async def add_events(
    request: Request,
    payload: EventBatch,
    user_id: UserId,
    repo: Annotated[EngineRepository, Depends(get_engine_repo)],
) -> BatchResult:
    now = datetime.now(UTC)
    rows = [row for row in (accept(e, now) for e in payload.events) if row is not None]
    dropped = len(payload.events) - len(rows)
    if dropped:
        logger.info("events: dropped %d of %d", dropped, len(payload.events))
    if rows:
        await repo.add_events(
            user_id,
            [{**r, "app_version": payload.app_version, "platform": payload.platform} for r in rows],
        )
    return BatchResult(stored=len(rows), dropped=dropped)
