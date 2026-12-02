"""Pydantic v2 schemas for citizen issue reporting, private tracking, feedback, and reopens."""

from datetime import datetime
import uuid

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.enums import IssueStatus, ReopenReviewStatus


class CitizenIssueCreatePayload(BaseModel):
    """Validated form payload for creating a citizen issue report."""

    model_config = ConfigDict(extra="forbid")

    organization_id: uuid.UUID
    category_id: uuid.UUID
    custom_category_label: str | None = Field(default=None, max_length=120)
    title: str = Field(min_length=3, max_length=200)
    description: str = Field(min_length=10, max_length=5000)
    latitude: float = Field(ge=-90.0, le=90.0)
    longitude: float = Field(ge=-180.0, le=180.0)
    location_label: str | None = Field(default=None, max_length=255)

    @field_validator("title")
    @classmethod
    def validate_title(cls, v: str) -> str:
        cleaned = v.strip()
        if len(cleaned) < 3:
            raise ValueError("Issue title must be at least 3 characters long.")
        return cleaned

    @field_validator("description")
    @classmethod
    def validate_description(cls, v: str) -> str:
        cleaned = v.strip()
        if len(cleaned) < 10:
            raise ValueError("Issue description must be at least 10 characters long.")
        return cleaned

    @field_validator("custom_category_label", "location_label")
    @classmethod
    def clean_optional_text(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        return cleaned or None


class CitizenStatusHistoryItem(BaseModel):
    """Citizen-facing chronological status milestone (excludes internal staff IDs)."""

    old_status: str | None = None
    new_status: str
    note: str | None = None
    created_at: datetime


class DuplicateOriginalProgress(BaseModel):
    """
    Anonymized public progress of the linked canonical original issue.
    Exposes zero PII, private descriptions, photos, or exact coordinates of the original reporter.
    """

    tracking_code: str
    organization_name: str
    category_name: str
    department_name: str | None = None
    status: IssueStatus
    updated_at: datetime
    resolved_at: datetime | None = None
    status_milestones: list[CitizenStatusHistoryItem] = Field(default_factory=list)


class ResolutionFeedbackUpsertRequest(BaseModel):
    """Payload for submitting or updating single-record resolution feedback."""

    model_config = ConfigDict(extra="forbid")

    rating: int = Field(ge=1, le=5)
    is_satisfied: bool
    feedback_text: str | None = Field(default=None, max_length=2000)

    @field_validator("feedback_text")
    @classmethod
    def clean_feedback(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        return cleaned or None


class ResolutionFeedbackResponse(BaseModel):
    """Resolution feedback response (at most one record per citizen per issue)."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    issue_id: uuid.UUID
    rating: int
    is_satisfied: bool
    feedback_text: str | None = None
    created_at: datetime
    updated_at: datetime


class ReopenRequestCreate(BaseModel):
    """Citizen request to reopen a resolved issue."""

    model_config = ConfigDict(extra="forbid")

    reason: str = Field(min_length=10, max_length=2000)

    @field_validator("reason")
    @classmethod
    def validate_reason(cls, v: str) -> str:
        cleaned = v.strip()
        if len(cleaned) < 10:
            raise ValueError("Reopen reason must be at least 10 characters long.")
        return cleaned


class ReopenRequestCitizenResponse(BaseModel):
    """Citizen view of a reopen request (excludes internal moderator IDs)."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    issue_id: uuid.UUID
    reason: str
    review_status: ReopenReviewStatus
    review_note: str | None = None
    created_at: datetime
    reviewed_at: datetime | None = None


class CitizenIssueSummary(BaseModel):
    """Citizen private issue list item (never exposes filesystem paths)."""

    id: uuid.UUID
    tracking_code: str
    organization_id: uuid.UUID
    organization_name: str
    category_id: uuid.UUID
    category_name: str
    custom_category_label: str | None = None
    department_name: str | None = None
    title: str
    status: IssueStatus
    has_photo: bool
    has_resolution_proof: bool
    created_at: datetime
    updated_at: datetime
    resolved_at: datetime | None = None


class CitizenIssueListResponse(BaseModel):
    """Paginated citizen private issue list."""

    items: list[CitizenIssueSummary]
    total: int
    page: int
    page_size: int


class CitizenIssueDetail(CitizenIssueSummary):
    """Detailed private view for the citizen who reported the issue."""

    description: str
    latitude: float
    longitude: float
    location_label: str | None = None
    resolution_note: str | None = None
    status_history: list[CitizenStatusHistoryItem] = Field(default_factory=list)
    duplicate_of_progress: DuplicateOriginalProgress | None = None
    feedback: ResolutionFeedbackResponse | None = None
    reopen_requests: list[ReopenRequestCitizenResponse] = Field(default_factory=list)
