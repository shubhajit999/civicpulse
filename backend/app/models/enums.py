"""Domain enums shared across ORM models and validation layers."""

from enum import Enum


class RoleName(str, Enum):
    """Supported CivicPulse RBAC role identifiers."""

    PLATFORM_SUPER_ADMIN = "platform_super_admin"
    ORGANIZATION_ADMIN = "organization_admin"
    DEPARTMENT_ADMIN = "department_admin"
    MODERATOR = "moderator"
    CITIZEN = "citizen"


class RoleScope(str, Enum):
    """Authorization scope level for a role."""

    PLATFORM = "platform"
    ORGANIZATION = "organization"
    DEPARTMENT = "department"


class OrganizationType(str, Enum):
    """Supported organization categories."""

    COLLEGE = "college"
    UNIVERSITY = "university"
    MUNICIPALITY = "municipality"
    OTHER = "other"


class IssueStatus(str, Enum):
    """Lifecycle states for reported issues."""

    SUBMITTED = "submitted"
    UNDER_REVIEW = "under_review"
    ASSIGNED = "assigned"
    IN_PROGRESS = "in_progress"
    RESOLVED = "resolved"
    REJECTED = "rejected"
    DUPLICATE = "duplicate"


class DuplicateAction(str, Enum):
    """Audit actions recorded in issue duplicate history."""

    MARKED_DUPLICATE = "marked_duplicate"
    RELINKED = "relinked"
    UNMARKED = "unmarked"


class ReopenReviewStatus(str, Enum):
    """Moderation status for citizen reopen requests."""

    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"
