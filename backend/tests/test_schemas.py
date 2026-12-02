"""Focused unit tests for Phase 3 Pydantic v2 auth, invitation, and organization schemas."""

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
import uuid

from pydantic import ValidationError
import pytest

from app.models.enums import OrganizationType, RoleName, RoleScope
from app.schemas import (
    AcceptInviteRequest,
    CitizenRegisterRequest,
    CurrentUserResponse,
    DepartmentCreateRequest,
    DepartmentResponse,
    InviteCreateRequest,
    InviteCreateResponse,
    InviteSummaryResponse,
    LoginRequest,
    MembershipSummary,
    OrganizationCreateRequest,
    OrganizationResponse,
    TokenResponse,
)


def test_citizen_register_valid_and_normalizes_email() -> None:
    req = CitizenRegisterRequest(
        name="  Asha Verma ",
        email="ASHA.Verma@Example.com",
        phone_number=" +91 98765-43210 ",
        password="StrongPassword!123",
    )
    assert req.name == "Asha Verma"
    assert req.email == "asha.verma@example.com"
    assert req.phone_number == "+91 98765-43210"
    assert req.password == "StrongPassword!123"


def test_citizen_register_forbids_role_or_org_escalation_fields() -> None:
    with pytest.raises(ValidationError):
        CitizenRegisterRequest(
            name="Attacker",
            email="attacker@example.com",
            phone_number="9876543210",
            password="StrongPassword!123",
            role="platform_super_admin",
        )

    with pytest.raises(ValidationError):
        CitizenRegisterRequest(
            name="Attacker",
            email="attacker@example.com",
            phone_number="9876543210",
            password="StrongPassword!123",
            organization_id=str(uuid.uuid4()),
        )


def test_citizen_register_validates_phone_email_and_password() -> None:
    with pytest.raises(ValidationError):
        CitizenRegisterRequest(
            name="User",
            email="not-an-email",
            phone_number="9876543210",
            password="StrongPassword!123",
        )

    with pytest.raises(ValidationError):
        CitizenRegisterRequest(
            name="User",
            email="user@example.com",
            phone_number="123",  # too short
            password="StrongPassword!123",
        )

    with pytest.raises(ValidationError):
        CitizenRegisterRequest(
            name="User",
            email="user@example.com",
            phone_number="9876543210",
            password="        ",  # blank whitespace only
        )


def test_login_and_token_response_schemas() -> None:
    login = LoginRequest(email="USER@Example.COM", password="pw")
    assert login.email == "user@example.com"

    token = TokenResponse(access_token="jwt.token.here", expires_in=3600)
    assert token.token_type == "bearer"
    assert token.expires_in == 3600


def test_current_user_response_excludes_password_hash() -> None:
    fake_user = SimpleNamespace(
        id=uuid.uuid4(),
        name="Citizen One",
        email="citizen@example.com",
        phone_number="9876543210",
        password_hash="$argon2id$should_never_leak",
        is_active=True,
        created_at=datetime.now(UTC),
        memberships=[
            MembershipSummary(
                id=uuid.uuid4(),
                role=RoleName.CITIZEN,
                scope=RoleScope.PLATFORM,
                is_active=True,
                permissions=["issue:create", "issue:view_own"],
            )
        ],
    )
    resp = CurrentUserResponse.model_validate(fake_user)
    dumped = resp.model_dump()
    assert "password_hash" not in dumped
    assert "$argon2id$" not in str(dumped)
    assert resp.memberships[0].role == RoleName.CITIZEN


def test_invite_create_request_role_and_department_rules() -> None:
    org_id = uuid.uuid4()
    dept_id = uuid.uuid4()

    # Valid organization_admin and moderator without department_id
    org_admin_inv = InviteCreateRequest(
        email="OrgAdmin@Example.com",
        role=RoleName.ORGANIZATION_ADMIN,
        organization_id=org_id,
    )
    assert org_admin_inv.email == "orgadmin@example.com"
    assert org_admin_inv.department_id is None

    mod_inv = InviteCreateRequest(
        email="mod@example.com",
        role=RoleName.MODERATOR,
        organization_id=org_id,
    )
    assert mod_inv.department_id is None

    # Valid department_admin with department_id
    dept_inv = InviteCreateRequest(
        email="dept@example.com",
        role=RoleName.DEPARTMENT_ADMIN,
        organization_id=org_id,
        department_id=dept_id,
    )
    assert dept_inv.department_id == dept_id

    # Invalid: citizen or platform_super_admin cannot be invited via API
    for disallowed_role in (RoleName.CITIZEN, RoleName.PLATFORM_SUPER_ADMIN):
        with pytest.raises(ValidationError):
            InviteCreateRequest(
                email="bad@example.com",
                role=disallowed_role,
                organization_id=org_id,
            )

    # Invalid: department_admin missing department_id
    with pytest.raises(ValidationError):
        InviteCreateRequest(
            email="dept@example.com",
            role=RoleName.DEPARTMENT_ADMIN,
            organization_id=org_id,
            department_id=None,
        )

    # Invalid: moderator or organization_admin with department_id set
    for org_wide_role in (RoleName.MODERATOR, RoleName.ORGANIZATION_ADMIN):
        with pytest.raises(ValidationError):
            InviteCreateRequest(
                email="bad@example.com",
                role=org_wide_role,
                organization_id=org_id,
                department_id=dept_id,
            )


def test_invite_summary_excludes_token_hash_and_raw_token() -> None:
    now = datetime.now(UTC)
    fake_invite = SimpleNamespace(
        id=uuid.uuid4(),
        email="staff@example.com",
        role=RoleName.MODERATOR,
        organization_id=uuid.uuid4(),
        organization_name="City Municipality",
        department_id=None,
        department_name=None,
        token_hash="secret-sha256-hash-should-not-serialize",
        invited_by_id=uuid.uuid4(),
        expires_at=now + timedelta(hours=48),
        accepted_at=None,
        revoked_at=None,
        created_at=now,
    )
    summary = InviteSummaryResponse.model_validate(fake_invite)
    dumped = summary.model_dump()
    assert "token_hash" not in dumped
    assert "invite_token" not in dumped

    created = InviteCreateResponse(
        **dumped,
        invite_token="raw-one-time-token-value",
    )
    assert created.invite_token == "raw-one-time-token-value"
    assert "token_hash" not in created.model_dump()


def test_accept_invite_request_validation() -> None:
    req = AcceptInviteRequest(
        token="a" * 32,
        name="  New Moderator ",
        phone_number="9876543210",
        password="SecureAdminPass#2026",
    )
    assert req.name == "New Moderator"

    with pytest.raises(ValidationError):
        AcceptInviteRequest(
            token="short",
            name="New Moderator",
            phone_number="9876543210",
            password="SecureAdminPass#2026",
        )

    with pytest.raises(ValidationError):
        AcceptInviteRequest(
            token="a" * 32,
            name="New Moderator",
            phone_number="9876543210",
            password="short9",  # < 10 chars
        )


def test_organization_and_department_schemas() -> None:
    org_req = OrganizationCreateRequest(
        name="  State University  ",
        slug=" State-University ",
        type=OrganizationType.UNIVERSITY,
        center_lat=28.6139,
        center_lng=77.2090,
    )
    assert org_req.name == "State University"
    assert org_req.slug == "state-university"

    with pytest.raises(ValidationError):
        OrganizationCreateRequest(
            name="Bad Org",
            slug="invalid slug!",
            type=OrganizationType.COLLEGE,
            center_lat=28.6,
            center_lng=77.2,
        )

    with pytest.raises(ValidationError):
        OrganizationCreateRequest(
            name="Bad Coords",
            slug="bad-coords",
            type=OrganizationType.MUNICIPALITY,
            center_lat=95.0,
            center_lng=77.2,
        )

    org_resp = OrganizationResponse(
        id=uuid.uuid4(),
        name="State University",
        slug="state-university",
        type=OrganizationType.UNIVERSITY,
        center_lat=28.6139,
        center_lng=77.2090,
        is_active=True,
        created_at=datetime.now(UTC),
    )
    assert org_resp.slug == "state-university"

    dept_req = DepartmentCreateRequest(name="  Water Supply ")
    assert dept_req.name == "Water Supply"
    dept_resp = DepartmentResponse(
        id=uuid.uuid4(),
        organization_id=org_resp.id,
        name=dept_req.name,
        is_active=True,
        created_at=datetime.now(UTC),
    )
    assert dept_resp.organization_id == org_resp.id
