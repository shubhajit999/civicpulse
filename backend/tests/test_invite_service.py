"""Service-level tests for scoped admin invitations, lifecycle rules, and security checks."""

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
import uuid

from fastapi import HTTPException
import pytest

from app.core.security import hash_invite_token, verify_password
from app.models import AdminInvitation, RoleName, RoleScope, User, UserMembership
from app.schemas import AcceptInviteRequest, InviteCreateRequest
from app.scripts.seed_rbac import ROLE_PERMISSION_MAP
from app.services.invite_service import (
    accept_invitation,
    create_invitation,
    list_invitations,
    revoke_invitation,
)
from app.services.rbac_service import AuthPrincipal, ScopedMembership


def _build_principal(
    role_name: RoleName,
    scope: RoleScope,
    *,
    org_id: uuid.UUID | None = None,
    dept_id: uuid.UUID | None = None,
) -> AuthPrincipal:
    user = SimpleNamespace(
        id=uuid.uuid4(),
        name=f"{role_name.value} User",
        email=f"{role_name.value}@example.com",
        phone_number="9876543210",
        password_hash="$argon2id$secret",
        is_active=True,
        created_at=datetime.now(UTC),
    )
    membership = ScopedMembership(
        id=uuid.uuid4(),
        role=role_name,
        scope=scope,
        organization_id=org_id,
        organization_name="Target Org" if org_id else None,
        department_id=dept_id,
        department_name="Target Dept" if dept_id else None,
        is_active=True,
        permissions=frozenset(ROLE_PERMISSION_MAP[role_name]),
    )
    return AuthPrincipal(user=user, memberships=(membership,))


def test_super_admin_creates_org_admin_invite_with_sha256_hash_only() -> None:
    org_id = uuid.uuid4()
    org = SimpleNamespace(id=org_id, name="City Municipality", is_active=True)
    org_admin_role = SimpleNamespace(id=2, name=RoleName.ORGANIZATION_ADMIN, scope=RoleScope.ORGANIZATION)

    db = MagicMock()
    # 1: Organization, 2: existing user check (None), 3: Role, 4: existing pending invite (None)
    db.scalar.side_effect = [org, None, org_admin_role, None]

    def fake_refresh(obj: AdminInvitation) -> None:
        if obj.id is None:
            obj.id = uuid.uuid4()
        if obj.created_at is None:
            obj.created_at = datetime.now(UTC)

    db.refresh.side_effect = fake_refresh

    super_admin = _build_principal(RoleName.PLATFORM_SUPER_ADMIN, RoleScope.PLATFORM)
    payload = InviteCreateRequest(
        email="New.OrgAdmin@Example.com",
        role=RoleName.ORGANIZATION_ADMIN,
        organization_id=org_id,
    )

    resp = create_invitation(db, super_admin, payload)

    added_invite = db.add.call_args.args[0]
    assert isinstance(added_invite, AdminInvitation)
    assert added_invite.email == "new.orgadmin@example.com"
    assert added_invite.organization_id == org_id
    assert added_invite.department_id is None
    assert added_invite.token_hash == hash_invite_token(resp.invite_token)
    assert added_invite.token_hash != resp.invite_token
    assert len(added_invite.token_hash) == 64
    assert "token_hash" not in resp.model_dump()


def test_org_admin_creates_dept_admin_and_moderator_invites_within_own_org() -> None:
    org_a = uuid.uuid4()
    dept_a = uuid.uuid4()
    org = SimpleNamespace(id=org_a, name="Campus A", is_active=True)
    dept = SimpleNamespace(id=dept_a, organization_id=org_a, name="Electrical", is_active=True)
    dept_role = SimpleNamespace(id=3, name=RoleName.DEPARTMENT_ADMIN, scope=RoleScope.DEPARTMENT)
    mod_role = SimpleNamespace(id=4, name=RoleName.MODERATOR, scope=RoleScope.ORGANIZATION)

    org_admin = _build_principal(RoleName.ORGANIZATION_ADMIN, RoleScope.ORGANIZATION, org_id=org_a)

    def fake_refresh(obj: AdminInvitation) -> None:
        obj.id = uuid.uuid4()
        obj.created_at = datetime.now(UTC)

    # Department Admin invite
    db = MagicMock()
    db.scalar.side_effect = [org, dept, None, dept_role, None]
    db.refresh.side_effect = fake_refresh
    dept_resp = create_invitation(
        db,
        org_admin,
        InviteCreateRequest(
            email="depthead@example.com",
            role=RoleName.DEPARTMENT_ADMIN,
            organization_id=org_a,
            department_id=dept_a,
        ),
    )
    assert dept_resp.role == RoleName.DEPARTMENT_ADMIN
    assert dept_resp.department_id == dept_a

    # Moderator invite
    db_mod = MagicMock()
    db_mod.scalar.side_effect = [org, None, mod_role, None]
    db_mod.refresh.side_effect = fake_refresh
    mod_resp = create_invitation(
        db_mod,
        org_admin,
        InviteCreateRequest(
            email="mod@example.com",
            role=RoleName.MODERATOR,
            organization_id=org_a,
        ),
    )
    assert mod_resp.role == RoleName.MODERATOR
    assert mod_resp.department_id is None


def test_invite_creation_blocks_role_and_org_scope_violations() -> None:
    org_a = uuid.uuid4()
    org_b = uuid.uuid4()
    dept_b = uuid.uuid4()

    org_admin_a = _build_principal(RoleName.ORGANIZATION_ADMIN, RoleScope.ORGANIZATION, org_id=org_a)
    super_admin = _build_principal(RoleName.PLATFORM_SUPER_ADMIN, RoleScope.PLATFORM)
    moderator_a = _build_principal(RoleName.MODERATOR, RoleScope.ORGANIZATION, org_id=org_a)
    dept_admin_a = _build_principal(
        RoleName.DEPARTMENT_ADMIN, RoleScope.DEPARTMENT, org_id=org_a, dept_id=uuid.uuid4()
    )
    citizen = _build_principal(RoleName.CITIZEN, RoleScope.PLATFORM)

    db = MagicMock()

    # Organization Admin CANNOT invite another Organization Admin
    with pytest.raises(HTTPException) as exc1:
        create_invitation(
            db,
            org_admin_a,
            InviteCreateRequest(
                email="otheradmin@example.com",
                role=RoleName.ORGANIZATION_ADMIN,
                organization_id=org_a,
            ),
        )
    assert exc1.value.status_code == 403

    # Organization Admin of Org A CANNOT invite Moderator for Org B
    with pytest.raises(HTTPException) as exc2:
        create_invitation(
            db,
            org_admin_a,
            InviteCreateRequest(
                email="crossorg@example.com",
                role=RoleName.MODERATOR,
                organization_id=org_b,
            ),
        )
    assert exc2.value.status_code == 403

    # Platform Super Admin cannot invite Moderator directly
    with pytest.raises(HTTPException) as exc3:
        create_invitation(
            db,
            super_admin,
            InviteCreateRequest(
                email="mod@example.com",
                role=RoleName.MODERATOR,
                organization_id=org_a,
            ),
        )
    assert exc3.value.status_code == 403

    # Moderator, Department Admin, Citizen cannot invite anyone
    for low_priv in (moderator_a, dept_admin_a, citizen):
        with pytest.raises(HTTPException) as exc_low:
            create_invitation(
                db,
                low_priv,
                InviteCreateRequest(
                    email="staff@example.com",
                    role=RoleName.MODERATOR,
                    organization_id=org_a,
                ),
            )
        assert exc_low.value.status_code == 403

    # Department belonging to Org B rejected when inviting for Org A
    db_mismatch = MagicMock()
    db_mismatch.scalar.side_effect = [
        SimpleNamespace(id=org_a, name="Org A", is_active=True),
        SimpleNamespace(id=dept_b, organization_id=org_b, name="Dept B", is_active=True),
    ]
    with pytest.raises(HTTPException) as exc_dept:
        create_invitation(
            db_mismatch,
            org_admin_a,
            InviteCreateRequest(
                email="dept@example.com",
                role=RoleName.DEPARTMENT_ADMIN,
                organization_id=org_a,
                department_id=dept_b,
            ),
        )
    assert exc_dept.value.status_code == 400


def test_accept_invitation_creates_user_and_membership_atomically() -> None:
    raw_token = "valid-invitation-token-32-bytes-minimum"
    org_id = uuid.uuid4()
    dept_id = uuid.uuid4()
    invitation = SimpleNamespace(
        id=uuid.uuid4(),
        email="newstaff@example.com",
        role_id=3,
        role=SimpleNamespace(name=RoleName.DEPARTMENT_ADMIN, scope=RoleScope.DEPARTMENT),
        organization_id=org_id,
        organization=SimpleNamespace(id=org_id, name="Org A", is_active=True),
        department_id=dept_id,
        department=SimpleNamespace(id=dept_id, organization_id=org_id, name="Water", is_active=True),
        token_hash=hash_invite_token(raw_token),
        expires_at=datetime.now(UTC) + timedelta(hours=24),
        accepted_at=None,
        revoked_at=None,
    )

    db = MagicMock()
    # 1: AdminInvitation lookup, 2: existing User check (None)
    db.scalar.side_effect = [invitation, None]

    added_objects: list[object] = []

    def track_add(obj: object) -> None:
        if isinstance(obj, User) and obj.id is None:
            obj.id = uuid.uuid4()
            obj.created_at = datetime.now(UTC)
        added_objects.append(obj)

    db.add.side_effect = track_add

    def fake_load(_db, user_id: uuid.UUID) -> AuthPrincipal:
        u = next(o for o in added_objects if isinstance(o, User))
        return AuthPrincipal(
            user=u,
            memberships=(
                ScopedMembership(
                    id=uuid.uuid4(),
                    role=RoleName.DEPARTMENT_ADMIN,
                    scope=RoleScope.DEPARTMENT,
                    organization_id=org_id,
                    organization_name="Org A",
                    department_id=dept_id,
                    department_name="Water",
                    is_active=True,
                    permissions=frozenset(ROLE_PERMISSION_MAP[RoleName.DEPARTMENT_ADMIN]),
                ),
            ),
        )

    payload = AcceptInviteRequest(
        token=raw_token,
        name="Water Lead",
        phone_number="9876543210",
        password="StaffSecurePassword#2026",
    )

    with patch("app.services.invite_service.load_auth_principal", side_effect=fake_load):
        resp = accept_invitation(db, payload)

    db.commit.assert_called_once()
    created_user = next(o for o in added_objects if isinstance(o, User))
    created_membership = next(o for o in added_objects if isinstance(o, UserMembership))

    assert created_user.email == "newstaff@example.com"
    assert created_user.password_hash.startswith("$argon2id$")
    assert verify_password("StaffSecurePassword#2026", created_user.password_hash) is True
    assert created_membership.role_id == 3
    assert created_membership.organization_id == org_id
    assert created_membership.department_id == dept_id
    assert invitation.accepted_at is not None
    assert "password_hash" not in resp.model_dump()
    assert resp.memberships[0].department_id == dept_id


def test_accept_invitation_rejects_invalid_expired_revoked_used_and_takeover() -> None:
    raw_token = "a" * 32
    payload = AcceptInviteRequest(
        token=raw_token,
        name="Staff",
        phone_number="9876543210",
        password="StaffSecurePassword#2026",
    )

    # 1. Invalid / missing token
    db_missing = MagicMock()
    db_missing.scalar.return_value = None
    with pytest.raises(HTTPException) as e1:
        accept_invitation(db_missing, payload)
    assert e1.value.status_code == 400

    # 2. Revoked token
    revoked_inv = SimpleNamespace(
        revoked_at=datetime.now(UTC),
        accepted_at=None,
        expires_at=datetime.now(UTC) + timedelta(hours=5),
    )
    db_revoked = MagicMock()
    db_revoked.scalar.return_value = revoked_inv
    with pytest.raises(HTTPException) as e2:
        accept_invitation(db_revoked, payload)
    assert e2.value.status_code == 400

    # 3. Single-use already accepted token
    used_inv = SimpleNamespace(
        revoked_at=None,
        accepted_at=datetime.now(UTC),
        expires_at=datetime.now(UTC) + timedelta(hours=5),
    )
    db_used = MagicMock()
    db_used.scalar.return_value = used_inv
    with pytest.raises(HTTPException) as e3:
        accept_invitation(db_used, payload)
    assert e3.value.status_code == 400

    # 4. Expired token
    expired_inv = SimpleNamespace(
        revoked_at=None,
        accepted_at=None,
        expires_at=datetime.now(UTC) - timedelta(minutes=1),
    )
    db_expired = MagicMock()
    db_expired.scalar.return_value = expired_inv
    with pytest.raises(HTTPException) as e4:
        accept_invitation(db_expired, payload)
    assert e4.value.status_code == 400

    # 5. Existing user account takeover prevented (409 Conflict)
    org_id = uuid.uuid4()
    valid_inv = SimpleNamespace(
        email="existing@example.com",
        role_id=4,
        organization_id=org_id,
        organization=SimpleNamespace(id=org_id, is_active=True),
        department_id=None,
        department=None,
        revoked_at=None,
        accepted_at=None,
        expires_at=datetime.now(UTC) + timedelta(hours=5),
    )
    db_takeover = MagicMock()
    db_takeover.scalar.side_effect = [valid_inv, uuid.uuid4()]
    with pytest.raises(HTTPException) as e5:
        accept_invitation(db_takeover, payload)
    assert e5.value.status_code == 409
    db_takeover.commit.assert_not_called()


def test_list_and_revoke_invitations_enforce_scope_and_hide_token_hash() -> None:
    org_a = uuid.uuid4()
    org_b = uuid.uuid4()
    org_admin_a = _build_principal(RoleName.ORGANIZATION_ADMIN, RoleScope.ORGANIZATION, org_id=org_a)
    super_admin = _build_principal(RoleName.PLATFORM_SUPER_ADMIN, RoleScope.PLATFORM)
    citizen = _build_principal(RoleName.CITIZEN, RoleScope.PLATFORM)

    invite_mod_a = SimpleNamespace(
        id=uuid.uuid4(),
        email="mod@example.com",
        role=SimpleNamespace(name=RoleName.MODERATOR),
        organization_id=org_a,
        organization=SimpleNamespace(name="Org A"),
        department_id=None,
        department=None,
        token_hash="hidden-hash",
        invited_by_id=org_admin_a.user_id,
        expires_at=datetime.now(UTC) + timedelta(hours=24),
        accepted_at=None,
        revoked_at=None,
        created_at=datetime.now(UTC),
    )

    db = MagicMock()
    scalars_res = MagicMock()
    unique_res = MagicMock()
    unique_res.all.return_value = [invite_mod_a]
    scalars_res.unique.return_value = unique_res
    db.scalars.return_value = scalars_res

    listed = list_invitations(db, org_admin_a)
    assert len(listed) == 1
    dumped = listed[0].model_dump()
    assert "token_hash" not in dumped
    assert "invite_token" not in dumped

    # Org Admin A cannot list Org B invitations
    with pytest.raises(HTTPException) as exc_list_cross:
        list_invitations(db, org_admin_a, organization_id=org_b)
    assert exc_list_cross.value.status_code == 403

    # Citizen cannot list invitations
    with pytest.raises(HTTPException) as exc_list_cit:
        list_invitations(db, citizen)
    assert exc_list_cit.value.status_code == 403

    # Revoke scope checks: Org Admin A cannot revoke Org Admin invite (only Super Admin can)
    org_admin_invite = SimpleNamespace(
        id=uuid.uuid4(),
        email="oa@example.com",
        role=SimpleNamespace(name=RoleName.ORGANIZATION_ADMIN),
        organization_id=org_a,
        organization=SimpleNamespace(name="Org A"),
        department_id=None,
        department=None,
        invited_by_id=super_admin.user_id,
        expires_at=datetime.now(UTC) + timedelta(hours=24),
        accepted_at=None,
        revoked_at=None,
        created_at=datetime.now(UTC),
    )
    db_rev = MagicMock()
    db_rev.scalar.return_value = org_admin_invite
    with pytest.raises(HTTPException) as exc_rev_oa:
        revoke_invitation(db_rev, org_admin_a, org_admin_invite.id)
    assert exc_rev_oa.value.status_code == 403

    # Super Admin revokes Org Admin invite -> succeeds
    revoked_resp = revoke_invitation(db_rev, super_admin, org_admin_invite.id)
    assert revoked_resp.revoked_at is not None
    db_rev.commit.assert_called_once()
