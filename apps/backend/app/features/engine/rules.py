"""The behavioural engine's rules (v1.4 DATA-03).

Thresholds, caps and windows come from the active row in rule_versions
(sql/022), so changing one needs no release. DEFAULT_RULES is version 1 as
written in that file; it is used only when the database can't be read, and a
test keeps the two identical.
"""

import logging
import time
from dataclasses import dataclass
from typing import Any, Protocol

logger = logging.getLogger(__name__)

RULESET = "engine"
CACHE_SECONDS = 300

DEFAULT_VERSION = 1
DEFAULT_RULES: dict[str, Any] = {
    "patterns": {
        "window_days": 42,
        "emerging": {"occurrences": 2, "iso_weeks": 2},
        "established": {"occurrences": 4, "iso_weeks": 2, "active_week_share": 0.5},
        "points_per_pattern": 3,
        "dimension_cap": 10,
    },
    "coverage": {
        "healthy": {"logging_days": 4, "median_delay_days": 0, "categorised_share": 0.9, "max_gap_days": 4},
        "weak": {"logging_days": 2, "median_delay_days": 3, "categorised_share": 0.7, "max_gap_days": 7},
    },
    "archetype": {"stability_days": 14},
    "gate": {"today_cards_per_day": 1, "proactive_per_week": 3},
    "notifications": {
        "pushes_per_day": 2,
        "quiet_start": "22:00",
        "quiet_end": "08:00",
        "priority": [
            "khata_or_bill_due", "log_reminder", "salary_day", "milestone", "streak", "spending", "inactive",
        ],
    },
    "log_reminder": {"default_time": "21:00", "quiet_fallback": "21:45", "backoff_after": 3},
    "jobs": {"debounce_seconds": 30, "nightly_at": "02:00"},
}


@dataclass(frozen=True)
class Rules:
    ruleset: str
    version: int
    values: dict[str, Any]
    # False when the database couldn't be read and DEFAULT_RULES stood in.
    from_store: bool = True

    def get(self, *path: str) -> Any:
        """A value by path, e.g. rules.get("patterns", "window_days")."""
        node: Any = self.values
        for part in path:
            node = node[part]
        return node


class RulesStore(Protocol):
    async def active_rules(self, ruleset: str) -> tuple[int, dict[str, Any]] | None: ...


_cache: dict[str, tuple[float, Rules]] = {}


def clear_cache() -> None:
    _cache.clear()


async def load_rules(store: RulesStore, ruleset: str = RULESET, *, now: float | None = None) -> Rules:
    """The active rules, cached for five minutes. Falls back to version 1 when the
    store fails or has no active row, without caching the fallback."""
    clock = time.monotonic() if now is None else now
    hit = _cache.get(ruleset)
    if hit and clock - hit[0] < CACHE_SECONDS:
        return hit[1]
    try:
        found = await store.active_rules(ruleset)
    except Exception as exc:  # noqa: BLE001 - any store failure means "use the fallback"
        logger.warning("rules %s unavailable (%s); using built-in version", ruleset, type(exc).__name__)
        found = None
    if found is None:
        return Rules(ruleset, DEFAULT_VERSION, DEFAULT_RULES, from_store=False)
    rules = Rules(ruleset, found[0], found[1])
    _cache[ruleset] = (clock, rules)
    return rules
