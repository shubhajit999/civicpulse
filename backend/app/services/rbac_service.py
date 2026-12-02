"""Centralized RBAC membership resolution and scope-aware authorization helpers."""

from dataclasses import dataclass
import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload, selectinload

from app.models import Role, RoleName, RolePermission, RoleScope, User, UserMembership


@dataclass(frozen=True)
class ScopedMembership:
    """Immutable snapshot of one active user membership and its effective permissions."""

    id: uuid.UUID
    role: RoleName
    scope: RoleScope
    organization_id: uuid.UUID | None
    organization_name: str | None
    department_id: uuid.UUID | None
    department_name: str | None
    is_active: bool
    permissions: frozenset[str]


@dataclass(frozen=True)
class AuthPrincipal:
    """Authenticated user paired with all currently active, valid memberships."""

    user: User
    memberships: tuple[ScopedMembership, ...]

    @property
    def user_id(self) -> uuid.UUID:
        return self.user.id

    def has_platform_permission(self, permission_code: str) -> bool:
        """Return True if an active platform-scoped membership grants permission_code."""
        return any(
            m.is_active
            and m.scope == RoleScope.PLATFORM
            and m.organization_id is None
            and m.department_id is None
            and permission_code in m.permissions
            for m in self.memberships
        )

    def has_org_permission(self, organization_id: uuid.UUID, permission_code: str) -> bool:
        """Return True if an active org-scoped membership for organization_id grants permission_code."""
        return any(
            m.is_active
            and m.scope == RoleScope.ORGANIZATION
            and m.organization_id == organization_id
            and m.department_id is None
            and permission_code in m.permissions
            for m in self.memberships
        )

    def has_dept_permission(
        self,
        organization_id: uuid.UUID,
        department_id: uuid.UUID,
        permission_code: str,
    ) -> bool:
        """Return True if an active dept-scoped membership for (org_id, dept_id) grants permission_code."""
        return any(
            m.is_active
            and m.scope == RoleScope.DEPARTMENT
            and m.organization_id == organization_id
            and m.department_id == department_id
            and permission_code in m.permissions
            for m in self.memberships
        )

    def authorize_issue_scope(
        self,
        *,
        organization_id: uuid.UUID,
        department_id: uuid.UUID | None,
        permission_code: str,
    ) -> bool:
        """
        Enforce strict object-level authorization for issue resources:
        - organization_admin and moderator: allowed within their own organization.
        - department_admin: allowed only when department_id is assigned and matches both
          organization_id and department_id (never unassigned or other departments).
        """
        if self.has_org_permission(organization_id, permission_code):
            return True

        if department_id is not None and self.has_dept_permission(
            organization_id,
            department_id,
            permission_code,
        ):
            return True

        return False

    def authorized_org_ids(self, permission_code: str) -> set[uuid.UUID]:
        """Return organization IDs where the principal holds org-scoped permission_code."""
        return {
            m.organization_id
            for m in self.memberships
            if (
                m.is_active
                and m.scope == RoleScope.ORGANIZATION
                and m.organization_id is not None
                and m.department_id is None
                and permission_code in m.permissions
            )
        }

    def authorized_dept_pairs(self, permission_code: str) -> set[tuple[uuid.UUID, uuid.UUID]]:
        """Return (organization_id, department_id) pairs for dept-scoped permission_code."""
        return {
            (m.organization_id, m.department_id)
            for m in self.memberships
            if (
                m.is_active
                and m.scope == RoleScope.DEPARTMENT
                and m.organization_id is not None
                and m.department_id is not None
                and permission_code in m.permissions
            )
        }


def _is_membership_valid_and_active(membership: UserMembership) -> bool:
    """Ensure membership, role scope, and linked organization/department are active and consistent."""
    if not membership.is_active or membership.role is None:
        return False

    scope = membership.role.scope
    if scope == RoleScope.PLATFORM:
        return membership.organization_id is None and membership.department_id is None

    if scope == RoleScope.ORGANIZATION:
        if membership.organization_id is None or membership.department_id is not None:
            return False
        org = membership.organization
        return org is not None and bool(org.is_active)

    if scope == RoleScope.DEPARTMENT:
        if membership.organization_id is None or membership.department_id is None:
            return False
        org = membership.organization
        dept = membership.department
        return (
            org is not None
            and bool(org.is_active)
            and dept is not None
            and bool(dept.is_active)
            and dept.organization_id == membership.organization_id
        )

    return False


def load_auth_principal(db: Session, user_id: uuid.UUID) -> AuthPrincipal | None:
    """Load an active User and resolve all active, scope-valid memberships from PostgreSQL."""
    user = db.scalar(
        select(User).where(User.id == user_id, User.is_active.is_(True))
    )
    if user is None:
        return None

    stmt = (
        select(UserMembership)
        .where(
            UserMembership.user_id == user.id,
            UserMembership.is_active.is_(True),
        )
        .options(
            joinedload(UserMembership.role)
            .selectinload(Role.role_permissions)
            .joinedload(RolePermission.permission),
            joinedload(UserMembership.organization),
            joinedload(UserMembership.department),
        )
    )
    raw_memberships = db.scalars(stmt).unique().all()

    resolved: list[ScopedMembership] = []
    for membership in raw_memberships:
        if not _is_membership_valid_and_active(membership):
            continue

        perm_codes = frozenset(
            rp.permission.code
            for rp in membership.role.role_permissions
            if rp.permission is not None
        )
        resolved.append(
            ScopedMembership(
                id=membership.id,
                role=membership.role.name,
                scope=membership.role.scope,
                organization_id=membership.organization_id,
                organization_name=membership.organization.name if membership.organization else None,
                department_id=membership.department_id,
                department_name=membership.department.name if membership.department else None,
                is_active=membership.is_active,
                permissions=perm_codes,
            )
        )

    return AuthPrincipal(user=user, memberships=tuple(resolved))
