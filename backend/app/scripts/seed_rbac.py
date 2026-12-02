"""Idempotent CLI seeder for RBAC roles, permissions, mappings, and global categories."""

import logging

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database import get_session_factory
from app.models import Category, Permission, Role, RoleName, RolePermission, RoleScope

logger = logging.getLogger(__name__)

ROLE_DEFINITIONS: list[tuple[RoleName, RoleScope, str]] = [
    (
        RoleName.PLATFORM_SUPER_ADMIN,
        RoleScope.PLATFORM,
        "Platform-wide administrator managing organizations, global categories, and org admin invites.",
    ),
    (
        RoleName.ORGANIZATION_ADMIN,
        RoleScope.ORGANIZATION,
        "Organization administrator managing departments, custom categories, staff invites, and org issues.",
    ),
    (
        RoleName.DEPARTMENT_ADMIN,
        RoleScope.DEPARTMENT,
        "Department administrator handling issues assigned strictly to their own department.",
    ),
    (
        RoleName.MODERATOR,
        RoleScope.ORGANIZATION,
        "Organization moderator triaging issues, assigning departments, linking duplicates, and reviewing reopens.",
    ),
    (
        RoleName.CITIZEN,
        RoleScope.PLATFORM,
        "Registered citizen able to report issues to any active organization and track own submissions.",
    ),
]

PERMISSION_DEFINITIONS: list[tuple[str, str]] = [
    ("org:create", "Create new organizations on the platform."),
    ("org:manage", "Update organization metadata and active status."),
    ("category:manage_global", "Create and manage global issue categories."),
    ("category:manage_org", "Create and manage organization-specific custom categories."),
    ("dept:manage", "Create and manage departments within an organization."),
    ("invite:create_org_admin", "Create invitations for organization admins."),
    ("invite:create_org_staff", "Create invitations for org admins, department admins, and moderators."),
    ("issue:create", "Submit new issue reports to any active organization."),
    ("issue:view_own", "View and track own submitted issue reports and private media."),
    ("issue:feedback", "Submit or update resolution feedback on own resolved issues."),
    ("issue:request_reopen", "Submit a reopen request on own resolved issues."),
    ("issue:view_org", "View all issues belonging to the scoped organization."),
    ("issue:view_dept", "View issues assigned strictly to the scoped department."),
    ("issue:triage", "Triage incoming issues (under review / reject)."),
    ("issue:assign_dept", "Assign or reassign an issue to an organization department."),
    ("issue:mark_duplicate", "Confirm duplicate issues and link to a canonical original issue."),
    ("issue:update_status", "Update issue processing status within authorized scope."),
    ("issue:resolve", "Upload resolution proof and mark an issue as resolved."),
    ("issue:review_reopen", "Approve or reject citizen reopen requests."),
]

ROLE_PERMISSION_MAP: dict[RoleName, list[str]] = {
    RoleName.PLATFORM_SUPER_ADMIN: [
        "org:create",
        "org:manage",
        "category:manage_global",
        "invite:create_org_admin",
    ],
    RoleName.ORGANIZATION_ADMIN: [
        "category:manage_org",
        "dept:manage",
        "invite:create_org_staff",
        "issue:view_org",
        "issue:triage",
        "issue:assign_dept",
        "issue:mark_duplicate",
        "issue:update_status",
        "issue:resolve",
        "issue:review_reopen",
    ],
    RoleName.DEPARTMENT_ADMIN: [
        "issue:view_dept",
        "issue:update_status",
        "issue:resolve",
    ],
    RoleName.MODERATOR: [
        "issue:view_org",
        "issue:triage",
        "issue:assign_dept",
        "issue:mark_duplicate",
        "issue:review_reopen",
    ],
    RoleName.CITIZEN: [
        "issue:create",
        "issue:view_own",
        "issue:feedback",
        "issue:request_reopen",
    ],
}

DEFAULT_GLOBAL_CATEGORIES: list[tuple[str, str, bool]] = [
    ("Roads & Infrastructure", "Potholes, sidewalks, signage, and structural maintenance.", False),
    ("Water & Drainage", "Water supply leaks, clogged drains, and flooding.", False),
    ("Electricity & Streetlights", "Power outages, broken streetlights, and electrical hazards.", False),
    ("Sanitation & Waste", "Garbage collection, overflowing bins, and cleanliness.", False),
    ("Campus & Public Facilities", "Classrooms, restrooms, parks, and shared public amenities.", False),
    ("Safety & Security", "Unsafe areas, broken locks/gates, and public safety hazards.", False),
    ("Other", "General issues not covered by existing categories.", True),
]


def seed_defaults(db: Session) -> dict[str, int]:
    """Idempotently seed roles, permissions, mappings, and global categories."""
    created_counts = {"roles": 0, "permissions": 0, "role_permissions": 0, "categories": 0}

    roles_by_name: dict[RoleName, Role] = {}
    for role_name, scope, description in ROLE_DEFINITIONS:
        role = db.scalar(select(Role).where(Role.name == role_name))
        if role is None:
            role = Role(name=role_name, scope=scope, description=description)
            db.add(role)
            db.flush()
            created_counts["roles"] += 1
        roles_by_name[role_name] = role

    perms_by_code: dict[str, Permission] = {}
    for code, description in PERMISSION_DEFINITIONS:
        perm = db.scalar(select(Permission).where(Permission.code == code))
        if perm is None:
            perm = Permission(code=code, description=description)
            db.add(perm)
            db.flush()
            created_counts["permissions"] += 1
        perms_by_code[code] = perm

    for role_name, perm_codes in ROLE_PERMISSION_MAP.items():
        role = roles_by_name[role_name]
        for code in perm_codes:
            perm = perms_by_code[code]
            existing_link = db.scalar(
                select(RolePermission).where(
                    RolePermission.role_id == role.id,
                    RolePermission.permission_id == perm.id,
                )
            )
            if existing_link is None:
                db.add(RolePermission(role_id=role.id, permission_id=perm.id))
                created_counts["role_permissions"] += 1

    for name, description, is_other in DEFAULT_GLOBAL_CATEGORIES:
        existing_cat = db.scalar(
            select(Category).where(
                Category.organization_id.is_(None),
                func.lower(Category.name) == name.lower(),
            )
        )
        if existing_cat is None:
            db.add(
                Category(
                    organization_id=None,
                    name=name,
                    description=description,
                    is_other=is_other,
                    is_active=True,
                )
            )
            created_counts["categories"] += 1

    db.commit()
    return created_counts


def main() -> None:
    """CLI entrypoint: `python -m app.scripts.seed_rbac`."""
    session_factory = get_session_factory()
    with session_factory() as db:
        counts = seed_defaults(db)
    print(f"RBAC & global category seeding complete. Created: {counts}")


if __name__ == "__main__":
    main()
