"""Privacy (v1.4 PRIV-01): the data notice the user agrees to, and "Download my data".

Consent: GET /privacy/consent says whether the user agreed to the current
version of the notice; POST records it. A new version asks again.

Download: the app asks POST /privacy/export-link for a link and opens it in the
browser, which saves the file - no new native code. The link holds a signed
token good for ten minutes, so it is useless once old and never names the
user in a readable way. Opening it builds the file from the user's rows then.
"""

import base64
import hashlib
import hmac
import json
import logging
import time
import uuid
from datetime import UTC, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, ConfigDict, Field

from app.core.config import Settings, get_settings
from app.features.assessment.router import UserId
from app.features.auth.router import limiter
from app.features.privacy.repository import PrivacyRepository

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/privacy", tags=["privacy"])

# The data notice's version. Change it (and the text in the app) to ask everyone again.
CONSENT_VERSION = "2026-12-v1"
LINK_SECONDS = 10 * 60
EXPORT_FORMAT = "cue-export-1"


def get_privacy_repo(request: Request) -> PrivacyRepository:
    return request.app.state.privacy_repo


Repo = Annotated[PrivacyRepository, Depends(get_privacy_repo)]
SettingsDep = Annotated[Settings, Depends(get_settings)]


# Signed links -------------------------------------------------------------------------


def _key(settings: Settings) -> bytes:
    # Its own key, derived from the server secret, so a token is good for nothing else.
    return hashlib.sha256(b"cue-export-link-v1:" + settings.supabase_secret_key.encode()).digest()


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def make_token(settings: Settings, user_id: str, now: float | None = None) -> tuple[str, int]:
    expires = int(now if now is not None else time.time()) + LINK_SECONDS
    body = uuid.UUID(user_id).bytes + expires.to_bytes(8, "big")
    sig = hmac.new(_key(settings), body, hashlib.sha256).digest()
    return f"{_b64(body)}.{_b64(sig)}", expires


def read_token(settings: Settings, token: str, now: float | None = None) -> str | None:
    """The user id, or None when the token is forged, malformed or expired."""
    try:
        body_part, sig_part = token.split(".")
        body, sig = _unb64(body_part), _unb64(sig_part)
    except ValueError:
        return None
    if len(body) != 24 or not hmac.compare_digest(sig, hmac.new(_key(settings), body, hashlib.sha256).digest()):
        return None
    if int.from_bytes(body[16:], "big") < (now if now is not None else time.time()):
        return None
    return str(uuid.UUID(bytes=body[:16]))


# Consent ------------------------------------------------------------------------------


class ConsentOut(BaseModel):
    version: str
    given: bool
    given_at: datetime | None = None


class ConsentIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    version: str = Field(max_length=20)
    platform: Literal["android", "ios", "web"]
    app_version: str = Field(min_length=1, max_length=40)


@router.get("/consent")
@limiter.limit("60/minute")
async def get_consent(request: Request, user_id: UserId, repo: Repo) -> ConsentOut:
    row = await repo.consent(user_id, CONSENT_VERSION)
    return ConsentOut(version=CONSENT_VERSION, given=row is not None, given_at=row["given_at"] if row else None)


@router.post("/consent", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("30/minute")
async def give_consent(request: Request, payload: ConsentIn, user_id: UserId, repo: Repo) -> Response:
    if payload.version != CONSENT_VERSION:
        # The app showed an older notice: it should fetch the current one first.
        raise HTTPException(status.HTTP_409_CONFLICT, "The notice has changed. Please read the new one.")
    await repo.add_consent(user_id, payload.version, payload.platform, payload.app_version)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# Download my data -------------------------------------------------------------------


class ExportLinkOut(BaseModel):
    url: str
    expires_at: datetime


@router.post("/export-link")
@limiter.limit("10/hour")
async def export_link(request: Request, user_id: UserId, settings: SettingsDep) -> ExportLinkOut:
    token, expires = make_token(settings, user_id)
    return ExportLinkOut(
        url=f"{settings.public_base_url}/api/v1/privacy/export/{token}",
        expires_at=datetime.fromtimestamp(expires, UTC),
    )


_EXPIRED_PAGE = (
    "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'>"
    "<title>Link expired</title><body style='font-family:sans-serif;padding:32px;color:#292531'>"
    "<h1 style='font-size:22px'>This download link has expired</h1>"
    "<p>Links last ten minutes. In CUE, go to You, then Download my data, for a new one.</p>"
)


@router.get("/export/{token}")
@limiter.limit("10/hour")
async def export_file(request: Request, token: str, repo: Repo, settings: SettingsDep) -> Response:
    """No sign-in here: the browser opens it. The signed token stands in for one."""
    no_store = {"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"}
    user_id = read_token(settings, token) if len(token) <= 200 else None
    if user_id is None:
        return Response(_EXPIRED_PAGE, status_code=status.HTTP_410_GONE, media_type="text/html", headers=no_store)
    now = datetime.now(UTC)
    body = {
        "format": EXPORT_FORMAT,
        "exported_at": now.isoformat(),
        "about": (
            "Everything CUE keeps for your account. Amounts are in paise (100 paise = 1 rupee). "
            "Dates are YYYY-MM-DD; times are UTC."
        ),
        **await repo.export(user_id),
    }
    logger.info("data export downloaded")
    return Response(
        json.dumps(body, ensure_ascii=False, indent=1, default=str),
        media_type="application/json",
        headers={**no_store, "Content-Disposition": f'attachment; filename="cue-data-{now.date().isoformat()}.json"'},
    )
