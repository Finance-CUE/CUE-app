"""Builds the notification plan: candidates from every rule, through the one
scheduler, stored in `notifications` (sql/027) for the inbox and back-off.

Storing is best effort: if the table is missing or the write fails, the phone
still gets its plan, just without history (no back-off, no inbox).
"""

import logging
from datetime import datetime, time, timedelta

from app.features.money.repository import MoneyRepository, MoneyStoreError
from app.features.money.schemas import Nudges, PlannedNudge
from app.features.notify import log_reminders, registry, scheduler, situations

logger = logging.getLogger(__name__)

HISTORY_DAYS = 400  # long enough for "once ever" milestones
INBOX_DAYS = 30


def enabled(kind: str, prefs: Nudges) -> bool:
    """Each class has its own switch in You > Notifications."""
    if kind == "khata":
        return prefs.khata
    if kind in ("bill", "subscription"):
        return prefs.bills
    if kind == "log_reminder":
        return prefs.log and prefs.log_time is not None
    if kind == "weekly":
        return prefs.weekly
    if kind == "pre_spend":
        return prefs.pre_spend
    return prefs.patterns


def when(value) -> datetime:
    return value if isinstance(value, datetime) else datetime.fromisoformat(str(value))


def _picked(prefs: Nudges) -> time | None:
    if not prefs.log_time:
        return None
    hour, minute = prefs.log_time.split(":")
    return time(int(hour), int(minute))


def last_log_at(world: situations.World, history: list[dict]) -> datetime | None:
    """The latest entry saved, or the latest "Nothing today"."""
    times = [e.created_at for e in world.entries]
    times += [when(r["opened_at"]) for r in history if r.get("opened_action") == "nothing_today" and r.get("opened_at")]
    return max(times, default=None)


def days_logged_this_week(world: situations.World) -> int:
    start = situations.monday(world.today)
    return len({d for e in world.entries if start <= (d := e.created_at.astimezone(world.tz).date()) <= world.today})


def candidates(
    world: situations.World,
    prefs: Nudges,
    slug: str | None,
    base: list[PlannedNudge],
    history: list[dict],
) -> list[scheduler.Item]:
    """Everything that could fire, filtered by the switches and by "once ever"."""
    now = world.now
    sent = [r for r in history if r["status"] == "planned" and when(r["fire_at"]) <= now]
    sent_ids = {r["nid"] for r in sent}
    items = [scheduler.Item(n) for n in base if enabled(n.kind, prefs) and n.fire_at > now]

    for c in situations.candidates(world):
        if not enabled(c.kind, prefs) or c.fire_at <= now or (c.once and c.nid in sent_ids):
            continue
        copy = registry.render(c.situation, slug, c.facts, c.flags)
        if copy is None:
            continue
        title, body, voice = copy
        nudge = PlannedNudge(id=c.nid, kind=c.kind, title=title, body=body, fire_at=c.fire_at, screen=c.screen)  # type: ignore[arg-type]
        items.append(scheduler.Item(nudge, voice))

    if enabled("log_reminder", prefs):
        reminders = log_reminders.plan(
            now,
            _picked(prefs),
            [when(r["fire_at"]) for r in sent if r["kind"] == "log_reminder"],
            last_log_at(world, history),
            days_logged_this_week(world),
            world.horizon_days,
        )
        for r in reminders:
            nudge = PlannedNudge(
                id=r.nid, kind="log_reminder", title=r.title, body=r.body, fire_at=r.fire_at,
                screen="log", category="log",
            )  # fmt: skip
            items.append(scheduler.Item(nudge))
    return items


def _row(d: scheduler.Decision) -> dict:
    n = d.item.nudge
    screen = n.screen or (f"person:{n.person}" if n.person else None)
    return {
        "nid": n.id,
        "kind": n.kind,
        "class": d.cls,
        "title": n.title,
        "body": n.body,
        "screen": screen,
        "archetype": d.item.archetype,
        "fire_at": n.fire_at.isoformat(),
        "status": "planned" if d.planned else "suppressed",
        "suppressed_reason": d.reason,
    }


async def build(
    repo: MoneyRepository,
    user_id: str,
    world: situations.World,
    prefs: Nudges,
    slug: str | None,
    base: list[PlannedNudge],
) -> list[PlannedNudge]:
    now = world.now
    try:
        history = await repo.list_notifications(user_id, (now - timedelta(days=HISTORY_DAYS)).isoformat())
    except MoneyStoreError:
        history = None
    decisions = scheduler.schedule(candidates(world, prefs, slug, base, history or []), slug)
    if history is not None:
        try:
            await repo.replace_future_notifications(user_id, now.isoformat(), [_row(d) for d in decisions])
        except MoneyStoreError:
            logger.warning("notification plan not stored")
    return [d.item.nudge for d in decisions if d.planned]


async def inbox(repo: MoneyRepository, user_id: str, now: datetime) -> list[dict]:
    """The last 30 days of notifications that went out, newest first."""
    rows = await repo.list_notifications(user_id, (now - timedelta(days=INBOX_DAYS)).isoformat())
    return [r for r in rows if r["status"] == "planned" and when(r["fire_at"]) <= now]
