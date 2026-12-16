"""Persistence for the engine's rules and runs (v1.4 DATA-03), over Supabase PostgREST.

Shares MoneyRepository's client and helpers: user ids are parsed as UUIDs before
any request is built, and bodies are never logged.
"""

from datetime import UTC, datetime
from typing import Any

from app.features.money.repository import _REP, MoneyRepository, _uid


class EngineRepository(MoneyRepository):
    async def active_rules(self, ruleset: str) -> tuple[int, dict[str, Any]] | None:
        rows = await self._request(
            "GET",
            "rule_versions",
            params={
                "ruleset": f"eq.{ruleset}",
                "active": "is.true",
                "select": "version,rules",
                "limit": "1",
            },
        )
        if not rows:
            return None
        return int(rows[0]["version"]), rows[0]["rules"]

    async def start_run(
        self, user_id: str, trigger: str, rule_version: int, inputs_hash: str, ruleset: str = "engine"
    ) -> dict | None:
        """A new run, or None when this (user, trigger, inputs) already ran."""
        rows = await self._request(
            "POST",
            "engine_runs",
            params={"on_conflict": "user_id,trigger,inputs_hash"},
            json={
                "user_id": _uid(user_id),
                "trigger": trigger,
                "ruleset": ruleset,
                "rule_version": rule_version,
                "inputs_hash": inputs_hash,
            },
            prefer=f"{_REP},resolution=ignore-duplicates",
        )
        return rows[0] if rows else None

    async def finish_run(self, run_id: str, status: str, duration_ms: int, error: str | None = None) -> None:
        await self._request(
            "PATCH",
            "engine_runs",
            params={"id": f"eq.{_uid(run_id)}"},
            json={
                "status": status,
                "duration_ms": duration_ms,
                "error": error[:500] if error else None,
                "finished_at": datetime.now(UTC).isoformat(),
            },
        )

    # Event log (v1.4 DATA-01) -------------------------------------------------------

    async def add_events(self, user_id: str, rows: list[dict]) -> None:
        """Stores a batch; events already stored (a resent batch) are skipped."""
        uid = _uid(user_id)
        await self._request(
            "POST",
            "app_events",
            params={"on_conflict": "user_id,client_event_id"},
            json=[{**r, "user_id": uid} for r in rows],
            prefer="return=minimal,resolution=ignore-duplicates",
        )
