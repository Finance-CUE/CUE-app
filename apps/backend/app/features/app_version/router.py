"""Which app builds may still run (no sign-in needed: it is asked before sign-in)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel

from app.core.config import Settings, get_settings
from app.features.auth.router import limiter

router = APIRouter(prefix="/app", tags=["app"])


class AppVersionOut(BaseModel):
    """Installs older than min_version are asked to install the build at apk_url."""

    min_version: str | None
    apk_url: str | None


@router.get("/version")
@limiter.limit("60/minute")
async def app_version(request: Request, settings: Annotated[Settings, Depends(get_settings)]) -> AppVersionOut:
    # Without a link there is nothing to send people to, so nobody is asked.
    if not settings.app_min_version or not settings.app_apk_url:
        return AppVersionOut(min_version=None, apk_url=None)
    return AppVersionOut(min_version=settings.app_min_version, apk_url=settings.app_apk_url)
