"""Pydantic v2 schemas for strictly anonymized public endpoints (zero PII)."""

from datetime import date
import uuid

from pydantic import BaseModel, ConfigDict

from app.models.enums import IssueStatus, OrganizationType


class PublicOrganizationItem(BaseModel):
    """Public organization listing item."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    slug: str
    type: OrganizationType
    center_lat: float
    center_lng: float


class PublicCategoryItem(BaseModel):
    """Public category option available when viewing or submitting issues for an org."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    organization_id: uuid.UUID | None = None
    name: str
    is_other: bool


class PublicIssueSummary(BaseModel):
    """
    Strictly anonymized public issue summary.
    Excludes tracking_code, internal issue/reporter IDs, titles, descriptions,
    contact details, media paths, and exact GPS coordinates.
    """

    organization_id: uuid.UUID
    organization_name: str
    organization_type: OrganizationType
    category_name: str
    status: IssueStatus
    approx_latitude: float
    approx_longitude: float
    created_date: date
    resolved_date: date | None = None


class PublicIssueListResponse(BaseModel):
    """Paginated anonymized public issue summaries."""

    items: list[PublicIssueSummary]
    total: int
    page: int
    page_size: int


class PublicStatBucket(BaseModel):
    """Aggregated statistics bucket with small-group privacy suppression."""

    key: str
    label: str
    count: int | None = None
    is_suppressed: bool = False


class PublicStatsResponse(BaseModel):
    """Public platform or organization statistics with small-cell suppression."""

    total_issues: int | None = None
    total_issues_suppressed: bool = False
    min_group_threshold: int
    by_status: list[PublicStatBucket]
    by_category: list[PublicStatBucket]
    by_organization: list[PublicStatBucket]
