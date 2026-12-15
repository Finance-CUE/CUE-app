"""App update check: GET /api/v1/app/version."""

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core.config import Settings, get_settings
from app.main import app

URL = "/api/v1/app/version"


@pytest.fixture(autouse=True)
def _isolate():
    yield
    app.dependency_overrides.clear()


def use(**kw) -> None:
    fixed = get_settings().model_copy(update=kw)
    app.dependency_overrides[get_settings] = lambda: fixed


def test_nobody_is_asked_until_both_are_set():
    for kw in ({}, {"app_min_version": "1.3.3"}, {"app_apk_url": "https://expo.dev/x"}):
        use(**{"app_min_version": None, "app_apk_url": None, **kw})
        with TestClient(app) as c:
            assert c.get(URL).json() == {"min_version": None, "apk_url": None}


def test_returns_the_minimum_and_the_link_without_sign_in():
    use(app_min_version="1.3.3", app_apk_url="https://expo.dev/accounts/x/builds/y")
    with TestClient(app) as c:
        r = c.get(URL)
    assert r.status_code == 200
    assert r.json() == {"min_version": "1.3.3", "apk_url": "https://expo.dev/accounts/x/builds/y"}


@pytest.mark.parametrize(("field", "value"), [("app_min_version", "1.3"), ("app_min_version", "v1.3.3"), ("app_apk_url", "http://x")])
def test_bad_settings_are_refused(field, value, monkeypatch):
    monkeypatch.setenv(field.upper(), value)
    with pytest.raises(ValidationError):
        Settings()
