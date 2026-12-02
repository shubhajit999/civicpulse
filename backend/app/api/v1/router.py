"""Versioned API v1 router aggregator."""

from fastapi import APIRouter

from app.api.v1.admin_categories import router as admin_categories_router
from app.api.v1.admin_invites import router as admin_invites_router
from app.api.v1.admin_issues import router as admin_issues_router
from app.api.v1.admin_org import router as admin_org_router
from app.api.v1.auth import router as auth_router
from app.api.v1.citizen_issues import router as citizen_issues_router
from app.api.v1.platform_admin import router as platform_admin_router
from app.api.v1.public import router as public_router

api_router = APIRouter()
api_router.include_router(public_router)
api_router.include_router(auth_router)
api_router.include_router(citizen_issues_router)
api_router.include_router(admin_issues_router)
api_router.include_router(admin_invites_router)
api_router.include_router(platform_admin_router)
api_router.include_router(admin_org_router)
api_router.include_router(admin_categories_router)
