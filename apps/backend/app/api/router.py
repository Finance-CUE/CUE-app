from fastapi import APIRouter

from app.features.app_version.router import router as app_version_router
from app.features.assessment.router import router as assessment_router
from app.features.auth.router import router as auth_router
from app.features.engine.events import router as events_router
from app.features.money.flows_router import router as flows_router
from app.features.money.groups_router import router as groups_router
from app.features.money.insights_router import router as insights_router
from app.features.money.jars_router import router as jars_router
from app.features.money.ledger_router import router as ledger_router
from app.features.money.links import router as links_router
from app.features.money.people_router import router as people_router
from app.features.money.router import profile_router, router as money_router
from app.features.money.schedule_router import router as schedule_router
from app.features.money.shared_router import router as shared_router
from app.features.money.splits_router import router as splits_router
from app.features.privacy.router import router as privacy_router

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(app_version_router)
api_router.include_router(auth_router)
api_router.include_router(assessment_router)
api_router.include_router(people_router)  # before money_router: /khata/people is a fixed path
api_router.include_router(links_router)  # same: /khata/links, /khata/responses, /khata/upi
api_router.include_router(money_router)
api_router.include_router(ledger_router)
api_router.include_router(schedule_router)
api_router.include_router(flows_router)
api_router.include_router(jars_router)
api_router.include_router(groups_router)
api_router.include_router(splits_router)
api_router.include_router(insights_router)
api_router.include_router(profile_router)
api_router.include_router(shared_router)  # Khata S2: groups on the web
api_router.include_router(events_router)  # v1.4: the app's event log
api_router.include_router(privacy_router)  # v1.4: consent and Download my data
