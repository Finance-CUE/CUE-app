"""Khata S1: shared links, the link page, "I've paid", "Something's wrong" and UPI.

Run: cd apps/backend && python -m pytest tests/test_khata_links.py -v
"""

import re

import pytest
from fastapi.testclient import TestClient

from app.api.dependencies.auth import get_current_claims
from app.features.assessment.router import get_assessment_repo
from app.features.auth.router import limiter
from app.features.money.link_pages import _paise, upi_link
from app.features.money.ledger_router import get_ledger_repo
from app.features.money.router import get_money_repo
from app.main import app
from tests.fakes import FakeMoney, key

USER_A = "11111111-1111-4111-8111-111111111111"
USER_B = "22222222-2222-4222-8222-222222222222"
BASE = "/api/v1/money"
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
    r.owners[USER_A] = {"full_name": "Tejal Shah", "upi_id": None}
    return r


class _NoAssessment:
    async def get_latest_result(self, user_id):
        return None


def client(repo, user=USER_A) -> TestClient:
    app.dependency_overrides[get_ledger_repo] = lambda: repo
    app.dependency_overrides[get_money_repo] = lambda: repo
    app.dependency_overrides[get_current_claims] = lambda: {"sub": user}
    app.dependency_overrides[get_assessment_repo] = lambda: _NoAssessment()
    return TestClient(app)


def visitor(repo) -> TestClient:
    """Someone opening a link: no sign-in."""
    app.dependency_overrides[get_ledger_repo] = lambda: repo
    app.dependency_overrides.pop(get_current_claims, None)
    return TestClient(app)


def add_account(c):
    r = c.post(f"{BASE}/accounts", params=Q, json={
        "client_key": key(), "name": "Bank", "kind": "savings", "opening_paise": 50_000_00, "balance_on": "2026-10-01",
    })  # fmt: skip
    assert r.status_code == 201, r.text
    return r.json()["id"]


def lend(c, bank, name="Tia", amount=2_000_00, note="Dinner at Toit", due_on="2026-12-01", direction="lent"):
    body = {"direction": direction, "person": name, "amount_paise": amount, "client_key": key(),
            "occurred_on": "2026-11-10", "account_id": bank, "due_on": due_on, "note": note}  # fmt: skip
    r = c.post(f"{BASE}/khata", json=body)
    assert r.status_code == 201, r.text


def share(c, **body):
    r = c.post(f"{BASE}/khata/links", json=body)
    assert r.status_code in (200, 201), r.text
    return r.json()


def token_of(url: str) -> str:
    return url.rsplit("/k/", 1)[1]


def make_group(c, members=("Mms", "Bakri")):
    r = c.post(f"{BASE}/groups", json={"client_key": key(), "name": "Goa <trip>", "icon": "🏖️", "members": list(members)})
    assert r.status_code == 201, r.text
    gid = r.json()["id"]
    return gid, {m["name"]: m["id"] for m in c.get(f"{BASE}/groups/{gid}").json()["members"]}


def add_expense(c, gid, paid_by, people, amount, bank=None):
    body = {"client_key": key(), "description": "Dinner", "category": "food_delivery", "amount_paise": amount,
            "paid_by": paid_by, "split": "equal", "occurred_on": TODAY, "participants": list(people), "account_id": bank}  # fmt: skip
    r = c.post(f"{BASE}/groups/{gid}/expenses", params=Q, json=body)
    assert r.status_code == 201, r.text


# Pure helpers --------------------------------------------------------------------------


def test_upi_link_fills_in_the_amount():
    assert upi_link("tejal@okhdfc", "Tejal", 2_000_50) == "upi://pay?pa=tejal%40okhdfc&pn=Tejal&am=2000.50&cu=INR&tn=CUE%20Khata"


@pytest.mark.parametrize(
    ("text", "paise"),
    [("2000", 2_000_00), ("2,000.5", 2_000_50), ("₹ 99.99", 99_99), ("", None), ("12.345", None), ("-5", None), ("1e3", None)],
)
def test_amounts_typed_on_the_page(text, paise):
    assert _paise(text) == paise


# The app's side ------------------------------------------------------------------------


def test_link_routes_need_a_token():
    with TestClient(app) as c:
        assert c.post(f"{BASE}/khata/links", json={"scope": "person", "person": "Tia"}).status_code == 401
        assert c.get(f"{BASE}/khata/responses").status_code == 401
        assert c.put(f"{BASE}/khata/upi", json={"upi_id": "a@b"}).status_code == 401


def test_one_link_per_person_until_replaced_or_turned_off(repo):
    with client(repo) as c:
        lend(c, add_account(c))
        first = share(c, scope="person", person=" tia ")
        assert first["person"] == "Tia" and re.fullmatch(r"https://api\.cuemoney\.in/k/[A-Za-z0-9_-]{32}", first["url"])
        assert share(c, scope="person", person="TIA")["id"] == first["id"]  # the same link again
        assert [x["id"] for x in c.get(f"{BASE}/khata/links").json()["links"]] == [first["id"]]

        new = c.post(f"{BASE}/khata/links/{first['id']}/replace").json()
        assert new["url"] != first["url"] and new["person"] == "Tia"
        with visitor(repo) as v:
            assert v.get(f"/k/{token_of(first['url'])}").status_code == 404  # the old one stops working
            assert v.get(f"/k/{token_of(new['url'])}").status_code == 200
        with client(repo) as c2:
            assert c2.delete(f"{BASE}/khata/links/{new['id']}").status_code == 204
            assert c2.delete(f"{BASE}/khata/links/{new['id']}").status_code == 404
            assert c2.get(f"{BASE}/khata/links").json()["links"] == []


def test_nothing_to_share_when_nothing_is_open(repo):
    with client(repo) as c:
        r = c.post(f"{BASE}/khata/links", json={"scope": "person", "person": "Nobody"})
        assert r.status_code == 422 and "Nothing is open with Nobody" in r.json()["detail"]
        r = c.post(f"{BASE}/khata/links", json={"scope": "group", "group_id": "00000000-0000-4000-8000-000000000000"})
        assert r.status_code == 404
        assert c.post(f"{BASE}/khata/links", json={"scope": "person"}).status_code == 422


def test_links_belong_to_their_user(repo):
    with client(repo) as c:
        lend(c, add_account(c))
        link = share(c, scope="person", person="Tia")
    with client(repo, USER_B) as c:
        assert c.delete(f"{BASE}/khata/links/{link['id']}").status_code == 404
        assert c.post(f"{BASE}/khata/links/{link['id']}/replace").status_code == 404
        assert c.get(f"{BASE}/khata/links").json()["links"] == []


def test_upi_id_is_checked_and_can_be_removed(repo):
    with client(repo) as c:
        assert c.get(f"{BASE}/khata/upi").json() == {"upi_id": None}
        bad = c.put(f"{BASE}/khata/upi", json={"upi_id": "not a upi"})
        assert bad.status_code == 422 and "name@bank" in bad.json()["detail"]
        assert c.put(f"{BASE}/khata/upi", json={"upi_id": " tejal.shah@okhdfc "}).json() == {"upi_id": "tejal.shah@okhdfc"}
        assert c.get(f"{BASE}/khata/upi").json() == {"upi_id": "tejal.shah@okhdfc"}
        assert c.put(f"{BASE}/khata/upi", json={"upi_id": ""}).json() == {"upi_id": None}


# The person page -----------------------------------------------------------------------


def test_person_page_shows_only_that_balance(repo):
    repo.owners[USER_A]["upi_id"] = "tejal@okhdfc"
    with client(repo) as c:
        bank = add_account(c)
        lend(c, bank)
        lend(c, bank, name="Megha", amount=9_999_00, note="Secret rent")
        token = token_of(share(c, scope="person", person="Tia")["url"])
    with visitor(repo) as v:
        r = v.get(f"/k/{token}")
    assert r.status_code == 200
    body = r.text
    assert "Tejal shared this with you" in body
    assert "You owe Tejal ₹2,000" in body
    assert "Dinner at Toit · 10 Nov · due Tue 1 Dec" in body
    assert "upi://pay?pa=tejal%40okhdfc&amp;pn=Tejal&amp;am=2000.00" in body
    assert "Megha" not in body and "9,999" not in body and "Secret rent" not in body and "Bank" not in body
    assert r.headers["x-robots-tag"] == "noindex, nofollow"
    assert "script-src" not in r.headers["content-security-policy"] and "<script" not in body
    assert r.headers["referrer-policy"] == "no-referrer"


def test_when_the_user_owes_there_is_no_pay_button(repo):
    with client(repo) as c:
        lend(c, add_account(c), name="Yh", amount=896_00, direction="borrowed", note=None, due_on=None)
        token = token_of(share(c, scope="person", person="Yh")["url"])
    with visitor(repo) as v:
        body = v.get(f"/k/{token}").text
    assert "Tejal owes you ₹896" in body
    assert "I&#x27;ve paid" not in body and "by UPI" not in body
    assert "Something's wrong" in body


def test_names_and_notes_are_escaped(repo):
    repo.owners[USER_A]["full_name"] = "<b>Tejal</b>"
    with client(repo) as c:
        lend(c, add_account(c), name="<img src=x>", note="<script>alert(1)</script>")
        token = token_of(share(c, scope="person", person="<img src=x>")["url"])
    with visitor(repo) as v:
        body = v.get(f"/k/{token}").text
    assert "<script>alert" not in body and "<b>Tejal" not in body
    assert "&lt;script&gt;alert(1)&lt;/script&gt;" in body


def test_bad_tokens_show_a_plain_page(repo):
    with visitor(repo) as v:
        for token in ("short", "x" * 40, "a" * 31 + "!", "a" * 65):
            r = v.get(f"/k/{token}")
            assert r.status_code == 404 and "This link isn't working" in r.text


def test_a_settled_person_link_stops_working(repo):
    with client(repo) as c:
        bank = add_account(c)
        lend(c, bank)
        link = share(c, scope="person", person="Tia")
        r = c.post(f"{BASE}/khata/settle-person", json={
            "client_key": key(), "person": "Tia", "from_them": True, "amount_paise": 2_000_00,
            "account_id": bank, "occurred_on": TODAY,
        })  # fmt: skip
        assert r.status_code == 204, r.text
    with visitor(repo) as v:
        first = v.get(f"/k/{token_of(link['url'])}")
        assert first.status_code == 410 and "All settled" in first.text
        assert v.get(f"/k/{token_of(link['url'])}").status_code == 404  # turned off for good


# I've paid and Something's wrong --------------------------------------------------------


def test_ive_paid_waits_for_the_user_and_changes_nothing(repo):
    with client(repo) as c:
        lend(c, add_account(c))
        token = token_of(share(c, scope="person", person="Tia")["url"])
    with visitor(repo) as v:
        r = v.post(f"/k/{token}/paid", data={"amount": "1,500"}, follow_redirects=False)
        assert r.status_code == 303 and r.headers["location"] == f"/k/{token}?sent=paid"
        page = v.get(r.headers["location"]).text
        assert "You said you paid ₹1,500. Waiting for Tejal to confirm." in page
        assert "You owe Tejal ₹2,000" in page  # numbers unchanged until Confirm

    with client(repo) as c:
        out = c.get(f"{BASE}/khata/responses").json()["responses"]
        assert len(out) == 1
        res = out[0]
        assert (res["kind"], res["scope"], res["person"], res["amount_paise"]) == ("paid", "person", "Tia", 1_500_00)
        assert c.get(f"{BASE}/khata/people", params=Q).json()["people"][0]["net_paise"] == 2_000_00
        assert c.post(f"{BASE}/khata/responses/{res['id']}", json={"status": "rejected"}).status_code == 204
        assert c.post(f"{BASE}/khata/responses/{res['id']}", json={"status": "confirmed"}).status_code == 404
        assert c.get(f"{BASE}/khata/responses").json()["responses"] == []
    with client(repo, USER_B) as c:
        assert c.get(f"{BASE}/khata/responses").json()["responses"] == []


def test_ive_paid_amount_must_fit_what_is_open(repo):
    with client(repo) as c:
        lend(c, add_account(c))
        token = token_of(share(c, scope="person", person="Tia")["url"])
    with visitor(repo) as v:
        for amount in ("2001", "0", "abc", ""):
            r = v.post(f"/k/{token}/paid", data={"amount": amount}, follow_redirects=False)
            assert r.headers["location"] == f"/k/{token}?error=amount"
        assert "Enter the amount you paid" in v.get(f"/k/{token}?error=amount").text
    assert repo.responses == []


def test_at_most_three_waiting_per_link(repo):
    with client(repo) as c:
        lend(c, add_account(c))
        token = token_of(share(c, scope="person", person="Tia")["url"])
    with visitor(repo) as v:
        for _ in range(3):
            v.post(f"/k/{token}/paid", data={"amount": "100"}, follow_redirects=False)
        r = v.post(f"/k/{token}/wrong", data={"note": "one more"}, follow_redirects=False)
        assert r.headers["location"] == f"/k/{token}?error=busy"
    assert len(repo.responses) == 3


def test_something_wrong_sends_a_note(repo):
    with client(repo) as c:
        lend(c, add_account(c))
        token = token_of(share(c, scope="person", person="Tia")["url"])
    with visitor(repo) as v:
        assert v.post(f"/k/{token}/wrong", data={"note": "   "}, follow_redirects=False).headers["location"].endswith("error=note")
        r = v.post(f"/k/{token}/wrong", data={"note": "I only  had\nthe starters"}, follow_redirects=False)
        assert r.headers["location"] == f"/k/{token}?sent=wrong"
    with client(repo) as c:
        res = c.get(f"{BASE}/khata/responses").json()["responses"][0]
        assert (res["kind"], res["person"], res["note"], res["amount_paise"]) == ("wrong", "Tia", "I only had the starters", None)
        assert c.post(f"{BASE}/khata/responses/{res['id']}", json={"status": "dismissed"}).status_code == 204


def test_page_forms_are_rate_limited(repo):
    with client(repo) as c:
        lend(c, add_account(c))
        token = token_of(share(c, scope="person", person="Tia")["url"])
    limiter.enabled = True
    with visitor(repo) as v:
        codes = [v.post(f"/k/{token}/wrong", data={"note": "hi"}, follow_redirects=False).status_code for _ in range(11)]
    assert codes[-1] == 429


# The group page --------------------------------------------------------------------------


def test_group_page_balances_settle_up_and_expenses(repo):
    repo.owners[USER_A]["upi_id"] = "tejal@okhdfc"
    with client(repo) as c:
        bank = add_account(c)
        gid, m = make_group(c)
        add_expense(c, gid, m["You"], m.values(), 3_000_00, bank)  # Mms and Bakri owe Tejal 1,000 each
        token = token_of(share(c, scope="group", group_id=gid)["url"])
    with visitor(repo) as v:
        body = v.get(f"/k/{token}").text
        assert "Tejal shared this group with you" in body and "Goa &lt;trip&gt;" in body
        assert "gets back ₹2,000" in body and body.count("owes ₹1,000") == 2
        assert "Mms pays Tejal ₹1,000" in body and "I&#x27;m Mms and I&#x27;ve paid" in body
        assert "paid by Tejal" in body and "Pay by UPI" in body
        assert "Bank" not in body

        r = v.post(f"/k/{token}/paid", data={"step": m["Mms"], "amount": "1000"}, follow_redirects=False)
        assert r.headers["location"] == f"/k/{token}?sent=paid"
        bad = v.post(f"/k/{token}/paid", data={"step": m["You"], "amount": "10"}, follow_redirects=False)
        assert bad.headers["location"] == f"/k/{token}?error=step"
        r = v.post(f"/k/{token}/wrong", data={"note": "I left early", "name": "Bakri"}, follow_redirects=False)
        assert r.headers["location"] == f"/k/{token}?sent=wrong"

    with client(repo) as c:
        out = c.get(f"{BASE}/khata/responses").json()["responses"]
        wrong, paid = out  # newest first
        assert (paid["scope"], paid["group_name"], paid["person"]) == ("group", "Goa <trip>", "Mms")
        assert (paid["from_member"], paid["to_member"], paid["amount_paise"]) == (m["Mms"], m["You"], 1_000_00)
        assert (wrong["kind"], wrong["person"], wrong["note"]) == ("wrong", "Bakri", "I left early")


def test_an_archived_group_link_stops_working(repo):
    with client(repo) as c:
        gid, _ = make_group(c)
        token = token_of(share(c, scope="group", group_id=gid)["url"])
        assert c.post(f"{BASE}/groups/{gid}/archive").status_code == 204
    with visitor(repo) as v:
        assert v.get(f"/k/{token}").status_code == 404
