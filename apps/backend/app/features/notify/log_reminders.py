"""Reminders to log (NOTIF-02): pure logic, no I/O.

  1. Time: the user's pick (default 9 PM); a time in quiet hours (10 PM to
     8 AM) is sent at 9:45 PM instead.
  2. Nothing on a day the user already logged (an entry, or "Nothing today").
  3. Back off: after 3 reminders in a row with no log, every other day; after
     3 more, once a week; back to daily after the next log.
  4. The words rotate, so the same line never shows two days running.

The plan covers the next week, assuming no log; logging refreshes it.
"""

from dataclasses import dataclass
from datetime import date, datetime, time, timedelta

from app.features.notify import registry

DEFAULT_TIME = time(21, 0)
QUIET_FALLBACK = time(21, 45)
BACK_OFF = ((3, 1), (6, 2))  # (unanswered below, days apart); beyond: weekly
WEEKLY = 7


@dataclass(frozen=True)
class Reminder:
    nid: str
    fire_at: datetime
    title: str
    body: str


def send_time(picked: time | None) -> time:
    t = picked or DEFAULT_TIME
    return QUIET_FALLBACK if t.hour >= 22 or t.hour < 8 else t


def gap_days(unanswered: int) -> int:
    for below, days in BACK_OFF:
        if unanswered < below:
            return days
    return WEEKLY


def _lines(days_logged_this_week: int) -> list[registry.Line]:
    facts = {"n": str(days_logged_this_week) if days_logged_this_week > 0 else None}
    return [line for line in registry.log_lines() if registry.fill_line(line, facts, {})]


def plan(
    now: datetime,
    picked: time | None,
    sent: list[datetime],
    last_log_at: datetime | None,
    days_logged_this_week: int,
    horizon_days: int = 7,
) -> list[Reminder]:
    """`sent`: when earlier log reminders went out. `last_log_at`: the latest entry or "Nothing today"."""
    tz = now.tzinfo
    at = send_time(picked)
    unanswered = sum(1 for s in sent if last_log_at is None or s > last_log_at)
    last_sent = max((s.astimezone(tz).date() for s in sent), default=None)
    logged_today = last_log_at is not None and last_log_at.astimezone(tz).date() == now.date()
    lines = _lines(days_logged_this_week)
    facts = {"n": str(days_logged_this_week)}
    out: list[Reminder] = []
    for offset in range(horizon_days):
        day: date = now.date() + timedelta(days=offset)
        fire = datetime.combine(day, at, tzinfo=tz)
        if fire <= now or (offset == 0 and logged_today):
            continue
        if last_sent is not None and (day - last_sent).days < gap_days(unanswered):
            continue
        line = lines[day.toordinal() % len(lines)]
        title, body = registry.fill_line(line, facts, {}) or (line.title, line.body)
        out.append(Reminder(f"log_reminder:{day}", fire, title, body))
        unanswered += 1
        last_sent = day
    return out
