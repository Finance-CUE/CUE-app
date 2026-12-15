"""Split a bill with one person (Khata spec K2, flow C).

Only my share is spending; the rest is a loan (splits.py has the rules). The
split's Khata entry carries what is owed, so the person's balance, payments
and net worth count it as personal Khata.
"""

from datetime import date

from fastapi import APIRouter, Request, Response, status

from app.features.assessment.router import UserId
from app.features.auth.router import limiter
from app.features.money import splits as S
from app.features.money.ledger_repository import LedgerRepository
from app.features.money.ledger_router import EntityId, Repo, Today, _active_account_ids, _fail
from app.features.money.ledger_schemas import SplitIn, SplitOut

router = APIRouter(prefix="/money/splits", tags=["splits"])


def _gone():
    return _fail(status.HTTP_404_NOT_FOUND, "This split no longer exists. Pull down to refresh.")


def _bad(detail: str):
    return _fail(status.HTTP_422_UNPROCESSABLE_CONTENT, detail)


def _out(row: dict) -> SplitOut:
    return SplitOut(
        id=row["id"], client_key=row["client_key"], person=row["person"], description=row["description"],
        category=row["category"], amount_paise=int(row["amount_paise"]), paid_by_me=row["paid_by_me"],
        method=row["method"], my_share_paise=int(row["my_share_paise"]),
        their_share_paise=int(row["amount_paise"]) - int(row["my_share_paise"]),
        my_weight=row.get("my_weight"), their_weight=row.get("their_weight"), account_id=row.get("account_id"),
        occurred_on=row["occurred_on"], note=row.get("note"), khata_entry_id=row.get("khata_entry_id"),
        created_at=row["created_at"],
    )  # fmt: skip


async def _repaid(repo: LedgerRepository, user_id: str, entry_id: str | None) -> int:
    """Payments already made against the split's Khata entry."""
    if not entry_id:
        return 0
    return sum(
        int(t["amount_paise"])
        for t in await repo.list_transactions(user_id)
        if t.get("khata_entry_id") == entry_id and t["type"] in ("repayment_received", "repayment_made")
    )


async def _payload(repo: LedgerRepository, user_id: str, data: SplitIn, today: date) -> tuple[dict, list[dict]]:
    """(split row, my ledger rows), all checked."""
    if data.occurred_on > today:
        raise _bad("The date can't be in the future.")
    if data.person.strip().casefold() in ("you", "me"):
        raise _bad("Enter the other person's name.")
    try:
        mine, theirs = S.shares(
            data.amount_paise, data.method, data.paid_by_me, data.their_share_paise, data.my_weight, data.their_weight
        )
    except ValueError as exc:
        raise _bad(str(exc)) from None
    account = None
    if data.paid_by_me:
        if data.account_id is None:
            raise _bad("Choose the account you paid from.")
        if str(data.account_id) not in await _active_account_ids(repo, user_id):
            raise _bad("That account isn't available. Pull down to refresh.")
        account = str(data.account_id)
    rows = S.rows(data.paid_by_me, mine, theirs, account, data.description, data.category, data.person.strip())
    body = {
        "client_key": str(data.client_key),
        "person": data.person.strip(),
        "description": data.description,
        "category": data.category,
        "amount_paise": data.amount_paise,
        "paid_by_me": data.paid_by_me,
        "method": data.method,
        "my_share_paise": mine,
        "my_weight": data.my_weight if data.method == "shares" else None,
        "their_weight": data.their_weight if data.method == "shares" else None,
        "account_id": account,
        "occurred_on": data.occurred_on.isoformat(),
        "note": data.note,
    }
    return body, rows


@router.post("", status_code=status.HTTP_201_CREATED)
@limiter.limit("60/minute")
async def create_split(
    request: Request, payload: SplitIn, today: Today, user_id: UserId, repo: Repo, response: Response
) -> SplitOut:
    """Expense › Split with someone. A retry with the same client key returns the first split."""
    key = str(payload.client_key)
    earlier = next((x for x in await repo.list_splits(user_id, include_deleted=True) if x["client_key"] == key), None)
    if earlier is not None:
        response.status_code = status.HTTP_200_OK
        return _out(earlier)
    body, txns = await _payload(repo, user_id, payload, today)
    saved = await repo.put_split(user_id, body, txns)
    if saved is None:
        raise _bad("Couldn't save this split. Try again.")
    return _out(saved)


@router.get("/{split_id}")
@limiter.limit("120/minute")
async def get_split(request: Request, split_id: EntityId, user_id: UserId, repo: Repo) -> SplitOut:
    row = await repo.get_split(user_id, str(split_id))
    if row is None or row.get("deleted_at"):
        raise _gone()
    return _out(row)


@router.put("/{split_id}")
@limiter.limit("60/minute")
async def edit_split(
    request: Request, split_id: EntityId, payload: SplitIn, today: Today, user_id: UserId, repo: Repo
) -> SplitOut:
    """Editing replaces the split's ledger rows; payments already made stay."""
    current = await repo.get_split(user_id, str(split_id))
    if current is None or current.get("deleted_at"):
        raise _gone()
    body, txns = await _payload(repo, user_id, payload, today)
    repaid = await _repaid(repo, user_id, current.get("khata_entry_id"))
    if repaid:
        name = current["person"]
        if payload.paid_by_me != current["paid_by_me"]:
            raise _bad(f"Some of this has been paid back, so who paid can't change. Delete the payment to {name} first.")
        owed = S.owed(payload.paid_by_me, body["my_share_paise"], payload.amount_paise - body["my_share_paise"])
        if owed < repaid:
            raise _bad("More than this has already been paid back. Delete a payment first.")
    saved = await repo.put_split(user_id, {**body, "id": current["id"]}, txns)
    if saved is None:
        raise _gone()
    return _out(saved)


@router.delete("/{split_id}", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("60/minute")
async def delete_split(request: Request, split_id: EntityId, user_id: UserId, repo: Repo) -> Response:
    """Deleted but kept, so Undo can bring it back."""
    current = await repo.get_split(user_id, str(split_id))
    if current is None or current.get("deleted_at"):
        raise _gone()
    if await _repaid(repo, user_id, current.get("khata_entry_id")):
        raise _bad("Some of this has been paid back. Delete those payments first.")
    if not await repo.set_split_deleted(user_id, current["id"], True):
        raise _gone()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{split_id}/restore", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("60/minute")
async def restore_split(request: Request, split_id: EntityId, user_id: UserId, repo: Repo) -> Response:
    if not await repo.set_split_deleted(user_id, str(split_id), False):
        raise _gone()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
