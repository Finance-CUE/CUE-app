"""The eight archetype push situations (NOTIF-03): pure logic, no I/O.

Each rule looks at the user's entries, Goal Jars and bills and says what
should fire and when, with the facts that fill the copy. The copy itself comes
from registry.py; the daily limits from scheduler.py.

Times are stable between rebuilds (the plan is rebuilt on every app resume):
either a fixed hour, or anchored to the entry that caused it, never "now + x".
"""

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta, tzinfo

from app.features.money.khata_nudges import rupees
from app.features.money.words import CATEGORY_LABELS

MILESTONES = (25, 50, 75, 100)
STREAK_PUSHES = (3, 5, 8, 12)
STREAK_BROKEN_MIN = 3
SPENDING_HOUR = 18
MORNING_HOUR = 10
INACTIVE_HOUR = 18
INACTIVE_AFTER = (7, 21)  # days: once after 7, then 14 more days, then stop
BILL_LEAD_DAYS = 3
LARGE_TIMES = 3
LARGE_MIN_PAISE = 100_000  # Rs 1,000
LARGE_MIN_HISTORY = 10
LARGE_HISTORY_DAYS = 28
AFTER_ENTRY = timedelta(minutes=30)
SPENDING_RISE = 1.25
SPENDING_MIN_EXCESS = 30_000  # Rs 300
SPENDING_MAX_BASELINE_WEEKS = 12  # "3-month baseline"
SPENDING_MIN_BASELINE_WEEKS = 2
# Bills and rent are expected, not a pattern.
NOT_SPENDING = frozenset({"bills", "subscriptions"})
MERCHANT_MAX = 20
BILL_MAX = 18


@dataclass(frozen=True)
class Entry:
    id: str
    type: str  # income | expense | transfer | refund
    amount_paise: int
    category: str | None
    description: str
    occurred_on: date
    created_at: datetime  # aware


@dataclass(frozen=True)
class Jar:
    id: str
    name: str
    target_paise: int
    status: str
    created_at: datetime


@dataclass(frozen=True)
class Move:
    jar_id: str
    amount_paise: int
    occurred_on: date
    created_at: datetime


@dataclass(frozen=True)
class Bill:
    id: str
    name: str
    amount_paise: int
    due_on: date


@dataclass
class World:
    now: datetime  # aware, the user's zone
    entries: list[Entry] = field(default_factory=list)
    jars: list[Jar] = field(default_factory=list)
    moves: list[Move] = field(default_factory=list)
    bills: list[Bill] = field(default_factory=list)
    paydays: list[date] = field(default_factory=list)
    horizon_days: int = 7

    @property
    def today(self) -> date:
        return self.now.date()

    @property
    def tz(self) -> tzinfo:
        return self.now.tzinfo


@dataclass(frozen=True)
class Candidate:
    nid: str
    kind: str
    situation: str
    fire_at: datetime
    facts: dict
    screen: str
    flags: dict = field(default_factory=dict)
    # Sent at most once ever: skipped when the same id already went out.
    once: bool = True


def money(paise: int) -> str:
    """'2,000' for the copy's ₹{amount} (the ₹ is in the line)."""
    return rupees(max(paise, 0)).lstrip("₹")


def quiet(t: datetime) -> bool:
    return t.hour >= 22 or t.hour < 8


def at_hour(day: date, hour: int, tz: tzinfo) -> datetime:
    return datetime.combine(day, time(hour), tzinfo=tz)


def next_at(now: datetime, hour: int) -> datetime:
    """Today at `hour` if still ahead, else tomorrow: stable all day."""
    today = at_hour(now.date(), hour, now.tzinfo)
    return today if today > now else today + timedelta(days=1)


def after_entry(created: datetime, tz: tzinfo, lead: timedelta = AFTER_ENTRY) -> datetime:
    """`lead` after an entry, moved to 8 AM when that lands in quiet hours."""
    t = created.astimezone(tz) + lead
    if t.hour >= 22:
        t += timedelta(days=1)
    if quiet(t):
        t = t.replace(hour=8, minute=0, second=0, microsecond=0)
    return t


def monday(day: date) -> date:
    return day - timedelta(days=day.weekday())


def _short(text: str, limit: int) -> str:
    text = " ".join(text.split())
    if len(text) <= limit:
        return text
    cut = text[:limit].rsplit(" ", 1)[0] or text[:limit]
    return cut.rstrip(" ,.-")


def _saved(w: World) -> dict[str, int]:
    out: dict[str, int] = defaultdict(int)
    for m in w.moves:
        out[m.jar_id] += m.amount_paise
    return out


def top_goal(w: World) -> str | None:
    """The open jar furthest along, by name: what {goal} means in the copy."""
    saved = _saved(w)
    live = [j for j in w.jars if j.status in ("active", "paused") and j.target_paise > 0]
    if not live:
        return None
    best = max(live, key=lambda j: (saved[j.id] / j.target_paise, j.created_at))
    return best.name


def savings_untouched(w: World) -> bool:
    """Money is in jars and nothing came out of them in the last 7 days."""
    since = w.today - timedelta(days=6)
    has_savings = sum(_saved(w).values()) > 0
    return has_savings and not any(m.amount_paise < 0 and m.occurred_on >= since for m in w.moves)


# 1. Spending above usual ------------------------------------------------------------


def spending_up(w: World) -> list[Candidate]:
    expenses = [e for e in w.entries if e.type == "expense" and e.category not in NOT_SPENDING]
    if not expenses:
        return []
    oldest = min(e.occurred_on for e in expenses)
    week_a = w.today - timedelta(days=6)  # the last 7 days
    week_b = week_a - timedelta(days=7)  # the 7 before
    baseline_weeks = min((week_b - oldest).days // 7, SPENDING_MAX_BASELINE_WEEKS)
    if baseline_weeks < SPENDING_MIN_BASELINE_WEEKS:
        return []  # two or more weeks of evidence, plus a baseline to compare with
    base_from = week_b - timedelta(days=7 * baseline_weeks)
    a: dict[str, int] = defaultdict(int)
    b: dict[str, int] = defaultdict(int)
    base: dict[str, int] = defaultdict(int)
    for e in expenses:
        cat = e.category or "other"
        if e.occurred_on >= week_a:
            a[cat] += e.amount_paise
        elif e.occurred_on >= week_b:
            b[cat] += e.amount_paise
        elif e.occurred_on >= base_from:
            base[cat] += e.amount_paise
    best = None
    for cat, this_week in a.items():
        usual = base[cat] / baseline_weeks
        if usual <= 0:
            continue
        excess = this_week - usual
        if this_week >= usual * SPENDING_RISE and b[cat] >= usual * SPENDING_RISE and excess >= SPENDING_MIN_EXCESS:
            if best is None or excess > best[1]:
                best = (cat, excess, usual)
    if best is None:
        return []
    cat, excess, usual = best
    fire = next_at(w.now, SPENDING_HOUR)
    facts = {
        "category": CATEGORY_LABELS.get(cat, "Other"),
        "amount": money(round(excess)),
        "pct": str(round(100 * excess / usual)),
        "goal": top_goal(w),
    }
    return [
        Candidate(
            f"spending_up:{cat}:{monday(w.today)}", "spending_up", "spending_up", fire, facts, "expenses",
            {"savings_untouched": savings_untouched(w)},
        )  # fmt: skip
    ]


# 2 and 3. Saving streaks (a week counts when money went into any Goal Jar) ----------


def _saved_weeks(w: World) -> dict[date, int]:
    weeks: dict[date, int] = defaultdict(int)
    for m in w.moves:
        if m.amount_paise > 0:
            weeks[monday(m.occurred_on)] += m.amount_paise
    return weeks


def _run(weeks: dict[date, int], last: date) -> tuple[int, int]:
    """(weeks in a row ending with `last`, paise saved over them)."""
    n, total, week = 0, 0, last
    while weeks.get(week, 0) > 0:
        n += 1
        total += weeks[week]
        week -= timedelta(days=7)
    return n, total


def streaks(w: World) -> list[Candidate]:
    weeks = _saved_weeks(w)
    this_monday = monday(w.today)
    last_monday = this_monday - timedelta(days=7)
    fire = next_at(w.now, MORNING_HOUR)
    if fire.date() >= this_monday + timedelta(days=7):
        return []  # only during the week after
    goal = top_goal(w)
    out = []
    n, total = _run(weeks, last_monday)
    if n in STREAK_PUSHES:
        facts = {"n": str(n), "amount": money(total), "goal": goal}
        out.append(Candidate(f"streak:{n}:{last_monday}", "streak", "streak", fire, facts, "jars"))
    if n == 0:
        before, total = _run(weeks, last_monday - timedelta(days=7))
        if before >= STREAK_BROKEN_MIN:
            avg = total // before
            facts = {"n": str(before), "amount": money(avg), "catch_up": money(avg // 4), "goal": goal}
            out.append(
                Candidate(
                    f"streak_broken:{last_monday}", "streak_broken", "streak_broken", fire, facts, "jars",
                    {"savings_untouched": savings_untouched(w)},
                )  # fmt: skip
            )
    return out


# 4. Goal milestones -----------------------------------------------------------------


def milestones(w: World) -> list[Candidate]:
    saved = _saved(w)
    since = w.today - timedelta(days=6)
    out = []
    for jar in w.jars:
        if jar.status == "archived" or jar.target_paise <= 0:
            continue
        now_saved = saved[jar.id]
        recent = [m for m in w.moves if m.jar_id == jar.id and m.occurred_on >= since]
        before = now_saved - sum(m.amount_paise for m in recent)
        reached = [p for p in MILESTONES if now_saved * 100 >= p * jar.target_paise]
        if not reached:
            continue
        pct = reached[-1]
        if before * 100 >= pct * jar.target_paise:
            continue  # crossed earlier than this week: old news
        latest = max((m.created_at for m in recent if m.amount_paise > 0), default=None)
        if latest is None:
            continue
        facts = {
            "goal": jar.name,
            "pct": str(pct),
            "amount": money(now_saved),
            "remaining": money(jar.target_paise - now_saved),
        }
        fire = after_entry(latest, w.tz)
        out.append(Candidate(f"milestone:{jar.id}:{pct}", "milestone", "milestone", fire, facts, f"jar:{jar.id}"))
    return out


# 5. Salary day ----------------------------------------------------------------------


def _monthly_saving(w: World) -> int:
    """Average a month put into jars over the last 3 months."""
    since = w.today - timedelta(days=90)
    total = sum(m.amount_paise for m in w.moves if m.amount_paise > 0 and m.occurred_on >= since)
    return total // 3


def salary(w: World) -> list[Candidate]:
    salaries = [e for e in w.entries if e.type == "income" and e.category == "salary"]
    last = max(salaries, key=lambda e: (e.occurred_on, e.created_at), default=None)
    monthly = _monthly_saving(w)
    facts = {
        "goal": top_goal(w),
        "amount": money(monthly) if monthly > 0 else None,
        "salary": money(last.amount_paise) if last else None,
    }
    out: dict[str, Candidate] = {}
    # Logged just now: 30 minutes after it was saved.
    for e in salaries:
        created = e.created_at.astimezone(w.tz)
        if created.date() == w.today and e.occurred_on >= w.today - timedelta(days=3):
            month = e.occurred_on.strftime("%Y-%m")
            fire = after_entry(e.created_at, w.tz)
            out.setdefault(month, Candidate(f"salary:{month}", "salary", "salary", fire, {**facts, "salary": money(e.amount_paise)}, "jars"))
    # The salary date on the user's schedule, unless that month's salary is already logged.
    logged = {e.occurred_on.strftime("%Y-%m") for e in salaries}
    for day in w.paydays:
        month = day.strftime("%Y-%m")
        if month in logged or month in out or not 0 <= (day - w.today).days < w.horizon_days:
            continue
        fire = at_hour(day, MORNING_HOUR, w.tz)
        if fire > w.now:
            out[month] = Candidate(f"salary:{month}", "salary", "salary", fire, facts, "jars")
    return list(out.values())


# 6. Bill or subscription due --------------------------------------------------------

_WEEKDAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")


def due_words(due: date, on: date) -> str:
    days = (due - on).days
    if days <= 0:
        return "today"
    if days == 1:
        return "tomorrow"
    return f"on {_WEEKDAYS[due.weekday()]}"


def bills(w: World) -> list[Candidate]:
    out = []
    goal = top_goal(w)
    for bill in w.bills:
        if bill.due_on <= w.today:
            continue  # due today: the day-of reminder covers it
        day = max(bill.due_on - timedelta(days=BILL_LEAD_DAYS), w.today)
        fire = at_hour(day, MORNING_HOUR, w.tz)
        if fire <= w.now:
            fire = next_at(w.now, MORNING_HOUR)
        if fire.date() >= bill.due_on or (fire.date() - w.today).days >= w.horizon_days:
            continue
        facts = {
            "bill": _short(bill.name, BILL_MAX),
            "amount": money(bill.amount_paise),
            "day": due_words(bill.due_on, fire.date()),
            "goal": goal,
        }
        out.append(Candidate(f"bill:{bill.id}:{bill.due_on}", "bill", "bill", fire, facts, "dues"))
    return out


# 7. Inactive -------------------------------------------------------------------------


def inactive(w: World) -> list[Candidate]:
    """Scheduled ahead from every open: it only fires if the app stays closed."""
    goal = top_goal(w)
    out = []
    for days in INACTIVE_AFTER:
        day = w.today + timedelta(days=days)
        out.append(
            Candidate(
                f"inactive:{day}", "inactive", "inactive", at_hour(day, INACTIVE_HOUR, w.tz), {"goal": goal},
                "today", once=False,
            )  # fmt: skip
        )
    return out


# 8. Large one-off purchase ----------------------------------------------------------


def large_purchases(w: World) -> list[Candidate]:
    expenses = [e for e in w.entries if e.type == "expense"]
    since = w.today - timedelta(days=LARGE_HISTORY_DAYS)
    history = [e.amount_paise for e in expenses if since <= e.created_at.astimezone(w.tz).date() < w.today]
    if len(history) < LARGE_MIN_HISTORY:
        return []
    usual = sum(history) / len(history)
    goal = top_goal(w)
    flags = {"savings_untouched": savings_untouched(w)}
    out = []
    for e in expenses:
        if e.created_at.astimezone(w.tz).date() != w.today:
            continue
        if e.amount_paise < LARGE_MIN_PAISE or e.amount_paise < usual * LARGE_TIMES:
            continue
        merchant = e.description.strip() or CATEGORY_LABELS.get(e.category or "other", "Other")
        facts = {
            "amount": money(e.amount_paise),
            "merchant": _short(merchant, MERCHANT_MAX),
            "n": str(round(e.amount_paise / usual)),
            "goal": goal,
        }
        fire = after_entry(e.created_at, w.tz)
        out.append(Candidate(f"large_purchase:{e.id}", "large_purchase", "large_purchase", fire, facts, "transactions", flags))
    return out


RULES = (spending_up, streaks, milestones, salary, bills, inactive, large_purchases)


def candidates(w: World) -> list[Candidate]:
    out: list[Candidate] = []
    for rule in RULES:
        out.extend(rule(w))
    return out
