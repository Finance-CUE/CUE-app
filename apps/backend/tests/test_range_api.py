"""Tile time ranges over the API (v1.4 DATA-04): GET /money/range-summary and
GET /money/khata/range-summary. In-memory store, faked identity.

Run: cd apps/backend && python -m pytest tests/test_range_api.py -v
"""

import pytest
from fastapi.testclient import TestClient

from app.api.dependencies.auth import get_current_claims
from app.features.auth.router import limiter
from app.features.money.ledger_router import get_ledger_repo
from app.features.money.router import get_money_repo
from app.main import app
from tests.fakes import FakeMoney, key

USER = "11111111-1111-4111-8111-111111111111"
BASE = "/api/v1/money"
TODAY = "2026-11-16"


@pytest.fixture(autouse=True)
def _isolate():
    limiter.enabled = False
    yield
    app.dependency_overrides.clear()
    limiter.enabled = True
    limiter.reset()


@pytest.fixture
def repo() -> FakeMoney:
    return FakeMoney()


def client(repo) -> TestClient:
    app.dependency_overrides[get_ledger_repo] = lambda: repo
    app.dependency_overrides[get_money_repo] = lambda: repo
    app.dependency_overrides[get_current_claims] = lambda: {"sub": USER}
    return TestClient(app)


def add_account(c, opening=50_000_00, on="2026-10-01"):
    r = c.post(
        f"{BASE}/accounts", params={"today": TODAY},
        json={"client_key": key(), "name": "HDFC", "kind": "savings", "opening_paise": opening, "balance_on": on},
    )  # fmt: skip
    assert r.status_code == 201, r.text
    return r.json()["id"]


def entry(c, account, **kw):
    body = {
        "client_key": key(), "type": "expense", "amount_paise": 500_00, "account_id": account,
        "category": "food_delivery", "occurred_on": TODAY, **kw,
    }  # fmt: skip
    r = c.post(f"{BASE}/transactions", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def summary(c, range_="this_month", **params):
    r = c.get(f"{BASE}/range-summary", params={"today": TODAY, "range": range_, **params})
    assert r.status_code == 200, r.text
    return r.json()


def seed(c):
    bank = add_account(c)
    entry(c, bank, type="income", category="salary", amount_paise=30_000_00, occurred_on="2026-11-01")
    entry(c, bank, type="income", category="freelance", amount_paise=5_000_00, occurred_on="2026-11-05")
    entry(c, bank, amount_paise=18_000_00, occurred_on="2026-11-10")
    entry(c, bank, type="income", category="salary", amount_paise=30_000_00, occurred_on="2026-10-01")
    entry(c, bank, amount_paise=2_000_00, occurred_on="2026-10-12")
    entry(c, bank, amount_paise=9_000_00, category="groceries", occurred_on="2026-10-20")
    # A transfer is never income or spending.
    cash = c.post(
        f"{BASE}/accounts", params={"today": TODAY},
        json={"client_key": key(), "name": "Cash", "kind": "cash", "opening_paise": 0, "balance_on": "2026-10-01"},
    ).json()["id"]  # fmt: skip
    entry(c, bank, type="transfer", category=None, to_account_id=cash, amount_paise=1_000_00, occurred_on="2026-11-12")
    return bank


def test_this_month_matches_the_month_tiles_to_the_rupee(repo):
    with client(repo) as c:
        seed(c)
        month = c.get(f"{BASE}/month", params={"today": TODAY}).json()
        s = summary(c)
        cur = s["current"]
        for field in ("income_paise", "salary_paise", "other_income_paise", "expenses_paise", "savings_paise", "savings_rate"):
            assert cur[field] == month[field], field
        assert (cur["start"], cur["end"], s["days"]) == ("2026-11-01", TODAY, 16)
        assert (s["average_per"], s["average_paise"]) == ("day", month["daily_average_paise"])
        assert s["categories"] == month["categories"]
        assert s["dues"]["kind"] == "upcoming"
        # Compared with 1-16 Oct: salary 30,000 in, 2,000 spent.
        cmp_ = s["compare"]
        assert (cmp_["start"], cmp_["end"]) == ("2026-10-01", "2026-10-16")
        assert (cmp_["income_paise"], cmp_["expenses_paise"]) == (30_000_00, 2_000_00)
        assert cmp_["income_change_pct"] == round(5_000_00 * 100 / 30_000_00)
        assert cmp_["savings_rate_change_points"] == cur["savings_rate"] - cmp_["savings_rate"]


def test_last_month_is_the_whole_month_and_lists_dues_paid(repo):
    with client(repo) as c:
        bank = seed(c)
        item = c.post(
            f"{BASE}/scheduled", params={"today": "2026-10-10"},
            json={"client_key": key(), "kind": "bill", "name": "Rent", "amount_paise": 12_000_00, "category": "bills",
                  "frequency": "once", "next_on": "2026-10-15", "account_id": bank},
        )  # fmt: skip
        assert item.status_code == 201, item.text
        paid = c.post(
            f"{BASE}/scheduled/{item.json()['id']}/pay", params={"today": TODAY},
            json={"client_key": key(), "due_on": "2026-10-15", "amount_paise": 12_000_00, "account_id": bank,
                  "occurred_on": "2026-10-14"},
        )  # fmt: skip
        assert paid.status_code == 201, paid.text
        s = summary(c, "last_month")
        assert (s["current"]["start"], s["current"]["end"]) == ("2026-10-01", "2026-10-31")
        assert s["current"]["expenses_paise"] == 2_000_00 + 9_000_00 + 12_000_00
        assert s["dues"] == {"kind": "paid", "count": 1, "paise": 12_000_00, "on_time": 1}
        # September is before the first opening balance: nothing to compare with.
        assert s["compare"] is None
        assert s["history_starts_on"] is None


def test_a_range_starting_before_history_says_when_history_starts(repo):
    with client(repo) as c:
        seed(c)
        s = summary(c, "last_3_months")
        assert s["current"]["start"] == "2026-09-01"
        assert s["history_starts_on"] == "2026-10-01"
        assert s["compare"] is None


def test_custom_range_errors_are_plain_sentences(repo):
    with client(repo) as c:
        r = c.get(f"{BASE}/range-summary", params={"today": TODAY, "range": "custom", "start": "2024-01-01", "end": "2026-11-01"})
        assert r.status_code == 422
        assert r.json()["detail"] == "Pick up to 24 months."


def test_khata_period_view(repo):
    with client(repo) as c:
        bank = add_account(c)
        for direction, person, amount, on in (
            ("lent", "Megha", 1_000_00, "2026-11-05"),
            ("borrowed", "Tia", 500_00, "2026-10-20"),
        ):
            r = c.post(f"{BASE}/khata", json={"direction": direction, "person": person, "amount_paise": amount,
                                              "client_key": key(), "occurred_on": on, "account_id": bank})  # fmt: skip
            assert r.status_code == 201, r.text
        now = c.get(f"{BASE}/khata/range-summary", params={"today": TODAY}).json()
        assert (now["lent_and_split_paise"], now["borrowed_paise"]) == (1_000_00, 0)
        assert (now["owed_open_now_paise"], now["owe_open_now_paise"]) == (1_000_00, 500_00)
        assert now["people"] == [{"name": "Megha", "change_paise": 1_000_00, "balance_now_paise": 1_000_00}]
        october = c.get(f"{BASE}/khata/range-summary", params={"today": TODAY, "range": "last_month"}).json()
        assert october["borrowed_paise"] == 500_00
        assert october["people"] == [{"name": "Tia", "change_paise": -500_00, "balance_now_paise": -500_00}]
