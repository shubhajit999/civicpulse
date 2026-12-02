"""Organization, Department, and Category ORM models."""

from datetime import datetime
import uuid

from sqlalchemy import (
    Boolean,
    DateTime,
    Enum,
    Float,
    ForeignKey,
    Index,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base
from app.models.enums import OrganizationType


def _enum_values(enum_cls: type) -> list[str]:
    return [member.value for member in enum_cls]


class Organization(Base):
    """Multi-tenant organization (college, university, municipality)."""

    __tablename__ = "organizations"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    slug: Mapped[str] = mapped_column(String(120), unique=True, index=True, nullable=False)
    type: Mapped[OrganizationType] = mapped_column(
        Enum(OrganizationType, name="organization_type_enum", values_callable=_enum_values),
        nullable=False,
    )
    center_lat: Mapped[float] = mapped_column(Float, nullable=False)
    center_lng: Mapped[float] = mapped_column(Float, nullable=False)
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        default=True,
        server_default=text("true"),
        nullable=False,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    departments: Mapped[list["Department"]] = relationship(
        back_populates="organization",
        cascade="all, delete-orphan",
    )
    categories: Mapped[list["Category"]] = relationship(
        back_populates="organization",
        cascade="all, delete-orphan",
    )
    memberships: Mapped[list["UserMembership"]] = relationship(
        back_populates="organization",
        overlaps="department",
    )
    issues: Mapped[list["Issue"]] = relationship(back_populates="organization")


class Department(Base):
    """Organization-owned operational department."""

    __tablename__ = "departments"
    __table_args__ = (
        UniqueConstraint("organization_id", "name", name="uq_department_org_name"),
        UniqueConstraint("id", "organization_id", name="uq_department_id_org"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    organization_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        default=True,
        server_default=text("true"),
        nullable=False,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    organization: Mapped["Organization"] = relationship(back_populates="departments")
    memberships: Mapped[list["UserMembership"]] = relationship(
        back_populates="department",
        foreign_keys="UserMembership.department_id",
        primaryjoin="Department.id == UserMembership.department_id",
        overlaps="memberships,organization",
    )
    issues: Mapped[list["Issue"]] = relationship(
        back_populates="department",
        foreign_keys="Issue.department_id",
        primaryjoin="Department.id == Issue.department_id",
        overlaps="organization",
    )


class Category(Base):
    """Global (organization_id=NULL) or organization-specific issue category."""

    __tablename__ = "categories"
    __table_args__ = (
        Index(
            "uq_category_global_name_lower",
            text("lower(name)"),
            unique=True,
            postgresql_where=text("organization_id IS NULL"),
        ),
        Index(
            "uq_category_org_name_lower",
            "organization_id",
            text("lower(name)"),
            unique=True,
            postgresql_where=text("organization_id IS NOT NULL"),
        ),
        UniqueConstraint("id", "organization_id", name="uq_category_id_org"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    organization_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_other: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
        server_default=text("false"),
        nullable=False,
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        default=True,
        server_default=text("true"),
        nullable=False,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    organization: Mapped["Organization | None"] = relationship(back_populates="categories")
    issues: Mapped[list["Issue"]] = relationship(back_populates="category")
