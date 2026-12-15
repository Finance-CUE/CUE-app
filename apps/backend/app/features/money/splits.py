"""Split a bill with one person (Khata spec K2, flow C). Pure: no I/O.

Only my share is spending; the rest is a loan (principle 4):
  I paid T, my share S      expense S + lend (T - S), from my account
  they paid T, my share S   expense S + borrow S, no account moves

Rounding works in paise; a spare paisa goes to whoever paid, so the other
person never owes a fraction more.
"""

from typing import Literal

Method = Literal["equal", "theirs", "shares"]


def shares(
    amount_paise: int,
    method: Method,
    paid_by_me: bool,
    their_share_paise: int | None = None,
    my_weight: int | None = None,
    their_weight: int | None = None,
) -> tuple[int, int]:
    """(my share, their share), adding up to the amount exactly."""
    if amount_paise <= 0:
        raise ValueError("Enter an amount above ₹0.")
    if method == "equal":
        my_weight, their_weight = 1, 1
    if method in ("equal", "shares"):
        if not my_weight or not their_weight:
            raise ValueError("Give both of you a share.")
        total = my_weight + their_weight
        mine = amount_paise * my_weight // total
        theirs = amount_paise * their_weight // total
        spare = amount_paise - mine - theirs
        if paid_by_me:
            mine += spare
        else:
            theirs += spare
    else:
        if their_share_paise is None:
            raise ValueError("Enter their share.")
        if their_share_paise > amount_paise:
            raise ValueError("Their share can't be more than the total.")
        theirs = their_share_paise
        mine = amount_paise - theirs
    # Whoever didn't pay must owe something, or there is nothing to split.
    if paid_by_me and theirs <= 0:
        raise ValueError("Their share is ₹0, so there's nothing to split.")
    if not paid_by_me and mine <= 0:
        raise ValueError("Your share is ₹0, so you don't owe anything.")
    return mine, theirs


def rows(
    paid_by_me: bool, mine: int, theirs: int, account_id: str | None, description: str, category: str, person: str
) -> list[dict]:
    """The ledger rows for my side of the split. The loan row carries the person's
    name, like every Khata row ("Lent to Megha"); the expense keeps the bill's."""
    out: list[dict] = []
    if paid_by_me:
        if account_id is None:
            raise ValueError("Choose the account you paid from.")
        if mine > 0:
            out.append({"type": "expense", "amount_paise": mine, "account_id": account_id,
                        "category": category, "description": description})  # fmt: skip
        out.append({"type": "lend", "amount_paise": theirs, "account_id": account_id,
                    "category": None, "description": person})  # fmt: skip
    else:
        out.append({"type": "expense", "amount_paise": mine, "account_id": None,
                    "category": category, "description": description})  # fmt: skip
        out.append({"type": "borrow", "amount_paise": mine, "account_id": None,
                    "category": None, "description": person})  # fmt: skip
    return out


def owed(paid_by_me: bool, mine: int, theirs: int) -> int:
    """What the Khata entry holds: what they owe me, or what I owe them."""
    return theirs if paid_by_me else mine
