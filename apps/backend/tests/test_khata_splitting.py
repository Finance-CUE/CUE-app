"""Khata K2: split a bill with one person, split a group bill by shares, the
group simplify switch, and a person's history.

Run: cd apps/backend && python -m pytest tests/test_khata_splitting.py -v
"""

import pytest
from fastapi.testclient import TestClient

from app.api.dependencies.auth import get_current_claims
from app.features.auth.router import limiter
from app.features.money import groups as G
from app.features.money import splits as S
from app.features.money.ledger_router import get_ledger_repo
from app.features.money.router import get_money_repo
from app.main import app
from tests.fakes import FakeMoney, key

USER_A = "11111111-1111-4111-8111-111111111111"
USER_B = "22222222-2222-4222-8222-222222222222"
BASE = "/api/v1/money"
TODAY = "2026-11-16"
Q = {"today": TODAY}


# Rules ---------------------------------------------------------------------------------


def test_equal_split_gives_the_spare_paisa_to_the_payer():
    assert S.shares(1_001, "equal", paid_by_me=True) == (501, 500)
    assert S.shares(1_001, "equal", paid_by_me=False) == (500, 501)


def test_their_share_and_shares_methods():
    assert S.shares(1_500_00, "theirs", True, their_share_paise=400_00) == (1_100_00, 400_00)
    assert S.shares(900_00, "shares", True, my_weight=1, their_weight=2) == (300_00, 600_00)
    assert S.shares(1_000, "shares", False, my_weight=1, their_weight=2) == (333, 667)


@pytest.mark.parametrize(
    ("args", "message"),
    [
        ((1_000, "theirs", True, 0), "nothing to split"),
        ((1_000, "theirs", False, 1_000), "don't owe anything"),
        ((1_000, "theirs", True, 1_001), "more than the total"),
        ((1_000, "theirs", True, None), "Enter their share"),
        ((1_000, "shares", True, None, None, 2), "Give both of you a share"),
    ],
)
def test_split_rules_refuse_nonsense(args, message):
    with pytest.raises(ValueError, match=message):
        S.shares(*args)


def test_only_my_share_is_spending():
    assert S.rows(True, 750_00, 750_00, "acc", "Dinner", "food_delivery", "Megha") == [
        {"type": "expense", "amount_paise": 750_00, "account_id": "acc", "category": "food_delivery", "description": "Dinner"},
        {"type": "lend", "amount_paise": 750_00, "account_id": "acc", "category": None, "description": "Megha"},
    ]
    they_paid = S.rows(False, 600_00, 600_00, None, "Cab", "travel", "Megha")
    assert [(r["type"], r["amount_paise"], r["account_id"], r["description"]) for r in they_paid] == [
        ("expense", 600_00, None, "Cab"),
        ("borrow", 600_00, None, "Megha"),
    ]
    # Their share is everything: nothing of it is my spending.
    assert [r["type"] for r in S.rows(True, 0, 500_00, "acc", "Gift", "other", "Megha")] == ["lend"]


def test_weighted_shares_give_spare_paise_to_the_payer():
    assert G.weighted_shares(1_000, {"a": 1, "b": 2}, payer="a") == {"a": 334, "b": 666}
    assert G.weighted_shares(3_000_00, {"a": 1, "b": 2, "c": 3}, payer="z") == {"a": 500_00, "b": 1_000_00, "c": 1_500_00}
    with pytest.raises(ValueError):
        G.weighted_shares(100, {})


def test_pairwise_nets_each_pair_without_simplifying():
    # A paid 300 for A, B, C; B paid 300 for A, B, C.
    ex = [G.Expense("1", "a", 300, {"a": 100, "b": 100, "c": 100}), G.Expense("2", "b", 300, {"a": 100, "b": 100, "c": 100})]
    assert G.pairwise(ex, []) == [("c", "a", 100), ("c", "b", 100)]  # A and B cancel out
    # Simplified it is the same here; a settlement from C to A clears that pair.
    assert G.pairwise(ex, [G.Settlement("s", "c", "a", 100)]) == [("c", "b", 100)]
    # A chain: B owes A, C owes B. Pairwise keeps two payments; simplified gives one.
    chain = [G.Expense("1", "a", 100, {"b": 100}), G.Expense("2", "b", 100, {"c": 100})]
    assert G.plan(["a", "b", "c"], chain, [], simplify=False) == [("b", "a", 100), ("c", "b", 100)]
    assert G.plan(["a", "b", "c"], chain, [], simplify=True) == [("c", "a", 100)]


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


def add_account(c, name="Bank", kind="savings", opening=50_000_00):
    r = c.post(f"{BASE}/accounts", params=Q, json={
        "client_key": key(), "name": name, "kind": kind, "opening_paise": opening, "balance_on": "2026-10-01",
    })  # fmt: skip
    assert r.status_code == 201, r.text
    return r.json()["id"]


def split_body(**kw):
    return {"client_key": key(), "person": "Megha", "description": "Dinner", "category": "food_delivery",
            "amount_paise": 1_500_00, "paid_by_me": True, "occurred_on": TODAY, **kw}  # fmt: skip


def make_split(c, **kw):
    r = c.post(f"{BASE}/splits", params=Q, json=split_body(**kw))
    assert r.status_code == 201, r.text
    return r.json()


def megha(c):
    """Megha's row; a name with nothing at all is not listed, which reads as ₹0."""
    rows = c.get(f"{BASE}/khata/people", params=Q).json()["people"]
    return next((p for p in rows if p["key"] == "megha"), {"net_paise": 0, "entries": []})


def pay(c, from_them, amount, account):
    body = {"client_key": key(), "person": "Megha", "from_them": from_them, "amount_paise": amount,
            "account_id": account, "occurred_on": TODAY}  # fmt: skip
    assert c.post(f"{BASE}/khata/settle-person", json=body).status_code == 204


def test_split_routes_need_a_token():
    with TestClient(app) as c:
        assert c.post(f"{BASE}/splits", params=Q, json=split_body()).status_code == 401


def test_i_paid_split_is_my_spending_plus_a_loan(repo):
    """Spec test 6: I paid ₹1,500 dinner with Megha, equal. Bank −1,500, spending 750, Megha owes 750."""
    with client(repo) as c:
        bank = add_account(c)
        s = make_split(c, account_id=bank)
        assert (s["my_share_paise"], s["their_share_paise"], s["method"]) == (750_00, 750_00, "equal")
        rows = {t["type"]: t for t in repo.live(USER_A) if t.get("split_id") == s["id"]}
        assert (rows["expense"]["amount_paise"], rows["lend"]["amount_paise"]) == (750_00, 750_00)
        assert rows["expense"]["account_id"] == rows["lend"]["account_id"] == bank
        assert rows["lend"]["khata_entry_id"] == s["khata_entry_id"] and rows["expense"]["khata_entry_id"] is None
        m = megha(c)
        assert m["net_paise"] == 750_00 and m["parts"] == [{"place": "personal", "group_id": None, "group_name": None,
                                                             "group_icon": None, "paise": 750_00}]  # fmt: skip
        assert [e["outstanding_paise"] for e in m["entries"]] == [750_00]
        nw = c.get(f"{BASE}/net-worth", params=Q).json()
        assert nw["money_lent_paise"] == 750_00


def test_they_paid_split_moves_no_account(repo):
    """Spec test 7: Megha paid ₹1,200, equal. No account changes, spending 600, I owe Megha 600."""
    with client(repo) as c:
        add_account(c)
        s = make_split(c, amount_paise=1_200_00, paid_by_me=False)
        rows = [(t["type"], t["amount_paise"], t["account_id"]) for t in repo.live(USER_A) if t.get("split_id") == s["id"]]
        assert sorted(rows) == [("borrow", 600_00, None), ("expense", 600_00, None)]
        assert megha(c)["net_paise"] == -600_00


def test_split_retry_returns_the_first_one(repo):
    with client(repo) as c:
        bank = add_account(c)
        body = split_body(account_id=bank)
        first = c.post(f"{BASE}/splits", params=Q, json=body)
        again = c.post(f"{BASE}/splits", params=Q, json=body)
        assert (first.status_code, again.status_code) == (201, 200)
        assert first.json()["id"] == again.json()["id"]
        assert len([t for t in repo.live(USER_A) if t.get("split_id")]) == 2


@pytest.mark.parametrize(
    ("extra", "message"),
    [
        ({}, "Choose the account"),
        ({"account_id": "00000000-0000-4000-8000-000000000000"}, "isn't available"),
        ({"occurred_on": "2026-11-17", "paid_by_me": False}, "future"),
        ({"person": "you", "paid_by_me": False}, "other person's name"),
        ({"method": "theirs", "their_share_paise": 1_500_00, "paid_by_me": False}, "don't owe anything"),
    ],
)
def test_split_checks(repo, extra, message):
    with client(repo) as c:
        add_account(c)
        r = c.post(f"{BASE}/splits", params=Q, json=split_body(**extra))
        assert r.status_code == 422 and message in r.json()["detail"], r.text


def test_edit_replaces_rows_and_updates_the_entry(repo):
    with client(repo) as c:
        bank = add_account(c)
        s = make_split(c, account_id=bank)
        r = c.put(f"{BASE}/splits/{s['id']}", params=Q, json=split_body(
            account_id=bank, method="shares", my_weight=1, their_weight=2, amount_paise=900_00))  # fmt: skip
        assert r.status_code == 200, r.text
        assert (r.json()["my_share_paise"], r.json()["their_share_paise"], r.json()["my_weight"]) == (300_00, 600_00, 1)
        rows = sorted((t["type"], t["amount_paise"]) for t in repo.live(USER_A) if t.get("split_id") == s["id"])
        assert rows == [("expense", 300_00), ("lend", 600_00)]
        assert megha(c)["net_paise"] == 600_00
        # Who paid can change while nothing is paid back.
        r = c.put(f"{BASE}/splits/{s['id']}", params=Q, json=split_body(paid_by_me=False))
        assert r.status_code == 200, r.text
        assert megha(c)["net_paise"] == -750_00
        assert c.get(f"{BASE}/splits/{s['id']}").json()["account_id"] is None


def test_payments_against_a_split_are_protected(repo):
    with client(repo) as c:
        bank = add_account(c)
        s = make_split(c, account_id=bank)
        pay(c, from_them=True, amount=500_00, account=bank)
        assert megha(c)["net_paise"] == 250_00
        # Lowering what she owes below what she paid back, flipping who paid, or deleting are refused.
        low = c.put(f"{BASE}/splits/{s['id']}", params=Q, json=split_body(account_id=bank, amount_paise=800_00))
        assert low.status_code == 422 and "already been paid back" in low.json()["detail"]
        flip = c.put(f"{BASE}/splits/{s['id']}", params=Q, json=split_body(paid_by_me=False))
        assert flip.status_code == 422 and "who paid can't change" in flip.json()["detail"]
        gone = c.delete(f"{BASE}/splits/{s['id']}")
        assert gone.status_code == 422 and "paid back" in gone.json()["detail"]
        # Raising it is fine, and the payment stays.
        ok = c.put(f"{BASE}/splits/{s['id']}", params=Q, json=split_body(account_id=bank, amount_paise=2_000_00))
        assert ok.status_code == 200, ok.text
        assert megha(c)["net_paise"] == 1_000_00 - 500_00


def test_delete_and_undo(repo):
    with client(repo) as c:
        bank = add_account(c)
        s = make_split(c, account_id=bank)
        assert c.delete(f"{BASE}/splits/{s['id']}").status_code == 204
        assert not [t for t in repo.live(USER_A) if t.get("split_id")]
        assert megha(c)["net_paise"] == 0 and megha(c)["entries"] == []
        assert c.get(f"{BASE}/splits/{s['id']}").status_code == 404
        assert c.delete(f"{BASE}/splits/{s['id']}").status_code == 404
        assert c.post(f"{BASE}/splits/{s['id']}/restore").status_code == 204
        assert megha(c)["net_paise"] == 750_00
        assert c.post(f"{BASE}/splits/{s['id']}/restore").status_code == 404


def test_someone_elses_split_is_not_found(repo):
    with client(repo) as c:
        s = make_split(c, account_id=add_account(c))
    with client(repo, USER_B) as c:
        assert c.get(f"{BASE}/splits/{s['id']}").status_code == 404
        assert c.delete(f"{BASE}/splits/{s['id']}").status_code == 404
        assert c.put(f"{BASE}/splits/{s['id']}", params=Q, json=split_body(paid_by_me=False)).status_code == 404


# Groups: shares and the simplify switch ----------------------------------------------------


def make_group(c, members=("Megha", "Bakri")):
    r = c.post(f"{BASE}/groups", json={"client_key": key(), "name": "Goa trip", "icon": "🏖️", "members": list(members)})
    assert r.status_code == 201, r.text
    gid = r.json()["id"]
    return gid, {m["name"]: m["id"] for m in c.get(f"{BASE}/groups/{gid}").json()["members"]}


def expense(c, group, paid_by, **kw):
    body = {"client_key": key(), "description": "Villa", "category": "travel", "amount_paise": 3_000_00,
            "paid_by": paid_by, "split": "equal", "occurred_on": TODAY, **kw}  # fmt: skip
    r = c.post(f"{BASE}/groups/{group}/expenses", params=Q, json=body)
    assert r.status_code == 201, r.text
    return r.json()


def test_group_expense_by_shares(repo):
    with client(repo) as c:
        bank = add_account(c)
        g, m = make_group(c)
        e = expense(c, g, m["You"], split="shares", account_id=bank,
                    weights={m["You"]: 1, m["Megha"]: 2, m["Bakri"]: 3})  # fmt: skip
        assert e["split"] == "shares" and e["my_share_paise"] == 500_00
        assert e["shares"] == {m["You"]: 500_00, m["Megha"]: 1_000_00, m["Bakri"]: 1_500_00}
        assert e["weights"] == {m["You"]: 1, m["Megha"]: 2, m["Bakri"]: 3}
        assert megha(c)["net_paise"] == 1_000_00
        bad = c.post(f"{BASE}/groups/{g}/expenses", params=Q, json={
            "client_key": key(), "description": "x", "amount_paise": 100, "paid_by": m["You"], "split": "shares",
            "occurred_on": TODAY, "account_id": bank, "weights": {}})  # fmt: skip
        assert bad.status_code == 422


def test_simplify_switch_shows_who_owes_whom(repo):
    with client(repo) as c:
        bank = add_account(c)
        g, m = make_group(c)
        # Megha owes me ₹1,000; Bakri owes Megha ₹1,000.
        expense(c, g, m["You"], amount_paise=1_000_00, account_id=bank, split="exact", shares={m["Megha"]: 1_000_00})
        expense(c, g, m["Megha"], amount_paise=1_000_00, split="exact", shares={m["Bakri"]: 1_000_00})
        steps = lambda: {(s["from_member"], s["to_member"], s["amount_paise"])  # noqa: E731
                         for s in c.get(f"{BASE}/groups/{g}").json()["settle_up"]}  # fmt: skip
        assert steps() == {(m["Bakri"], m["You"], 1_000_00)}  # fewest payments
        assert megha(c)["net_paise"] == 0
        r = c.patch(f"{BASE}/groups/{g}", json={"name": "Goa trip", "icon": "🏖️", "simplify": False})
        assert r.status_code == 200 and r.json()["simplify"] is False
        assert steps() == {(m["Megha"], m["You"], 1_000_00), (m["Bakri"], m["Megha"], 1_000_00)}
        assert megha(c)["net_paise"] == 1_000_00  # the person balance follows the switch
        # Leaving simplify out keeps it as it was.
        assert c.patch(f"{BASE}/groups/{g}", json={"name": "Goa", "icon": "🏖️"}).json()["simplify"] is False


# Person history -------------------------------------------------------------------------


def test_person_history_has_running_personal_balance_and_group_rows(repo):
    with client(repo) as c:
        bank = add_account(c)
        r = c.post(f"{BASE}/khata", json={"direction": "lent", "person": "Megha", "amount_paise": 2_000_00,
                                          "client_key": key(), "occurred_on": "2026-11-10", "account_id": bank,
                                          "due_on": "2026-12-01"})  # fmt: skip
        assert r.status_code == 201, r.text
        s = make_split(c, account_id=bank, person=" megha ")
        pay(c, from_them=True, amount=500_00, account=bank)
        g, m = make_group(c)
        expense(c, g, m["Megha"], participants=[m["You"], m["Megha"], m["Bakri"]])  # I owe her ₹1,000
        expense(c, g, m["Bakri"], participants=[m["Megha"], m["Bakri"]])  # not about me: left out

        r = c.get(f"{BASE}/khata/person", params={"name": "MEGHA", **Q})
        assert r.status_code == 200, r.text
        out = r.json()
        # Personal ₹2,250; in the group simplifying sends half of my ₹1,000 to Bakri, so −₹500.
        assert out["person"]["net_paise"] == 2_000_00 + 750_00 - 500_00 - 500_00
        kinds = [(h["kind"], h["delta_paise"], h["balance_paise"]) for h in out["history"]]
        assert kinds == [
            ("group_expense", None, None),
            ("paid_you", -500_00, 2_250_00),
            ("split", 750_00, 2_750_00),
            ("lend", 2_000_00, 2_000_00),
        ]
        group_row, _, split_row, lend_row = out["history"]
        assert (group_row["group_name"], group_row["paid_by_me"], group_row["my_share_paise"]) == ("Goa trip", False, 1_000_00)
        assert (split_row["split_id"], split_row["amount_paise"], split_row["their_share_paise"]) == (s["id"], 1_500_00, 750_00)
        assert (lend_row["due_on"], lend_row["account_name"]) == ("2026-12-01", "Bank")

        assert c.get(f"{BASE}/khata/person", params={"name": "Nobody", **Q}).status_code == 404
