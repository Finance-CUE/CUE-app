"""Khata K1: one balance per person across personal Khata and groups, the
People list, net worth rows that match the Khata tiles, and paise rounding.

Run: cd apps/backend && python -m pytest tests/test_khata_people.py -v
"""

from datetime import UTC, date, datetime

import pytest
from fastapi.testclient import TestClient

from app.api.dependencies.auth import get_current_claims
from app.features.auth.router import limiter
from app.features.money import groups as G
from app.features.money import people as P
from app.features.money.ledger import Txn
from app.features.money.ledger_router import get_ledger_repo
from app.features.money.router import get_money_repo
from app.main import app
from tests.fakes import FakeMoney, key

USER_A = "11111111-1111-4111-8111-111111111111"
BASE = "/api/v1/money"
TODAY = "2026-11-16"
Q = {"today": TODAY}
D = date(2026, 11, 16)


def txn(type_, amount, entry=None, group=None, on=D):
    return Txn(id=key(), type=type_, amount_paise=amount, occurred_on=on, created_at=datetime.now(UTC),
               khata_entry_id=entry, group_id=group)  # fmt: skip


# Rules ---------------------------------------------------------------------------------


def test_names_match_ignoring_case_and_outer_spaces():
    assert P.person_key("  Megha ") == P.person_key("megha") == "megha"


def test_personal_and_group_parts_make_one_balance():
    entries = {"e1": "Megha", "e2": " megha"}
    txns = [txn("lend", 2_000_00, "e1"), txn("borrow", 300_00, "e2"), txn("lend", 99_00, "e1", on=date(2026, 12, 1))]
    book = P.GroupBook(
        id="g1", me="me", names={"me": "You", "m": "Megha", "a": "Aditi"},
        expenses=[G.Expense("x", "m", 1_500_00, {"me": 500_00, "m": 500_00, "a": 500_00})],
        settlements=[],
    )  # fmt: skip
    # Aditi owes Megha, not the user, so only Megha is listed.
    [megha] = P.people(txns, entries, [book], D)
    assert (megha.name, megha.net_paise) == ("Megha", 1_200_00)  # 2,000 − 300 − 500; the Dec lend is later
    assert megha.parts == [P.Part("personal", 1_700_00), P.Part("g1", -500_00)]
    # A known name with nothing open is listed at ₹0 (the Settled row).
    assert [p.name for p in P.people([], {}, [], D, known=["Tia"])] == ["Tia"]


def test_split_counts_each_person_on_one_side_only():
    # The 27 Nov gap: lent Megha ₹2,000 and borrowed ₹1,000 from her is ₹1,000 lent, nothing borrowed.
    megha = P.Person("megha", "Megha", [P.Part("personal", 1_000_00)])
    s = P.split([megha])
    assert (s.owed_paise, s.money_lent_paise, s.owe_paise, s.money_borrowed_paise) == (1_000_00, 1_000_00, 0, 0)


def test_split_rows_always_add_up_to_the_tiles():
    people = [
        P.Person("a", "A", [P.Part("personal", 2_000_00), P.Part("g", -500_00)]),  # owes 1,500, group pulls the other way
        P.Person("b", "B", [P.Part("g", 1_000_00)]),
        P.Person("c", "C", [P.Part("personal", -896_00), P.Part("g", -100_00)]),
        P.Person("d", "D", [P.Part("personal", 300_00), P.Part("g", -300_00)]),  # settled overall
    ]
    s = P.split(people)
    assert (s.owed_paise, s.owed_count, s.owe_paise, s.owe_count) == (2_500_00, 2, 996_00, 1)
    assert s.money_lent_paise + s.group_owed_paise == s.owed_paise
    assert s.money_borrowed_paise + s.group_owe_paise == s.owe_paise
    assert (s.money_lent_paise, s.group_owed_paise) == (1_500_00, 1_000_00)
    assert (s.money_borrowed_paise, s.group_owe_paise) == (896_00, 100_00)


def test_leftover_paise_go_to_the_payer():
    assert G.equal_shares(1_000_00, ["a", "b", "c"], payer="b") == {"a": 33_333, "b": 33_334, "c": 33_333}
    assert G.equal_shares(1_000_00, ["a", "b", "c"], payer="z") == {"a": 33_334, "b": 33_333, "c": 33_333}


# API -----------------------------------------------------------------------------------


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


def client(repo, user=USER_A) -> TestClient:
    app.dependency_overrides[get_ledger_repo] = lambda: repo
    app.dependency_overrides[get_money_repo] = lambda: repo
    app.dependency_overrides[get_current_claims] = lambda: {"sub": user}
    return TestClient(app)


def add_account(c, name="Cash", kind="cash", opening=50_000_00):
    r = c.post(f"{BASE}/accounts", params=Q, json={
        "client_key": key(), "name": name, "kind": kind, "opening_paise": opening, "balance_on": "2026-10-01",
    })  # fmt: skip
    assert r.status_code == 201, r.text
    return r.json()["id"]


def khata(c, direction, person, amount, **kw):
    r = c.post(f"{BASE}/khata", json={"direction": direction, "person": person, "amount_paise": amount,
                                      "client_key": key(), "occurred_on": TODAY, **kw})  # fmt: skip
    assert r.status_code == 201, r.text
    return r.json()


def make_group(c, members=("Megha", "Bakri")):
    r = c.post(f"{BASE}/groups", json={"client_key": key(), "name": "Goa trip", "icon": "🏖️", "members": list(members)})
    assert r.status_code == 201, r.text
    gid = r.json()["id"]
    return gid, {m["name"]: m["id"] for m in c.get(f"{BASE}/groups/{gid}").json()["members"]}


def expense(c, group, paid_by, **kw):
    body = {"client_key": key(), "description": "Dinner", "category": "food_delivery", "amount_paise": 1_500_00,
            "paid_by": paid_by, "split": "equal", "occurred_on": TODAY, **kw}  # fmt: skip
    r = c.post(f"{BASE}/groups/{group}/expenses", params=Q, json=body)
    assert r.status_code == 201, r.text
    return r.json()


def people(c):
    r = c.get(f"{BASE}/khata/people", params=Q)
    assert r.status_code == 200, r.text
    return r.json()


def test_people_route_needs_a_token():
    with TestClient(app) as c:
        assert c.get(f"{BASE}/khata/people", params=Q).status_code == 401


def test_one_row_for_megha_across_personal_and_a_group(repo):
    """Spec test 5: personal owes you ₹2,000, in a group you owe her ₹500."""
    with client(repo) as c:
        add_account(c)
        khata(c, "lent", "Megha", 2_000_00, due_on="2026-12-01")
        g, m = make_group(c)
        expense(c, g, m["Megha"], participants=[m["You"], m["Megha"], m["Bakri"]])  # my share ₹500
        out = people(c)
        megha = next(p for p in out["people"] if p["key"] == "megha")
        assert megha["net_paise"] == 1_500_00
        assert [(x["place"], x["paise"]) for x in megha["parts"]] == [("personal", 2_000_00), ("group", -500_00)]
        assert megha["parts"][1]["group_name"] == "Goa trip"
        assert (megha["due_on"], megha["since"]) == ("2026-12-01", TODAY)
        assert [e["outstanding_paise"] for e in megha["entries"]] == [2_000_00]
        assert (out["owed_to_you_paise"], out["owed_count"], out["you_owe_paise"]) == (1_500_00, 1, 0)


def test_net_worth_rows_match_the_khata_tiles(repo):
    """Spec test 4: Money lent + Owed to you in groups = the Owed to you tile, to the rupee."""
    with client(repo) as c:
        add_account(c)
        khata(c, "lent", "Megha", 2_000_00)
        khata(c, "borrowed", "Megha", 1_000_00)  # the 27 Nov ₹1,000 gap
        khata(c, "borrowed", "Yh", 896_00)
        g, m = make_group(c)
        expense(c, g, m["Bakri"], participants=[m["You"], m["Megha"], m["Bakri"]])  # I owe Bakri ₹500
        before = c.get(f"{BASE}/net-worth", params=Q).json()
        out = people(c)
        assert before["money_lent_paise"] + before["group_owed_paise"] == out["owed_to_you_paise"] == 1_000_00
        assert before["money_borrowed_paise"] + before["group_owe_paise"] == out["you_owe_paise"] == 1_396_00
        assert before["money_borrowed_paise"] == 896_00  # Megha's borrow is netted against her lend
        assert before["receivables_paise"] - before["borrowings_paise"] == 1_000_00 - 1_396_00
        # The past-day sheet reads the same balances.
        pos = c.get(f"{BASE}/position", params={"on": TODAY}).json()
        assert (pos["money_lent_paise"], pos["money_borrowed_paise"]) == (1_000_00, 896_00)


def test_paying_off_moves_a_person_to_settled(repo):
    """Spec test 2: Tia paid me the full amount; she stays listed at ₹0."""
    with client(repo) as c:
        cash = add_account(c)
        khata(c, "lent", "Tia", 2_000_00)
        pay = {"client_key": key(), "person": "Tia", "from_them": True, "amount_paise": 2_000_00,
               "account_id": cash, "occurred_on": TODAY}  # fmt: skip
        assert c.post(f"{BASE}/khata/settle-person", json=pay).status_code == 204
        out = people(c)
        tia = next(p for p in out["people"] if p["key"] == "tia")
        assert (tia["net_paise"], tia["entries"], out["owed_to_you_paise"]) == (0, [], 0)


def test_group_split_gives_the_extra_paisa_to_the_payer(repo):
    """Spec test 8: ₹1,000 by 3 is ₹333.33, ₹333.33, ₹333.34 and balances add up to ₹0."""
    with client(repo) as c:
        bank = add_account(c, "Bank", "savings")
        g, m = make_group(c)
        e = expense(c, g, m["You"], amount_paise=1_000_00, participants=[m["You"], m["Megha"], m["Bakri"]], account_id=bank)
        assert e["shares"] == {m["You"]: 33_334, m["Megha"]: 33_333, m["Bakri"]: 33_333}
        detail = c.get(f"{BASE}/groups/{g}").json()
        assert sum(x["balance_paise"] for x in detail["members"]) == 0
