"""Khata S1: shared links, from the app's side.

A link shows one person's balance with the user, or one group, to anyone who
has it. Viewers can look, say "I've paid" or "Something's wrong"; nothing they
do changes the numbers. "I've paid" waits here until the user taps Confirm
(the app then records the payment through the usual sheet) or Not received.

What a link page shows is built by person_view and group_view, so the page and
the app always read the same balances.
"""

import re
import secrets
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Request, Response, status
from pydantic import BaseModel, Field, StringConstraints, model_validator

from app.core.config import Settings, get_settings
from app.features.assessment.router import UserId
from app.features.auth.router import limiter
from app.features.money import groups as G
from app.features.money.groups_router import _book, _check_account, _expense, _settlement, _weights
from app.features.money.ledger_repository import LedgerRepository
from app.features.money.ledger_router import EntityId, Repo, _fail
from app.features.money.people import person_key
from app.features.money.people_router import _people_out
from app.features.money.people_service import load_people_data
from app.features.money.schemas import _StrictRequest

router = APIRouter(prefix="/money/khata", tags=["khata"])

IST = ZoneInfo("Asia/Kolkata")
TOKEN_RE = re.compile(r"^[A-Za-z0-9_-]{32,64}$")
UPI_RE = re.compile(r"^[A-Za-z0-9._-]{2,256}@[A-Za-z]{2,64}$")
MAX_PENDING_PER_LINK = 3


def today_ist() -> date:
    return datetime.now(IST).date()


def new_token() -> str:
    return secrets.token_urlsafe(24)  # 32 characters, 192 bits


def link_url(settings: Settings, token: str) -> str:
    return f"{settings.public_base_url}/k/{token}"


def first_name(full_name: str | None) -> str:
    parts = (full_name or "").split()
    return parts[0] if parts else "Your friend"


# What a link shows -------------------------------------------------------------------


@dataclass(frozen=True)
class Line:
    """One reason for a balance: an open entry, or a group's share."""

    paise: int
    what: str | None
    on: str | None = None
    due_on: str | None = None
    group: str | None = None


@dataclass(frozen=True)
class PersonView:
    owner: str
    upi_id: str | None
    person: str
    net_paise: int  # the user's side: positive means the person owes the user
    lines: list[Line] = field(default_factory=list)


@dataclass(frozen=True)
class Member:
    id: str
    name: str
    balance_paise: int
    is_owner: bool


@dataclass(frozen=True)
class Step:
    from_member: str
    to_member: str
    amount_paise: int


@dataclass(frozen=True)
class Expense:
    on: str
    description: str
    amount_paise: int
    paid_by: str


@dataclass(frozen=True)
class GroupView:
    owner: str
    upi_id: str | None
    group: str
    members: list[Member]
    steps: list[Step]
    expenses: list[Expense]

    def name(self, member_id: str) -> str:
        return next((m.name for m in self.members if m.id == member_id), "Someone")

    def owner_id(self) -> str | None:
        return next((m.id for m in self.members if m.is_owner), None)


async def person_view(repo: LedgerRepository, user_id: str, person: str, owner: dict, today: date) -> PersonView | None:
    """The balance between the user and one person, or None if they are gone."""
    rows = await repo.list_transactions(user_id)
    data = await load_people_data(repo, user_id)
    _, people = _people_out(rows, data, today)
    p = next((x for x in people if x.key == person_key(person)), None)
    if p is None:
        return None
    side = "lent" if p.net_paise > 0 else "borrowed"
    lines = [
        Line(paise=e.outstanding_paise, what=e.note, on=e.occurred_on, due_on=e.due_on)
        for e in p.entries
        if e.direction == side
    ]
    sign = 1 if p.net_paise > 0 else -1
    lines += [
        Line(paise=part.paise * sign, what=None, group=part.group_name)
        for part in p.parts
        if part.place == "group" and part.paise * sign > 0
    ]
    return PersonView(
        owner=first_name(owner.get("full_name")), upi_id=owner.get("upi_id"), person=p.name,
        net_paise=p.net_paise, lines=lines,
    )  # fmt: skip


async def group_view(repo: LedgerRepository, user_id: str, group_id: str, owner: dict) -> GroupView | None:
    """One group's balances, Settle up and expenses, or None if it is gone or archived."""
    book = await _book(repo, user_id)
    row = book.groups.get(group_id)
    if row is None or row.get("archived_at"):
        return None
    who = first_name(owner.get("full_name"))
    bal = book.balances(group_id)
    members = [
        Member(id=m["id"], name=who if m["is_me"] else m["name"], balance_paise=bal.get(m["id"], 0), is_owner=m["is_me"])
        for m in book.members_of(group_id)
        if not m.get("removed_at") or bal.get(m["id"], 0)
    ]
    names = {m["id"]: (who if m["is_me"] else m["name"]) for m in book.members_of(group_id)}
    expenses = sorted(book.expenses_of(group_id), key=lambda e: (str(e["occurred_on"]), str(e["created_at"])), reverse=True)
    return GroupView(
        owner=who, upi_id=owner.get("upi_id"), group=row["name"], members=members,
        steps=[Step(f, t, a) for f, t, a in book.plan(group_id)],
        expenses=[
            Expense(on=str(e["occurred_on"])[:10], description=e["description"], amount_paise=int(e["amount_paise"]),
                    paid_by=names.get(e["paid_by"], "Someone"))
            for e in expenses
        ],
    )  # fmt: skip


# The app's side ----------------------------------------------------------------------


class LinkIn(_StrictRequest):
    scope: Literal["person", "group"]
    person: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)] | None = None
    group_id: Annotated[str, StringConstraints(pattern=r"^[0-9a-fA-F-]{36}$")] | None = None

    @model_validator(mode="after")
    def _target(self):
        if (self.scope == "person") != (self.person is not None) or (self.scope == "group") != (self.group_id is not None):
            raise ValueError("Choose a person or a group to share.")
        return self


class LinkOut(BaseModel):
    id: str
    scope: Literal["person", "group"]
    person: str | None = None
    group_id: str | None = None
    url: str
    created_at: datetime


class LinksOut(BaseModel):
    links: list[LinkOut]


class ResponseOut(BaseModel):
    """Something a viewer did on a link, or (S2) a web member: the app writes the words.

    join     someone signed in on the web and claims the name `person` (member
             from_member); `note` is who they are (their name or email).
    account  an expense or payment of your own money was added on the web by
             `person`; `note` says what. It waits for you to pick the account.
    """

    id: str
    kind: Literal["paid", "wrong", "join", "account"]
    scope: Literal["person", "group"]
    person: str | None = None
    group_id: str | None = None
    group_name: str | None = None
    from_member: str | None = None
    to_member: str | None = None
    amount_paise: int | None = None
    note: str | None = None
    expense_id: str | None = None
    settlement_id: str | None = None
    created_at: datetime


class ResponsesOut(BaseModel):
    responses: list[ResponseOut]


class ResolveIn(_StrictRequest):
    status: Literal["confirmed", "rejected", "dismissed"]


class AccountIn(_StrictRequest):
    account_id: Annotated[str, StringConstraints(pattern=r"^[0-9a-fA-F-]{36}$")]


class UpiIn(_StrictRequest):
    upi_id: Annotated[str, StringConstraints(strip_whitespace=True, max_length=321)] | None = Field(default=None)


class UpiOut(BaseModel):
    upi_id: str | None


SettingsDep = Annotated[Settings, Depends(get_settings)]


def _link_out(row: dict, settings: Settings) -> LinkOut:
    return LinkOut(
        id=row["id"], scope=row["scope"], person=row.get("person"), group_id=row.get("group_id"),
        url=link_url(settings, row["token"]), created_at=row["created_at"],
    )  # fmt: skip


def _same_target(row: dict, scope: str, person: str | None, group_id: str | None) -> bool:
    if row["scope"] != scope:
        return False
    if scope == "person":
        return person_key(row.get("person") or "") == person_key(person or "")
    return str(row.get("group_id")) == str(group_id)


async def _check_target(repo: LedgerRepository, user_id: str, scope: str, person: str | None, group_id: str | None) -> str | None:
    """The person's name as Khata spells it, after checking there is something to share."""
    if scope == "group":
        g = next((g for g in await repo.list_groups(user_id) if g["id"] == group_id), None)
        if g is None or g.get("archived_at"):
            raise _fail(status.HTTP_404_NOT_FOUND, "This group isn't open any more. Pull down to refresh.")
        return None
    view = await person_view(repo, user_id, person or "", {}, today_ist())
    if view is None or view.net_paise == 0:
        raise _fail(
            status.HTTP_422_UNPROCESSABLE_CONTENT, f"Nothing is open with {person}, so there's nothing to share."
        )
    return view.person


@router.get("/links")
@limiter.limit("120/minute")
async def list_links(request: Request, user_id: UserId, repo: Repo, settings: SettingsDep) -> LinksOut:
    return LinksOut(links=[_link_out(r, settings) for r in await repo.list_links(user_id)])


@router.post("/links", status_code=status.HTTP_201_CREATED)
@limiter.limit("30/minute")
async def share_link(
    request: Request, payload: LinkIn, user_id: UserId, repo: Repo, settings: SettingsDep, response: Response
) -> LinkOut:
    """The link for a person or a group: the one that already works, or a new one."""
    name = await _check_target(repo, user_id, payload.scope, payload.person, payload.group_id)
    for row in await repo.list_links(user_id):
        if _same_target(row, payload.scope, payload.person, payload.group_id):
            response.status_code = status.HTTP_200_OK
            return _link_out(row, settings)
    row = await repo.add_link(
        user_id, {"token": new_token(), "scope": payload.scope, "person": name, "group_id": payload.group_id}
    )
    return _link_out(row, settings)


async def _own_link(repo: LedgerRepository, user_id: str, link_id: str) -> dict:
    row = next((r for r in await repo.list_links(user_id) if r["id"] == link_id), None)
    if row is None:
        raise _fail(status.HTTP_404_NOT_FOUND, "This link was already turned off.")
    return row


@router.post("/links/{link_id}/replace", status_code=status.HTTP_201_CREATED)
@limiter.limit("30/minute")
async def replace_link(request: Request, link_id: EntityId, user_id: UserId, repo: Repo, settings: SettingsDep) -> LinkOut:
    """A new link for the same person or group; the old one stops working."""
    old = await _own_link(repo, user_id, str(link_id))
    await repo.revoke_link(user_id, old["id"])
    row = await repo.add_link(
        user_id, {"token": new_token(), "scope": old["scope"], "person": old.get("person"), "group_id": old.get("group_id")}
    )
    return _link_out(row, settings)


@router.delete("/links/{link_id}", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("30/minute")
async def turn_off_link(request: Request, link_id: EntityId, user_id: UserId, repo: Repo) -> Response:
    if not await repo.revoke_link(user_id, str(link_id)):
        raise _fail(status.HTTP_404_NOT_FOUND, "This link was already turned off.")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/responses")
@limiter.limit("120/minute")
async def list_responses(request: Request, user_id: UserId, repo: Repo) -> ResponsesOut:
    """What people said on links, waiting for the user."""
    rows = await repo.list_pending_responses(user_id)
    groups = {g["id"]: g["name"] for g in await repo.list_groups(user_id)} if rows else {}
    out = []
    for r in rows:
        link = r.get("share_links") or {}
        gid = link.get("group_id") or r.get("group_id")
        out.append(
            ResponseOut(
                id=r["id"], kind=r["kind"], scope=link.get("scope") or ("group" if gid else "person"),
                person=r.get("person") or link.get("person"), group_id=gid, group_name=groups.get(gid) if gid else None,
                from_member=r.get("from_member"), to_member=r.get("to_member"),
                amount_paise=int(r["amount_paise"]) if r.get("amount_paise") is not None else None,
                note=r.get("note"), expense_id=r.get("expense_id"), settlement_id=r.get("settlement_id"),
                created_at=r["created_at"],
            )
        )  # fmt: skip
    return ResponsesOut(responses=out)


@router.post("/responses/{response_id}", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("60/minute")
async def resolve_response(
    request: Request, response_id: EntityId, payload: ResolveIn, user_id: UserId, repo: Repo
) -> Response:
    """Confirm or Not received for "I've paid"; Got it for a note; (S2) Approve or
    Decline someone joining on the web. An account row is answered by /account."""
    row = next((r for r in await repo.list_pending_responses(user_id) if r["id"] == str(response_id)), None)
    if row is not None and row["kind"] == "account" and payload.status == "confirmed":
        raise _fail(status.HTTP_422_UNPROCESSABLE_CONTENT, "Pick the account first.")
    if row is not None and row["kind"] == "join" and payload.status == "confirmed":
        members = await repo.list_group_members(user_id)
        if any(str(m["group_id"]) == str(row["group_id"]) and m.get("linked_user_id") == str(row["requester_id"])
               for m in members):  # fmt: skip
            raise _fail(status.HTTP_409_CONFLICT, "They're already in this group under another name.")
        if not await repo.set_member_link(user_id, str(row["from_member"]), str(row["requester_id"])):
            raise _fail(status.HTTP_409_CONFLICT, "Someone else already has that name. Decline this one.")
    if not await repo.resolve_response(user_id, str(response_id), payload.status):
        raise _fail(status.HTTP_404_NOT_FOUND, "This was already answered. Pull down to refresh.")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/responses/{response_id}/account", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("60/minute")
async def pick_account(
    request: Request, response_id: EntityId, payload: AccountIn, user_id: UserId, repo: Repo
) -> Response:
    """S2: the account your money moved through, for an expense or payment someone
    added on the web. Writes your ledger rows, as if you had added it yourself."""
    row = next((r for r in await repo.list_pending_responses(user_id) if r["id"] == str(response_id)), None)
    if row is None or row["kind"] != "account":
        raise _fail(status.HTTP_404_NOT_FOUND, "This was already answered. Pull down to refresh.")
    account = await _check_account(repo, user_id, payload.account_id)
    book = await _book(repo, user_id)
    me = book.me(str(row["group_id"]))
    if row.get("expense_id"):
        e = next((x for x in book.expenses if x["id"] == str(row["expense_id"])), None)
        if e is None or e["paid_by"] != me:
            await repo.resolve_response(user_id, row["id"], "dismissed")
            raise _fail(status.HTTP_404_NOT_FOUND, "That expense changed. Pull down to refresh.")
        x = _expense(e)
        weights = _weights(e)
        body = {
            "id": e["id"], "client_key": e["client_key"], "group_id": e["group_id"], "description": e["description"],
            "category": e["category"], "amount_paise": x.amount_paise, "paid_by": x.paid_by, "split": e["split"],
            "occurred_on": str(e["occurred_on"])[:10], "note": e.get("note"), "account_id": account,
        }  # fmt: skip
        shares = [{"member_id": m, "share_paise": v, "weight": weights.get(m)} for m, v in x.shares.items()]
        rows = G.expense_rows(me, x, account, e["description"], e["category"])
        if await repo.put_group_expense(user_id, body, shares, rows) is None:
            raise _fail(status.HTTP_404_NOT_FOUND, "That expense changed. Pull down to refresh.")
    else:
        s = next((x for x in book.settlements if x["id"] == str(row["settlement_id"])), None)
        if s is None or me not in (s["from_member"], s["to_member"]):
            await repo.resolve_response(user_id, row["id"], "dismissed")
            raise _fail(status.HTTP_404_NOT_FOUND, "That payment changed. Pull down to refresh.")
        names = {m["id"]: m["name"] for m in book.members_of(str(row["group_id"]))}
        other = names.get(s["to_member"] if s["from_member"] == me else s["from_member"], "someone")
        desc = f"{other} paid you" if s["to_member"] == me else f"You paid {other}"
        rows = G.settlement_rows(me, _settlement(s), account, desc)
        if not await repo.set_settlement_account(user_id, s["id"], account, rows):
            raise _fail(status.HTTP_404_NOT_FOUND, "That payment changed. Pull down to refresh.")
    await repo.resolve_response(user_id, row["id"], "confirmed")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/upi")
@limiter.limit("120/minute")
async def get_upi(request: Request, user_id: UserId, repo: Repo) -> UpiOut:
    return UpiOut(upi_id=(await repo.get_owner(user_id)).get("upi_id"))


@router.put("/upi")
@limiter.limit("30/minute")
async def put_upi(request: Request, payload: UpiIn, user_id: UserId, repo: Repo) -> UpiOut:
    """Your UPI ID, for "Pay by UPI" on your links. Empty removes it."""
    upi = payload.upi_id or None
    if upi is not None and not UPI_RE.match(upi):
        raise _fail(status.HTTP_422_UNPROCESSABLE_CONTENT, "That doesn't look like a UPI ID. It looks like name@bank.")
    await repo.set_upi(user_id, upi)
    return UpiOut(upi_id=upi)
