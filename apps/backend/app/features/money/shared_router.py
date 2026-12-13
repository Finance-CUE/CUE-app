"""Khata S2: Khata on the web, for people in someone else's group.

Groups stay stored under the CUE user who made them (the creator). Someone who
opens a group's shared link can sign in, claim their name, and once the creator
approves, use the group from khata.cuemoney.in:

  see everything in it        balances, Settle up, expenses, payments, Activity
  add expenses                and edit or delete the ones they added
  record payments             they made or received

The creator's own money is never guessed: an expense they paid, or a payment
they made, added by someone else, waits in their "From your links" card until
they pick the account. A payment someone says they made to the creator waits
for the creator's Confirm, as on a shared link.
"""

from datetime import date
from typing import Literal

from fastapi import APIRouter, Request, Response, status
from pydantic import BaseModel

from app.features.assessment.router import UserId
from app.features.auth.router import limiter
from app.features.money import groups as G
from app.features.money.groups_router import (
    _Book,
    _book,
    _expense,
    _expense_note,
    _log,
    _weights,
    build_activity,
    expense_body,
    share_rows,
    split_shares,
)
from app.features.money.ledger_repository import LedgerRepository
from app.features.money.ledger_router import EntityId, Repo, Today, _fail
from app.features.money.ledger_schemas import (
    ActivityOut,
    GroupExpenseIn,
    GroupSettlementIn,
    SettleStepOut,
)
from app.features.money.links import TOKEN_RE, first_name
from app.features.money.schemas import _StrictRequest

router = APIRouter(prefix="/shared", tags=["khata-web"])

NOT_IN_GROUP = "You're not in this group. Open the link you were sent to join it."


# What the web sees -------------------------------------------------------------------


class SharedGroupOut(BaseModel):
    id: str
    name: str
    icon: str
    owner_name: str
    me: str  # the member id this login holds
    my_balance_paise: int


class SharedGroupsOut(BaseModel):
    groups: list[SharedGroupOut]
    # Join requests the creator hasn't answered yet.
    waiting: list[str]


class SharedMemberOut(BaseModel):
    id: str
    name: str
    is_owner: bool
    is_you: bool
    linked: bool
    removed: bool
    balance_paise: int


class SharedExpenseOut(BaseModel):
    id: str
    description: str
    category: str
    amount_paise: int
    paid_by: str
    split: Literal["equal", "exact", "shares"]
    shares: dict[str, int]
    weights: dict[str, int] = {}
    occurred_on: date
    note: str | None
    recorded_by: str | None
    # Only what you added can be changed here; the creator can change anything in the app.
    yours: bool


class SharedSettlementOut(BaseModel):
    id: str
    from_member: str
    to_member: str
    amount_paise: int
    occurred_on: date
    note: str | None
    recorded_by: str | None


class SharedDetailOut(BaseModel):
    group: SharedGroupOut
    members: list[SharedMemberOut]
    settle_up: list[SettleStepOut]
    expenses: list[SharedExpenseOut]
    settlements: list[SharedSettlementOut]


class SharedActivityOut(BaseModel):
    activity: list[ActivityOut]


class JoinMemberOut(BaseModel):
    id: str
    name: str
    taken: bool


class JoinOut(BaseModel):
    group_id: str
    group_name: str
    group_icon: str
    owner_name: str
    members: list[JoinMemberOut]
    # "member": you're in (group_id opens it); "waiting": asked, not answered yet.
    status: Literal["member", "waiting"] | None = None


class JoinIn(_StrictRequest):
    member_id: str


class SettleResultOut(BaseModel):
    # "saved": it counts now. "waiting": the creator confirms it first.
    status: Literal["saved", "waiting"]


# Membership --------------------------------------------------------------------------


class _Place:
    """One group as this login sees it: the creator's book and the name they hold."""

    def __init__(self, owner_id: str, owner: dict, book: _Book, group_id: str, member: dict):
        self.owner_id = owner_id
        self.owner_name = first_name(owner.get("full_name"))
        self.book = book
        self.group_id = group_id
        self.member = member
        self.me = member["id"]
        self.owner_member = book.me(group_id)

    def name(self, member_id: str) -> str:
        m = next((x for x in self.book.members_of(self.group_id) if x["id"] == member_id), None)
        if m is None:
            return "Someone"
        return self.owner_name if m["is_me"] else m["name"]


async def _place(repo: LedgerRepository, user_id: str, group_id: str) -> _Place:
    member = next((m for m in await repo.list_memberships(user_id) if str(m["group_id"]) == group_id), None)
    if member is None:
        raise _fail(status.HTTP_404_NOT_FOUND, NOT_IN_GROUP)
    owner_id = str(member["user_id"])
    book = await _book(repo, owner_id)
    row = book.groups.get(group_id)
    if row is None or row.get("archived_at"):
        raise _fail(status.HTTP_404_NOT_FOUND, "This group was closed by the person who made it.")
    return _Place(owner_id, await repo.get_owner(owner_id), book, group_id, member)


def _group_out(p: _Place) -> SharedGroupOut:
    row = p.book.groups[p.group_id]
    return SharedGroupOut(
        id=row["id"], name=row["name"], icon=row["icon"], owner_name=p.owner_name, me=p.me,
        my_balance_paise=p.book.balances(p.group_id).get(p.me, 0),
    )  # fmt: skip


@router.get("/groups")
@limiter.limit("120/minute")
async def my_groups(request: Request, user_id: UserId, repo: Repo) -> SharedGroupsOut:
    """Groups you joined on the web, and the ones still waiting for the creator."""
    out = []
    for m in await repo.list_memberships(user_id):
        try:
            out.append(_group_out(await _place(repo, user_id, str(m["group_id"]))))
        except Exception as exc:  # a closed group just drops out of the list
            if getattr(exc, "status_code", None) != status.HTTP_404_NOT_FOUND:
                raise
    waiting = []
    for r in await repo.list_join_requests(user_id):
        g = next((g for g in await repo.list_groups(str(r["user_id"])) if g["id"] == str(r["group_id"])), None)
        if g is not None and not g.get("archived_at"):
            waiting.append(g["name"])
    return SharedGroupsOut(groups=out, waiting=waiting)


@router.get("/groups/{group_id}")
@limiter.limit("120/minute")
async def group(request: Request, group_id: EntityId, user_id: UserId, repo: Repo) -> SharedDetailOut:
    p = await _place(repo, user_id, str(group_id))
    bal = p.book.balances(p.group_id)
    members = [
        SharedMemberOut(
            id=m["id"], name=p.name(m["id"]), is_owner=m["is_me"], is_you=m["id"] == p.me,
            linked=m.get("linked_user_id") is not None, removed=m.get("removed_at") is not None,
            balance_paise=bal.get(m["id"], 0),
        )
        for m in p.book.members_of(p.group_id)
        if not m.get("removed_at") or bal.get(m["id"], 0)
    ]  # fmt: skip
    expenses = []
    for e in p.book.expenses_of(p.group_id):
        x = _expense(e)
        expenses.append(SharedExpenseOut(
            id=e["id"], description=e["description"], category=e["category"], amount_paise=x.amount_paise,
            paid_by=x.paid_by, split=e["split"], shares=x.shares, weights=_weights(e), occurred_on=e["occurred_on"],
            note=e.get("note"), recorded_by=e.get("recorded_by"), yours=e.get("recorded_by") == p.me,
        ))  # fmt: skip
    settlements = [
        SharedSettlementOut(
            id=s["id"], from_member=s["from_member"], to_member=s["to_member"], amount_paise=int(s["amount_paise"]),
            occurred_on=s["occurred_on"], note=s.get("note"), recorded_by=s.get("recorded_by"),
        )
        for s in p.book.settlements_of(p.group_id)
    ]  # fmt: skip
    return SharedDetailOut(
        group=_group_out(p), members=members,
        settle_up=[SettleStepOut(from_member=f, to_member=t, amount_paise=a) for f, t, a in p.book.plan(p.group_id)],
        expenses=expenses, settlements=settlements,
    )  # fmt: skip


@router.get("/groups/{group_id}/activity")
@limiter.limit("120/minute")
async def activity(request: Request, group_id: EntityId, user_id: UserId, repo: Repo) -> SharedActivityOut:
    p = await _place(repo, user_id, str(group_id))
    logged = await repo.list_group_activity(p.owner_id, p.group_id)
    expenses = [e for e in await repo.list_group_expenses(p.owner_id, include_deleted=True) if e["group_id"] == p.group_id]
    settlements = [
        s for s in await repo.list_group_settlements(p.owner_id, include_deleted=True) if s["group_id"] == p.group_id
    ]
    return SharedActivityOut(activity=build_activity(expenses, settlements, logged))


# Expenses ----------------------------------------------------------------------------


async def _ask_account(repo: LedgerRepository, p: _Place, kind: str, entry_id: str, amount: int, what: str) -> None:
    """The creator paid or was paid: their ledger row waits for them to pick the account."""
    await repo.add_response(p.owner_id, {
        "kind": "account", "group_id": p.group_id, "person": p.name(p.me), "amount_paise": amount,
        "note": what[:300], ("expense_id" if kind == "expense" else "settlement_id"): entry_id,
    })  # fmt: skip


def _owner_rows(p: _Place, data: GroupExpenseIn, shares: dict[str, int], account: str | None) -> list[dict]:
    """The creator's ledger rows for an expense added on the web. None until they
    pick an account if they paid; if they only share it, no account is needed."""
    expense = G.Expense(id="", paid_by=str(data.paid_by), amount_paise=data.amount_paise, shares=shares)
    if expense.paid_by == p.owner_member and account is None:
        return []
    return G.expense_rows(p.owner_member, expense, account, data.description, data.category)


def _no_account(data: GroupExpenseIn) -> None:
    if data.account_id is not None:
        raise _fail(status.HTTP_422_UNPROCESSABLE_CONTENT, "Accounts aren't part of Khata on the web.")


@router.post("/groups/{group_id}/expenses", status_code=status.HTTP_201_CREATED)
@limiter.limit("60/minute")
async def add_expense(
    request: Request, group_id: EntityId, payload: GroupExpenseIn, today: Today, user_id: UserId, repo: Repo
) -> SharedExpenseOut:
    _no_account(payload)
    p = await _place(repo, user_id, str(group_id))
    shares = split_shares(p.book, p.group_id, payload, today)
    body = expense_body(p.group_id, payload, None)
    saved = await repo.put_group_expense(p.owner_id, body, share_rows(payload, shares), _owner_rows(p, payload, shares, None))
    if saved is None:
        raise _fail(status.HTTP_404_NOT_FOUND, "This group was closed by the person who made it.")
    fresh = not saved.get("recorded_by")
    if fresh:  # not a retry of one already saved
        await repo.set_recorded_by(p.owner_id, "expense", saved["id"], p.me)
        if str(payload.paid_by) == p.owner_member:
            await _ask_account(repo, p, "expense", saved["id"], payload.amount_paise, payload.description)
    return SharedExpenseOut(
        id=saved["id"], description=payload.description, category=payload.category, amount_paise=payload.amount_paise,
        paid_by=str(payload.paid_by), split=payload.split, shares=shares,
        weights=payload.weights if payload.split == "shares" else {}, occurred_on=payload.occurred_on,
        note=payload.note, recorded_by=p.me, yours=True,
    )  # fmt: skip


def _own_expense(p: _Place, expense_id: str) -> dict:
    current = next((e for e in p.book.expenses if e["id"] == expense_id), None)
    if current is None:
        raise _fail(status.HTTP_404_NOT_FOUND, "This expense no longer exists. Refresh the page.")
    if current.get("recorded_by") != p.me:
        raise _fail(status.HTTP_403_FORBIDDEN, f"Only expenses you added can be changed here. Ask {p.owner_name}.")
    return current


async def _place_of_expense(repo: LedgerRepository, user_id: str, expense_id: str) -> _Place:
    for m in await repo.list_memberships(user_id):
        owner_id = str(m["user_id"])
        expenses = await repo.list_group_expenses(owner_id)
        e = next((x for x in expenses if x["id"] == expense_id and str(x["group_id"]) == str(m["group_id"])), None)
        if e is not None:
            return await _place(repo, user_id, str(m["group_id"]))
    raise _fail(status.HTTP_404_NOT_FOUND, "This expense no longer exists. Refresh the page.")


@router.put("/expenses/{expense_id}")
@limiter.limit("60/minute")
async def edit_expense(
    request: Request, expense_id: EntityId, payload: GroupExpenseIn, today: Today, user_id: UserId, repo: Repo
) -> SharedExpenseOut:
    _no_account(payload)
    p = await _place_of_expense(repo, user_id, str(expense_id))
    current = _own_expense(p, str(expense_id))
    shares = split_shares(p.book, p.group_id, payload, today)
    owner_paid = str(payload.paid_by) == p.owner_member
    # The account the creator already picked stays while they're still the payer.
    account = current.get("account_id") if owner_paid and current["paid_by"] == p.owner_member else None
    saved = await repo.put_group_expense(
        p.owner_id, {**expense_body(p.group_id, payload, account), "id": current["id"]},
        share_rows(payload, shares), _owner_rows(p, payload, shares, account),
    )  # fmt: skip
    if saved is None:
        raise _fail(status.HTTP_404_NOT_FOUND, "This expense no longer exists. Refresh the page.")
    await repo.dismiss_account_requests(p.owner_id, "expense", current["id"])
    if owner_paid and account is None:
        await _ask_account(repo, p, "expense", current["id"], payload.amount_paise, payload.description)
    await _log(repo, p.owner_id, {
        "group_id": p.group_id, "action": "edited", "subject": "expense", "subject_id": current["id"],
        "by_member": p.me, "detail": {**_expense_note({**current, **expense_body(p.group_id, payload, account)}),
                                      "before": _expense_note(current)},
    })  # fmt: skip
    return SharedExpenseOut(
        id=current["id"], description=payload.description, category=payload.category,
        amount_paise=payload.amount_paise, paid_by=str(payload.paid_by), split=payload.split, shares=shares,
        weights=payload.weights if payload.split == "shares" else {}, occurred_on=payload.occurred_on,
        note=payload.note, recorded_by=p.me, yours=True,
    )  # fmt: skip


@router.delete("/expenses/{expense_id}", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("60/minute")
async def delete_expense(request: Request, expense_id: EntityId, user_id: UserId, repo: Repo) -> Response:
    p = await _place_of_expense(repo, user_id, str(expense_id))
    current = _own_expense(p, str(expense_id))
    if not await repo.set_group_entry_deleted(p.owner_id, "expense", current["id"], True):
        raise _fail(status.HTTP_404_NOT_FOUND, "This expense no longer exists. Refresh the page.")
    await repo.dismiss_account_requests(p.owner_id, "expense", current["id"])
    await _log(repo, p.owner_id, {
        "group_id": p.group_id, "action": "deleted", "subject": "expense", "subject_id": current["id"],
        "by_member": p.me, "detail": _expense_note(current),
    })  # fmt: skip
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# Payments ----------------------------------------------------------------------------


@router.post("/groups/{group_id}/settlements", status_code=status.HTTP_201_CREATED)
@limiter.limit("60/minute")
async def add_settlement(
    request: Request, group_id: EntityId, payload: GroupSettlementIn, today: Today, user_id: UserId, repo: Repo
) -> SettleResultOut:
    """A payment you made or received. Paid to the creator: waits for their Confirm.
    Paid by the creator: counts now; their account waits for them."""
    if payload.account_id is not None:
        raise _fail(status.HTTP_422_UNPROCESSABLE_CONTENT, "Accounts aren't part of Khata on the web.")
    if payload.occurred_on > today:
        raise _fail(status.HTTP_422_UNPROCESSABLE_CONTENT, "The date can't be in the future.")
    p = await _place(repo, user_id, str(group_id))
    live = {m["id"] for m in p.book.members_of(p.group_id, live_only=True)}
    frm, to = str(payload.from_member), str(payload.to_member)
    if frm not in live or to not in live or frm == to:
        raise _fail(status.HTTP_422_UNPROCESSABLE_CONTENT, "Choose two different people in this group.")
    if p.me not in (frm, to):
        raise _fail(status.HTTP_422_UNPROCESSABLE_CONTENT, "Record payments you made or received.")

    if to == p.owner_member:
        await repo.add_response(p.owner_id, {
            "kind": "paid", "group_id": p.group_id, "person": p.name(p.me), "from_member": frm, "to_member": to,
            "amount_paise": payload.amount_paise, "note": payload.note,
        })  # fmt: skip
        return SettleResultOut(status="waiting")

    saved = await repo.put_group_settlement(
        p.owner_id,
        {
            "client_key": str(payload.client_key), "group_id": p.group_id, "from_member": frm, "to_member": to,
            "amount_paise": payload.amount_paise, "occurred_on": payload.occurred_on.isoformat(),
            "note": payload.note, "account_id": None,
        },
        [],
    )  # fmt: skip
    if not saved.get("recorded_by"):
        await repo.set_recorded_by(p.owner_id, "settlement", saved["id"], p.me)
        if frm == p.owner_member:
            what = f"{p.owner_name} paid {p.name(to)}"
            await _ask_account(repo, p, "settlement", saved["id"], payload.amount_paise, what)
    return SettleResultOut(status="saved")


# Joining -----------------------------------------------------------------------------


async def _join_target(repo: LedgerRepository, token: str) -> tuple[dict, _Book, dict]:
    if not TOKEN_RE.match(token):
        raise _fail(status.HTTP_404_NOT_FOUND, "This link isn't working. Ask for a new one.")
    link = await repo.get_link_by_token(token)
    if link is None or link["scope"] != "group":
        raise _fail(status.HTTP_404_NOT_FOUND, "This link isn't working. Ask for a new one.")
    book = await _book(repo, str(link["user_id"]))
    row = book.groups.get(str(link["group_id"]))
    if row is None or row.get("archived_at"):
        raise _fail(status.HTTP_404_NOT_FOUND, "This group was closed by the person who made it.")
    return link, book, row


@router.get("/join/{token}")
@limiter.limit("60/minute")
async def join_info(request: Request, token: str, user_id: UserId, repo: Repo) -> JoinOut:
    """Which names in the group can be claimed, and whether you already asked."""
    link, book, row = await _join_target(repo, token)
    owner_id, gid = str(link["user_id"]), row["id"]
    if owner_id == user_id:
        raise _fail(status.HTTP_422_UNPROCESSABLE_CONTENT, "This is your own group. Open it in the CUE app.")
    owner = first_name((await repo.get_owner(owner_id)).get("full_name"))
    members = book.members_of(gid, live_only=True)
    mine = next((m for m in members if m.get("linked_user_id") == user_id), None)
    waiting = any(str(r.get("group_id")) == gid for r in await repo.list_join_requests(user_id))
    return JoinOut(
        group_id=gid, group_name=row["name"], group_icon=row["icon"], owner_name=owner,
        members=[
            JoinMemberOut(id=m["id"], name=owner if m["is_me"] else m["name"],
                          taken=m["is_me"] or m.get("linked_user_id") is not None)
            for m in members
        ],
        status="member" if mine else "waiting" if waiting else None,
    )  # fmt: skip


@router.post("/join/{token}", status_code=status.HTTP_202_ACCEPTED)
@limiter.limit("10/hour")
async def ask_to_join(request: Request, token: str, payload: JoinIn, user_id: UserId, repo: Repo) -> Response:
    """Claim a name in the group. The creator approves it in the CUE app."""
    info = await join_info(request, token, user_id, repo)
    if info.status == "member":
        raise _fail(status.HTTP_409_CONFLICT, "You're already in this group.")
    if info.status == "waiting":
        raise _fail(status.HTTP_409_CONFLICT, f"You've already asked. {info.owner_name} hasn't answered yet.")
    pick = next((m for m in info.members if m.id == payload.member_id), None)
    if pick is None or pick.taken:
        raise _fail(status.HTTP_422_UNPROCESSABLE_CONTENT, "That name is taken. Pick yours, or ask to be added.")
    link = await repo.get_link_by_token(token)
    me = await repo.get_profile(user_id)
    who = " ".join((me.get("full_name") or "").split()) or me.get("email") or "Someone"
    await repo.add_response(str(link["user_id"]), {
        "kind": "join", "group_id": info.group_id, "from_member": pick.id, "person": pick.name[:60],
        "requester_id": user_id, "note": who[:300],
    })  # fmt: skip
    return Response(status_code=status.HTTP_202_ACCEPTED)

