"""v1.4 P2: the one scheduler, reminders to log, the copy registry, the eight
situations, and the inbox API."""

from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient

from app.api.dependencies.auth import get_current_claims
from app.features.assessment.router import get_assessment_repo
from app.features.auth.router import limiter
from app.features.money.ledger_router import get_ledger_repo
from app.features.money.router import get_money_repo
from app.features.money.schemas import Nudges, PlannedNudge
from app.features.notify import log_reminders, registry, scheduler, service, situations
from app.features.notify.situations import Bill, Entry, Jar, Move, World
from app.main import app
from tests.fakes import FakeMoney, key

IST = ZoneInfo("Asia/Kolkata")
USER_A = "11111111-1111-4111-8111-111111111111"
USER_B = "22222222-2222-4222-8222-222222222222"
PROFILE = "/api/v1/profile"
# A Monday morning.
NOW = datetime(2026, 12, 21, 9, 0, tzinfo=IST)


def at(day: int, hour: int, minute: int = 0, month: int = 12) -> datetime:
    return datetime(2026, month, day, hour, minute, tzinfo=IST)


def nudge(kind: str, fire: datetime, nid: str | None = None) -> scheduler.Item:
    return scheduler.Item(PlannedNudge(id=nid or f"{kind}:{fire.isoformat()}", kind=kind, title="t", body="b", fire_at=fire))


# The one scheduler (NOTIF-01) ---------------------------------------------------------


def test_five_due_on_one_day_send_the_top_two_and_keep_three_suppressed():
    items = [
        nudge("inactive", at(22, 18)),
        nudge("pattern", at(22, 12)),
        nudge("log_reminder", at(22, 21)),
        nudge("khata", at(22, 10)),
        nudge("milestone", at(22, 11)),
    ]
    out = scheduler.schedule(items, None)
    sent = {d.item.nudge.kind for d in out if d.planned}
    held = {d.item.nudge.kind: d.reason for d in out if not d.planned}
    assert sent == {"khata", "log_reminder"}
    assert held == {"milestone": "daily_limit", "pattern": "daily_limit", "inactive": "daily_limit"}


def test_one_of_each_class_a_day():
    out = scheduler.schedule([nudge("khata", at(22, 10)), nudge("bill", at(22, 10, 5)), nudge("salary", at(22, 11))], None)
    reasons = {d.item.nudge.kind: d.reason for d in out}
    assert reasons == {"khata": None, "bill": "class_limit", "salary": None}
    # Archetype nudges and the weekly reflection share one a day, as before.
    out = scheduler.schedule([nudge("weekly", at(27, 18)), nudge("pattern", at(27, 12))], None)
    assert {d.item.nudge.kind: d.reason for d in out} == {"pattern": None, "weekly": "class_limit"}


def test_quiet_hours_and_the_comfort_spender_evening():
    out = scheduler.schedule([nudge("pattern", at(22, 22, 30)), nudge("khata", at(23, 7))], None)
    assert {d.reason for d in out} == {"quiet_hours"}
    late = [nudge("pattern", at(22, 20, 30))]
    assert scheduler.schedule(late, "comfort_spender")[0].reason == "comfort_evening"
    assert scheduler.schedule(late, "curator")[0].planned


def test_each_day_has_its_own_budget():
    out = scheduler.schedule([nudge("pattern", at(22, 12)), nudge("pattern", at(23, 12))], None)
    assert all(d.planned for d in out)


# Reminders to log (NOTIF-02) ----------------------------------------------------------


def fires(reminders) -> list[date]:
    return [r.fire_at.date() for r in reminders]


def test_log_reminder_daily_at_the_picked_time():
    out = log_reminders.plan(NOW, time(20, 30), [], None, 0)
    assert out[0].fire_at == at(21, 20, 30) and out[0].nid == "log_reminder:2026-12-21"
    # The week ahead assumes no log, so it already backs off after three; a log rebuilds it.
    assert fires(out) == [date(2026, 12, d) for d in (21, 22, 23, 25, 27)]


def test_log_reminder_default_and_quiet_hours():
    assert log_reminders.send_time(None) == time(21, 0)
    assert log_reminders.send_time(time(23, 0)) == time(21, 45)
    assert log_reminders.send_time(time(6, 30)) == time(21, 45)
    assert log_reminders.send_time(time(8, 0)) == time(8, 0)


def test_no_reminder_on_a_day_already_logged():
    out = log_reminders.plan(NOW, time(21, 0), [], NOW - timedelta(hours=1), 1)
    assert fires(out)[0] == date(2026, 12, 22)


def test_back_off_after_three_unanswered_then_weekly_after_three_more():
    three = [at(d, 21) for d in (18, 19, 20)]
    out = log_reminders.plan(NOW, time(21, 0), three, at(17, 12), 0)
    # Every other day: the last went out on the 20th.
    assert fires(out)[:3] == [date(2026, 12, 22), date(2026, 12, 24), date(2026, 12, 26)]
    six = [at(d, 21) for d in (10, 12, 14, 16, 18, 20)]
    out = log_reminders.plan(NOW, time(21, 0), six, at(9, 12), 0)
    assert fires(out) == [date(2026, 12, 27)]


def test_a_log_resets_the_back_off():
    six = [at(d, 21) for d in (10, 12, 14, 16, 18, 20)]
    out = log_reminders.plan(NOW, time(21, 0), six, at(20, 22), 0)
    assert len(out) >= 3 and fires(out)[:3] == [date(2026, 12, 21), date(2026, 12, 22), date(2026, 12, 23)]


def test_the_words_never_repeat_two_days_running():
    out = log_reminders.plan(NOW, time(21, 0), [], None, 2)
    titles = [r.title for r in out]
    assert all(a != b for a, b in zip(titles, titles[1:], strict=False))
    assert any("2 days logged this week" in r.body for r in out)
    # Nothing logged this week: the "{n} days logged" line is left out.
    assert not any("days logged" in r.body for r in log_reminders.plan(NOW, time(21, 0), [], None, 0))


# The copy registry (NOTIF-03) ---------------------------------------------------------


def test_registry_has_every_archetype_and_the_neutral_line_for_each_situation():
    voices = {
        "dreamer", "comfort_spender", "social_spender", "thrill_chaser", "prepared_one",
        "optimizer", "curator", "outrunner", "autopilot", "survival_saver", "neutral",
    }  # fmt: skip
    table = registry.situations()
    assert set(table) == {"spending_up", "streak", "streak_broken", "milestone", "salary", "bill", "inactive", "large_purchase"}
    assert all(set(lines) == voices for lines in table.values())
    assert sum(len(lines) for lines in table.values()) == 88


def test_archetype_voice_then_neutral_then_nothing():
    facts = {"category": "Shopping", "amount": "1,200", "pct": "40", "goal": "Goa trip"}
    title, body, voice = registry.render("spending_up", "optimizer", facts, {})
    assert (title, voice) == ("Shopping up 40% on average", "optimizer")
    assert body.startswith("That's ₹1,200 over")
    # No goal: the Dreamer line needs one, so the neutral line goes out.
    title, _, voice = registry.render("spending_up", "dreamer", {**facts, "goal": None}, {})
    assert (title, voice) == ("Shopping is up this week", None)
    # Not even the neutral line can be filled: nothing is sent.
    assert registry.render("spending_up", None, {"category": "Shopping"}, {}) is None


def test_survival_saver_untouched_lines_only_when_true():
    facts = {"category": "Travel", "amount": "900"}
    assert registry.render("spending_up", "survival_saver", facts, {"savings_untouched": False})[2] is None
    assert registry.render("spending_up", "survival_saver", facts, {"savings_untouched": True})[2] == "survival_saver"


def test_a_line_that_runs_past_the_lock_screen_falls_back():
    long = {"amount": "12,00,000", "merchant": "x" * 60}
    assert registry.render("large_purchase", "curator", long, {}) is None


# The eight situations -----------------------------------------------------------------


def expense(amount: int, on: date, cat: str = "shopping", desc: str = "", created: datetime | None = None) -> Entry:
    return Entry(key(), "expense", amount, cat, desc, on, created or datetime.combine(on, time(13), tzinfo=IST))


def test_spending_above_usual_needs_two_weeks_above_the_baseline():
    today = NOW.date()
    entries = [expense(50_000, today - timedelta(days=d)) for d in range(14, 42, 7)]  # Rs 500 a week
    entries += [expense(150_000, today - timedelta(days=1)), expense(150_000, today - timedelta(days=8))]
    out = situations.spending_up(World(now=NOW, entries=entries))
    assert len(out) == 1 and out[0].facts["category"] == "Shopping"
    assert out[0].facts["amount"] == "1,000" and out[0].facts["pct"] == "200"
    assert out[0].fire_at == at(21, 18)
    # Only one week above usual: nothing.
    one_week = [e for e in entries if e.occurred_on != today - timedelta(days=8)]
    assert situations.spending_up(World(now=NOW, entries=one_week)) == []


def move(amount: int, on: date, jar: str = "j1") -> Move:
    return Move(jar, amount, on, datetime.combine(on, time(12), tzinfo=IST))


def jar(target: int = 1_000_00, jid: str = "j1") -> Jar:
    return Jar(jid, "Goa trip", target, "active", at(1, 9))


def test_saving_streak_at_three_weeks_and_broken_after():
    last_monday = date(2026, 12, 14)
    moves = [move(10_000, last_monday - timedelta(days=7 * w)) for w in range(3)]
    out = situations.streaks(World(now=NOW, jars=[jar(10_000_000)], moves=moves))
    assert [(c.kind, c.facts["n"], c.facts["amount"]) for c in out] == [("streak", "3", "300")]
    broken = [move(10_000, last_monday - timedelta(days=7 * w)) for w in range(1, 5)]
    out = situations.streaks(World(now=NOW, jars=[jar(10_000_000)], moves=broken))
    assert [(c.kind, c.facts["n"], c.facts["amount"], c.facts["catch_up"]) for c in out] == [("streak_broken", "4", "100", "25")]


def test_milestone_once_when_crossed_this_week():
    moves = [move(20_000, date(2026, 12, 1)), move(10_000, date(2026, 12, 20))]
    out = situations.milestones(World(now=NOW, jars=[jar(1_000_00)], moves=moves))
    assert [(c.nid, c.facts["pct"], c.facts["remaining"]) for c in out] == [("milestone:j1:25", "25", "700")]
    # Crossed weeks ago: old news.
    old = [move(30_000, date(2026, 12, 1))]
    assert situations.milestones(World(now=NOW, jars=[jar(1_000_00)], moves=old)) == []


def test_salary_from_a_logged_salary_or_the_payday_on_the_schedule():
    logged = Entry("s1", "income", 50_000_00, "salary", "", NOW.date(), NOW - timedelta(hours=1))
    out = situations.salary(World(now=NOW, entries=[logged]))
    assert [(c.nid, c.fire_at, c.facts["salary"]) for c in out] == [("salary:2026-12", NOW - timedelta(minutes=30), "50,000")]
    out = situations.salary(World(now=NOW, paydays=[date(2026, 12, 25)]))
    assert [(c.nid, c.fire_at) for c in out] == [("salary:2026-12", at(25, 10))]
    # Beyond the week ahead: planned on a later open.
    assert situations.salary(World(now=NOW, paydays=[date(2027, 1, 1)])) == []


def test_bill_three_days_before_once():
    out = situations.bills(World(now=NOW, bills=[Bill("b1", "Electricity", 1_450_00, date(2026, 12, 25))]))
    assert [(c.fire_at, c.facts["day"], c.facts["amount"]) for c in out] == [(at(22, 10), "on Friday", "1,450")]
    # Due tomorrow, after 10 AM: too late for a heads-up, the day-of reminder covers it.
    late = NOW.replace(hour=11)
    assert situations.bills(World(now=late, bills=[Bill("b1", "Electricity", 100, date(2026, 12, 22))])) == []


def test_inactive_after_7_days_then_14_more_then_stop():
    out = situations.inactive(World(now=NOW))
    assert [c.fire_at for c in out] == [at(28, 18), datetime(2027, 1, 11, 18, tzinfo=IST)]


def test_large_purchase_three_times_the_usual():
    history = [expense(20_000, NOW.date() - timedelta(days=d)) for d in range(1, 12)]
    big = expense(1_00_000, NOW.date(), desc="Croma laptop bag", created=NOW - timedelta(minutes=5))
    out = situations.large_purchases(World(now=NOW, entries=[*history, big]))
    assert [(c.facts["merchant"], c.facts["n"], c.fire_at) for c in out] == [("Croma laptop bag", "5", NOW + timedelta(minutes=25))]
    assert situations.large_purchases(World(now=NOW, entries=[big])) == []  # too little history


# Wiring: switches and "once ever" -----------------------------------------------------


def prefs(**kw) -> Nudges:
    return Nudges(**{"pre_spend": True, "patterns": True, "weekly": True, **kw})


def test_switches_turn_classes_off():
    world = World(now=NOW, bills=[Bill("b1", "Electricity", 100, date(2026, 12, 25))])
    kinds = {i.nudge.kind for i in service.candidates(world, prefs(log=True, log_time="21:00"), None, [], [])}
    assert {"bill", "inactive", "log_reminder"} <= kinds
    kinds = {i.nudge.kind for i in service.candidates(world, prefs(patterns=False, bills=False), None, [], [])}
    assert kinds == set()


def test_once_ever_skips_what_already_went_out():
    world = World(now=NOW, jars=[jar()], moves=[Move("j1", 30_000, NOW.date(), NOW - timedelta(minutes=5))])
    past = [{"nid": "milestone:j1:25", "kind": "milestone", "status": "planned", "fire_at": (NOW - timedelta(hours=5)).isoformat()}]
    assert [i.nudge.id for i in service.candidates(world, prefs(), None, [], []) if i.nudge.kind == "milestone"]
    assert not [i for i in service.candidates(world, prefs(), None, [], past) if i.nudge.kind == "milestone"]


# API ----------------------------------------------------------------------------------


@pytest.fixture(autouse=True)
def _no_limits():
    limiter.enabled = False
    yield
    limiter.enabled = True
    limiter.reset()
    app.dependency_overrides.clear()


class _NoAssessment:
    async def get_latest_result(self, user_id):
        return None


def client(repo, user=USER_A) -> TestClient:
    app.dependency_overrides[get_ledger_repo] = lambda: repo
    app.dependency_overrides[get_money_repo] = lambda: repo
    app.dependency_overrides[get_current_claims] = lambda: {"sub": user}
    app.dependency_overrides[get_assessment_repo] = lambda: _NoAssessment()
    return TestClient(app)


def test_reminder_time_saves_and_turns_reminders_on():
    repo = FakeMoney()
    body = {"pre_spend": True, "patterns": True, "weekly": True, "log": True, "log_time": "21:30"}
    with client(repo) as c:
        assert c.put(f"{PROFILE}/nudges", json={**body, "log_time": "21:10"}).status_code == 422
        assert c.put(f"{PROFILE}/nudges", json={**body, "log_time": "9 pm"}).status_code == 422
        saved = c.put(f"{PROFILE}/nudges", json=body).json()
        assert saved["log"] is True and saved["log_time"] == "21:30"
        # An older app's switches leave the reminder as it was.
        old = c.put(f"{PROFILE}/nudges", json={"pre_spend": True, "patterns": True, "weekly": True}).json()
        assert old["log"] is True and old["log_time"] == "21:30"
        plan = c.get(f"{PROFILE}/nudges/plan").json()
    reminders = [n for n in plan if n["kind"] == "log_reminder"]
    assert reminders and all(n["screen"] == "log" and n["category"] == "log" for n in reminders)
    assert all(n["fire_at"][11:16] == "21:30" for n in reminders)


def test_plan_is_stored_and_the_inbox_shows_what_went_out():
    repo = FakeMoney()
    with client(repo) as c:
        c.get(f"{PROFILE}/nudges/plan")
        stored = repo.notifications[USER_A]
        assert {r["kind"] for r in stored.values()} == {"inactive"}
        assert c.get(f"{PROFILE}/notifications").json() == []  # nothing has gone out yet
        # One that went out yesterday, and one held back.
        sent_at = (datetime.now(IST) - timedelta(days=1)).isoformat()
        stored["log_reminder:x"] = {
            "nid": "log_reminder:x", "kind": "log_reminder", "class": "log", "title": "Quick one before bed",
            "body": "b", "screen": "log", "archetype": None, "fire_at": sent_at, "status": "planned",
            "suppressed_reason": None, "opened_at": None, "opened_action": None,
        }  # fmt: skip
        stored["pattern:y"] = {**stored["log_reminder:x"], "nid": "pattern:y", "status": "suppressed", "suppressed_reason": "daily_limit"}
        inbox = c.get(f"{PROFILE}/notifications").json()
        assert [(i["id"], i["opened"]) for i in inbox] == [("log_reminder:x", False)]
        assert c.post(f"{PROFILE}/notifications/opened", json={"id": "log_reminder:x", "action": "nothing_today"}).status_code == 204
        assert c.get(f"{PROFILE}/notifications").json()[0]["opened"] is True
        # Other people can't see or open it.
    with client(repo, USER_B) as c:
        assert c.get(f"{PROFILE}/notifications").json() == []


def test_nothing_today_counts_as_logging_today():
    repo = FakeMoney()
    repo.nudges[USER_A] = prefs(log=True, log_time="23:45")  # sent at 9:45 PM
    today = datetime.now(IST).date()
    if datetime.now(IST).time() >= time(21, 45):
        pytest.skip("today's reminder time has passed")
    with client(repo) as c:
        first = [n["id"] for n in c.get(f"{PROFILE}/nudges/plan").json() if n["kind"] == "log_reminder"]
        assert first[0] == f"log_reminder:{today}"
        repo.notifications[USER_A]["log_reminder:old"] = {
            "nid": "log_reminder:old", "kind": "log_reminder", "class": "log", "title": "t", "body": "b",
            "screen": "log", "archetype": None, "fire_at": (datetime.now(IST) - timedelta(minutes=1)).isoformat(),
            "status": "planned", "suppressed_reason": None, "opened_at": None, "opened_action": None,
        }  # fmt: skip
        c.post(f"{PROFILE}/notifications/opened", json={"id": "log_reminder:old", "action": "nothing_today"})
        after = [n["id"] for n in c.get(f"{PROFILE}/nudges/plan").json() if n["kind"] == "log_reminder"]
    assert f"log_reminder:{today}" not in after


def test_opened_ids_are_checked():
    with client(FakeMoney()) as c:
        for bad in ["", "x,y", "khata:(a)", "a b", "A:b", "kind:" + "x" * 300]:
            assert c.post(f"{PROFILE}/notifications/opened", json={"id": bad}).status_code == 422
        assert c.post(f"{PROFILE}/notifications/opened", json={"id": "khata:due-today:abc:2026-12-20", "action": "dance"}).status_code == 422


def test_a_storage_failure_never_costs_the_plan():
    repo = FakeMoney()
    repo.notifications_fail = True
    with client(repo) as c:
        r = c.get(f"{PROFILE}/nudges/plan")
    assert r.status_code == 200 and {n["kind"] for n in r.json()} == {"inactive"}
