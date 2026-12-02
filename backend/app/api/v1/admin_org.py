"""Organization- and department-scoped administrative endpoints."""

import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_principal, require_org_permission
from app.database import get_db
from app.schemas import DepartmentCreateRequest, DepartmentResponse
from app.services import (
    AuthPrincipal,
    create_department,
    get_department,
    list_departments,
)

router = APIRouter(
    prefix="/admin/organizations/{org_id}/departments",
    tags=["Organization Departments"],
)


@router.post(
    "",
    response_model=DepartmentResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_org_department(
    org_id: uuid.UUID,
    payload: DepartmentCreateRequest,
    _principal: AuthPrincipal = Depends(require_org_permission("dept:manage")),
    db: Session = Depends(get_db),
) -> DepartmentResponse:
    """Create a department inside org_id (Organization Admin of org_id only)."""
    return create_department(db, org_id, payload)


@router.get(
    "",
    response_model=list[DepartmentResponse],
    status_code=status.HTTP_200_OK,
)
def list_org_departments(
    org_id: uuid.UUID,
    _principal: AuthPrincipal = Depends(require_org_permission("issue:view_org")),
    db: Session = Depends(get_db),
) -> list[DepartmentResponse]:
    """List departments in org_id (Organization Admin or Moderator of org_id)."""
    return list_departments(db, org_id)


@router.get(
    "/{dept_id}",
    response_model=DepartmentResponse,
    status_code=status.HTTP_200_OK,
)
def get_org_department(
    org_id: uuid.UUID,
    dept_id: uuid.UUID,
    principal: AuthPrincipal = Depends(get_current_principal),
    db: Session = Depends(get_db),
) -> DepartmentResponse:
    """View a specific department (Org Admin/Moderator of org_id, or Dept Admin of (org_id, dept_id))."""
    allowed = principal.has_org_permission(org_id, "issue:view_org") or principal.has_dept_permission(
        org_id, dept_id, "issue:view_dept"
    )
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Insufficient permissions for this organization or department.",
        )
    return get_department(db, org_id, dept_id)
