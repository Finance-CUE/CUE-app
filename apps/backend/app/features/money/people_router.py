"""Khata People (Khata spec K1): one balance per person across personal Khata
and every group, with where it comes from and the open entries behind it."""

from fastapi import APIRouter, Request

from app.features.assessment.router import UserId
from app.features.auth.router import limiter
from app.features.money.ledger_repository import to_ledger_txn
from app.features.money.ledger_router import Repo, Today
from app.features.money.ledger_schemas import KhataPeopleOut, KhataPersonOut, OpenEntryOut, PersonPartOut
from app.features.money.people import person_key, split
from app.features.money.people_service import load_people_data

router = APIRouter(prefix="/money/khata", tags=["khata"])


@router.get("/people")
@limiter.limit("120/minute")
async def khata_people(request: Request, today: Today, user_id: UserId, repo: Repo) -> KhataPeopleOut:
    rows = await repo.list_transactions(user_id)
    txns = [to_ledger_txn(r) for r in rows]
    data = await load_people_data(repo, user_id)
    everyone = data.people(txns, today)

    # Open personal entries, with part payments taken off.
    repaid: dict[str, int] = {}
    started: dict[str, str] = {}
    for t in rows:
        kid = t.get("khata_entry_id")
        if not kid:
            continue
        if t["type"] in ("repayment_received", "repayment_made"):
            repaid[kid] = repaid.get(kid, 0) + int(t["amount_paise"])
        elif t["type"] in ("lend", "borrow"):
            started.setdefault(kid, str(t["occurred_on"])[:10])
    open_by_person: dict[str, list[OpenEntryOut]] = {}
    for e in data.entries:
        left = int(e["amount_paise"]) - repaid.get(e["id"], 0)
        if e.get("settled_at") or left <= 0:
            continue
        open_by_person.setdefault(person_key(e["person"]), []).append(
            OpenEntryOut(
                id=e["id"], direction=e["direction"], amount_paise=int(e["amount_paise"]), outstanding_paise=left,
                occurred_on=started.get(e["id"]) or str(e["created_at"])[:10], due_on=e.get("due_on"),
                note=e.get("note"),
            )
        )  # fmt: skip

    people = []
    for p in everyone:
        entries = sorted(open_by_person.get(p.key, []), key=lambda x: x.occurred_on, reverse=True)
        side = "lent" if p.net_paise > 0 else "borrowed" if p.net_paise < 0 else None
        dues = sorted(x.due_on for x in entries if x.due_on and x.direction == side)
        parts = []
        for part in p.parts:
            g = data.groups.get(part.place)
            parts.append(
                PersonPartOut(place="personal", paise=part.paise)
                if g is None
                else PersonPartOut(place="group", group_id=g["id"], group_name=g["name"], group_icon=g.get("icon"), paise=part.paise)
            )
        people.append(
            KhataPersonOut(
                key=p.key, name=p.name, net_paise=p.net_paise, parts=parts, entries=entries,
                due_on=dues[0] if dues else None, since=min((x.occurred_on for x in entries), default=None),
            )
        )  # fmt: skip

    s = split(everyone)
    return KhataPeopleOut(
        owed_to_you_paise=s.owed_paise, owed_count=s.owed_count, you_owe_paise=s.owe_paise, owe_count=s.owe_count,
        people=people,
    )  # fmt: skip
