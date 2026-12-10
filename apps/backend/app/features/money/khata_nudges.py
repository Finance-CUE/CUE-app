"""Khata notifications (Khata spec K3, "Notifications to the user"). Pure: no I/O.

  A due date is tomorrow            "Tia's ₹2,000 is due tomorrow"
  A due date passes                 "Tia's ₹2,000 was due today. Send a reminder?"
  You owe someone, due in 2 days    "You're due to pay Yh ₹896 on Friday"
  Owed to you 30 days, no due date  "₹1,000 from Kumri has been open for a month"

At most one Khata notification a day: the most pressing one wins (a due date
passing, then due tomorrow, then what you owe, then the month-old ones), and
the larger amount on a tie. Each one opens the person's screen.
"""

from datetime import date, datetime, time, timedelta
from typing import Protocol

from app.features.money.nudges import format_rupees
from app.features.money.schemas import PlannedNudge

MORNING = time(10)
EVENING = time(18)
OPEN_FOR_DAYS = 30
_WEEKDAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")


class _Entry(Protocol):
    id: str
    direction: str
    outstanding_paise: int
    occurred_on: object
    due_on: object


class _Person(Protocol):
    key: str
    name: str
    net_paise: int
    entries: list


def rupees(paise: int) -> str:
    """₹2,000 or ₹2,000.50: no paise when there are none."""
    text = format_rupees(paise)
    return text[:-3] if text.endswith(".00") else text


def _day(value) -> date:
    return value if isinstance(value, date) else date.fromisoformat(str(value)[:10])


def khata_plan(people: list[_Person], now: datetime, horizon_days: int) -> list[PlannedNudge]:
    """The next `horizon_days` of Khata notifications, at most one a day."""
    today = now.date()
    # day -> (priority, -amount, nudge); a lower priority number wins.
    best: dict[date, tuple[int, int, PlannedNudge]] = {}

    def offer(rank: int, rule: str, person: _Person, entry: _Entry, day: date, at: time, title: str, body: str, amount: int):
        fire = datetime.combine(day, at, tzinfo=now.tzinfo)
        if fire <= now or (day - today).days >= horizon_days:
            return
        nudge = PlannedNudge(
            id=f"khata:{rule}:{entry.id}:{day.isoformat()}", kind="khata", title=title, body=body,
            fire_at=fire, person=person.name,
        )  # fmt: skip
        current = best.get(day)
        if current is None or (rank, -amount) < current[:2]:
            best[day] = (rank, -amount, nudge)

    for p in people:
        for e in p.entries:
            if p.net_paise > 0 and e.direction == "lent":
                amount = min(e.outstanding_paise, p.net_paise)
                money = rupees(amount)
                if e.due_on:
                    due = _day(e.due_on)
                    offer(1, "due-today", p, e, due, EVENING, f"{p.name}'s {money} was due today. Send a reminder?",
                          f"Tap to remind {p.name} on WhatsApp.", amount)  # fmt: skip
                    offer(2, "due-tomorrow", p, e, due - timedelta(days=1), MORNING, f"{p.name}'s {money} is due tomorrow",
                          f"Tap to see {p.name} in Khata.", amount)  # fmt: skip
                else:
                    offer(4, "open-month", p, e, _day(e.occurred_on) + timedelta(days=OPEN_FOR_DAYS), MORNING,
                          f"{money} from {p.name} has been open for a month", f"Tap to see {p.name} in Khata.", amount)  # fmt: skip
            elif p.net_paise < 0 and e.direction == "borrowed" and e.due_on:
                amount = min(e.outstanding_paise, -p.net_paise)
                due = _day(e.due_on)
                offer(3, "you-owe", p, e, due - timedelta(days=2), MORNING,
                      f"You're due to pay {p.name} {rupees(amount)} on {_WEEKDAYS[due.weekday()]}",
                      f"Tap to see {p.name} in Khata.", amount)  # fmt: skip

    return sorted((x[2] for x in best.values()), key=lambda n: n.fire_at)
