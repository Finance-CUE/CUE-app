"""Persistence for the money tabs, over Supabase PostgREST.

Same shape as the assessment repository: the secret key bypasses RLS, so every
query filters by a user id (and entity ids) already parsed as UUIDs.

Never log request or response bodies: they hold the user's money.
"""

import logging
import re
import uuid
from typing import Any

import httpx

from app.core.config import Settings
from app.features.money.schemas import (
    KhataEntry,
    NudgeTemplate,
    Nudges,
    NudgesPut,
    Subscription,
    SubscriptionCreate,
)

logger = logging.getLogger(__name__)

_REP = "return=representation"
_PAGE = 1000  # must not exceed the project's PostgREST "Max rows"


class MoneyStoreError(Exception):
    """The money store was unreachable or rejected a request."""


class MoneyConflictError(MoneyStoreError):
    """The store refused a write on a unique constraint (HTTP 409)."""


def _uid(value: str) -> str:
    # Raises ValueError for anything that is not a UUID, before any request is built.
    return str(uuid.UUID(value))


class MoneyRepository:
    def __init__(self, settings: Settings, client: httpx.AsyncClient) -> None:
        self._client = client
        self._base = f"{settings.supabase_url}/rest/v1"
        self._key = settings.supabase_secret_key

    def _headers(self, prefer: str | None = None) -> dict[str, str]:
        headers = {
            "apikey": self._key,
            "Authorization": f"Bearer {self._key}",
            "Content-Type": "application/json",
        }
        if prefer:
            headers["Prefer"] = prefer
        return headers

    async def _request(
        self,
        method: str,
        table: str,
        *,
        params: dict[str, str] | None = None,
        json: Any = None,
        prefer: str | None = None,
    ) -> Any:
        try:
            response = await self._client.request(
                method,
                f"{self._base}/{table}",
                headers=self._headers(prefer),
                params=params,
                json=json,
            )
            response.raise_for_status()
        except httpx.HTTPError as exc:
            # Class of failure only; the body can echo the user's data.
            logger.error("money store %s %s failed: %s", method, table, type(exc).__name__)
            if isinstance(exc, httpx.HTTPStatusError) and exc.response.status_code == 409:
                raise MoneyConflictError("Conflict.") from exc
            raise MoneyStoreError("Money service unavailable.") from exc
        return response.json() if response.content else None

    async def _get_all(self, table: str, params: dict[str, str]) -> list[dict]:
        # PostgREST caps each response at "Max rows" (default 1000): page until a short page.
        # Callers' order must end in a unique key so pages neither skip nor repeat rows.
        rows: list[dict] = []
        while True:
            page = await self._request(
                "GET", table, params={**params, "limit": str(_PAGE), "offset": str(len(rows))}
            )
            rows.extend(page)
            if len(page) < _PAGE:
                return rows

    async def _list(self, table: str, user_id: str, order: str, **extra: str) -> list[dict]:
        return await self._get_all(
            table,
            {
                "user_id": f"eq.{_uid(user_id)}",
                "select": "*",
                "order": f"{order},id.asc",
                **extra,
            },
        )

    async def _insert(self, table: str, user_id: str, data: dict) -> dict:
        rows = await self._request(
            "POST", table, json={**data, "user_id": _uid(user_id)}, prefer=_REP
        )
        if not rows:
            raise MoneyStoreError("Money service returned no row.")
        return rows[0]

    async def _delete(self, table: str, user_id: str, entity_id: str) -> bool:
        rows = await self._request(
            "DELETE",
            table,
            params={
                "id": f"eq.{_uid(entity_id)}",
                "user_id": f"eq.{_uid(user_id)}",
                "select": "id",
            },
            prefer=_REP,
        )
        return bool(rows)

    # Spends, starting money, settling Khata and subscription payments live on
    # the ledger: see ledger_repository.py.

    # Khata -------------------------------------------------------------------

    async def list_open_khata(self, user_id: str) -> list[KhataEntry]:
        rows = await self._list("khata_entries", user_id, "created_at.desc", settled_at="is.null")
        return [KhataEntry(**row) for row in rows]

    async def list_khata_entries(self, user_id: str) -> list[dict]:
        """Every entry, settled ones too: names people in the ledger's history."""
        return await self._list("khata_entries", user_id, "created_at.asc")

    async def delete_khata(self, user_id: str, entry_id: str) -> bool:
        """Deleting the person record also deletes its ledger entries (cascade)."""
        return await self._delete("khata_entries", user_id, entry_id)

    # Subscriptions -----------------------------------------------------------

    async def list_subscriptions(self, user_id: str) -> list[Subscription]:
        """Monthly subscriptions only: the old routes know nothing of bills,
        income or other frequencies (sql/012)."""
        rows = await self._list(
            "subscriptions", user_id, "created_at.asc", kind="eq.subscription", frequency="eq.monthly"
        )
        return [Subscription(**row) for row in rows]

    async def add_subscription(self, user_id: str, data: SubscriptionCreate) -> Subscription:
        row = await self._insert("subscriptions", user_id, data.model_dump(mode="json"))
        return Subscription(**row)

    async def delete_subscription(self, user_id: str, sub_id: str) -> bool:
        return await self._delete("subscriptions", user_id, sub_id)

    # Notification templates ---------------------------------------------------

    async def list_templates(self, archetypes: list[str]) -> list[NudgeTemplate]:
        # Slugs go into a PostgREST filter; refuse anything that could alter it.
        if not all(re.fullmatch(r"[a-z0-9_-]+", a) for a in archetypes):
            raise ValueError("bad archetype")
        rows = await self._get_all(
            "notification_templates",
            {
                "archetype": f"in.({','.join(archetypes)})",
                "active": "eq.true",
                "select": "archetype,kind,title,body",
                "order": "id.asc",
            },
        )
        return [NudgeTemplate(**row) for row in rows]

    # Nudge preferences (columns on users) ------------------------------------

    async def get_nudges(self, user_id: str) -> Nudges:
        rows = await self._request(
            "GET",
            "users",
            params={
                "id": f"eq.{_uid(user_id)}",
                "select": (
                    "nudge_pre_spend,nudge_patterns,nudge_weekly,nudge_khata,"
                    "nudge_log,nudge_bills,log_reminder_time"
                ),
            },
        )
        return self._nudges(rows[0]) if rows else Nudges(pre_spend=True, patterns=True, weekly=True)

    async def put_nudges(self, user_id: str, data: NudgesPut) -> Nudges:
        # Older apps leave the newer switches out: they stay as they were.
        optional = {
            "nudge_khata": data.khata,
            "nudge_log": data.log,
            "nudge_bills": data.bills,
            "log_reminder_time": data.log_time,
        }
        rows = await self._request(
            "PATCH",
            "users",
            params={"id": f"eq.{_uid(user_id)}"},
            json={
                "nudge_pre_spend": data.pre_spend,
                "nudge_patterns": data.patterns,
                "nudge_weekly": data.weekly,
                **{k: v for k, v in optional.items() if v is not None},
            },
            prefer=_REP,
        )
        if not rows:
            raise MoneyStoreError("Money service returned no row.")
        return self._nudges(rows[0])

    @staticmethod
    def _nudges(row: dict) -> Nudges:
        picked = row.get("log_reminder_time")
        return Nudges(
            pre_spend=row["nudge_pre_spend"],
            patterns=row["nudge_patterns"],
            weekly=row["nudge_weekly"],
            khata=row.get("nudge_khata", True),
            log=row.get("nudge_log", False),
            bills=row.get("nudge_bills", True),
            log_time=str(picked)[:5] if picked else None,
        )

    # Notifications (sql/027) ----------------------------------------------------

    async def list_notifications(self, user_id: str, since: str) -> list[dict]:
        """Rows from `since` (ISO time) on, newest first."""
        return await self._get_all(
            "notifications",
            {
                "user_id": f"eq.{_uid(user_id)}",
                "fire_at": f"gte.{since}",
                "select": "*",
                "order": "fire_at.desc,nid.asc",
            },
        )

    async def replace_future_notifications(self, user_id: str, after: str, rows: list[dict]) -> None:
        """Drops the planned rows still ahead of `after`, then stores `rows` (the new plan)."""
        uid = _uid(user_id)
        await self._request("DELETE", "notifications", params={"user_id": f"eq.{uid}", "fire_at": f"gt.{after}"})
        if rows:
            await self._request(
                "POST",
                "notifications",
                params={"on_conflict": "user_id,nid"},
                json=[{**r, "user_id": uid} for r in rows],
                prefer="resolution=ignore-duplicates,return=minimal",
            )

    async def mark_notification_opened(self, user_id: str, nid: str, action: str, at: str) -> None:
        await self._request(
            "PATCH",
            "notifications",
            params={"user_id": f"eq.{_uid(user_id)}", "nid": f"eq.{nid}", "opened_at": "is.null"},
            json={"opened_at": at, "opened_action": action},
        )
