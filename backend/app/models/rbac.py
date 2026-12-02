"""RBAC models: Role, Permission, RolePermission, and UserMembership."""

from datetime import datetime
import uuid

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Enum,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    SmallInteger,
    String,
    Text,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base
from app.models.enums import RoleName, RoleScope


def _enum_values(enum_cls: type) -> list[str]:
    return [member.value for member in enum_cls]


class Role(Base):
    """Named RBAC role with a defined authorization scope."""

    __tablename__ = "roles"

    id: Mapped[int] = mapped_column(SmallInteger, primary_key=True, autoincrement=True)
    name: Mapped[RoleName] = mapped_column(
        Enum(RoleName, name="role_name_enum", values_callable=_enum_values),
        unique=True,
        nullable=False,
    )
    scope: Mapped[RoleScope] = mapped_column(
        Enum(RoleScope, name="role_scope_enum", values_callable=_enum_values),
        nullable=False,
    )
    description: Mapped[str | None] = mapped_column(Text, nullable=True)

    role_permissions: Mapped[list["RolePermission"]] = relationship(
        back_populates="role",
        cascade="all, delete-orphan",
    )
    memberships: Mapped[list["UserMembership"]] = relationship(back_populates="role")


class Permission(Base):
    """Granular capability identifier assigned to roles."""

    __tablename__ = "permissions"

    id: Mapped[int] = mapped_column(SmallInteger, primary_key=True, autoincrement=True)
    code: Mapped[str] = mapped_column(String(100), unique=True, nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)

    role_permissions: Mapped[list["RolePermission"]] = relationship(
        back_populates="permission",
        cascade="all, delete-orphan",
    )


class RolePermission(Base):
    """Many-to-many join table mapping roles to permissions."""

    __tablename__ = "role_permissions"

    role_id: Mapped[int] = mapped_column(
        SmallInteger,
        ForeignKey("roles.id", ondelete="CASCADE"),
        primary_key=True,
    )
    permission_id: Mapped[int] = mapped_column(
        SmallInteger,
        ForeignKey("permissions.id", ondelete="CASCADE"),
        primary_key=True,
    )

    role: Mapped["Role"] = relationship(back_populates="role_permissions")
    permission: Mapped["Permission"] = relationship(back_populates="role_permissions")


class UserMembership(Base):
    """Scoped assignment linking a user to a role, optional organization, and optional department."""

    __tablename__ = "user_memberships"
    __table_args__ = (
        ForeignKeyConstraint(
            ["department_id", "organization_id"],
            ["departments.id", "departments.organization_id"],
            ondelete="CASCADE",
            name="fk_membership_dept_org",
        ),
        CheckConstraint(
            "department_id IS NULL OR organization_id IS NOT NULL",
            name="ck_membership_dept_requires_org",
        ),
        Index(
            "uq_membership_platform_role",
            "user_id",
            "role_id",
            unique=True,
            postgresql_where=text("organization_id IS NULL"),
        ),
        Index(
            "uq_membership_org_role",
            "user_id",
            "role_id",
            "organization_id",
            unique=True,
            postgresql_where=text("organization_id IS NOT NULL AND department_id IS NULL"),
        ),
        Index(
            "uq_membership_dept_role",
            "user_id",
            "role_id",
            "organization_id",
            "department_id",
            unique=True,
            postgresql_where=text("department_id IS NOT NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    role_id: Mapped[int] = mapped_column(
        SmallInteger,
        ForeignKey("roles.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    organization_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    department_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("departments.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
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

    user: Mapped["User"] = relationship(back_populates="memberships")
    role: Mapped["Role"] = relationship(back_populates="memberships")
    organization: Mapped["Organization | None"] = relationship(back_populates="memberships")
    department: Mapped["Department | None"] = relationship(
        back_populates="memberships",
        foreign_keys=[department_id],
        primaryjoin="UserMembership.department_id == Department.id",
        overlaps="organization",
    )
