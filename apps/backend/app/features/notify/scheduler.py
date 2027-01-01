"""One notification scheduler (NOTIF-01): pure logic, no I/O.

Every push, from Khata to archetype nudges, goes through one daily budget:

  Class        Kinds                                            A day
  utility      khata, bill, subscription                        1 (as Khata K3)
  log          log_reminder                                     1
  nudge        archetype situations, pattern, pre-spend, weekly 1 (as before)
  all classes                                                   2

Nothing between 10 PM and 8 AM. When more are due on a day, the order is:
Khata or bill due, log reminder, salary day, milestone, streak, spending,
weekly, inactive. Whatever isn't sent is kept with a suppressed_reason.
"""

from collections import defaultdict
from dataclasses import dataclass

from app.features.money.schemas import PlannedNudge

DAILY_LIMIT = 2
CLASS_LIMIT = {"utility": 1, "log": 1, "nudge": 1}

KIND_CLASS = {
    "khata": "utility",
    "bill": "utility",
    "subscription": "utility",
    "log_reminder": "log",
    "weekly": "weekly",
}  # everything else: behavioural
# Lower goes first.
KIND_RANK = {
    "khata": 0,
    "bill": 1,
    "subscription": 1,
    "log_reminder": 2,
    "salary": 3,
    "milestone": 4,
    "streak": 5,
    "streak_broken": 5,
    "large_purchase": 6,
    "spending_up": 6,
    "pattern": 6,
    "spike": 6,
    "pre_spend": 6,
    "weekly": 7,
    "inactive": 8,
}
SPENDING = frozenset({"spending_up", "pattern", "spike", "pre_spend", "large_purchase"})
COMFORT_SPENDER = "comfort_spender"
COMFORT_LAST_HOUR = 20


def class_of(kind: str) -> str:
    return KIND_CLASS.get(kind, "behavioural")


def _limit_group(cls: str) -> str:
    return "nudge" if cls in ("behavioural", "weekly") else cls


@dataclass(frozen=True)
class Item:
    nudge: PlannedNudge
    # The archetype whose voice the copy uses; None for neutral or fixed copy.
    archetype: str | None = None


@dataclass(frozen=True)
class Decision:
    item: Item
    cls: str
    reason: str | None  # None = planned

    @property
    def planned(self) -> bool:
        return self.reason is None


def _reason_outside_budget(item: Item, slug: str | None) -> str | None:
    at = item.nudge.fire_at
    if at.hour >= 22 or at.hour < 8:
        return "quiet_hours"
    if slug == COMFORT_SPENDER and item.nudge.kind in SPENDING and at.hour >= COMFORT_LAST_HOUR:
        return "comfort_evening"
    return None


def schedule(items: list[Item], slug: str | None) -> list[Decision]:
    """Each item planned or suppressed, in fire order."""
    by_day: dict = defaultdict(list)
    seen: set[str] = set()
    for item in items:
        if item.nudge.id in seen:
            continue
        seen.add(item.nudge.id)
        by_day[item.nudge.fire_at.date()].append(item)

    out: list[Decision] = []
    for day_items in by_day.values():
        day_items.sort(key=lambda i: (KIND_RANK.get(i.nudge.kind, 9), i.nudge.fire_at, i.nudge.id))
        total = 0
        per_class: dict[str, int] = defaultdict(int)
        for item in day_items:
            cls = class_of(item.nudge.kind)
            group = _limit_group(cls)
            reason = _reason_outside_budget(item, slug)
            if reason is None and per_class[group] >= CLASS_LIMIT[group]:
                reason = "class_limit"
            if reason is None and total >= DAILY_LIMIT:
                reason = "daily_limit"
            if reason is None:
                total += 1
                per_class[group] += 1
            out.append(Decision(item, cls, reason))
    return sorted(out, key=lambda d: (d.item.nudge.fire_at, d.item.nudge.id))
