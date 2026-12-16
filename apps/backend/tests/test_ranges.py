"""Tile time ranges (v1.4 DATA-04): the dates of each option and its comparison.

The expected dates are the tech spec's "Range options" table, on 14 Dec 2026.

Run: cd apps/backend && python -m pytest tests/test_ranges.py -v
"""

from datetime import date

import pytest

from app.features.money import ranges
from app.features.money.ranges import RangeError, average, percent_change, resolve

TODAY = date(2026, 12, 14)
D = date


@pytest.mark.parametrize(
    ("kind", "start", "end", "cs", "ce"),
    [
        ("this_month", D(2026, 12, 1), TODAY, D(2026, 11, 1), D(2026, 11, 14)),
        ("last_month", D(2026, 11, 1), D(2026, 11, 30), D(2026, 10, 1), D(2026, 10, 31)),
        ("last_3_months", D(2026, 10, 1), TODAY, D(2026, 7, 1), D(2026, 9, 14)),
        ("this_year", D(2026, 1, 1), TODAY, D(2025, 1, 1), D(2025, 12, 14)),
        ("this_fy", D(2026, 4, 1), TODAY, D(2025, 4, 1), D(2025, 12, 14)),
    ],
)
def test_each_option_matches_the_spec_table(kind, start, end, cs, ce):
    r = resolve(kind, TODAY)
    assert (r.start, r.end, r.compare_start, r.compare_end) == (start, end, cs, ce)


def test_financial_year_before_april_starts_last_april():
    r = resolve("this_fy", D(2027, 2, 10))
    assert (r.start, r.compare_start) == (D(2026, 4, 1), D(2025, 4, 1))


def test_custom_is_compared_with_the_same_number_of_days_just_before():
    r = resolve("custom", TODAY, D(2026, 11, 3), D(2026, 12, 9))
    assert r.days == 37
    assert (r.compare_start, r.compare_end) == (D(2026, 9, 27), D(2026, 11, 2))


def test_one_day_and_24_months_are_allowed():
    assert resolve("custom", TODAY, TODAY, TODAY).days == 1
    assert resolve("custom", TODAY, D(2025, 1, 1), D(2026, 12, 14)).start == D(2025, 1, 1)


@pytest.mark.parametrize(
    ("start", "end", "message"),
    [
        (D(2024, 10, 1), D(2026, 12, 1), "Pick up to 24 months."),
        (D(2026, 12, 1), D(2026, 12, 15), "A range can't run past today."),
        (D(2026, 12, 9), D(2026, 12, 1), "The end date must be on or after the start date."),
        (None, D(2026, 12, 1), "Choose a start and an end date."),
    ],
)
def test_custom_ranges_that_cannot_be_shown(start, end, message):
    with pytest.raises(RangeError, match=message):
        resolve("custom", TODAY, start, end)


def test_leap_day_compares_with_28_february():
    assert resolve("this_year", D(2028, 2, 29)).compare_end == D(2027, 2, 28)


def test_average_is_per_day_up_to_92_days_then_per_month():
    assert average(92_000_00, 92) == ("day", 1_000_00)
    per, paise = average(93_000_00, 93)
    assert per == "month"
    assert paise == round(93_000_00 / (93 / ranges.DAYS_PER_MONTH))


def test_percent_change_needs_at_least_500_rupees_before():
    assert percent_change(600_00, 499_99) is None
    assert percent_change(750_00, 500_00) == 50
    assert percent_change(0, 1_000_00) == -100
