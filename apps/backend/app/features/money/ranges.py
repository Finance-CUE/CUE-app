"""Tile time ranges (v1.4 DATA-04, tech spec "Tile time ranges"). Pure: no I/O.

A range is one of six options. The server works out its dates and the period
it is compared with, so the app and the server can never disagree on which
days "Last 3 months" means. Dates are calendar days, inclusive at both ends,
by the date a transaction happened; a range never runs past today.

The figures reuse app.features.money.flows, the same functions behind This
month's tiles, so a range and Today always agree to the rupee.
"""

from dataclasses import dataclass
from datetime import date, timedelta
from typing import Literal

from app.features.money import flows, schedule
from app.features.money.ledger import Txn
from app.features.money.schedule import add_months

RangeKind = Literal["this_month", "last_month", "last_3_months", "this_year", "this_fy", "custom"]

MAX_CUSTOM_MONTHS = 24
# Up to this many days the Expenses tile averages per day; longer, per month.
DAILY_AVERAGE_DAYS = 92
DAYS_PER_MONTH = 365.25 / 12
# A comparison shows a percentage only when the earlier value is at least ₹500.
PERCENT_FLOOR_PAISE = 500_00


class RangeError(ValueError):
    """A range that can't be shown (the message is for the user)."""


@dataclass(frozen=True)
class Range:
    kind: RangeKind
    start: date
    end: date
    compare_start: date
    compare_end: date

    @property
    def days(self) -> int:
        return (self.end - self.start).days + 1


def _same_day(d: date, months: int) -> date:
    """The same day `months` later (or earlier), clamped to that month's length."""
    first = add_months(d.replace(day=1), months)
    return min(first + timedelta(days=d.day - 1), flows.month_end(first))


def _fy_start(today: date) -> date:
    return date(today.year if today.month >= 4 else today.year - 1, 4, 1)


def resolve(kind: RangeKind, today: date, start: date | None = None, end: date | None = None) -> Range:
    first = today.replace(day=1)
    if kind == "this_month":
        cs, ce = flows.same_days_last_month(today)
        return Range(kind, first, today, cs, ce)
    if kind == "last_month":
        s = add_months(first, -1)
        before = add_months(s, -1)
        return Range(kind, s, flows.month_end(s), before, flows.month_end(before))
    if kind == "last_3_months":
        s = add_months(first, -2)
        return Range(kind, s, today, add_months(s, -3), _same_day(today, -3))
    if kind == "this_year":
        s = date(today.year, 1, 1)
        return Range(kind, s, today, date(today.year - 1, 1, 1), _same_day(today, -12))
    if kind == "this_fy":
        s = _fy_start(today)
        return Range(kind, s, today, date(s.year - 1, 4, 1), _same_day(today, -12))
    # Custom: picked dates, up to 24 months, never after today.
    if start is None or end is None:
        raise RangeError("Choose a start and an end date.")
    if end < start:
        raise RangeError("The end date must be on or after the start date.")
    if end > today:
        raise RangeError("A range can't run past today.")
    if end >= _same_day(start, MAX_CUSTOM_MONTHS):
        raise RangeError(f"Pick up to {MAX_CUSTOM_MONTHS} months.")
    days = (end - start).days + 1
    return Range(kind, start, end, start - timedelta(days=days), start - timedelta(days=1))


@dataclass(frozen=True)
class Figures:
    income: int
    salary: int
    expenses: int
    categories: dict[str, int]

    @property
    def other_income(self) -> int:
        return self.income - self.salary

    @property
    def savings(self) -> int:
        return self.income - self.expenses

    @property
    def rate(self) -> int | None:
        return flows.savings_rate(self.income, self.savings)


def figures(txns: list[Txn], start: date, end: date) -> Figures:
    income, salary = flows.income_between(txns, start, end)
    categories = flows.by_category(txns, start, end)
    return Figures(income=income, salary=salary, expenses=sum(categories.values()), categories=categories)


def average(expenses: int, days: int) -> tuple[Literal["day", "month"], int]:
    """Up to 92 days: a day's average; longer: a month's, part months counted by days."""
    if days <= DAILY_AVERAGE_DAYS:
        return "day", expenses // days
    return "month", round(expenses / (days / DAYS_PER_MONTH))


def percent_change(now: int, before: int) -> int | None:
    """Rounded % change, only when the earlier value is at least ₹500."""
    if before < PERCENT_FLOOR_PAISE:
        return None
    return round((now - before) * 100 / before)


@dataclass(frozen=True)
class DuesPaid:
    count: int
    on_time: int
    paise: int


def dues_paid(
    items: list[schedule.Item],
    answers: dict,
    txns_by_id: dict[str, Txn],
    start: date,
    end: date,
) -> DuesPaid:
    """Scheduled payments due in the range and marked paid; on time when paid on or before the due date."""
    count = on_time = paise = 0
    for o in schedule.occurrences(items, answers, start, end):
        if o.status != "paid" or not schedule.is_payment(o.item):
            continue
        count += 1
        txn = txns_by_id.get(o.transaction_id or "")
        paise += txn.amount_paise if txn else o.item.amount_paise
        if txn is None or txn.occurred_on <= o.due_on:
            on_time += 1
    return DuesPaid(count, on_time, paise)
