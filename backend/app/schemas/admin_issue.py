"""Pydantic v2 schemas for admin, moderator, and department-admin issue workflows."""

from datetime import datetime
from typing import Literal
import uuid

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.models.enums import DuplicateAction, IssueStatus, ReopenReviewStatus
from app.schemas.citizen import ResolutionFeedbackResponse


class IssueTriageRequest(BaseModel):
    """Moderator/Org-Admin triage action on a newly submitted issue."""

    model_config = ConfigDict(extra="forbid")

    action: Literal["under_review", "rejected"]
    note: str | None = Field(default=None, max_length=1000)

    @field_validator("note")
    @classmethod
    def clean_note(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        return cleaned or None

    @model_validator(mode="after")
    def require_note_on_reject(self) -> "IssueTriageRequest":
        if self.action == "rejected" and not self.note:
            raise ValueError("A reason note is required when rejecting an issue.")
        return self


class AssignDepartmentRequest(BaseModel):
    """Assign or reassign an issue to an active department within the same organization."""

    model_config = ConfigDict(extra="forbid")

    department_id: uuid.UUID
    note: str | None = Field(default=None, max_length=1000)

    @field_validator("note")
    @classmethod
    def clean_note(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        return cleaned or None


class UpdateIssueStatusRequest(BaseModel):
    """Update issue processing status along allowed transition paths."""

    model_config = ConfigDict(extra="forbid")

    status: IssueStatus
    note: str | None = Field(default=None, max_length=1000)

    @field_validator("note")
    @classmethod
    def clean_note(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        return cleaned or None


class MarkDuplicateRequest(BaseModel):
    """Link an issue to a canonical original issue in the same organization."""

    model_config = ConfigDict(extra="forbid")

    original_issue_id: uuid.UUID
    reason: str = Field(min_length=5, max_length=1000)

    @field_validator("reason")
    @classmethod
    def validate_reason(cls, v: str) -> str:
        cleaned = v.strip()
        if len(cleaned) < 5:
            raise ValueError("Duplicate reason must be at least 5 characters long.")
        return cleaned


class DuplicateHistoryItem(BaseModel):
    """Immutable audit record of duplicate markings."""

    id: uuid.UUID
    issue_id: uuid.UUID
    original_issue_id: uuid.UUID
    original_tracking_code: str
    marked_by_id: uuid.UUID
    marked_by_name: str
    action: DuplicateAction
    reason: str
    created_at: datetime


class AdminStatusHistoryItem(BaseModel):
    """Full status audit record visible to authorized organization/department staff."""

    id: uuid.UUID
    old_status: str | None = None
    new_status: str
    changed_by_id: uuid.UUID
    changed_by_name: str
    note: str | None = None
    created_at: datetime


class ReopenReviewRequest(BaseModel):
    """Moderator or Organization Admin decision on a citizen reopen request."""

    model_config = ConfigDict(extra="forbid")

    decision: Literal["approved", "rejected"]
    review_note: str | None = Field(default=None, max_length=1000)

    @field_validator("review_note")
    @classmethod
    def clean_review_note(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        return cleaned or None

    @model_validator(mode="after")
    def require_note_on_reject(self) -> "ReopenReviewRequest":
        if self.decision == "rejected" and not self.review_note:
            raise ValueError("A review_note is required when rejecting a reopen request.")
        return self


class ReopenRequestAdminResponse(BaseModel):
    """Admin/Moderator view of a citizen reopen request."""

    id: uuid.UUID
    issue_id: uuid.UUID
    issue_tracking_code: str
    organization_id: uuid.UUID
    requested_by_id: uuid.UUID
    reason: str
    review_status: ReopenReviewStatus
    reviewed_by_id: uuid.UUID | None = None
    review_note: str | None = None
    created_at: datetime
    reviewed_at: datetime | None = None


class ReopenRequestListResponse(BaseModel):
    """Paginated reopen request queue for moderators/org admins."""

    items: list[ReopenRequestAdminResponse]
    total: int
    page: int
    page_size: int


class AdminIssueSummary(BaseModel):
    """Scoped issue summary for staff queues (excludes filesystem paths)."""

    id: uuid.UUID
    tracking_code: str
    organization_id: uuid.UUID
    organization_name: str
    category_id: uuid.UUID
    category_name: str
    custom_category_label: str | None = None
    department_id: uuid.UUID | None = None
    department_name: str | None = None
    duplicate_of_id: uuid.UUID | None = None
    title: str
    status: IssueStatus
    has_photo: bool
    has_resolution_proof: bool
    created_at: datetime
    updated_at: datetime
    resolved_at: datetime | None = None


class AdminIssueListResponse(BaseModel):
    """Paginated staff issue list."""

    items: list[AdminIssueSummary]
    total: int
    page: int
    page_size: int


class AdminIssueDetail(AdminIssueSummary):
    """Scoped full issue view for authorized org/dept staff (excludes file paths & password_hash)."""

    description: str
    latitude: float
    longitude: float
    location_label: str | None = None
    reporter_name: str
    reporter_email: str
    reporter_phone: str
    resolution_note: str | None = None
    status_history: list[AdminStatusHistoryItem] = Field(default_factory=list)
    duplicate_history: list[DuplicateHistoryItem] = Field(default_factory=list)
    feedback: ResolutionFeedbackResponse | None = None
    reopen_requests: list[ReopenRequestAdminResponse] = Field(default_factory=list)
