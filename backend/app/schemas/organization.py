"""Pydantic v2 schemas for Organization and Department resources."""

from datetime import datetime
import re
import uuid

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.enums import OrganizationType

_SLUG_PATTERN = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")


class OrganizationCreateRequest(BaseModel):
    """Payload for creating a multi-tenant organization."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=2, max_length=200)
    slug: str = Field(min_length=2, max_length=120)
    type: OrganizationType
    center_lat: float = Field(ge=-90.0, le=90.0)
    center_lng: float = Field(ge=-180.0, le=180.0)

    @field_validator("name")
    @classmethod
    def validate_name(cls, v: str) -> str:
        cleaned = v.strip()
        if len(cleaned) < 2:
            raise ValueError("Organization name must be at least 2 characters long.")
        return cleaned

    @field_validator("slug")
    @classmethod
    def validate_slug(cls, v: str) -> str:
        cleaned = v.strip().lower()
        if not _SLUG_PATTERN.match(cleaned):
            raise ValueError(
                "Slug must contain only lowercase letters, numbers, and single hyphens."
            )
        return cleaned


class OrganizationResponse(BaseModel):
    """Serialized organization representation."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    slug: str
    type: OrganizationType
    center_lat: float
    center_lng: float
    is_active: bool
    created_at: datetime


class DepartmentCreateRequest(BaseModel):
    """Payload for creating an organization-scoped department."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=2, max_length=150)

    @field_validator("name")
    @classmethod
    def validate_name(cls, v: str) -> str:
        cleaned = v.strip()
        if len(cleaned) < 2:
            raise ValueError("Department name must be at least 2 characters long.")
        return cleaned


class DepartmentResponse(BaseModel):
    """Serialized department representation."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    organization_id: uuid.UUID
    name: str
    is_active: bool
    created_at: datetime
