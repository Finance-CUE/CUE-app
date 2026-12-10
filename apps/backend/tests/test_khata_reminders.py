"""Khata K3: reminders, group activity and Khata notifications.

Run: cd apps/backend && python -m pytest tests/test_khata_reminders.py -v
"""

from datetime import datetime, timedelta
from types import SimpleNamespace
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient

from app.api.dependencies.auth import get_current_claims
from app.features.assessment.router import get_assessment_repo
from app.features.auth.router import limiter
from app.features.money.khata_nudges import khata_plan, rupees
from app.features.money.ledger_router import get_ledger_repo
from app.features.money.router import get_money_repo
from app.main import app
from tests.fakes import FakeMoney, key

USER_A = "11111111-1111-4111-8111-111111111111"
USER_B = "22222222-2222-4222-8222-222222222222"
BASE = "/api/v1/money"
TODAY = "2026-11-16"
Q = {"today": TODAY}
IST = ZoneInfo("Asia/Kolkata")


# Notifications (pure) ------------------------------------------------------------------


def person(name, net, *entries):
    return SimpleNamespace(key=name.casefold(), name=name, net_paise=net, entries=list(entries))


def entry(eid, direction, outstanding, occurred_on, due_on=None):
    return SimpleNamespace(id=eid, direction=direction, outstanding_paise=outstanding, occurred_on=occurred_on, due_on=due_on)


NOW = datetime(2026, 12, 10, 9, 0, tzinfo=IST)  # a Thursday morning


def plan(*people, now=NOW):
    return [(n.fire_at.strftime("%d %H:%M"), n.title, n.person) for n in khata_plan(list(people), now, 7)]


def test_rupees_drops_empty_paise():
    assert rupees(2_000_00) == "₹2,000"
    assert rupees(1_000_50) == "₹1,000.50"
    assert rupees(1_24_000_00) == "₹1,24,000"


def test_due_date_gives_the_day_before_and_the_day_itself():
    tia = person("Tia", 2_000_00, entry("e1", "lent", 2_000_00, "2026-11-26", "2026-12-12"))
    assert plan(tia) == [
        ("11 10:00", "Tia's ₹2,000 is due tomorrow", "Tia"),
        ("12 18:00", "Tia's ₹2,000 was due today. Send a reminder?", "Tia"),
    ]


def test_what_you_owe_comes_two_days_before_with_the_weekday():
    yh = person("Yh", -896_00, entry("e2", "borrowed", 896_00, "2026-12-01", "2026-12-18"))
    assert plan(yh) == [("16 10:00", "You're due to pay Yh ₹896 on Friday", "Yh")]


def test_open_for_a_month_without_a_due_date():
    kumri = person("Kumri", 1_000_00, entry("e3", "lent", 1_000_00, "2026-11-12"))
    assert plan(kumri) == [("12 10:00", "₹1,000 from Kumri has been open for a month", "Kumri")]


def test_one_a_day_the_most_pressing_wins():
    tia = person("Tia", 2_000_00, entry("e1", "lent", 2_000_00, "2026-11-26", "2026-12-12"))
    kumri = person("Kumri", 5_000_00, entry("e3", "lent", 5_000_00, "2026-11-12"))  # also the 12th
    big = person("Big", 9_000_00, entry("e4", "lent", 9_000_00, "2026-11-01", "2026-12-12"))
    out = plan(tia, kumri, big)
    assert [d for d, _, _ in out] == ["11 10:00", "12 18:00"]
    assert out[1][1] == "Big's ₹9,000 was due today. Send a reminder?"  # bigger amount on a tie
    assert out[0][1] == "Big's ₹9,000 is due tomorrow"


def test_amount_is_capped_by_what_they_owe_overall():
    # Lent ₹2,000 but I owe them ₹500 elsewhere: they owe ₹1,500.
    tia = person("Tia", 1_500_00, entry("e1", "lent", 2_000_00, "2026-11-26", "2026-12-12"))
    assert plan(tia)[0][1] == "Tia's ₹1,500 is due tomorrow"
    # If they owe nothing overall, nothing is sent.
    assert plan(person("Tia", -100_00, entry("e1", "lent", 2_000_00, "2026-11-26", "2026-12-12"))) == []
    assert plan(person("Yh", 100_00, entry("e2", "borrowed", 896_00, "2026-12-01", "2026-12-18"))) == []


def test_past_times_and_beyond_the_week_are_left_out():
    late = datetime(2026, 12, 12, 19, 0, tzinfo=IST)
    tia = person("Tia", 2_000_00, entry("e1", "lent", 2_000_00, "2026-11-26", "2026-12-12"))
    assert plan(tia, now=late) == []
    far = person("Far", 2_000_00, entry("e5", "lent", 2_000_00, "2026-11-26", "2026-12-25"))
    assert plan(far) == []
    # The due-today evening one still fires when it is the morning of that day.
    morning = datetime(2026, 12, 12, 9, 0, tzinfo=IST)
    assert plan(tia, now=morning) == [("12 18:00", "Tia's ₹2,000 was due today. Send a reminder?", "Tia")]


def test_ids_are_stable_and_say_khata():
    tia = person("Tia", 2_000_00, entry("e1", "lent", 2_000_00, "2026-11-26", "2026-12-12"))
    ids = [n.id for n in khata_plan([tia], NOW, 7)]
    assert ids == ["khata:due-tomorrow:e1:2026-12-11", "khata:due-today:e1:2026-12-12"]
    assert ids == [n.id for n in khata_plan([tia], NOW, 7)]
    assert all(n.kind == "khata" for n in khata_plan([tia], NOW, 7))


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


class _NoAssessment:
    async def get_latest_result(self, user_id):
        return None


def client(repo, user=USER_A) -> TestClient:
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


def lend(c, bank, name="Tia", amount=2_000_00, occurred_on="2026-11-10", due_on=None, direction="lent"):
    body = {"direction": direction, "person": name, "amount_paise": amount, "client_key": key(),
            "occurred_on": occurred_on, "account_id": bank, "due_on": due_on}  # fmt: skip
    r = c.post(f"{BASE}/khata", json=body)
    assert r.status_code == 201, r.text


def make_group(c, members=("Megha", "Bakri")):
    r = c.post(f"{BASE}/groups", json={"client_key": key(), "name": "Goa trip", "icon": "🏖️", "members": list(members)})
    assert r.status_code == 201, r.text
    gid = r.json()["id"]
    return gid, {m["name"]: m["id"] for m in c.get(f"{BASE}/groups/{gid}").json()["members"]}


def expense_body(paid_by, people, **kw):
    return {"client_key": key(), "description": "Dinner", "category": "food_delivery", "amount_paise": 2_800_00,
            "paid_by": paid_by, "split": "equal", "occurred_on": TODAY, "participants": list(people), **kw}  # fmt: skip


def test_k3_routes_need_a_token():
    with TestClient(app) as c:
        assert c.post(f"{BASE}/khata/reminders", json={"person": "Tia", "tone": "light", "channel": "whatsapp"}).status_code == 401
        assert c.get(f"{BASE}/groups/00000000-0000-4000-8000-000000000000/activity").status_code == 401


def test_reminder_shows_in_history_and_remembers_the_tone(repo):
    with client(repo) as c:
        bank = add_account(c)
        lend(c, bank)
        before = c.get(f"{BASE}/khata/person", params={"name": "Tia", **Q}).json()
        assert before["last_reminded_at"] is None and before["tone"] is None

        today = datetime.now(IST).date().isoformat()
        for tone in ("light", "clear"):
            r = c.post(f"{BASE}/khata/reminders", params={"today": today}, json={"person": " tia ", "tone": tone, "channel": "whatsapp"})
            assert r.status_code == 204, r.text
        out = c.get(f"{BASE}/khata/person", params={"name": "Tia", "today": today}).json()
        assert out["tone"] == "clear" and out["last_reminded_at"] is not None
        sent = [h for h in out["history"] if h["kind"] == "reminded"]
        assert [(h["tone"], h["channel"], h["occurred_on"]) for h in sent] == [("clear", "whatsapp", today), ("light", "whatsapp", today)]
        assert repo.activity[0]["person"] == "Tia"  # stored under the name as written in Khata


@pytest.mark.parametrize(
    "body",
    [
        {"person": "Tia", "tone": "loud", "channel": "whatsapp"},
        {"person": "Tia", "tone": "light", "channel": "email"},
        {"person": "", "tone": "light", "channel": "sms"},
    ],
)
def test_reminder_checks(repo, body):
    with client(repo) as c:
        assert c.post(f"{BASE}/khata/reminders", params=Q, json=body).status_code == 422


def test_reminder_for_someone_not_in_khata_is_not_found(repo):
    with client(repo) as c:
        bank = add_account(c)
        lend(c, bank)
    with client(repo, USER_B) as c:
        r = c.post(f"{BASE}/khata/reminders", params=Q, json={"person": "Tia", "tone": "light", "channel": "sms"})
        assert r.status_code == 404
    assert repo.activity == []


def test_group_activity_lists_adds_edits_deletes_and_restores(repo):
    with client(repo) as c:
        bank = add_account(c)
        g, m = make_group(c)
        r = c.post(f"{BASE}/groups/{g}/expenses", params=Q, json=expense_body(m["You"], list(m.values()), account_id=bank))
        assert r.status_code == 201, r.text
        eid = r.json()["id"]
        r = c.post(f"{BASE}/groups/{g}/settlements", params=Q, json={
            "client_key": key(), "from_member": m["Megha"], "to_member": m["You"], "amount_paise": 500_00,
            "occurred_on": TODAY, "account_id": bank})  # fmt: skip
        assert r.status_code == 201, r.text
        sid = r.json()["id"]
        r = c.put(f"{BASE}/groups/expenses/{eid}", params=Q, json=expense_body(m["You"], list(m.values()), account_id=bank, amount_paise=3_000_00))
        assert r.status_code == 200, r.text
        assert c.delete(f"{BASE}/groups/settlements/{sid}").status_code == 204
        assert c.post(f"{BASE}/groups/settlements/{sid}/restore").status_code == 204

        out = c.get(f"{BASE}/groups/{g}/activity").json()["activity"]
        rows = [(a["action"], a["subject"]) for a in out]
        assert rows == [
            ("restored", "settlement"), ("deleted", "settlement"), ("edited", "expense"),
            ("added", "settlement"), ("added", "expense"),
        ]
        edited = out[2]
        assert (edited["description"], edited["before_amount_paise"], edited["amount_paise"]) == ("Dinner", 2_800_00, 3_000_00)
        # The add row shows the expense as it was first entered, not as edited.
        assert out[4]["amount_paise"] == 2_800_00
        assert (out[3]["from_member"], out[3]["to_member"], out[3]["amount_paise"]) == (m["Megha"], m["You"], 500_00)
        assert out[1]["amount_paise"] == 500_00


def test_deleted_expenses_still_show_as_added(repo):
    with client(repo) as c:
        bank = add_account(c)
        g, m = make_group(c)
        eid = c.post(f"{BASE}/groups/{g}/expenses", params=Q, json=expense_body(m["You"], list(m.values()), account_id=bank)).json()["id"]
        assert c.delete(f"{BASE}/groups/expenses/{eid}").status_code == 204
        rows = [(a["action"], a["subject"]) for a in c.get(f"{BASE}/groups/{g}/activity").json()["activity"]]
        assert rows == [("deleted", "expense"), ("added", "expense")]


def test_someone_elses_group_activity_is_not_found(repo):
    with client(repo) as c:
        g, _ = make_group(c)
    with client(repo, USER_B) as c:
        assert c.get(f"{BASE}/groups/{g}/activity").status_code == 404


def test_by_shares_weights_come_back_in_the_group(repo):
    with client(repo) as c:
        bank = add_account(c)
        g, m = make_group(c)
        weights = {m["You"]: 1, m["Megha"]: 2, m["Bakri"]: 3}
        r = c.post(f"{BASE}/groups/{g}/expenses", params=Q, json=expense_body(m["You"], list(m.values()), account_id=bank, split="shares", weights=weights))
        assert r.status_code == 201, r.text
        listed = c.get(f"{BASE}/groups/{g}").json()["expenses"]
        assert listed[0]["weights"] == weights


def test_khata_notifications_join_the_plan_and_switch_off(repo):
    today = datetime.now(IST).date()
    due = today + timedelta(days=3)
    with client(repo) as c:
        bank = add_account(c)
        lend(c, bank, occurred_on=today.isoformat(), due_on=due.isoformat())
        plan = c.get("/api/v1/profile/nudges/plan").json()
        mine = [n for n in plan if n["kind"] == "khata"]
        assert [n["title"] for n in mine] == ["Tia's ₹2,000 is due tomorrow", "Tia's ₹2,000 was due today. Send a reminder?"]
        assert {n["person"] for n in mine} == {"Tia"}

        r = c.put("/api/v1/profile/nudges", json={"pre_spend": True, "patterns": True, "weekly": True, "khata": False})
        assert r.status_code == 200 and r.json()["khata"] is False
        assert [n for n in c.get("/api/v1/profile/nudges/plan").json() if n["kind"] == "khata"] == []


def test_a_khata_failure_never_costs_the_other_nudges(repo, monkeypatch):
    from app.features.money.repository import MoneyStoreError

    async def broken(*a, **k):
        raise MoneyStoreError("down")

    with client(repo) as c:
        monkeypatch.setattr(repo, "list_khata_entries", broken)
        assert c.get("/api/v1/profile/nudges/plan").status_code == 200

