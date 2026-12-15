"""Khata S2: Khata on the web for people in someone else's group.

Run: cd apps/backend && python -m pytest tests/test_khata_web.py -v
"""

import pytest
from fastapi.testclient import TestClient

from app.api.dependencies.auth import get_current_claims
from app.features.assessment.router import get_assessment_repo
from app.features.auth.router import limiter
from app.features.money.ledger_router import get_ledger_repo
from app.features.money.router import get_money_repo
from app.main import app
from tests.fakes import FakeMoney, key

OWNER = "11111111-1111-4111-8111-111111111111"
WEB = "22222222-2222-4222-8222-222222222222"
OTHER = "33333333-3333-4333-8333-333333333333"
BASE = "/api/v1/money"
SHARED = "/api/v1/shared"
TODAY = "2026-11-16"
Q = {"today": TODAY}


@pytest.fixture(autouse=True)
def _isolate():
    limiter.enabled = False
    yield
    app.dependency_overrides.clear()
    limiter.enabled = True
    limiter.reset()


@pytest.fixture
def repo() -> FakeMoney:
    r = FakeMoney()
    r.owners[OWNER] = {"full_name": "Tejal Shah", "upi_id": None}
    r.profiles[WEB] = {"full_name": "Mms Rao", "email": "mms@example.com"}
    r.profiles[OTHER] = {"full_name": None, "email": "bakri@example.com"}
    return r


class _NoAssessment:
    async def get_latest_result(self, user_id):
        return None


def as_user(repo, user) -> TestClient:
    app.dependency_overrides[get_ledger_repo] = lambda: repo
    app.dependency_overrides[get_money_repo] = lambda: repo
    app.dependency_overrides[get_current_claims] = lambda: {"sub": user}
    app.dependency_overrides[get_assessment_repo] = lambda: _NoAssessment()
    return TestClient(app)


def add_account(c):
    r = c.post(f"{BASE}/accounts", params=Q, json={
        "client_key": key(), "name": "Bank", "kind": "savings", "opening_paise": 50_000_00, "balance_on": "2026-10-01",
    })  # fmt: skip
    assert r.status_code == 201, r.text
    return r.json()["id"]


def setup_group(repo):
    """Tejal's group with Mms and Bakri, and its shared link."""
    c = as_user(repo, OWNER)
    r = c.post(f"{BASE}/groups", json={"client_key": key(), "name": "Goa", "icon": "🏖️", "members": ["Mms", "Bakri"]})
    assert r.status_code == 201, r.text
    gid = r.json()["id"]
    ids = {m["name"]: m["id"] for m in c.get(f"{BASE}/groups/{gid}").json()["members"]}
    link = c.post(f"{BASE}/khata/links", json={"scope": "group", "group_id": gid}).json()
    return gid, ids, link["url"].rsplit("/k/", 1)[1]


def join(repo, user, token, member_id, approve=True):
    w = as_user(repo, user)
    assert w.post(f"{SHARED}/join/{token}", json={"member_id": member_id}).status_code == 202
    if approve:
        o = as_user(repo, OWNER)
        rid = next(r["id"] for r in o.get(f"{BASE}/khata/responses").json()["responses"] if r["kind"] == "join")
        assert o.post(f"{BASE}/khata/responses/{rid}", json={"status": "confirmed"}).status_code == 204


def joined(repo):
    gid, ids, token = setup_group(repo)
    join(repo, WEB, token, ids["Mms"])
    return gid, ids, token


def expense(paid_by, people, amount=900_00, **extra):
    return {"client_key": key(), "description": "Dinner", "category": "food_delivery", "amount_paise": amount,
            "paid_by": paid_by, "split": "equal", "occurred_on": TODAY, "participants": list(people), **extra}  # fmt: skip


def payment(frm, to, amount=300_00):
    return {"client_key": key(), "from_member": frm, "to_member": to, "amount_paise": amount, "occurred_on": TODAY}


def pending(repo, kind):
    """The owner's waiting rows, without changing who the other clients act as."""
    before = app.dependency_overrides.get(get_current_claims)
    rows = as_user(repo, OWNER).get(f"{BASE}/khata/responses").json()["responses"]
    if before is not None:
        app.dependency_overrides[get_current_claims] = before
    return [r for r in rows if r["kind"] == kind]


# Joining -----------------------------------------------------------------------------


def test_join_shows_the_names_and_who_made_it(repo):
    gid, ids, token = setup_group(repo)
    info = as_user(repo, WEB).get(f"{SHARED}/join/{token}").json()
    assert info["group_id"] == gid and info["owner_name"] == "Tejal" and info["status"] is None
    names = {m["name"]: m["taken"] for m in info["members"]}
    assert names == {"Tejal": True, "Mms": False, "Bakri": False}


def test_asking_to_join_waits_for_the_creator(repo):
    gid, ids, token = setup_group(repo)
    join(repo, WEB, token, ids["Mms"], approve=False)
    w = as_user(repo, WEB)
    assert w.get(f"{SHARED}/join/{token}").json()["status"] == "waiting"
    assert w.get(f"{SHARED}/groups").json() == {"groups": [], "waiting": ["Goa"]}
    assert w.get(f"{SHARED}/groups/{gid}").status_code == 404
    again = w.post(f"{SHARED}/join/{token}", json={"member_id": ids["Bakri"]})
    assert again.status_code == 409

    [req] = pending(repo, "join")
    assert req["person"] == "Mms" and req["note"] == "Mms Rao" and req["group_id"] == gid and req["scope"] == "group"


def test_approving_lets_them_in(repo):
    gid, ids, token = joined(repo)
    w = as_user(repo, WEB)
    assert w.get(f"{SHARED}/join/{token}").json()["status"] == "member"
    [g] = w.get(f"{SHARED}/groups").json()["groups"]
    assert g["id"] == gid and g["me"] == ids["Mms"] and g["owner_name"] == "Tejal"
    detail = w.get(f"{SHARED}/groups/{gid}").json()
    me = next(m for m in detail["members"] if m["is_you"])
    assert me["name"] == "Mms" and me["linked"]
    owner_view = as_user(repo, OWNER).get(f"{BASE}/groups/{gid}").json()["members"]
    assert next(m for m in owner_view if m["name"] == "Mms")["linked"] is True


def test_declining_keeps_them_out(repo):
    gid, ids, token = setup_group(repo)
    join(repo, WEB, token, ids["Mms"], approve=False)
    [req] = pending(repo, "join")
    o = as_user(repo, OWNER)
    assert o.post(f"{BASE}/khata/responses/{req['id']}", json={"status": "rejected"}).status_code == 204
    w = as_user(repo, WEB)
    assert w.get(f"{SHARED}/join/{token}").json()["status"] is None
    assert w.get(f"{SHARED}/groups/{gid}").status_code == 404


def test_a_taken_name_cant_be_claimed(repo):
    gid, ids, token = joined(repo)
    r = as_user(repo, OTHER).post(f"{SHARED}/join/{token}", json={"member_id": ids["Mms"]})
    assert r.status_code == 422
    r = as_user(repo, OTHER).post(f"{SHARED}/join/{token}", json={"member_id": ids["You"]})
    assert r.status_code == 422


def test_two_asking_for_one_name_only_the_first_approval_wins(repo):
    gid, ids, token = setup_group(repo)
    join(repo, WEB, token, ids["Mms"], approve=False)
    join(repo, OTHER, token, ids["Mms"], approve=False)
    first, second = sorted(pending(repo, "join"), key=lambda r: r["note"] != "Mms Rao")
    o = as_user(repo, OWNER)
    assert o.post(f"{BASE}/khata/responses/{first['id']}", json={"status": "confirmed"}).status_code == 204
    assert o.post(f"{BASE}/khata/responses/{second['id']}", json={"status": "confirmed"}).status_code == 409


def test_the_creator_cant_join_their_own_group(repo):
    gid, ids, token = setup_group(repo)
    assert as_user(repo, OWNER).get(f"{SHARED}/join/{token}").status_code == 422


def test_person_links_and_bad_tokens_dont_join(repo):
    c = as_user(repo, OWNER)
    bank = add_account(c)
    c.post(f"{BASE}/khata", json={"direction": "lent", "person": "Tia", "amount_paise": 100_00, "client_key": key(),
                                  "occurred_on": TODAY, "account_id": bank})  # fmt: skip
    url = c.post(f"{BASE}/khata/links", json={"scope": "person", "person": "Tia"}).json()["url"]
    w = as_user(repo, WEB)
    assert w.get(f"{SHARED}/join/{url.rsplit('/k/', 1)[1]}").status_code == 404
    assert w.get(f"{SHARED}/join/short").status_code == 404


def test_unlinking_removes_web_access(repo):
    gid, ids, token = joined(repo)
    o = as_user(repo, OWNER)
    assert o.delete(f"{BASE}/groups/{gid}/members/{ids['Mms']}/link").status_code == 204
    w = as_user(repo, WEB)
    assert w.get(f"{SHARED}/groups/{gid}").status_code == 404
    assert w.get(f"{SHARED}/groups").json()["groups"] == []


def test_signed_out_gets_401(repo):
    app.dependency_overrides[get_ledger_repo] = lambda: repo
    with TestClient(app) as c:
        assert c.get(f"{SHARED}/groups").status_code == 401


def test_strangers_see_nothing(repo):
    gid, ids, token = joined(repo)
    assert as_user(repo, OTHER).get(f"{SHARED}/groups/{gid}").status_code == 404
    r = as_user(repo, OTHER).post(f"{SHARED}/groups/{gid}/expenses", params=Q, json=expense(ids["Mms"], ids.values()))
    assert r.status_code == 404


# Expenses ----------------------------------------------------------------------------


def test_an_expense_they_paid_counts_straight_away(repo):
    gid, ids, token = joined(repo)
    w = as_user(repo, WEB)
    r = w.post(f"{SHARED}/groups/{gid}/expenses", params=Q, json=expense(ids["Mms"], ids.values()))
    assert r.status_code == 201, r.text
    assert r.json()["yours"] and r.json()["recorded_by"] == ids["Mms"]

    owner = as_user(repo, OWNER).get(f"{BASE}/groups/{gid}").json()
    bal = {m["name"]: m["balance_paise"] for m in owner["members"]}
    assert bal == {"You": -300_00, "Mms": 600_00, "Bakri": -300_00}
    assert pending(repo, "account") == []  # Tejal didn't pay: nothing to pick
    # Tejal's share is a group expense in their ledger, no account needed.
    assert [t["type"] for t in repo.txns if t.get("group_id") == gid] != []


def test_an_expense_the_creator_paid_waits_for_their_account(repo):
    gid, ids, token = joined(repo)
    w = as_user(repo, WEB)
    r = w.post(f"{SHARED}/groups/{gid}/expenses", params=Q, json=expense(ids["You"], ids.values()))
    assert r.status_code == 201
    eid = r.json()["id"]
    assert [t for t in repo.txns if t.get("group_expense_id") == eid] == []
    bal = {m["name"]: m["balance_paise"] for m in w.get(f"{SHARED}/groups/{gid}").json()["members"]}
    assert bal["Tejal"] == 600_00  # balances count already

    [ask] = pending(repo, "account")
    assert ask["expense_id"] == eid and ask["amount_paise"] == 900_00 and ask["person"] == "Mms"
    o = as_user(repo, OWNER)
    assert o.post(f"{BASE}/khata/responses/{ask['id']}", json={"status": "confirmed"}).status_code == 422
    bank = add_account(o)
    assert o.post(f"{BASE}/khata/responses/{ask['id']}/account", json={"account_id": bank}).status_code == 204
    rows = [t for t in repo.txns if t.get("group_expense_id") == eid]
    assert rows and all(t["account_id"] in (bank, None) for t in rows)
    assert any(t["account_id"] == bank for t in rows)
    assert pending(repo, "account") == []


def test_accounts_arent_sent_from_the_web(repo):
    gid, ids, token = joined(repo)
    w = as_user(repo, WEB)
    r = w.post(f"{SHARED}/groups/{gid}/expenses", params=Q,
               json=expense(ids["Mms"], ids.values(), account_id=key()))  # fmt: skip
    assert r.status_code == 422


def test_a_retry_doesnt_double_ask(repo):
    gid, ids, token = joined(repo)
    w = as_user(repo, WEB)
    body = expense(ids["You"], ids.values())
    assert w.post(f"{SHARED}/groups/{gid}/expenses", params=Q, json=body).status_code == 201
    assert w.post(f"{SHARED}/groups/{gid}/expenses", params=Q, json=body).status_code == 201
    assert len(pending(repo, "account")) == 1
    assert len(w.get(f"{SHARED}/groups/{gid}").json()["expenses"]) == 1


def test_they_can_edit_and_delete_only_their_own(repo):
    gid, ids, token = joined(repo)
    o = as_user(repo, OWNER)
    r = o.post(f"{BASE}/groups/{gid}/expenses", params=Q, json=expense(ids["Bakri"], ids.values()))
    theirs = r.json()["id"]
    w = as_user(repo, WEB)
    mine = w.post(f"{SHARED}/groups/{gid}/expenses", params=Q, json=expense(ids["Mms"], ids.values())).json()["id"]

    detail = w.get(f"{SHARED}/groups/{gid}").json()
    assert {e["id"]: e["yours"] for e in detail["expenses"]} == {theirs: False, mine: True}
    assert w.put(f"{SHARED}/expenses/{theirs}", params=Q, json=expense(ids["Mms"], ids.values())).status_code == 403
    assert w.delete(f"{SHARED}/expenses/{theirs}").status_code == 403

    edited = w.put(f"{SHARED}/expenses/{mine}", params=Q, json=expense(ids["Mms"], ids.values(), amount=1_200_00))
    assert edited.status_code == 200, edited.text
    assert edited.json()["amount_paise"] == 1_200_00
    assert w.delete(f"{SHARED}/expenses/{mine}").status_code == 204
    assert [e["id"] for e in w.get(f"{SHARED}/groups/{gid}").json()["expenses"]] == [theirs]


def test_changing_the_payer_away_from_the_creator_drops_the_ask(repo):
    gid, ids, token = joined(repo)
    w = as_user(repo, WEB)
    eid = w.post(f"{SHARED}/groups/{gid}/expenses", params=Q, json=expense(ids["You"], ids.values())).json()["id"]
    assert len(pending(repo, "account")) == 1
    w.put(f"{SHARED}/expenses/{eid}", params=Q, json=expense(ids["Mms"], ids.values()))
    assert pending(repo, "account") == []
    w.put(f"{SHARED}/expenses/{eid}", params=Q, json=expense(ids["You"], ids.values(), amount=600_00))
    [ask] = pending(repo, "account")
    assert ask["amount_paise"] == 600_00


def test_once_picked_the_account_stays_through_web_edits(repo):
    gid, ids, token = joined(repo)
    w = as_user(repo, WEB)
    eid = w.post(f"{SHARED}/groups/{gid}/expenses", params=Q, json=expense(ids["You"], ids.values())).json()["id"]
    o = as_user(repo, OWNER)
    bank = add_account(o)
    [ask] = pending(repo, "account")
    o.post(f"{BASE}/khata/responses/{ask['id']}/account", json={"account_id": bank})
    w = as_user(repo, WEB)
    w.put(f"{SHARED}/expenses/{eid}", params=Q, json=expense(ids["You"], ids.values(), amount=1_500_00))
    assert pending(repo, "account") == []
    rows = [t for t in repo.txns if t.get("group_expense_id") == eid and t["deleted_at"] is None]
    # Their share plus what they lent the others, all from the account they picked.
    assert all(t["account_id"] == bank for t in rows) and sum(t["amount_paise"] for t in rows) == 1_500_00


def test_the_creator_editing_or_deleting_clears_the_ask(repo):
    gid, ids, token = joined(repo)
    w = as_user(repo, WEB)
    eid = w.post(f"{SHARED}/groups/{gid}/expenses", params=Q, json=expense(ids["You"], ids.values())).json()["id"]
    o = as_user(repo, OWNER)
    assert o.delete(f"{BASE}/groups/expenses/{eid}").status_code in (200, 204)
    assert pending(repo, "account") == []


# Payments ----------------------------------------------------------------------------


def test_a_payment_to_the_creator_waits_for_confirm(repo):
    gid, ids, token = joined(repo)
    w = as_user(repo, WEB)
    r = w.post(f"{SHARED}/groups/{gid}/settlements", params=Q, json=payment(ids["Mms"], ids["You"]))
    assert r.status_code == 201 and r.json() == {"status": "waiting"}
    assert w.get(f"{SHARED}/groups/{gid}").json()["settlements"] == []
    [paid] = pending(repo, "paid")
    assert paid["from_member"] == ids["Mms"] and paid["to_member"] == ids["You"] and paid["amount_paise"] == 300_00


def test_a_payment_between_others_counts_now(repo):
    gid, ids, token = joined(repo)
    w = as_user(repo, WEB)
    r = w.post(f"{SHARED}/groups/{gid}/settlements", params=Q, json=payment(ids["Mms"], ids["Bakri"]))
    assert r.json() == {"status": "saved"}
    [s] = w.get(f"{SHARED}/groups/{gid}").json()["settlements"]
    assert s["recorded_by"] == ids["Mms"]
    assert pending(repo, "account") == []


def test_a_payment_from_the_creator_counts_and_asks_for_the_account(repo):
    gid, ids, token = joined(repo)
    w = as_user(repo, WEB)
    r = w.post(f"{SHARED}/groups/{gid}/settlements", params=Q, json=payment(ids["You"], ids["Mms"]))
    assert r.json() == {"status": "saved"}
    [ask] = pending(repo, "account")
    assert ask["settlement_id"] and ask["note"] == "Tejal paid Mms"
    o = as_user(repo, OWNER)
    bank = add_account(o)
    assert o.post(f"{BASE}/khata/responses/{ask['id']}/account", json={"account_id": bank}).status_code == 204
    rows = [t for t in repo.txns if t.get("group_settlement_id") == ask["settlement_id"]]
    assert len(rows) == 1 and rows[0]["account_id"] == bank and rows[0]["amount_paise"] == 300_00


def test_only_payments_they_were_part_of(repo):
    gid, ids, token = joined(repo)
    w = as_user(repo, WEB)
    r = w.post(f"{SHARED}/groups/{gid}/settlements", params=Q, json=payment(ids["Bakri"], ids["You"]))
    assert r.status_code == 422
    r = w.post(f"{SHARED}/groups/{gid}/settlements", params=Q, json=payment(ids["Mms"], ids["Mms"]))
    assert r.status_code == 422


# Activity ----------------------------------------------------------------------------


def test_activity_names_who_did_it(repo):
    gid, ids, token = joined(repo)
    w = as_user(repo, WEB)
    eid = w.post(f"{SHARED}/groups/{gid}/expenses", params=Q, json=expense(ids["Mms"], ids.values())).json()["id"]
    w.put(f"{SHARED}/expenses/{eid}", params=Q, json=expense(ids["Mms"], ids.values(), amount=1_200_00))
    feed = w.get(f"{SHARED}/groups/{gid}/activity").json()["activity"]
    assert feed and all(a["by_member"] == ids["Mms"] for a in feed)
    owner_feed = as_user(repo, OWNER).get(f"{BASE}/groups/{gid}/activity").json()["activity"]
    assert {a["by_member"] for a in owner_feed} == {ids["Mms"]}


def test_the_join_button_on_the_group_page(repo):
    gid, ids, token = setup_group(repo)
    app.dependency_overrides[get_ledger_repo] = lambda: repo
    app.dependency_overrides.pop(get_current_claims, None)
    page = TestClient(app).get(f"/k/{token}").text
    assert f"/w/join/{token}" in page and "Join to add expenses" in page
