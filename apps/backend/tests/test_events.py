"""The app's event log (v1.4 DATA-01): POST /events.

Run: cd apps/backend && python -m pytest tests/test_events.py -v
"""

from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app.api.dependencies.auth import get_current_claims
from app.features.auth.router import limiter
from app.features.engine.events import EVENT_NAMES, clean_props, get_engine_repo
from app.main import app
from tests.fakes import key

USER = "11111111-1111-4111-8111-111111111111"
URL = "/api/v1/events"


class FakeEvents:
    def __init__(self):
        self.rows: dict[tuple[str, str], dict] = {}

    async def add_events(self, user_id, rows):
        for r in rows:
            self.rows.setdefault((user_id, r["client_event_id"]), {**r, "user_id": user_id})


@pytest.fixture(autouse=True)
def _isolate():
    limiter.enabled = False
    yield
    app.dependency_overrides.clear()
    limiter.enabled = True
    limiter.reset()


@pytest.fixture
def repo() -> FakeEvents:
    return FakeEvents()


def client(repo, user=USER) -> TestClient:
    app.dependency_overrides[get_engine_repo] = lambda: repo
    app.dependency_overrides[get_current_claims] = lambda: {"sub": user}
    return TestClient(app)


def event(name="entry_saved", props=None, at=None, **kw):
    return {
        "id": key(), "name": name, "props": props or {}, "session": key(),
        "at": (at or datetime.now(UTC)).isoformat(), **kw,
    }  # fmt: skip


def send(c, events, version="1.4.0"):
    return c.post(URL, json={"events": events, "app_version": version, "platform": "android"})


def test_a_batch_is_stored_with_the_app_version_and_platform(repo):
    r = send(client(repo), [event(props={"type": "expense", "backdated": False, "seconds": 12})])
    assert r.status_code == 200, r.text
    assert r.json() == {"stored": 1, "dropped": 0}
    (row,) = repo.rows.values()
    assert row["user_id"] == USER
    assert row["app_version"] == "1.4.0"
    assert row["platform"] == "android"
    assert row["props"] == {"type": "expense", "backdated": False, "seconds": 12}


def test_a_resent_batch_stores_nothing_twice(repo):
    c = client(repo)
    batch = [event(), event(name="app_opened")]
    send(c, batch)
    send(c, batch)
    assert len(repo.rows) == 2


def test_unknown_names_and_free_text_are_dropped_and_the_rest_kept(repo):
    r = send(client(repo), [
        event(),
        event(name="made_up_event"),
        event(props={"note": "dinner with Megha"}),  # a sentence: has spaces
        event(props={"nested": {"a": 1}}),
        event(props={"Bad Key": "x"}),
    ])  # fmt: skip
    assert r.json() == {"stored": 1, "dropped": 4}


def test_events_with_a_clock_far_off_are_dropped(repo):
    now = datetime.now(UTC)
    r = send(client(repo), [event(at=now + timedelta(days=2)), event(at=now - timedelta(days=90)), event()])
    assert r.json() == {"stored": 1, "dropped": 2}


def test_more_than_100_events_in_one_batch_is_refused(repo):
    assert send(client(repo), [event() for _ in range(101)]).status_code == 422


def test_screen_and_endpoint_codes_pass_the_property_check():
    assert clean_props({"screen": "(tabs)/today", "endpoint": "/money/person/[name]", "code": 503}) is not None
    assert clean_props({"screen": "person/Megha Jaiswal"}) is None
    assert clean_props({f"k{i}": 1 for i in range(13)}) is None


def test_the_taxonomy_names_follow_object_action():
    for name in EVENT_NAMES:
        assert name == name.lower() and "__" not in name and " " not in name
