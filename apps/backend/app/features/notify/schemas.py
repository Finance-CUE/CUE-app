"""Contracts for the notification inbox (NOTIF-04)."""

from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, StringConstraints

# The plan's ids: "kind:part:part", parts of letters, digits and _ . - (no spaces,
# commas or brackets, so one can never change a PostgREST filter).
NotificationId = Annotated[str, StringConstraints(pattern=r"^[a-z_]+(:[A-Za-z0-9_.\-]+){0,4}$", max_length=200)]


class InboxItem(BaseModel):
    id: str
    kind: str
    title: str
    body: str
    fire_at: datetime
    screen: str | None
    # The archetype whose mascot goes beside it; None for CUE's own voice.
    archetype: str | None
    opened: bool


class NotificationOpened(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    id: NotificationId
    action: Literal["open", "add_expense", "nothing_today"] = "open"
