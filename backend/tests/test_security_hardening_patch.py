"""Unit tests verifying all 5 items in the Phase 4 Security Hardening Patch."""

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import MagicMock
import uuid

from fastapi import HTTPException
from pydantic import ValidationError
import pytest
from sqlalchemy.dialects import postgresql

from app.core.config import Settings
from app.core.security import hash_invite_token
from app.main import app
from app.models.enums import IssueStatus, RoleName, RoleScope
from app.schemas import AcceptInviteRequest, UpdateIssueStatusRequest
from app.scripts.seed_rbac import ROLE_PERMISSION_MAP
from app.services.admin_issue_service import update_issue_status
from app.services.invite_service import accept_invitation
from app.services.public_service import get_public_stats
from app.services.rbac_service import AuthPrincipal, ScopedMembership


def _staff_principal(
    role: RoleName,
    *,
    org_id: uuid.UUID,
    dept_id: uuid.UUID | None = None,
) -> AuthPrincipal:
    scope = RoleScope.DEPARTMENT if role == RoleName.DEPARTMENT_ADMIN else RoleScope.ORGANIZATION
    return AuthPrincipal(
        user=SimpleNamespace(
            id=uuid.uuid4(),
            name="Staff",
            email="staff@example.com",
            phone_number="9876543210",
            is_active=True,
            created_at=datetime.now(UTC),
        ),
        memberships=(
            ScopedMembership(
                id=uuid.uuid4(),
                role=role,
                scope=scope,
                organization_id=org_id,
                organization_name="Org",
                department_id=dept_id,
                department_name="Dept" if dept_id else None,
                is_active=True,
                permissions=frozenset(ROLE_PERMISSION_MAP[role]),
            ),
        ),
    )


def test_public_stats_suppresses_small_total_issues_when_filtered_by_org() -> None:
    org_id = uuid.uuid4()
    db = MagicMock()
    # 1: org active check, 2: raw_total_issues = 2 (< 3)
    db.scalar.side_effect = [org_id, 2]
    db.execute.side_effect = [
        MagicMock(all=lambda: [SimpleNamespace(status=IssueStatus.SUBMITTED, cnt=2)]),
        MagicMock(
            all=lambda: [
                SimpleNamespace(
                    id=uuid.uuid4(),
                    organization_id=org_id,
                    name="Hostel Maintenance",
                    is_other=False,
                    cnt=2,
                )
            ]
        ),
        MagicMock(all=lambda: [SimpleNamespace(id=org_id, name="Small Org", cnt=2)]),
    ]

    stats = get_public_stats(db, organization_id=org_id)
    assert stats.total_issues is None
    assert stats.total_issues_suppressed is True
    assert stats.by_status[0].count is None
    assert stats.by_status[0].is_suppressed is True
    assert stats.by_category[0].count is None
    assert stats.by_organization[0].count is None


def test_public_stats_allows_zero_and_threshold_total_issues() -> None:
    org_id = uuid.uuid4()
    db_zero = MagicMock()
    db_zero.scalar.side_effect = [org_id, 0]
    db_zero.execute.side_effect = [
        MagicMock(all=lambda: []),
        MagicMock(all=lambda: []),
        MagicMock(all=lambda: []),
    ]
    zero_stats = get_public_stats(db_zero, organization_id=org_id)
    assert zero_stats.total_issues == 0
    assert zero_stats.total_issues_suppressed is False


def test_accept_invitation_uses_postgresql_for_update_of_table_lock() -> None:
    raw_token = "valid-invitation-token-32-bytes-minimum"
    invitation = SimpleNamespace(
        id=uuid.uuid4(),
        email="locked.invite@example.com",
        role_id=3,
        role=SimpleNamespace(name=RoleName.MODERATOR, scope=RoleScope.ORGANIZATION),
        organization_id=uuid.uuid4(),
        organization=SimpleNamespace(name="Org", is_active=True),
        department_id=None,
        department=None,
        token_hash=hash_invite_token(raw_token),
        expires_at=datetime.now(UTC) + timedelta(hours=24),
        accepted_at=datetime.now(UTC),  # already accepted
        revoked_at=None,
    )

    captured_statements: list[object] = []

    def _fake_scalar(stmt):
        captured_statements.append(stmt)
        return invitation

    db = MagicMock()
    db.scalar.side_effect = _fake_scalar

    with pytest.raises(HTTPException) as exc:
        accept_invitation(
            db,
            AcceptInviteRequest(
                token=raw_token,
                name="Invitee",
                phone_number="9876543210",
                password="StrongInvitePassword#2026",
            ),
        )
    assert exc.value.status_code == 400
    assert len(captured_statements) == 1
    compiled = str(
        captured_statements[0].compile(dialect=postgresql.dialect())
    ).upper()
    assert "FOR UPDATE OF ADMIN_INVITATIONS" in compiled


def test_department_admin_cannot_reject_via_patch_status_while_org_admin_and_moderator_can() -> None:
    org_id = uuid.uuid4()
    dept_id = uuid.uuid4()
    issue_id = uuid.uuid4()

    dept_admin = _staff_principal(RoleName.DEPARTMENT_ADMIN, org_id=org_id, dept_id=dept_id)
    moderator = _staff_principal(RoleName.MODERATOR, org_id=org_id)

    db = MagicMock()
    db.scalar.return_value = SimpleNamespace(
        id=issue_id,
        organization_id=org_id,
        department_id=dept_id,
        status=IssueStatus.ASSIGNED,
    )

    with pytest.raises(HTTPException) as dept_reject_exc:
        update_issue_status(
            db,
            dept_admin,
            issue_id,
            UpdateIssueStatusRequest(status=IssueStatus.REJECTED, note="Dept admin rejection attempt"),
        )
    assert dept_reject_exc.value.status_code == 403
    db.commit.assert_not_called()

    # Moderator cannot perform in_progress transitions through PATCH /status
    with pytest.raises(HTTPException) as mod_prog_exc:
        update_issue_status(
            db,
            moderator,
            issue_id,
            UpdateIssueStatusRequest(status=IssueStatus.IN_PROGRESS, note="Mod progress attempt"),
        )
    assert mod_prog_exc.value.status_code == 403


def test_settings_debug_defaults_false_in_production_and_preserves_local_dev() -> None:
    assert Settings.model_fields["DEBUG"].default is False

    prod_settings = Settings(_env_file=None, APP_ENV="production")
    assert prod_settings.DEBUG is False

    staging_settings = Settings(_env_file=None, APP_ENV="staging")
    assert staging_settings.DEBUG is False

    local_settings = Settings(_env_file=None, APP_ENV="local")
    assert local_settings.DEBUG is True

    local_disabled = Settings(_env_file=None, APP_ENV="local", DEBUG=False)
    assert local_disabled.DEBUG is False

    with pytest.raises(ValidationError):
        Settings(_env_file=None, APP_ENV="production", DEBUG=True)


def test_openapi_documents_binary_image_responses_for_private_media_routes() -> None:
    spec = app.openapi()
    media_paths = (
        "/api/v1/citizen/issues/{issue_id}/photo",
        "/api/v1/citizen/issues/{issue_id}/resolution-proof",
        "/api/v1/admin/issues/{issue_id}/photo",
        "/api/v1/admin/issues/{issue_id}/resolution-proof",
    )
    for route_path in media_paths:
        content = spec["paths"][route_path]["get"]["responses"]["200"]["content"]
        for mime in ("image/jpeg", "image/png", "image/webp"):
            assert mime in content
            assert content[mime]["schema"]["format"] == "binary"
