"""Engine rules (v1.4 DATA-03): loaded from rule_versions, cached, with a fallback.

Run: cd apps/backend && python -m pytest tests/test_engine_rules.py -v
"""

import asyncio
import json
import re
from pathlib import Path

import pytest

from app.features.engine import rules
from app.features.engine.rules import CACHE_SECONDS, DEFAULT_RULES, DEFAULT_VERSION, load_rules

SQL = Path(__file__).resolve().parents[1] / "sql" / "022_engine_rules.sql"


class Store:
    def __init__(self, found=None, fail=False):
        self.found = found
        self.fail = fail
        self.calls = 0

    async def active_rules(self, ruleset):
        self.calls += 1
        if self.fail:
            raise RuntimeError("store down")
        return self.found


@pytest.fixture(autouse=True)
def _fresh_cache():
    rules.clear_cache()
    yield
    rules.clear_cache()


def run(coro):
    return asyncio.run(coro)


def test_version_1_in_the_sql_matches_the_built_in_fallback():
    text = SQL.read_text(encoding="utf-8")
    seeded = re.search(r"\$json\$(.*?)\$json\$", text, re.S)
    assert seeded, "022 must seed version 1 between $json$ quotes"
    assert json.loads(seeded.group(1)) == DEFAULT_RULES


def test_active_rules_come_from_the_store_and_name_their_version():
    store = Store(found=(2, {"patterns": {"window_days": 28}}))
    got = run(load_rules(store))
    assert got.version == 2
    assert got.from_store
    assert got.get("patterns", "window_days") == 28


def test_rules_are_cached_for_five_minutes_then_read_again():
    store = Store(found=(1, DEFAULT_RULES))
    run(load_rules(store, now=1000.0))
    run(load_rules(store, now=1000.0 + CACHE_SECONDS - 1))
    assert store.calls == 1
    run(load_rules(store, now=1000.0 + CACHE_SECONDS + 1))
    assert store.calls == 2


def test_a_failing_store_falls_back_to_version_1_and_is_not_cached():
    store = Store(fail=True)
    got = run(load_rules(store, now=5.0))
    assert got.version == DEFAULT_VERSION
    assert not got.from_store
    assert got.get("notifications", "pushes_per_day") == 2
    store.fail = False
    store.found = (3, DEFAULT_RULES)
    assert run(load_rules(store, now=6.0)).version == 3


def test_no_active_row_falls_back_to_version_1():
    got = run(load_rules(Store(found=None)))
    assert got.version == DEFAULT_VERSION
    assert not got.from_store
