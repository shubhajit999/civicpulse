"""Strictly anonymized public query and statistics service (zero PII)."""

import uuid

from fastapi import HTTPException, status
from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from app.models import Category, Issue, Organization
from app.models.enums import IssueStatus, OrganizationType
from app.schemas import (
    PublicCategoryItem,
    PublicIssueListResponse,
    PublicIssueSummary,
    PublicOrganizationItem,
    PublicStatBucket,
    PublicStatsResponse,
)
from app.services.anonymizer import (
    DEFAULT_MIN_PUBLIC_GROUP_SIZE,
    anonymize_coordinates,
    suppress_small_group_count,
)


def list_public_organizations(
    db: Session,
    *,
    org_type: OrganizationType | None = None,
    page: int = 1,
    page_size: int = 50,
) -> list[PublicOrganizationItem]:
    """List active organizations available to public visitors and issue reporters."""
    stmt = select(Organization).where(Organization.is_active.is_(True))
    if org_type is not None:
        stmt = stmt.where(Organization.type == org_type)
    stmt = (
        stmt.order_by(Organization.name.asc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    rows = db.scalars(stmt).all()
    return [PublicOrganizationItem.model_validate(row) for row in rows]


def list_public_global_categories(db: Session) -> list[PublicCategoryItem]:
    """List active global categories (organization_id is NULL), ordered with 'Other' last."""
    stmt = (
        select(Category)
        .where(
            Category.is_active.is_(True),
            Category.organization_id.is_(None),
        )
        .order_by(Category.is_other.asc(), Category.name.asc())
    )
    rows = db.scalars(stmt).all()
    return [PublicCategoryItem.model_validate(row) for row in rows]


def list_public_org_categories(
    db: Session,
    organization_id: uuid.UUID,
) -> list[PublicCategoryItem]:
    """List active global categories (including 'Other') plus active custom categories for org_id."""
    org_active = db.scalar(
        select(Organization.id).where(
            Organization.id == organization_id,
            Organization.is_active.is_(True),
        )
    )
    if org_active is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Organization was not found.",
        )

    stmt = (
        select(Category)
        .where(
            Category.is_active.is_(True),
            or_(
                Category.organization_id.is_(None),
                Category.organization_id == organization_id,
            ),
        )
        .order_by(Category.is_other.asc(), Category.name.asc())
    )
    rows = db.scalars(stmt).all()
    return [PublicCategoryItem.model_validate(row) for row in rows]


def list_public_issues(
    db: Session,
    *,
    organization_id: uuid.UUID | None = None,
    category_id: uuid.UUID | None = None,
    status_filter: IssueStatus | None = None,
    page: int = 1,
    page_size: int = 20,
) -> PublicIssueListResponse:
    """
    Return paginated anonymized issue summaries and rounded map coordinates.
    Never queries or returns reporter PII, tracking codes, titles, descriptions, or media paths.
    """
    filters = [Organization.is_active.is_(True)]
    if organization_id is not None:
        org_active = db.scalar(
            select(Organization.id).where(
                Organization.id == organization_id,
                Organization.is_active.is_(True),
            )
        )
        if org_active is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Organization was not found.",
            )
        filters.append(Issue.organization_id == organization_id)

    if category_id is not None:
        filters.append(Issue.category_id == category_id)
    if status_filter is not None:
        filters.append(Issue.status == status_filter)

    total = (
        db.scalar(
            select(func.count())
            .select_from(Issue)
            .join(Organization, Issue.organization_id == Organization.id)
            .where(*filters)
        )
        or 0
    )

    rows = db.execute(
        select(
            Issue.organization_id,
            Organization.name.label("organization_name"),
            Organization.type.label("organization_type"),
            Category.name.label("category_name"),
            Category.is_other.label("category_is_other"),
            Issue.status,
            Issue.latitude,
            Issue.longitude,
            Issue.created_at,
            Issue.resolved_at,
        )
        .join(Organization, Issue.organization_id == Organization.id)
        .join(Category, Issue.category_id == Category.id)
        .where(*filters)
        .order_by(Issue.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    items: list[PublicIssueSummary] = []
    for row in rows:
        approx_lat, approx_lng = anonymize_coordinates(row.latitude, row.longitude)
        items.append(
            PublicIssueSummary(
                organization_id=row.organization_id,
                organization_name=row.organization_name,
                organization_type=row.organization_type,
                category_name="Other" if row.category_is_other else row.category_name,
                status=row.status,
                approx_latitude=approx_lat,
                approx_longitude=approx_lng,
                created_date=row.created_at.date(),
                resolved_date=row.resolved_at.date() if row.resolved_at is not None else None,
            )
        )

    return PublicIssueListResponse(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
    )


def get_public_stats(
    db: Session,
    *,
    organization_id: uuid.UUID | None = None,
) -> PublicStatsResponse:
    """
    Aggregate public issue statistics with small-group privacy suppression.
    Non-zero group counts smaller than DEFAULT_MIN_PUBLIC_GROUP_SIZE are suppressed.
    """
    filters = [Organization.is_active.is_(True)]
    if organization_id is not None:
        org_active = db.scalar(
            select(Organization.id).where(
                Organization.id == organization_id,
                Organization.is_active.is_(True),
            )
        )
        if org_active is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Organization was not found.",
            )
        filters.append(Issue.organization_id == organization_id)

    raw_total_issues = (
        db.scalar(
            select(func.count())
            .select_from(Issue)
            .join(Organization, Issue.organization_id == Organization.id)
            .where(*filters)
        )
        or 0
    )
    safe_total_issues, total_issues_suppressed = suppress_small_group_count(raw_total_issues)

    status_rows = db.execute(
        select(Issue.status, func.count().label("cnt"))
        .join(Organization, Issue.organization_id == Organization.id)
        .where(*filters)
        .group_by(Issue.status)
        .order_by(Issue.status.asc())
    ).all()
    by_status: list[PublicStatBucket] = []
    for row in status_rows:
        safe_cnt, suppressed = suppress_small_group_count(row.cnt)
        by_status.append(
            PublicStatBucket(
                key=row.status.value,
                label=row.status.value.replace("_", " ").title(),
                count=safe_cnt,
                is_suppressed=suppressed,
            )
        )

    category_rows = db.execute(
        select(
            Category.id,
            Category.organization_id,
            Category.name,
            Category.is_other,
            func.count().label("cnt"),
        )
        .join(Issue, Issue.category_id == Category.id)
        .join(Organization, Issue.organization_id == Organization.id)
        .where(*filters)
        .group_by(Category.id, Category.organization_id, Category.name, Category.is_other)
        .order_by(Category.is_other.asc(), Category.name.asc())
    ).all()
    by_category: list[PublicStatBucket] = []
    for row in category_rows:
        safe_cnt, suppressed = suppress_small_group_count(row.cnt)
        if row.is_other:
            label = "Other"
        elif suppressed and row.organization_id is not None and organization_id is None:
            label = "Suppressed Custom Category"
        else:
            label = row.name
        by_category.append(
            PublicStatBucket(
                key=str(row.id),
                label=label,
                count=safe_cnt,
                is_suppressed=suppressed,
            )
        )

    org_rows = db.execute(
        select(
            Organization.id,
            Organization.name,
            func.count().label("cnt"),
        )
        .join(Issue, Issue.organization_id == Organization.id)
        .where(*filters)
        .group_by(Organization.id, Organization.name)
        .order_by(Organization.name.asc())
    ).all()
    by_organization: list[PublicStatBucket] = []
    for row in org_rows:
        safe_cnt, suppressed = suppress_small_group_count(row.cnt)
        by_organization.append(
            PublicStatBucket(
                key=str(row.id),
                label=row.name,
                count=safe_cnt,
                is_suppressed=suppressed,
            )
        )

    return PublicStatsResponse(
        total_issues=safe_total_issues,
        total_issues_suppressed=total_issues_suppressed,
        min_group_threshold=DEFAULT_MIN_PUBLIC_GROUP_SIZE,
        by_status=by_status,
        by_category=by_category,
        by_organization=by_organization,
    )
