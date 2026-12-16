"""Khata People (Khata spec K1): one balance per person across personal Khata
and every group, with where it comes from and the open entries behind it."""

from datetime import date, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Query, Request, Response, status

from app.features.assessment.router import UserId
from app.features.auth.router import limiter
from app.features.money.ledger_repository import to_ledger_txn
from app.features.money.ledger_router import Repo, Today, _fail
from app.features.money import ranges
from app.features.money.ledger_schemas import (
    KhataRangeGroupOut,
    KhataRangeOut,
    KhataRangePersonOut,
    HistoryItemOut,
    ReminderIn,
    KhataPeopleOut,
    KhataPersonOut,
    OpenEntryOut,
    PersonDetailOut,
    PersonPartOut,
)
from app.features.money.people import person_key, split
from app.features.money.people_service import PeopleData, load_people_data
from app.features.money.router import Tz

router = APIRouter(prefix="/money/khata", tags=["khata"])


def _people_out(rows: list[dict], data: PeopleData, today: date):
    """(people as computed, people as sent): balances, parts and open entries."""
    txns = [to_ledger_txn(r) for r in rows]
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

    return everyone, people


# v1.4 DATA-04: what happened with people in a range, by ledger type.
_RANGE_TOTALS = {
    "lend": "lent", "repayment_received": "paid_back", "borrow": "borrowed", "repayment_made": "you_paid",
}  # fmt: skip


@router.get("/range-summary")
@limiter.limit("120/minute")
async def khata_range(
    request: Request,
    today: Today,
    user_id: UserId,
    repo: Repo,
    range: ranges.RangeKind = "this_month",  # noqa: A002 - the API's word
    start: Annotated[date | None, Query()] = None,
    end: Annotated[date | None, Query()] = None,
) -> KhataRangeOut:
    """Khata's period view (v1.4 DATA-04, tech spec R3): money lent and split, paid
    back and still open; the people and groups with activity in the range.
    "Open now" is today's balance, so it still matches Net worth."""
    try:
        r = ranges.resolve(range, today, start, end)
    except ranges.RangeError as exc:
        raise _fail(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    rows = await repo.list_transactions(user_id)
    data = await load_people_data(repo, user_id)
    txns = [to_ledger_txn(row) for row in rows]

    totals = dict.fromkeys(_RANGE_TOTALS.values(), 0)
    for t in txns:
        if r.start <= t.occurred_on <= r.end and t.type in _RANGE_TOTALS:
            totals[_RANGE_TOTALS[t.type]] += t.amount_paise

    now = {p.key: p for p in data.people(txns, today)}
    at_end = {p.key: p.net_paise for p in data.people(txns, r.end)}
    before = {p.key: p.net_paise for p in data.people(txns, r.start - timedelta(days=1))}
    people = [
        KhataRangePersonOut(
            name=now[k].name if k in now else k,
            change_paise=at_end.get(k, 0) - before.get(k, 0),
            balance_now_paise=now[k].net_paise if k in now else 0,
        )
        for k in sorted(set(at_end) | set(before), key=lambda k: -abs(at_end.get(k, 0) - before.get(k, 0)))
        if at_end.get(k, 0) != before.get(k, 0)
    ]

    groups = []
    for gid, g in data.groups.items():
        dated = [
            x for x in (*data.expenses, *data.settlements)
            if x["group_id"] == gid and r.start <= date.fromisoformat(str(x["occurred_on"])[:10]) <= r.end
        ]  # fmt: skip
        if dated:
            groups.append(KhataRangeGroupOut(id=gid, name=g["name"], entries=len(dated)))

    s = split(list(now.values()))
    return KhataRangeOut(
        start=r.start, end=r.end,
        lent_and_split_paise=totals["lent"], paid_back_paise=totals["paid_back"], owed_open_now_paise=s.owed_paise,
        borrowed_paise=totals["borrowed"], you_paid_paise=totals["you_paid"], owe_open_now_paise=s.owe_paise,
        people=people, groups=groups,
    )  # fmt: skip


@router.get("/people")
@limiter.limit("120/minute")
async def khata_people(request: Request, today: Today, user_id: UserId, repo: Repo) -> KhataPeopleOut:
    rows = await repo.list_transactions(user_id)
    data = await load_people_data(repo, user_id)
    everyone, people = _people_out(rows, data, today)
    s = split(everyone)
    return KhataPeopleOut(
        owed_to_you_paise=s.owed_paise, owed_count=s.owed_count, you_owe_paise=s.owe_paise, owe_count=s.owe_count,
        people=people,
    )  # fmt: skip


_PERSONAL_KIND = {"lend": "lend", "borrow": "borrow", "repayment_received": "paid_you", "repayment_made": "you_paid"}
_PERSONAL_SIGN = {"lend": 1, "borrow": -1, "repayment_received": -1, "repayment_made": 1}


def _day(value) -> str:
    return str(value)[:10]


@router.get("/person")
@limiter.limit("120/minute")
async def khata_person(
    request: Request,
    name: Annotated[str, Query(min_length=1, max_length=60)],
    today: Today,
    tz: Tz,
    user_id: UserId,
    repo: Repo,
) -> PersonDetailOut:
    """One person's balance and history (Khata spec K2, Person screen).

    Personal rows carry the change and the running personal balance. Group rows
    (expenses you both share, payments between you) carry no running balance:
    a group's simplified plan isn't a sum of its entries.
    """
    key = person_key(name)
    rows = await repo.list_transactions(user_id)
    data = await load_people_data(repo, user_id)
    _, people = _people_out(rows, data, today)
    person = next((p for p in people if p.key == key), None)
    if person is None:
        raise _fail(status.HTTP_404_NOT_FOUND, "This person isn't in your Khata any more. Pull down to refresh.")

    entries = {e["id"]: e for e in data.entries if person_key(e["person"]) == key}
    splits = {x["id"]: x for x in await repo.list_splits(user_id)}
    accounts = {a["id"]: a["name"] for a in await repo.list_accounts(user_id)}
    today_s = today.isoformat()

    # Personal Khata, oldest first for the running balance.
    personal = sorted(
        (
            t for t in rows
            if t.get("khata_entry_id") in entries and t["type"] in _PERSONAL_SIGN
            and t.get("group_id") is None and _day(t["occurred_on"]) <= today_s
        ),
        key=lambda t: (_day(t["occurred_on"]), str(t["created_at"])),
    )  # fmt: skip
    items: list[tuple[str, str, HistoryItemOut]] = []
    balance = 0
    for t in personal:
        amount = int(t["amount_paise"])
        delta = _PERSONAL_SIGN[t["type"]] * amount
        balance += delta
        entry = entries[t["khata_entry_id"]]
        sp = splits.get(t.get("split_id") or "")
        common = dict(
            occurred_on=_day(t["occurred_on"]), delta_paise=delta, balance_paise=balance,
            account_name=accounts.get(t.get("account_id") or ""), note=t.get("note"),
            khata_entry_id=t["khata_entry_id"],
        )  # fmt: skip
        if sp is not None:
            item = HistoryItemOut(
                kind="split", amount_paise=int(sp["amount_paise"]), split_id=sp["id"], description=sp["description"],
                paid_by_me=sp["paid_by_me"], my_share_paise=int(sp["my_share_paise"]),
                their_share_paise=int(sp["amount_paise"]) - int(sp["my_share_paise"]), **common,
            )  # fmt: skip
        else:
            due = entry.get("due_on") if t["type"] in ("lend", "borrow") else None
            item = HistoryItemOut(
                kind=_PERSONAL_KIND[t["type"]], amount_paise=amount, due_on=due,
                description=t.get("description") or (entry.get("note") if t["type"] in ("lend", "borrow") else None),
                **common,
            )  # fmt: skip
        items.append((_day(t["occurred_on"]), str(t["created_at"]), item))

    # Groups: expenses you both share in, and payments between you two.
    for gid, g in data.groups.items():
        mine = [m for m in data.members if m["group_id"] == gid]
        me = next((m["id"] for m in mine if m["is_me"]), None)
        them = {m["id"] for m in mine if not m["is_me"] and person_key(m["name"]) == key}
        if me is None or not them:
            continue
        place = dict(group_id=gid, group_name=g["name"], group_icon=g.get("icon"))
        for e in data.expenses:
            if e["group_id"] != gid or _day(e["occurred_on"]) > today_s:
                continue
            shares = {s["member_id"]: int(s["share_paise"]) for s in e.get("group_expense_shares") or []}
            their_share = sum(v for m, v in shares.items() if m in them)
            i_paid, they_paid = e["paid_by"] == me, e["paid_by"] in them
            if not ((i_paid and their_share > 0) or (they_paid and shares.get(me, 0) > 0)):
                continue
            item = HistoryItemOut(
                kind="group_expense", occurred_on=_day(e["occurred_on"]), amount_paise=int(e["amount_paise"]),
                description=e["description"], paid_by_me=i_paid, my_share_paise=shares.get(me, 0),
                their_share_paise=their_share, note=e.get("note"), group_expense_id=e["id"], **place,
            )  # fmt: skip
            items.append((_day(e["occurred_on"]), str(e["created_at"]), item))
        for s in data.settlements:
            if s["group_id"] != gid or _day(s["occurred_on"]) > today_s:
                continue
            pair = (s["from_member"] == me and s["to_member"] in them) or (
                s["from_member"] in them and s["to_member"] == me
            )
            if not pair:
                continue
            item = HistoryItemOut(
                kind="group_settlement", occurred_on=_day(s["occurred_on"]), amount_paise=int(s["amount_paise"]),
                paid_by_me=s["from_member"] == me, account_name=accounts.get(s.get("account_id") or ""),
                note=s.get("note"), **place,
            )  # fmt: skip
            items.append((_day(s["occurred_on"]), str(s["created_at"]), item))

    # Reminders sent (K3): "Reminded on 4 Dec", and the tone to suggest next time.
    sent = [r for r in await repo.list_reminders(user_id) if person_key(r.get("person") or "") == key]
    for r in sent:
        at = _when(r["created_at"])
        day = at.astimezone(tz).date().isoformat()
        if day > today_s:
            continue
        d = r.get("detail") or {}
        item = HistoryItemOut(
            kind="reminded", occurred_on=day, amount_paise=0, tone=d.get("tone"), channel=d.get("channel"),
        )  # fmt: skip
        items.append((day, at.isoformat(), item))

    items.sort(key=lambda x: (x[0], x[1]), reverse=True)
    last = sent[0] if sent else None
    return PersonDetailOut(
        person=person, history=[x[2] for x in items],
        last_reminded_at=_when(last["created_at"]) if last else None,
        tone=(last.get("detail") or {}).get("tone") if last else None,
    )  # fmt: skip


def _when(value) -> datetime:
    return value if isinstance(value, datetime) else datetime.fromisoformat(str(value).replace("Z", "+00:00"))


@router.post("/reminders", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("60/minute")
async def add_reminder(request: Request, payload: ReminderIn, today: Today, user_id: UserId, repo: Repo) -> Response:
    """Remind on WhatsApp or SMS (K3, Level 1): the user sends it from their own
    phone; CUE notes it for the person's history and remembers the tone."""
    key = person_key(payload.person)
    data = await load_people_data(repo, user_id)
    _, people = _people_out(await repo.list_transactions(user_id), data, today)
    person = next((p for p in people if p.key == key), None)
    if person is None:
        raise _fail(status.HTTP_404_NOT_FOUND, "This person isn't in your Khata any more. Pull down to refresh.")
    await repo.add_activity(user_id, {
        "person": person.name, "action": "reminded", "subject": "reminder",
        "detail": {"tone": payload.tone, "channel": payload.channel},
    })  # fmt: skip
    return Response(status_code=status.HTTP_204_NO_CONTENT)
