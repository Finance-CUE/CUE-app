"""Privacy (v1.4 PRIV-01): consent and Download my data.

Run: cd apps/backend && python -m pytest tests/test_privacy.py -v
"""

import time

import pytest
from fastapi.testclient import TestClient

from app.api.dependencies.auth import get_current_claims
from app.core.config import get_settings
from app.features.auth.router import limiter
from app.features.privacy import router as privacy
from app.main import app

USER = "11111111-1111-4111-8111-111111111111"
OTHER = "22222222-2222-4222-8222-222222222222"
URL = "/api/v1/privacy"


class FakePrivacy:
    def __init__(self):
        self.consents: dict[tuple[str, str], dict] = {}

    async def consent(self, user_id, version):
        return self.consents.get((user_id, version))

    async def add_consent(self, user_id, version, platform, app_version):
        self.consents.setdefault(
            (user_id, version),
            {"version": version, "given_at": "2026-12-15T10:00:00+00:00", "platform": platform},
        )

    async def export(self, user_id):
        return {"profile": {"id": user_id}, "accounts": [{"id": "a1", "user_id": user_id, "name": "SBI"}]}


@pytest.fixture(autouse=True)
def _isolate():
    limiter.enabled = False
    yield
    app.dependency_overrides.clear()
    limiter.enabled = True
    limiter.reset()


@pytest.fixture
def repo() -> FakePrivacy:
    return FakePrivacy()


def client(repo, user=USER) -> TestClient:
    app.dependency_overrides[privacy.get_privacy_repo] = lambda: repo
    app.dependency_overrides[get_current_claims] = lambda: {"sub": user}
    return TestClient(app)


def consent_body(version=privacy.CONSENT_VERSION):
    return {"version": version, "platform": "android", "app_version": "1.3.3+abcd1234"}


def test_signed_in_routes_need_a_token(repo):
    app.dependency_overrides[privacy.get_privacy_repo] = lambda: repo
    with TestClient(app) as c:
        calls = [
            c.get(f"{URL}/consent"),
            c.post(f"{URL}/consent", json=consent_body()),
            c.post(f"{URL}/export-link"),
        ]
    assert all(r.status_code == 401 for r in calls), [r.status_code for r in calls]


def test_consent_is_recorded_once_per_version(repo):
    c = client(repo)
    assert c.get(f"{URL}/consent").json() == {"version": privacy.CONSENT_VERSION, "given": False, "given_at": None}
    assert c.post(f"{URL}/consent", json=consent_body()).status_code == 204
    assert c.post(f"{URL}/consent", json=consent_body()).status_code == 204
    got = c.get(f"{URL}/consent").json()
    assert got["given"] and got["given_at"]
    assert len(repo.consents) == 1
    # Another user hasn't agreed.
    assert client(repo, OTHER).get(f"{URL}/consent").json()["given"] is False


def test_consent_to_an_old_notice_is_refused(repo):
    r = client(repo).post(f"{URL}/consent", json=consent_body("2026-11-v1"))
    assert r.status_code == 409
    assert client(repo).post(f"{URL}/consent", json={**consent_body(), "extra": 1}).status_code == 422


def test_token_round_trip_tamper_and_expiry():
    settings = get_settings()
    now = time.time()
    token, expires = privacy.make_token(settings, USER, now)
    assert expires == int(now) + privacy.LINK_SECONDS
    assert privacy.read_token(settings, token, now) == USER
    assert privacy.read_token(settings, token, now + privacy.LINK_SECONDS + 1) is None
    body, sig = token.split(".")
    other, _ = privacy.make_token(settings, OTHER, now)
    assert privacy.read_token(settings, f"{other.split('.')[0]}.{sig}", now) is None
    assert privacy.read_token(settings, f"{body}.{sig[:-2]}AA", now) is None
    for junk in ("", "abc", "a.b.c", "!!!.???", "."):
        assert privacy.read_token(settings, junk, now) is None


def test_export_link_downloads_the_users_data(repo):
    c = client(repo)
    link = c.post(f"{URL}/export-link").json()
    assert link["url"].startswith(get_settings().public_base_url + "/api/v1/privacy/export/")
    path = link["url"][len(get_settings().public_base_url):]
    app.dependency_overrides.pop(get_current_claims)  # the browser has no sign-in
    r = TestClient(app).get(path)
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("application/json")
    assert r.headers["content-disposition"].startswith('attachment; filename="cue-data-')
    assert r.headers["cache-control"] == "no-store"
    data = r.json()
    assert data["format"] == "cue-export-1"
    assert data["profile"]["id"] == USER and data["accounts"][0]["name"] == "SBI"


def test_bad_or_old_link_shows_expired(repo):
    app.dependency_overrides[privacy.get_privacy_repo] = lambda: repo
    old, _ = privacy.make_token(get_settings(), USER, time.time() - privacy.LINK_SECONDS - 5)
    c = TestClient(app)
    for token in (old, "nope", "x" * 300):
        r = c.get(f"{URL}/export/{token}")
        assert r.status_code == 410 and "expired" in r.text


def test_export_leaves_out_link_tokens():
    from app.features.privacy.repository import _without

    rows = [{"id": "l1", "token": "secret", "kind": "person"}]
    assert _without("share_links", rows) == [{"id": "l1", "kind": "person"}]
    assert _without("accounts", rows) == rows
