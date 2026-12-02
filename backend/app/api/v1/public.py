"""Strictly anonymized public endpoints (zero PII, zero private media)."""

import uuid

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.enums import IssueStatus, OrganizationType
from app.schemas import (
    PublicCategoryItem,
    PublicIssueListResponse,
    PublicOrganizationItem,
    PublicStatsResponse,
)
from app.services import (
    get_public_stats,
    list_public_global_categories,
    list_public_issues,
    list_public_org_categories,
    list_public_organizations,
)

router = APIRouter(prefix="/public", tags=["Public"])


@router.get(
    "/organizations",
    response_model=list[PublicOrganizationItem],
    status_code=status.HTTP_200_OK,
)
def get_public_organizations(
    org_type: OrganizationType | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=100),
    db: Session = Depends(get_db),
) -> list[PublicOrganizationItem]:
    """List active organizations visible to public visitors and citizens."""
    return list_public_organizations(db, org_type=org_type, page=page, page_size=page_size)


@router.get(
    "/categories",
    response_model=list[PublicCategoryItem],
    status_code=status.HTTP_200_OK,
)
def get_public_categories(
    db: Session = Depends(get_db),
) -> list[PublicCategoryItem]:
    """List active global categories available across all active organizations."""
    return list_public_global_categories(db)


@router.get(
    "/organizations/{org_id}/categories",
    response_model=list[PublicCategoryItem],
    status_code=status.HTTP_200_OK,
)
def get_public_organization_categories(
    org_id: uuid.UUID,
    db: Session = Depends(get_db),
) -> list[PublicCategoryItem]:
    """List active global categories (including 'Other') and org-specific categories."""
    return list_public_org_categories(db, org_id)


@router.get(
    "/issues",
    response_model=PublicIssueListResponse,
    status_code=status.HTTP_200_OK,
)
def get_public_issues(
    organization_id: uuid.UUID | None = Query(default=None),
    category_id: uuid.UUID | None = Query(default=None),
    status_filter: IssueStatus | None = Query(default=None, alias="status"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
) -> PublicIssueListResponse:
    """List paginated anonymized public issue summaries and approximate map coordinates."""
    return list_public_issues(
        db,
        organization_id=organization_id,
        category_id=category_id,
        status_filter=status_filter,
        page=page,
        page_size=page_size,
    )


@router.get(
    "/stats",
    response_model=PublicStatsResponse,
    status_code=status.HTTP_200_OK,
)
def get_public_statistics(
    organization_id: uuid.UUID | None = Query(default=None),
    db: Session = Depends(get_db),
) -> PublicStatsResponse:
    """Return aggregated public statistics with small-group privacy suppression."""
    return get_public_stats(db, organization_id=organization_id)
