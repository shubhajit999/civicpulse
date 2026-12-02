"""Organization-scoped custom category management endpoints."""

import uuid

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.core.dependencies import require_org_permission
from app.database import get_db
from app.schemas import CategoryCreateRequest, CategoryResponse, CategoryUpdateRequest
from app.services import (
    AuthPrincipal,
    create_org_category,
    delete_org_category,
    list_org_categories,
    update_org_category,
)

router = APIRouter(
    prefix="/admin/organizations/{org_id}/categories",
    tags=["Organization Categories"],
)


@router.post(
    "",
    response_model=CategoryResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_organization_category(
    org_id: uuid.UUID,
    payload: CategoryCreateRequest,
    _principal: AuthPrincipal = Depends(require_org_permission("category:manage_org")),
    db: Session = Depends(get_db),
) -> CategoryResponse:
    """Create a custom category scoped strictly to org_id (Organization Admin only)."""
    return create_org_category(db, org_id, payload)


@router.get(
    "",
    response_model=list[CategoryResponse],
    status_code=status.HTTP_200_OK,
)
def list_organization_categories(
    org_id: uuid.UUID,
    include_global: bool = Query(default=False),
    include_inactive: bool = Query(default=True),
    _principal: AuthPrincipal = Depends(require_org_permission("issue:view_org")),
    db: Session = Depends(get_db),
) -> list[CategoryResponse]:
    """List custom categories for org_id (Organization Admin or Moderator of org_id)."""
    return list_org_categories(
        db,
        org_id,
        include_global=include_global,
        include_inactive=include_inactive,
    )


@router.patch(
    "/{category_id}",
    response_model=CategoryResponse,
    status_code=status.HTTP_200_OK,
)
def update_organization_category(
    org_id: uuid.UUID,
    category_id: uuid.UUID,
    payload: CategoryUpdateRequest,
    _principal: AuthPrincipal = Depends(require_org_permission("category:manage_org")),
    db: Session = Depends(get_db),
) -> CategoryResponse:
    """Update a custom category owned by org_id (cannot modify global or other org categories)."""
    return update_org_category(db, org_id, category_id, payload)


@router.delete(
    "/{category_id}",
    response_model=CategoryResponse,
    status_code=status.HTTP_200_OK,
)
def delete_organization_category(
    org_id: uuid.UUID,
    category_id: uuid.UUID,
    _principal: AuthPrincipal = Depends(require_org_permission("category:manage_org")),
    db: Session = Depends(get_db),
) -> CategoryResponse:
    """Delete an unused custom category owned by org_id."""
    return delete_org_category(db, org_id, category_id)
