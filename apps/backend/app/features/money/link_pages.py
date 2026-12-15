"""Khata S1: the shared link page, for people who don't have CUE.

  GET  /k/{token}        the balance with one person, or one group
  POST /k/{token}/paid   "I've paid": waits for the user to Confirm
  POST /k/{token}/wrong  "Something's wrong": a note to the user

Plain server-rendered HTML with no scripts: it opens fast from WhatsApp on any
phone. Only what the link shares is shown, never the user's other balances,
accounts or spending. Everything a viewer typed or a user named is escaped.
"""

import html
import logging
from datetime import date
from typing import Annotated
from urllib.parse import parse_qs, quote, urlencode

from fastapi import APIRouter, Depends, Request
from fastapi.responses import HTMLResponse, RedirectResponse

from app.core.config import get_settings
from app.features.auth.router import limiter
from app.features.money.khata_nudges import rupees
from app.features.money.ledger_repository import LedgerRepository
from app.features.money.ledger_router import get_ledger_repo
from app.features.money.links import (
    MAX_PENDING_PER_LINK,
    TOKEN_RE,
    GroupView,
    PersonView,
    group_view,
    person_view,
    today_ist,
)
from app.features.money.repository import MoneyStoreError

router = APIRouter(tags=["links"], include_in_schema=False)
log = logging.getLogger(__name__)

PageRepo = Annotated[LedgerRepository, Depends(get_ledger_repo)]

_HEADERS = {
    # No scripts, no outside requests; forms post back here only.
    "Content-Security-Policy": (
        "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'self'; "
        "base-uri 'none'; frame-ancestors 'none'"
    ),
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, nofollow",
    "Cache-Control": "no-store",
}
_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
_DAYS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")


def esc(value: object) -> str:
    return html.escape(str(value), quote=True)


def day(value: str | None, weekday: bool = False) -> str:
    if not value:
        return ""
    d = date.fromisoformat(str(value)[:10])
    text = f"{d.day} {_MONTHS[d.month - 1]}"
    return f"{_DAYS[d.weekday()]} {text}" if weekday else text


def upi_link(upi_id: str, payee: str, paise: int) -> str:
    """Opens the viewer's UPI app with the amount filled in. No money goes through CUE."""
    query = urlencode(
        {"pa": upi_id, "pn": payee, "am": f"{paise // 100}.{paise % 100:02d}", "cu": "INR", "tn": "CUE Khata"},
        quote_via=quote,
    )
    return f"upi://pay?{query}"


# Pages -------------------------------------------------------------------------------

_STYLE = """
*{box-sizing:border-box}body{margin:0;background:#EDF1F0;color:#2B3A4A;
font:16px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
main{max-width:480px;margin:0 auto;padding:20px 16px 40px}
.brand{font-weight:700;letter-spacing:.04em;color:#3E6B56;font-size:14px}
.from{color:#5B6B7B;margin:4px 0 16px}
.card{background:#fff;border-radius:18px;padding:18px;margin:0 0 14px}
h1{font-size:26px;line-height:1.25;margin:0 0 6px}h2{font-size:15px;margin:0 0 10px;color:#5B6B7B;
text-transform:uppercase;letter-spacing:.06em}
.muted{color:#5B6B7B;font-size:14px}.row{display:flex;justify-content:space-between;gap:12px;
padding:8px 0;border-top:1px solid #E3E8EC}.row:first-of-type{border-top:0}
.owe{color:#B8505A}.get{color:#3E6B56}
.btn{display:block;width:100%;text-align:center;border:0;border-radius:14px;padding:14px;margin:10px 0 0;
font:600 16px/1 inherit;font-family:inherit;text-decoration:none;cursor:pointer}
.primary{background:#3E6B56;color:#fff}.ghost{background:#E3ECE7;color:#2B3A4A}
.small{display:inline-block;width:auto;padding:9px 14px;margin:6px 6px 0 0;font-size:14px}
input,textarea{width:100%;font:inherit;padding:12px;border:1px solid #C9D0D7;border-radius:12px;margin:6px 0 0}
details{margin-top:10px}summary{cursor:pointer;color:#3E6B56;font-weight:600;padding:8px 0}
.note{background:#FFF7E0;border-radius:12px;padding:12px;margin:0 0 14px}
.err{background:#FBE9EB;color:#8A2F38;border-radius:12px;padding:12px;margin:0 0 14px}
footer{text-align:center;color:#5B6B7B;font-size:13px;margin-top:22px}
"""


def page(title: str, body: str) -> str:
    return (
        '<!doctype html><html lang="en"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1">'
        f'<meta name="robots" content="noindex,nofollow"><title>{esc(title)}</title>'
        f'<meta property="og:title" content="{esc(title)}">'
        f"<style>{_STYLE}</style></head><body><main>"
        '<div class="brand">CUE KHATA</div>'
        f"{body}"
        "<footer>Track your own splits free with CUE Khata</footer>"
        "</main></body></html>"
    )


def gone_page() -> str:
    return page(
        "CUE Khata",
        '<div class="card"><h1>This link isn\'t working</h1>'
        '<p class="muted">It may have been turned off or replaced. Ask the person who sent it for a new one.</p></div>',
    )


def settled_page(owner: str) -> str:
    return page(
        "CUE Khata",
        f'<div class="card"><h1>All settled</h1><p class="muted">Nothing is open between you and {esc(owner)}, '
        "so this link has been turned off.</p></div>",
    )


def _flash(sent: str | None, error: str | None, owner: str) -> str:
    if error:
        return f'<div class="err">{esc(error)}</div>'
    # "I've paid" needs no thanks here: the waiting line below says what happens next.
    if sent == "wrong":
        return f'<div class="note">Sent. {esc(owner)} will see your note.</div>'
    return ""


def _wrong_form(token: str, ask_name: bool) -> str:
    name = (
        '<input name="name" maxlength="60" placeholder="Your name (optional)" autocomplete="name">' if ask_name else ""
    )
    return (
        "<details><summary>Something's wrong</summary>"
        f'<form method="post" action="/k/{esc(token)}/wrong">{name}'
        '<textarea name="note" required maxlength="300" rows="3" placeholder="For example: I only had the starters">'
        "</textarea>"
        '<button class="btn ghost" type="submit">Send note</button></form></details>'
    )


def _paid_form(token: str, max_paise: int, extra: str = "", label: str = "I've paid") -> str:
    amount = f"{max_paise // 100}" + (f".{max_paise % 100:02d}" if max_paise % 100 else "")
    return (
        f'<details><summary>{esc(label)}</summary><form method="post" action="/k/{esc(token)}/paid">{extra}'
        f'<label class="muted">How much did you pay? (Rs)<input name="amount" inputmode="decimal" required '
        f'value="{esc(amount)}"></label>'
        '<button class="btn primary" type="submit">Tell them I\'ve paid</button></form></details>'
    )


def _waiting(pending: list[dict], owner: str) -> str:
    paid = [r for r in pending if r["kind"] == "paid" and r.get("status") == "pending"]
    if not paid:
        return ""
    total = sum(int(r["amount_paise"]) for r in paid)
    return f'<div class="note">You said you paid {esc(rupees(total))}. Waiting for {esc(owner)} to confirm.</div>'


def person_page(v: PersonView, token: str, pending: list[dict], sent: str | None, error: str | None) -> str:
    amount = abs(v.net_paise)
    viewer_owes = v.net_paise > 0
    headline = f"You owe {v.owner} {rupees(amount)}" if viewer_owes else f"{v.owner} owes you {rupees(amount)}"
    lines = []
    for x in v.lines:
        if x.group:
            what = f"Your share in {x.group}"
        else:
            bits = [x.what or "Money", day(x.on)]
            if x.due_on:
                bits.append(f"due {day(x.due_on, weekday=True)}")
            what = " · ".join(b for b in bits if b)
        lines.append(f'<div class="row"><span>{esc(what)}</span><span>{esc(rupees(x.paise))}</span></div>')
    body = [
        f'<div class="from">{esc(v.owner)} shared this with you</div>',
        _flash(sent, error, v.owner),
        _waiting(pending, v.owner),
        f'<div class="card"><h1 class="{"owe" if viewer_owes else "get"}">{esc(headline)}</h1>',
    ]
    if lines:
        body.append('<p class="muted">For:</p>' + "".join(lines))
    if viewer_owes:
        if v.upi_id:
            body.append(
                f'<a class="btn primary" href="{esc(upi_link(v.upi_id, v.owner, amount))}">'
                f"Pay {esc(rupees(amount))} by UPI</a>"
            )
        body.append(_paid_form(token, amount))
    body.append(_wrong_form(token, ask_name=False))
    body.append("</div>")
    return page(f"{v.owner} shared a CUE Khata balance with you", "".join(body))


def group_page(v: GroupView, token: str, pending: list[dict], sent: str | None, error: str | None) -> str:
    owner_id = v.owner_id()
    rows = []
    for m in sorted(v.members, key=lambda m: -m.balance_paise):
        if m.balance_paise > 0:
            state = f'<span class="get">gets back {esc(rupees(m.balance_paise))}</span>'
        elif m.balance_paise < 0:
            state = f'<span class="owe">owes {esc(rupees(-m.balance_paise))}</span>'
        else:
            state = '<span class="muted">settled</span>'
        rows.append(f'<div class="row"><span>{esc(m.name)}</span>{state}</div>')
    steps = []
    for s in v.steps:
        line = f"{v.name(s.from_member)} pays {v.name(s.to_member)} {rupees(s.amount_paise)}"
        actions = ""
        if s.to_member == owner_id:
            pick = f'<input type="hidden" name="step" value="{esc(s.from_member)}">'
            if v.upi_id:
                actions += (
                    f'<a class="btn ghost small" href="{esc(upi_link(v.upi_id, v.owner, s.amount_paise))}">'
                    "Pay by UPI</a>"
                )
            actions += _paid_form(token, s.amount_paise, pick, label=f"I'm {v.name(s.from_member)} and I've paid")
        steps.append(f'<div class="row" style="display:block"><div>{esc(line)}</div>{actions}</div>')
    expenses = "".join(
        f'<div class="row"><span>{esc(e.description)}<br><span class="muted">{esc(day(e.on))} · paid by '
        f"{esc(e.paid_by)}</span></span><span>{esc(rupees(e.amount_paise))}</span></div>"
        for e in v.expenses[:50]
    )
    body = [
        f'<div class="from">{esc(v.owner)} shared this group with you</div>',
        _flash(sent, error, v.owner),
        _waiting(pending, v.owner),
        f'<div class="card"><h1>{esc(v.group)}</h1>{"".join(rows)}</div>',
    ]
    if steps:
        body.append(f'<div class="card"><h2>Settle up</h2>{"".join(steps)}</div>')
    if expenses:
        body.append(f'<div class="card"><h2>Expenses</h2>{expenses}</div>')
    join = f"{get_settings().web_app_url}/w/join/{token}"
    body.append(
        f'<div class="card"><a class="btn primary" href="{esc(join)}">Join to add expenses</a>'
        '<p class="muted">Sign in, pick your name, and add expenses and payments yourself.</p>'
        f"{_wrong_form(token, ask_name=True)}</div>"
    )
    return page(f"{v.owner} shared {v.group} on CUE Khata", "".join(body))


# Routes ------------------------------------------------------------------------------


def _html(content: str, status_code: int = 200) -> HTMLResponse:
    return HTMLResponse(content, status_code=status_code, headers=_HEADERS)


async def _load(repo: LedgerRepository, token: str):
    """(link, owner, view) for a working link, or None. A settled person link is turned off."""
    if not TOKEN_RE.match(token):
        return None
    link = await repo.get_link_by_token(token)
    if link is None:
        return None
    owner = await repo.get_owner(link["user_id"])
    if link["scope"] == "group":
        view = await group_view(repo, link["user_id"], str(link["group_id"]), owner)
    else:
        view = await person_view(repo, link["user_id"], link["person"], owner, today_ist())
    return link, owner, view


@router.get("/k/{token}", response_class=HTMLResponse)
@limiter.limit("60/minute")
async def link_page(request: Request, token: str, repo: PageRepo) -> HTMLResponse:
    try:
        found = await _load(repo, token)
        if found is None or found[2] is None:
            return _html(gone_page(), 404)
        link, owner, view = found
        if isinstance(view, PersonView) and view.net_paise == 0:
            await repo.revoke_link(link["user_id"], link["id"])
            return _html(settled_page(view.owner), 410)
        pending = await repo.list_link_responses(link["user_id"], link["id"])
    except MoneyStoreError:
        return _html(page("CUE Khata", '<div class="card"><h1>Please try again</h1>'
                          '<p class="muted">Something went wrong on our side.</p></div>'), 503)  # fmt: skip
    sent = request.query_params.get("sent")
    error = request.query_params.get("error")
    error = _ERRORS.get(error or "")
    if isinstance(view, PersonView):
        return _html(person_page(view, token, pending, sent, error))
    return _html(group_page(view, token, pending, sent, error))


_ERRORS = {
    "amount": "Enter the amount you paid, up to what's open.",
    "note": "Write a short note (up to 300 characters).",
    "busy": "You've already sent a few. Wait for a reply before sending more.",
    "step": "That payment isn't in Settle up any more. Refresh the page.",
}


async def _form(request: Request) -> dict[str, str]:
    body = (await request.body())[:4096].decode("utf-8", errors="replace")
    return {k: v[0] for k, v in parse_qs(body, keep_blank_values=True).items()}


def _back(token: str, **query: str) -> RedirectResponse:
    # Back to the page itself (same origin): post, redirect, get, so a refresh never sends twice.
    return RedirectResponse(f"/k/{token}?{urlencode(query)}", status_code=303, headers=_HEADERS)


def _paise(text: str) -> int | None:
    text = text.replace(",", "").replace("₹", "").strip()
    try:
        whole, _, frac = text.partition(".")
        if not whole.isdigit() or (frac and (not frac.isdigit() or len(frac) > 2)):
            return None
        return int(whole) * 100 + int((frac + "00")[:2])
    except ValueError:
        return None


@router.post("/k/{token}/paid")
@limiter.limit("10/hour")
async def said_paid(request: Request, token: str, repo: PageRepo):
    found = await _load(repo, token)
    if found is None or found[2] is None:
        return _html(gone_page(), 404)
    link, _, view = found
    form = await _form(request)
    pending = [r for r in await repo.list_link_responses(link["user_id"], link["id"]) if r.get("status") == "pending"]
    if len(pending) >= MAX_PENDING_PER_LINK:
        return _back(token, error="busy")
    paise = _paise(form.get("amount", ""))
    row: dict = {"link_id": link["id"], "kind": "paid"}
    if isinstance(view, PersonView):
        if view.net_paise <= 0 or paise is None or not 0 < paise <= view.net_paise:
            return _back(token, error="amount")
        row["person"] = view.person
    else:
        owner_id = view.owner_id()
        step = next((s for s in view.steps if s.from_member == form.get("step") and s.to_member == owner_id), None)
        if step is None:
            return _back(token, error="step")
        if paise is None or not 0 < paise <= step.amount_paise:
            return _back(token, error="amount")
        row.update(person=view.name(step.from_member), from_member=step.from_member, to_member=step.to_member)
    row["amount_paise"] = paise
    await repo.add_response(link["user_id"], row)
    return _back(token, sent="paid")


@router.post("/k/{token}/wrong")
@limiter.limit("10/hour")
async def something_wrong(request: Request, token: str, repo: PageRepo):
    found = await _load(repo, token)
    if found is None or found[2] is None:
        return _html(gone_page(), 404)
    link, _, view = found
    form = await _form(request)
    note = " ".join(form.get("note", "").split())
    if not 0 < len(note) <= 300:
        return _back(token, error="note")
    pending = [r for r in await repo.list_link_responses(link["user_id"], link["id"]) if r.get("status") == "pending"]
    if len(pending) >= MAX_PENDING_PER_LINK:
        return _back(token, error="busy")
    name = " ".join(form.get("name", "").split())[:60] or None
    who = view.person if isinstance(view, PersonView) else name
    await repo.add_response(link["user_id"], {"link_id": link["id"], "kind": "wrong", "person": who, "note": note})
    return _back(token, sent="wrong")
