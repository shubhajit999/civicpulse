"""Platform Super Admin organization and global category management endpoints."""

import uuid

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.core.dependencies import require_platform_permission
from app.database import get_db
from app.schemas import (
    CategoryCreateRequest,
    CategoryResponse,
    CategoryUpdateRequest,
    OrganizationCreateRequest,
    OrganizationResponse,
)
from app.services import (
    AuthPrincipal,
    create_global_category,
    create_organization,
    delete_global_category,
    list_global_categories,
    list_organizations,
    update_global_category,
)

router = APIRouter(prefix="/platform", tags=["Platform Super Admin"])


@router.post(
    "/organizations",
    response_model=OrganizationResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_org(
    payload: OrganizationCreateRequest,
    _principal: AuthPrincipal = Depends(require_platform_permission("org:create")),
    db: Session = Depends(get_db),
) -> OrganizationResponse:
    """Create a new organization (Platform Super Admin only)."""
    return create_organization(db, payload)


@router.get(
    "/organizations",
    response_model=list[OrganizationResponse],
    status_code=status.HTTP_200_OK,
)
def get_orgs(
    _principal: AuthPrincipal = Depends(require_platform_permission("org:manage")),
    db: Session = Depends(get_db),
) -> list[OrganizationResponse]:
    """List all organizations on the platform (Platform Super Admin only)."""
    return list_organizations(db)


@router.post(
    "/categories",
    response_model=CategoryResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_platform_category(
    payload: CategoryCreateRequest,
    _principal: AuthPrincipal = Depends(require_platform_permission("category:manage_global")),
    db: Session = Depends(get_db),
) -> CategoryResponse:
    """Create a global category available across all organizations (Platform Super Admin only)."""
    return create_global_category(db, payload)


@router.get(
    "/categories",
    response_model=list[CategoryResponse],
    status_code=status.HTTP_200_OK,
)
def get_platform_categories(
    include_inactive: bool = Query(default=True),
    _principal: AuthPrincipal = Depends(require_platform_permission("category:manage_global")),
    db: Session = Depends(get_db),
) -> list[CategoryResponse]:
    """List all global categories (Platform Super Admin only)."""
    return list_global_categories(db, include_inactive=include_inactive)


@router.patch(
    "/categories/{category_id}",
    response_model=CategoryResponse,
    status_code=status.HTTP_200_OK,
)
def update_platform_category(
    category_id: uuid.UUID,
    payload: CategoryUpdateRequest,
    _principal: AuthPrincipal = Depends(require_platform_permission("category:manage_global")),
    db: Session = Depends(get_db),
) -> CategoryResponse:
    """Update a global category (reserved 'Other' cannot be renamed or deactivated)."""
    return update_global_category(db, category_id, payload)


@router.delete(
    "/categories/{category_id}",
    response_model=CategoryResponse,
    status_code=status.HTTP_200_OK,
)
def delete_platform_category(
    category_id: uuid.UUID,
    _principal: AuthPrincipal = Depends(require_platform_permission("category:manage_global")),
    db: Session = Depends(get_db),
) -> CategoryResponse:
    """Delete an unused global category (reserved 'Other' cannot be deleted)."""
    return delete_global_category(db, category_id)
