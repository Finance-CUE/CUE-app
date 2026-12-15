"""One balance per person (Khata spec K1, "Balances"). Pure: no I/O.

A person is a name the user typed, matched across personal Khata and every
group by the same name ignoring case and outer spaces ("Megha" == " megha ").

  personal part   lend − repayments received − borrow + repayments made,
                  over that person's Khata entries
  group part      the user's own rows in the group's fewest-payments plan:
                  "Bakri pays you ₹1,000" is +1,000 for Bakri,
                  "You pay Mms ₹300" is −300 for Mms

A person's balance is the sum of their parts: positive they owe the user,
negative the user owes them. Net worth uses these balances, so a person
counts in Money lent or Money borrowed, never both.
"""

from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date

from app.features.money import groups as G
from app.features.money.ledger import Txn

_PERSONAL_SIGN: dict[str, int] = {"lend": 1, "repayment_received": -1, "borrow": -1, "repayment_made": 1}


def person_key(name: str) -> str:
    """The matching key: trimmed, case folded. The same rule settle_person uses
    in SQL (lower(btrim(person))), so a payment reaches the person shown."""
    return name.strip().casefold()


@dataclass(frozen=True)
class Part:
    """Where some of a person's balance comes from: "personal" or a group id."""

    place: str
    paise: int


@dataclass
class Person:
    key: str
    name: str
    parts: list[Part] = field(default_factory=list)

    @property
    def net_paise(self) -> int:
        return sum(p.paise for p in self.parts)

    @property
    def group_paise(self) -> int:
        return sum(p.paise for p in self.parts if p.place != "personal")


@dataclass(frozen=True)
class GroupBook:
    """One group's members and live entries, already limited to the day asked about."""

    id: str
    me: str
    names: dict[str, str]  # member id -> name
    expenses: list[G.Expense]
    settlements: list[G.Settlement]
    # Khata K2: false when the group shows who owes whom instead of the fewest payments.
    simplify: bool = True


def personal_parts(txns: Iterable[Txn], entry_person: dict[str, str], day: date) -> dict[str, tuple[str, int]]:
    """key -> (name, paise) from personal Khata rows up to the end of `day`."""
    out: dict[str, tuple[str, int]] = {}
    for t in txns:
        if t.occurred_on > day or t.group_id is not None or t.type not in _PERSONAL_SIGN:
            continue
        name = entry_person.get(t.khata_entry_id or "")
        if name is None:
            continue
        key = person_key(name)
        first, paise = out.get(key, (name.strip(), 0))
        out[key] = (first, paise + _PERSONAL_SIGN[t.type] * t.amount_paise)
    return out


def group_parts(book: GroupBook) -> list[tuple[str, int]]:
    """(name, paise) for each payment in the group's plan that involves the user."""
    out: list[tuple[str, int]] = []
    for frm, to, amount in G.plan(book.names.keys(), book.expenses, book.settlements, book.simplify):
        if to == book.me:
            out.append((book.names[frm], amount))
        elif frm == book.me:
            out.append((book.names[to], -amount))
    return out


def people(
    txns: Iterable[Txn],
    entry_person: dict[str, str],
    books: Iterable[GroupBook],
    day: date,
    known: Iterable[str] = (),
) -> list[Person]:
    """Everyone with a balance, plus `known` names (people with personal history)
    at ₹0. Sorted by the size of the balance, largest first, then by name."""
    found: dict[str, Person] = {}

    def get(name: str) -> Person:
        key = person_key(name)
        if key not in found:
            found[key] = Person(key=key, name=name.strip())
        return found[key]

    for _, (name, paise) in personal_parts(txns, entry_person, day).items():
        if paise:
            get(name).parts.append(Part("personal", paise))
    for book in books:
        merged: dict[str, tuple[str, int]] = {}
        for name, paise in group_parts(book):
            key = person_key(name)
            first, total = merged.get(key, (name, 0))
            merged[key] = (first, total + paise)
        for name, paise in merged.values():
            if paise:
                get(name).parts.append(Part(book.id, paise))
    for name in known:
        if person_key(name):
            get(name)
    return sorted(found.values(), key=lambda p: (-abs(p.net_paise), p.name.casefold()))


@dataclass(frozen=True)
class Split:
    """The Khata home tiles and the net worth breakdown rows, from person balances."""

    owed_paise: int = 0
    owed_count: int = 0
    owe_paise: int = 0
    owe_count: int = 0
    money_lent_paise: int = 0
    group_owed_paise: int = 0
    money_borrowed_paise: int = 0
    group_owe_paise: int = 0


def split(everyone: Iterable[Person]) -> Split:
    """Owed to you = Money lent + Owed to you in groups, and You owe = Money
    borrowed + You owe in groups, to the paisa.

    Each person counts on one side only, by their net balance. On that side the
    group rows take what came from groups (never more than the net) and the
    personal rows take the rest.
    """
    owed = owed_n = owe = owe_n = lent = g_owed = borrowed = g_owe = 0
    for p in everyone:
        n, g = p.net_paise, p.group_paise
        if n > 0:
            owed += n
            owed_n += 1
            from_groups = min(max(g, 0), n)
            g_owed += from_groups
            lent += n - from_groups
        elif n < 0:
            owe += -n
            owe_n += 1
            from_groups = min(max(-g, 0), -n)
            g_owe += from_groups
            borrowed += -n - from_groups
    return Split(owed, owed_n, owe, owe_n, lent, g_owed, borrowed, g_owe)
