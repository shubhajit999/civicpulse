"""Pydantic v2 schemas for authentication, user context, and admin invitations."""

from datetime import datetime
import re
from typing import Literal
import uuid

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

from app.models.enums import RoleName, RoleScope

_PHONE_PATTERN = re.compile(r"^[+\d\s().-]{7,30}$")
_INVITABLE_ROLES = frozenset(
    {
        RoleName.ORGANIZATION_ADMIN,
        RoleName.DEPARTMENT_ADMIN,
        RoleName.MODERATOR,
    }
)


def _clean_non_empty(value: str, field_label: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError(f"{field_label} cannot be blank.")
    return cleaned


def _validate_phone(value: str) -> str:
    cleaned = value.strip()
    if not _PHONE_PATTERN.match(cleaned):
        raise ValueError("Phone number contains invalid characters.")
    digits_only = re.sub(r"\D", "", cleaned)
    if len(digits_only) < 7 or len(digits_only) > 15:
        raise ValueError("Phone number must contain between 7 and 15 digits.")
    return cleaned


def _validate_password_not_blank(value: str) -> str:
    if not value.strip():
        raise ValueError("Password cannot be blank or whitespace only.")
    return value


class CitizenRegisterRequest(BaseModel):
    """Public registration payload strictly restricted to citizen signups."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    phone_number: str = Field(min_length=7, max_length=30)
    password: str = Field(min_length=8, max_length=128)

    @field_validator("name")
    @classmethod
    def validate_name(cls, v: str) -> str:
        cleaned = _clean_non_empty(v, "Name")
        if len(cleaned) < 2:
            raise ValueError("Name must be at least 2 characters long.")
        return cleaned

    @field_validator("email")
    @classmethod
    def normalize_email(cls, v: EmailStr) -> str:
        return str(v).strip().lower()

    @field_validator("phone_number")
    @classmethod
    def validate_phone_number(cls, v: str) -> str:
        return _validate_phone(v)

    @field_validator("password")
    @classmethod
    def validate_password(cls, v: str) -> str:
        return _validate_password_not_blank(v)


class LoginRequest(BaseModel):
    """Credentials payload for JWT login."""

    model_config = ConfigDict(extra="forbid")

    email: EmailStr
    password: str = Field(min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, v: EmailStr) -> str:
        return str(v).strip().lower()


class TokenResponse(BaseModel):
    """JWT bearer token response."""

    access_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: int = Field(gt=0)


class MembershipSummary(BaseModel):
    """Public-safe membership summary attached to the authenticated user context."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    role: RoleName
    scope: RoleScope
    organization_id: uuid.UUID | None = None
    organization_name: str | None = None
    department_id: uuid.UUID | None = None
    department_name: str | None = None
    is_active: bool
    permissions: list[str] = Field(default_factory=list)


class CurrentUserResponse(BaseModel):
    """Authenticated user profile and scoped memberships (excludes password_hash)."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    email: EmailStr
    phone_number: str
    is_active: bool
    created_at: datetime
    memberships: list[MembershipSummary] = Field(default_factory=list)


class InviteCreateRequest(BaseModel):
    """Request payload for creating a scoped admin or moderator invitation."""

    model_config = ConfigDict(extra="forbid")

    email: EmailStr
    role: RoleName
    organization_id: uuid.UUID
    department_id: uuid.UUID | None = None
    expires_in_hours: int = Field(default=48, ge=1, le=168)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, v: EmailStr) -> str:
        return str(v).strip().lower()

    @model_validator(mode="after")
    def validate_role_and_department_scope(self) -> "InviteCreateRequest":
        if self.role not in _INVITABLE_ROLES:
            raise ValueError(
                "Only organization_admin, department_admin, and moderator roles can be invited."
            )
        if self.role == RoleName.DEPARTMENT_ADMIN and self.department_id is None:
            raise ValueError("department_id is required when inviting a department_admin.")
        if self.role != RoleName.DEPARTMENT_ADMIN and self.department_id is not None:
            raise ValueError(
                "department_id must not be set unless inviting a department_admin."
            )
        return self


class InviteSummaryResponse(BaseModel):
    """Invitation metadata for list/view endpoints (never exposes token_hash or raw token)."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: EmailStr
    role: RoleName
    organization_id: uuid.UUID | None = None
    organization_name: str | None = None
    department_id: uuid.UUID | None = None
    department_name: str | None = None
    invited_by_id: uuid.UUID
    expires_at: datetime
    accepted_at: datetime | None = None
    revoked_at: datetime | None = None
    created_at: datetime


class InviteCreateResponse(InviteSummaryResponse):
    """One-time creation response exposing the raw invite_token for local sharing."""

    invite_token: str


class AcceptInviteRequest(BaseModel):
    """Payload submitted by an invitee to activate an admin or moderator account."""

    model_config = ConfigDict(extra="forbid")

    token: str = Field(min_length=16, max_length=256)
    name: str = Field(min_length=2, max_length=120)
    phone_number: str = Field(min_length=7, max_length=30)
    password: str = Field(min_length=10, max_length=128)

    @field_validator("token")
    @classmethod
    def clean_token(cls, v: str) -> str:
        cleaned = _clean_non_empty(v, "Token")
        if len(cleaned) < 16:
            raise ValueError("Invitation token is invalid.")
        return cleaned

    @field_validator("name")
    @classmethod
    def validate_name(cls, v: str) -> str:
        cleaned = _clean_non_empty(v, "Name")
        if len(cleaned) < 2:
            raise ValueError("Name must be at least 2 characters long.")
        return cleaned

    @field_validator("phone_number")
    @classmethod
    def validate_phone_number(cls, v: str) -> str:
        return _validate_phone(v)

    @field_validator("password")
    @classmethod
    def validate_password(cls, v: str) -> str:
        return _validate_password_not_blank(v)
