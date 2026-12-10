"""Loads what people.py needs: Khata entries, groups and their entries, for any day.

Used by the Khata People list and the net worth breakdown, so both read the
same person balances.
"""

import logging
from dataclasses import dataclass, replace
from datetime import date

from app.features.money import groups as G
from app.features.money import people as P
from app.features.money.ledger import Position, Txn
from app.features.money.ledger_repository import LedgerRepository


@dataclass(frozen=True)
class PeopleData:
    entries: list[dict]  # every Khata entry, open or settled
    groups: dict[str, dict]
    members: list[dict]
    expenses: list[dict]
    settlements: list[dict]

    def books(self, day: date) -> list[P.GroupBook]:
        """Every group, archived ones too: their balances stay in net worth."""
        out = []
        for gid in self.groups:
            mine = [m for m in self.members if m["group_id"] == gid]
            me = next((m["id"] for m in mine if m["is_me"]), None)
            if me is None:
                continue
            expenses = [
                G.Expense(
                    id=e["id"], paid_by=e["paid_by"], amount_paise=int(e["amount_paise"]),
                    shares={s["member_id"]: int(s["share_paise"]) for s in e.get("group_expense_shares") or []},
                )
                for e in self.expenses
                if e["group_id"] == gid and date.fromisoformat(str(e["occurred_on"])[:10]) <= day
            ]  # fmt: skip
            settlements = [
                G.Settlement(s["id"], s["from_member"], s["to_member"], int(s["amount_paise"]))
                for s in self.settlements
                if s["group_id"] == gid and date.fromisoformat(str(s["occurred_on"])[:10]) <= day
            ]
            simplify = self.groups[gid].get("simplify", True) is not False
            out.append(P.GroupBook(gid, me, {m["id"]: m["name"] for m in mine}, expenses, settlements, simplify))
        return out

    def entry_person(self) -> dict[str, str]:
        return {e["id"]: e["person"] for e in self.entries}

    def people(self, txns: list[Txn], day: date) -> list[P.Person]:
        return P.people(txns, self.entry_person(), self.books(day), day, known=[e["person"] for e in self.entries])

    def split(self, txns: list[Txn], day: date) -> P.Split:
        return P.split(self.people(txns, day))


log = logging.getLogger(__name__)


def with_people(pos: Position, s: P.Split) -> Position:
    """The breakdown rows from person balances. Net worth never changes: if the
    groups and the ledger ever disagree, the ledger's rows stay as they were."""
    if s.owed_paise - s.owe_paise != pos.receivables_paise - pos.borrowings_paise:
        log.warning("person balances don't match the ledger; keeping ledger rows")
        return pos
    return replace(
        pos,
        receivables_paise=s.owed_paise,
        borrowings_paise=s.owe_paise,
        money_lent_paise=s.money_lent_paise,
        money_borrowed_paise=s.money_borrowed_paise,
        group_owed_paise=s.group_owed_paise,
        group_owe_paise=s.group_owe_paise,
    )


async def load_people_data(repo: LedgerRepository, user_id: str) -> PeopleData:
    return PeopleData(
        entries=await repo.list_khata_entries(user_id),
        groups={g["id"]: g for g in await repo.list_groups(user_id)},
        members=await repo.list_group_members(user_id),
        expenses=await repo.list_group_expenses(user_id),
        settlements=await repo.list_group_settlements(user_id),
    )
