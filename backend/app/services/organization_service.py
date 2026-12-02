"""Organization and department management service."""

import uuid

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import Department, Organization
from app.schemas import (
    DepartmentCreateRequest,
    DepartmentResponse,
    OrganizationCreateRequest,
    OrganizationResponse,
)


def create_organization(
    db: Session,
    payload: OrganizationCreateRequest,
) -> OrganizationResponse:
    """Create a new multi-tenant organization with unique slug validation."""
    existing_org_id = db.scalar(
        select(Organization.id).where(func.lower(Organization.slug) == payload.slug.lower())
    )
    if existing_org_id is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An organization with this slug already exists.",
        )

    org = Organization(
        name=payload.name,
        slug=payload.slug,
        type=payload.type,
        center_lat=payload.center_lat,
        center_lng=payload.center_lng,
        is_active=True,
    )
    db.add(org)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An organization with this slug already exists.",
        ) from exc

    db.refresh(org)
    return OrganizationResponse.model_validate(org)


def list_organizations(db: Session) -> list[OrganizationResponse]:
    """List all organizations ordered alphabetically."""
    orgs = db.scalars(select(Organization).order_by(Organization.name.asc())).all()
    return [OrganizationResponse.model_validate(org) for org in orgs]


def create_department(
    db: Session,
    organization_id: uuid.UUID,
    payload: DepartmentCreateRequest,
) -> DepartmentResponse:
    """Create a department strictly within the specified active organization."""
    org = db.scalar(select(Organization).where(Organization.id == organization_id))
    if org is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Organization was not found.",
        )
    if not org.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot create departments for an inactive organization.",
        )

    existing_dept_id = db.scalar(
        select(Department.id).where(
            Department.organization_id == organization_id,
            func.lower(Department.name) == payload.name.lower(),
        )
    )
    if existing_dept_id is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A department with this name already exists in this organization.",
        )

    dept = Department(
        organization_id=organization_id,
        name=payload.name,
        is_active=True,
    )
    db.add(dept)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A department with this name already exists in this organization.",
        ) from exc

    db.refresh(dept)
    return DepartmentResponse.model_validate(dept)


def list_departments(
    db: Session,
    organization_id: uuid.UUID,
) -> list[DepartmentResponse]:
    """List departments belonging strictly to the specified organization."""
    org_exists = db.scalar(
        select(Organization.id).where(Organization.id == organization_id)
    )
    if org_exists is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Organization was not found.",
        )

    depts = db.scalars(
        select(Department)
        .where(Department.organization_id == organization_id)
        .order_by(Department.name.asc())
    ).all()
    return [DepartmentResponse.model_validate(dept) for dept in depts]


def get_department(
    db: Session,
    organization_id: uuid.UUID,
    department_id: uuid.UUID,
) -> DepartmentResponse:
    """Fetch a single department verified to belong to organization_id."""
    dept = db.scalar(
        select(Department).where(
            Department.id == department_id,
            Department.organization_id == organization_id,
        )
    )
    if dept is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Department was not found in this organization.",
        )
    return DepartmentResponse.model_validate(dept)
