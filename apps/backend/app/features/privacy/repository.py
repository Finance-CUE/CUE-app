"""Consent records and the data export (v1.4 PRIV-01), over Supabase PostgREST.

Shares MoneyRepository's client and helpers: user ids are parsed as UUIDs before
any request is built, and bodies are never logged.
"""

from typing import Any

from app.features.money.repository import MoneyRepository, MoneyStoreError, _uid

# Everything a user saved, by table. Each has id and user_id columns, so rows
# page in a stable order. Group expenses bring their shares along.
_TABLES: tuple[str, ...] = (
    "accounts",
    "transactions",
    "transaction_versions",
    "khata_entries",
    "khata_activity",
    "splits",
    "subscriptions",
    "subscription_cycles",
    "goal_jars",
    "jar_moves",
    "groups",
    "group_members",
    "group_settlements",
    "share_links",
    "link_responses",
    "assessment_results",
    "app_events",
)
# Small tables keyed without an id: read in one go.
_KEYLESS: tuple[str, ...] = (
    "assessment_responses", "note_log", "merchant_categories", "privacy_consents", "notifications",
)
# From before the ledger; may already be gone from the database.
_LEGACY: tuple[str, ...] = ("spends", "balance_history", "starting_money", "assets")
# Columns left out of the file: a link's token still opens the link.
_DROP: dict[str, frozenset[str]] = {"share_links": frozenset({"token"})}


def _without(table: str, rows: list[dict]) -> list[dict]:
    drop = _DROP.get(table)
    return [{k: v for k, v in r.items() if k not in drop} for r in rows] if drop else rows


class PrivacyRepository(MoneyRepository):
    async def consent(self, user_id: str, version: str) -> dict | None:
        rows = await self._request(
            "GET",
            "privacy_consents",
            params={"user_id": f"eq.{_uid(user_id)}", "version": f"eq.{version}", "select": "version,given_at"},
        )
        return rows[0] if rows else None

    async def add_consent(self, user_id: str, version: str, platform: str, app_version: str) -> None:
        """Agreeing twice keeps the first record."""
        await self._request(
            "POST",
            "privacy_consents",
            params={"on_conflict": "user_id,version"},
            json={"user_id": _uid(user_id), "version": version, "platform": platform, "app_version": app_version},
            prefer="return=minimal,resolution=ignore-duplicates",
        )

    async def export(self, user_id: str) -> dict[str, Any]:
        """Every row the user saved, table by table."""
        uid = _uid(user_id)
        out: dict[str, Any] = {}
        profile = await self._request("GET", "users", params={"id": f"eq.{uid}", "select": "*"})
        out["profile"] = profile[0] if profile else None
        for table in _TABLES:
            rows = await self._get_all(table, {"user_id": f"eq.{uid}", "select": "*", "order": "id.asc"})
            out[table] = _without(table, rows)
        out["group_expenses"] = await self._get_all(
            "group_expenses",
            {"user_id": f"eq.{uid}", "select": "*,group_expense_shares(*)", "order": "id.asc"},
        )
        for table in _KEYLESS:
            out[table] = await self._request("GET", table, params={"user_id": f"eq.{uid}", "select": "*"})
        for table in _LEGACY:
            try:
                rows = await self._request("GET", table, params={"user_id": f"eq.{uid}", "select": "*"})
            except MoneyStoreError:
                continue
            if rows:
                out[table] = rows
        return out
