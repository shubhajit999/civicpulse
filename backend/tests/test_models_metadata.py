"""Unit tests for ORM schema metadata, constraints, RBAC seed mappings, and Argon2 hashing."""

from sqlalchemy import CheckConstraint, UniqueConstraint

import app.models  # noqa: F401
from app.core.security import hash_password, verify_password
from app.database import Base
from app.models import RoleName
from app.scripts.seed_rbac import (
    DEFAULT_GLOBAL_CATEGORIES,
    PERMISSION_DEFINITIONS,
    ROLE_DEFINITIONS,
    ROLE_PERMISSION_MAP,
)


def test_all_expected_tables_registered() -> None:
    expected = {
        "users",
        "roles",
        "permissions",
        "role_permissions",
        "user_memberships",
        "organizations",
        "departments",
        "categories",
        "issues",
        "issue_status_history",
        "issue_duplicate_history",
        "issue_resolution_feedback",
        "issue_reopen_requests",
        "admin_invitations",
        "password_reset_otps",
    }
    assert set(Base.metadata.tables.keys()) == expected


def test_users_table_has_no_organization_id_or_role_column() -> None:
    user_columns = set(Base.metadata.tables["users"].columns.keys())
    assert "organization_id" not in user_columns
    assert "role" not in user_columns
    assert "role_id" not in user_columns


def test_resolution_feedback_has_unique_issue_citizen_constraint() -> None:
    feedback_table = Base.metadata.tables["issue_resolution_feedback"]
    unique_names = {
        c.name for c in feedback_table.constraints if isinstance(c, UniqueConstraint)
    }
    assert "uq_feedback_issue_citizen" in unique_names


def test_issue_and_duplicate_history_check_constraints_present() -> None:
    issues_table = Base.metadata.tables["issues"]
    dup_history_table = Base.metadata.tables["issue_duplicate_history"]
    reopen_table = Base.metadata.tables["issue_reopen_requests"]

    issue_checks = {c.name for c in issues_table.constraints if isinstance(c, CheckConstraint)}
    dup_checks = {c.name for c in dup_history_table.constraints if isinstance(c, CheckConstraint)}
    reopen_checks = {c.name for c in reopen_table.constraints if isinstance(c, CheckConstraint)}

    assert "ck_issue_no_self_duplicate" in issue_checks
    assert "ck_issue_duplicate_status_consistency" in issue_checks
    assert "ck_duplicate_history_not_self" in dup_checks
    assert "ck_reopen_review_audit_consistency" in reopen_checks


def test_rbac_seed_definitions_are_consistent() -> None:
    defined_roles = {r[0] for r in ROLE_DEFINITIONS}
    assert defined_roles == set(RoleName)
    assert set(ROLE_PERMISSION_MAP.keys()) == set(RoleName)

    defined_codes = {p[0] for p in PERMISSION_DEFINITIONS}
    for role_name, codes in ROLE_PERMISSION_MAP.items():
        assert set(codes).issubset(defined_codes), f"Unknown permission in {role_name}"

    other_categories = [c for c in DEFAULT_GLOBAL_CATEGORIES if c[2] is True]
    assert len(other_categories) == 1
    assert other_categories[0][0] == "Other"


def test_argon2_password_hashing_roundtrip() -> None:
    pw = "CivicPulseLocal#2026"
    hashed = hash_password(pw)
    assert hashed.startswith("$argon2id$")
    assert verify_password(pw, hashed) is True
    assert verify_password("WrongPassword", hashed) is False


def test_mappers_configure_without_ambiguous_foreign_keys() -> None:
    from sqlalchemy.orm import configure_mappers

    configure_mappers()


def test_composite_department_foreign_keys_preserved() -> None:
    from sqlalchemy import ForeignKeyConstraint

    expected_composite_fks = {
        "admin_invitations": "fk_invite_dept_org",
        "user_memberships": "fk_membership_dept_org",
        "issues": "fk_issue_dept_org",
    }
    for table_name, fk_name in expected_composite_fks.items():
        table = Base.metadata.tables[table_name]
        fk_names = {
            c.name for c in table.constraints if isinstance(c, ForeignKeyConstraint)
        }
        assert fk_name in fk_names

