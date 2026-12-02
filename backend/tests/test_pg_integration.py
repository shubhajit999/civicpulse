"""Comprehensive PostgreSQL & real FastAPI HTTP integration tests against civicpulse_test_db."""

from datetime import UTC, datetime, timedelta
import uuid

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import func, inspect, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.security import create_access_token, hash_invite_token, verify_password
from app.models import (
    AdminInvitation,
    Category,
    Department,
    Issue,
    IssueResolutionFeedback,
    IssueStatus,
    Organization,
    OrganizationType,
    Permission,
    Role,
    RoleName,
    RolePermission,
    User,
    UserMembership,
)
from app.scripts.create_super_admin import create_platform_super_admin
from app.scripts.seed_rbac import seed_defaults

pytestmark = pytest.mark.integration


def _auth_header(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _login(client: TestClient, email: str, password: str) -> str:
    resp = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["token_type"] == "bearer"
    assert body["expires_in"] > 0
    return body["access_token"]


def test_pg_connection_migration_and_idempotent_rbac_seeding(
    pg_session: Session,
    pg_client: TestClient,
) -> None:
    cur_db = pg_session.execute(text("SELECT current_database()")).scalar_one()
    cur_user = pg_session.execute(text("SELECT current_user")).scalar_one()
    assert cur_db == "civicpulse_test_db"
    assert cur_user == "civicpulse_test_user"

    tables = set(inspect(pg_session.get_bind()).get_table_names())
    assert {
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
        "alembic_version",
    }.issubset(tables)

    # Seed again to prove idempotency inside PostgreSQL
    second_counts = seed_defaults(pg_session)
    assert second_counts == {"roles": 0, "permissions": 0, "role_permissions": 0, "categories": 0}
    assert pg_session.scalar(select(func.count()).select_from(Role)) == 5
    assert pg_session.scalar(select(func.count()).select_from(Permission)) == 19
    assert pg_session.scalar(select(func.count()).select_from(RolePermission)) == 26
    assert (
        pg_session.scalar(
            select(func.count()).select_from(Category).where(Category.organization_id.is_(None))
        )
        == 7
    )

    # Real HTTP /health check (verified against civicpulse_test_db via fixture override)
    health_resp = pg_client.get("/health")
    assert health_resp.status_code == 200
    assert health_resp.json() == {"status": "ok", "database": "connected"}


def test_http_citizen_registration_login_me_and_duplicate_rejection(
    seeded_pg_session: Session,
    pg_client: TestClient,
) -> None:
    # 1. Privilege-escalation fields rejected with 422
    esc_resp = pg_client.post(
        "/api/v1/auth/register",
        json={
            "name": "Attacker",
            "email": "attacker@example.com",
            "phone_number": "9876543210",
            "password": "CitizenPassword#2026",
            "role": "platform_super_admin",
        },
    )
    assert esc_resp.status_code == 422

    # 2. Valid registration -> 201, Argon2id in DB, citizen membership only, no password_hash
    reg_resp = pg_client.post(
        "/api/v1/auth/register",
        json={
            "name": "Asha Verma",
            "email": "ASHA.Verma@Example.com",
            "phone_number": "+91 9876543210",
            "password": "CitizenPassword#2026",
        },
    )
    assert reg_resp.status_code == 201
    reg_data = reg_resp.json()
    assert reg_data["email"] == "asha.verma@example.com"
    assert "password_hash" not in reg_data
    assert len(reg_data["memberships"]) == 1
    assert reg_data["memberships"][0]["role"] == "citizen"
    assert reg_data["memberships"][0]["organization_id"] is None

    db_user = seeded_pg_session.scalar(
        select(User).where(User.email == "asha.verma@example.com")
    )
    assert db_user is not None
    assert db_user.password_hash.startswith("$argon2id$")
    assert verify_password("CitizenPassword#2026", db_user.password_hash) is True

    # 3. Duplicate registration (case-insensitive) -> 409
    dup_resp = pg_client.post(
        "/api/v1/auth/register",
        json={
            "name": "Asha Duplicate",
            "email": "asha.verma@example.com",
            "phone_number": "9876543211",
            "password": "CitizenPassword#2026",
        },
    )
    assert dup_resp.status_code == 409

    # 4. Login success + uniform 401 on wrong password / missing email / inactive user
    token = _login(pg_client, "asha.verma@example.com", "CitizenPassword#2026")

    bad_pw = pg_client.post(
        "/api/v1/auth/login",
        json={"email": "asha.verma@example.com", "password": "WrongPassword!"},
    )
    unknown_email = pg_client.post(
        "/api/v1/auth/login",
        json={"email": "nobody@example.com", "password": "CitizenPassword#2026"},
    )
    assert bad_pw.status_code == 401
    assert unknown_email.status_code == 401
    assert bad_pw.json() == unknown_email.json() == {"detail": "Invalid email or password."}

    # 5. /auth/me unauthenticated -> 401, authenticated -> 200
    assert pg_client.get("/api/v1/auth/me").status_code == 401
    me_resp = pg_client.get("/api/v1/auth/me", headers=_auth_header(token))
    assert me_resp.status_code == 200
    assert me_resp.json()["email"] == "asha.verma@example.com"
    assert "password_hash" not in me_resp.json()

    # 6. Deactivated user -> uniform 401 on login and /auth/me
    db_user.is_active = False
    seeded_pg_session.flush()
    inactive_login = pg_client.post(
        "/api/v1/auth/login",
        json={"email": "asha.verma@example.com", "password": "CitizenPassword#2026"},
    )
    assert inactive_login.status_code == 401
    assert pg_client.get("/api/v1/auth/me", headers=_auth_header(token)).status_code == 401


def test_http_full_onboarding_rbac_and_org_dept_isolation(
    seeded_pg_session: Session,
    pg_client: TestClient,
) -> None:
    # Bootstrap Platform Super Admin via CLI helper
    create_platform_super_admin(
        seeded_pg_session,
        name="Platform Root",
        email="super@example.com",
        phone_number="9998887776",
        password="SuperAdminStrong#2026",
    )
    super_token = _login(pg_client, "super@example.com", "SuperAdminStrong#2026")

    # Citizen for negative RBAC checks
    pg_client.post(
        "/api/v1/auth/register",
        json={
            "name": "Regular Citizen",
            "email": "citizen@example.com",
            "phone_number": "9000000001",
            "password": "CitizenPass#2026",
        },
    )
    citizen_token = _login(pg_client, "citizen@example.com", "CitizenPass#2026")

    # Citizen cannot create organizations -> 403
    assert (
        pg_client.post(
            "/api/v1/platform/organizations",
            headers=_auth_header(citizen_token),
            json={
                "name": "Forbidden Org",
                "slug": "forbidden-org",
                "type": "college",
                "center_lat": 20.0,
                "center_lng": 78.0,
            },
        ).status_code
        == 403
    )

    # Super Admin creates Org A and Org B -> 201; duplicate slug -> 409
    org_a_resp = pg_client.post(
        "/api/v1/platform/organizations",
        headers=_auth_header(super_token),
        json={
            "name": "North Campus University",
            "slug": "north-campus-univ",
            "type": "university",
            "center_lat": 28.6139,
            "center_lng": 77.2090,
        },
    )
    org_b_resp = pg_client.post(
        "/api/v1/platform/organizations",
        headers=_auth_header(super_token),
        json={
            "name": "Metro Municipality",
            "slug": "metro-municipality",
            "type": "municipality",
            "center_lat": 19.0760,
            "center_lng": 72.8777,
        },
    )
    assert org_a_resp.status_code == 201
    assert org_b_resp.status_code == 201
    org_a_id = org_a_resp.json()["id"]
    org_b_id = org_b_resp.json()["id"]

    dup_org_resp = pg_client.post(
        "/api/v1/platform/organizations",
        headers=_auth_header(super_token),
        json={
            "name": "Duplicate Slug Org",
            "slug": "north-campus-univ",
            "type": "college",
            "center_lat": 28.6,
            "center_lng": 77.2,
        },
    )
    assert dup_org_resp.status_code == 409
    assert len(pg_client.get("/api/v1/platform/organizations", headers=_auth_header(super_token)).json()) == 2

    # Super Admin invites Org Admin for Org A
    oa_invite_resp = pg_client.post(
        "/api/v1/admin/invites",
        headers=_auth_header(super_token),
        json={
            "email": "orgadmin.a@example.com",
            "role": "organization_admin",
            "organization_id": org_a_id,
        },
    )
    assert oa_invite_resp.status_code == 201
    oa_invite_data = oa_invite_resp.json()
    assert "token_hash" not in oa_invite_data
    oa_raw_token = oa_invite_data["invite_token"]

    # Verify raw token is NOT stored in DB (only SHA-256 hash)
    db_invite = seeded_pg_session.scalar(
        select(AdminInvitation).where(AdminInvitation.id == uuid.UUID(oa_invite_data["id"]))
    )
    assert db_invite is not None
    assert db_invite.token_hash == hash_invite_token(oa_raw_token)
    assert db_invite.token_hash != oa_raw_token

    # Org Admin accepts invitation -> 201; reusing token -> 400
    accept_oa = pg_client.post(
        "/api/v1/auth/accept-invite",
        json={
            "token": oa_raw_token,
            "name": "Org A Admin",
            "phone_number": "9111111111",
            "password": "OrgAdminPass#2026",
        },
    )
    assert accept_oa.status_code == 201
    assert accept_oa.json()["memberships"][0]["role"] == "organization_admin"
    assert accept_oa.json()["memberships"][0]["organization_id"] == org_a_id

    reuse_oa = pg_client.post(
        "/api/v1/auth/accept-invite",
        json={
            "token": oa_raw_token,
            "name": "Replay",
            "phone_number": "9111111111",
            "password": "OrgAdminPass#2026",
        },
    )
    assert reuse_oa.status_code == 400

    org_a_admin_token = _login(pg_client, "orgadmin.a@example.com", "OrgAdminPass#2026")

    # Org A Admin creates Dept A1 and Dept A2 -> 201; duplicate in Org A -> 409; cross-org -> 403
    d1_resp = pg_client.post(
        f"/api/v1/admin/organizations/{org_a_id}/departments",
        headers=_auth_header(org_a_admin_token),
        json={"name": "Electrical"},
    )
    d2_resp = pg_client.post(
        f"/api/v1/admin/organizations/{org_a_id}/departments",
        headers=_auth_header(org_a_admin_token),
        json={"name": "Sanitation"},
    )
    assert d1_resp.status_code == 201
    assert d2_resp.status_code == 201
    dept_a1_id = d1_resp.json()["id"]
    dept_a2_id = d2_resp.json()["id"]

    assert (
        pg_client.post(
            f"/api/v1/admin/organizations/{org_a_id}/departments",
            headers=_auth_header(org_a_admin_token),
            json={"name": "electrical"},  # case-insensitive duplicate
        ).status_code
        == 409
    )
    assert (
        pg_client.post(
            f"/api/v1/admin/organizations/{org_b_id}/departments",
            headers=_auth_header(org_a_admin_token),
            json={"name": "Electrical"},
        ).status_code
        == 403
    )

    # Nonexistent department within own org -> 404
    assert (
        pg_client.get(
            f"/api/v1/admin/organizations/{org_a_id}/departments/{uuid.uuid4()}",
            headers=_auth_header(org_a_admin_token),
        ).status_code
        == 404
    )

    # Org A Admin CANNOT invite another organization_admin or staff for Org B -> 403
    assert (
        pg_client.post(
            "/api/v1/admin/invites",
            headers=_auth_header(org_a_admin_token),
            json={
                "email": "second.oa@example.com",
                "role": "organization_admin",
                "organization_id": org_a_id,
            },
        ).status_code
        == 403
    )
    assert (
        pg_client.post(
            "/api/v1/admin/invites",
            headers=_auth_header(org_a_admin_token),
            json={
                "email": "mod.b@example.com",
                "role": "moderator",
                "organization_id": org_b_id,
            },
        ).status_code
        == 403
    )

    # Org A Admin invites Dept Admin (Dept A1) and Moderator (Org A) -> 201
    da_invite = pg_client.post(
        "/api/v1/admin/invites",
        headers=_auth_header(org_a_admin_token),
        json={
            "email": "dept.a1@example.com",
            "role": "department_admin",
            "organization_id": org_a_id,
            "department_id": dept_a1_id,
        },
    )
    mod_invite = pg_client.post(
        "/api/v1/admin/invites",
        headers=_auth_header(org_a_admin_token),
        json={
            "email": "mod.a@example.com",
            "role": "moderator",
            "organization_id": org_a_id,
        },
    )
    assert da_invite.status_code == 201
    assert mod_invite.status_code == 201

    assert (
        pg_client.post(
            "/api/v1/auth/accept-invite",
            json={
                "token": da_invite.json()["invite_token"],
                "name": "Dept A1 Lead",
                "phone_number": "9222222222",
                "password": "DeptAdminPass#2026",
            },
        ).status_code
        == 201
    )
    assert (
        pg_client.post(
            "/api/v1/auth/accept-invite",
            json={
                "token": mod_invite.json()["invite_token"],
                "name": "Org A Mod",
                "phone_number": "9333333333",
                "password": "ModeratorPass#2026",
            },
        ).status_code
        == 201
    )

    dept_a1_token = _login(pg_client, "dept.a1@example.com", "DeptAdminPass#2026")
    mod_a_token = _login(pg_client, "mod.a@example.com", "ModeratorPass#2026")

    # Dept Admin isolation: own dept -> 200, other dept in same org -> 403, org list -> 403, cross-org -> 403
    assert (
        pg_client.get(
            f"/api/v1/admin/organizations/{org_a_id}/departments/{dept_a1_id}",
            headers=_auth_header(dept_a1_token),
        ).status_code
        == 200
    )
    assert (
        pg_client.get(
            f"/api/v1/admin/organizations/{org_a_id}/departments/{dept_a2_id}",
            headers=_auth_header(dept_a1_token),
        ).status_code
        == 403
    )
    assert (
        pg_client.get(
            f"/api/v1/admin/organizations/{org_a_id}/departments",
            headers=_auth_header(dept_a1_token),
        ).status_code
        == 403
    )
    assert (
        pg_client.get(
            f"/api/v1/admin/organizations/{org_b_id}/departments/{dept_a1_id}",
            headers=_auth_header(dept_a1_token),
        ).status_code
        == 403
    )

    # Moderator: can list Org A departments (200), cannot create departments (403) or view Org B (403)
    assert (
        pg_client.get(
            f"/api/v1/admin/organizations/{org_a_id}/departments",
            headers=_auth_header(mod_a_token),
        ).status_code
        == 200
    )
    assert (
        pg_client.post(
            f"/api/v1/admin/organizations/{org_a_id}/departments",
            headers=_auth_header(mod_a_token),
            json={"name": "Blocked Dept"},
        ).status_code
        == 403
    )
    assert (
        pg_client.get(
            f"/api/v1/admin/organizations/{org_b_id}/departments",
            headers=_auth_header(mod_a_token),
        ).status_code
        == 403
    )

    # List invites hides token_hash & invite_token, and scopes strictly to Org A
    invites_list = pg_client.get("/api/v1/admin/invites", headers=_auth_header(org_a_admin_token))
    assert invites_list.status_code == 200
    for item in invites_list.json():
        assert "token_hash" not in item
        assert "invite_token" not in item
        assert item["organization_id"] == org_a_id
    assert (
        pg_client.get(
            f"/api/v1/admin/invites?organization_id={org_b_id}",
            headers=_auth_header(org_a_admin_token),
        ).status_code
        == 403
    )


def test_http_invitation_expiry_revocation_and_inactive_membership_enforcement(
    seeded_pg_session: Session,
    pg_client: TestClient,
) -> None:
    create_platform_super_admin(
        seeded_pg_session,
        name="Super Admin",
        email="super2@example.com",
        phone_number="9998887770",
        password="SuperAdminStrong#2026",
    )
    super_token = _login(pg_client, "super2@example.com", "SuperAdminStrong#2026")

    org = pg_client.post(
        "/api/v1/platform/organizations",
        headers=_auth_header(super_token),
        json={
            "name": "Coastal College",
            "slug": "coastal-college",
            "type": "college",
            "center_lat": 13.0827,
            "center_lng": 80.2707,
        },
    ).json()
    org_id = org["id"]

    # 1. Create and revoke an invitation -> DELETE returns 200, acceptance fails with 400
    inv_to_revoke = pg_client.post(
        "/api/v1/admin/invites",
        headers=_auth_header(super_token),
        json={
            "email": "revoked.admin@example.com",
            "role": "organization_admin",
            "organization_id": org_id,
        },
    ).json()
    rev_resp = pg_client.delete(
        f"/api/v1/admin/invites/{inv_to_revoke['id']}",
        headers=_auth_header(super_token),
    )
    assert rev_resp.status_code == 200
    assert rev_resp.json()["revoked_at"] is not None

    assert (
        pg_client.post(
            "/api/v1/auth/accept-invite",
            json={
                "token": inv_to_revoke["invite_token"],
                "name": "Revoked User",
                "phone_number": "9444444444",
                "password": "StrongAdminPass#2026",
            },
        ).status_code
        == 400
    )

    # Nonexistent invite revoke -> 404
    assert (
        pg_client.delete(
            f"/api/v1/admin/invites/{uuid.uuid4()}",
            headers=_auth_header(super_token),
        ).status_code
        == 404
    )

    # 2. Expired invitation -> 400
    inv_to_expire = pg_client.post(
        "/api/v1/admin/invites",
        headers=_auth_header(super_token),
        json={
            "email": "expired.admin@example.com",
            "role": "organization_admin",
            "organization_id": org_id,
        },
    ).json()
    db_exp_inv = seeded_pg_session.scalar(
        select(AdminInvitation).where(AdminInvitation.id == uuid.UUID(inv_to_expire["id"]))
    )
    db_exp_inv.expires_at = datetime.now(UTC) - timedelta(minutes=5)
    seeded_pg_session.flush()

    assert (
        pg_client.post(
            "/api/v1/auth/accept-invite",
            json={
                "token": inv_to_expire["invite_token"],
                "name": "Expired User",
                "phone_number": "9555555555",
                "password": "StrongAdminPass#2026",
            },
        ).status_code
        == 400
    )

    # 3. Active Org Admin whose membership is later deactivated -> existing JWT immediately returns 403
    inv_active = pg_client.post(
        "/api/v1/admin/invites",
        headers=_auth_header(super_token),
        json={
            "email": "active.admin@example.com",
            "role": "organization_admin",
            "organization_id": org_id,
        },
    ).json()
    pg_client.post(
        "/api/v1/auth/accept-invite",
        json={
            "token": inv_active["invite_token"],
            "name": "Active Admin",
            "phone_number": "9666666666",
            "password": "StrongAdminPass#2026",
        },
    )
    oa_token = _login(pg_client, "active.admin@example.com", "StrongAdminPass#2026")
    assert (
        pg_client.post(
            f"/api/v1/admin/organizations/{org_id}/departments",
            headers=_auth_header(oa_token),
            json={"name": "Water"},
        ).status_code
        == 201
    )

    oa_user = seeded_pg_session.scalar(
        select(User).where(User.email == "active.admin@example.com")
    )
    oa_membership = seeded_pg_session.scalar(
        select(UserMembership).where(UserMembership.user_id == oa_user.id)
    )
    oa_membership.is_active = False
    seeded_pg_session.flush()

    assert (
        pg_client.post(
            f"/api/v1/admin/organizations/{org_id}/departments",
            headers=_auth_header(oa_token),
            json={"name": "Roads"},
        ).status_code
        == 403
    )


def test_pg_database_constraints_and_savepoint_integrity(seeded_pg_session: Session) -> None:
    org_a = Organization(
        name="Org A",
        slug="org-a-constraints",
        type=OrganizationType.MUNICIPALITY,
        center_lat=28.6,
        center_lng=77.2,
    )
    org_b = Organization(
        name="Org B",
        slug="org-b-constraints",
        type=OrganizationType.COLLEGE,
        center_lat=19.0,
        center_lng=72.8,
    )
    seeded_pg_session.add_all([org_a, org_b])
    seeded_pg_session.flush()

    dept_b = Department(organization_id=org_b.id, name="IT Support")
    seeded_pg_session.add(dept_b)
    seeded_pg_session.flush()

    citizen = create_platform_super_admin(
        seeded_pg_session,
        name="Constraint Tester",
        email="constraints@example.com",
        phone_number="9777777777",
        password="StrongPassword#2026",
    )
    dept_role = seeded_pg_session.scalar(
        select(Role).where(Role.name == RoleName.DEPARTMENT_ADMIN)
    )

    # 1. Composite FK (fk_membership_dept_org) prevents linking Org A with Org B's department
    with pytest.raises(IntegrityError):
        with seeded_pg_session.begin_nested():
            seeded_pg_session.add(
                UserMembership(
                    user_id=citizen.id,
                    role_id=dept_role.id,
                    organization_id=org_a.id,
                    department_id=dept_b.id,
                )
            )
            seeded_pg_session.flush()

    # 2. Unique constraint (uq_feedback_issue_citizen) enforces 1 feedback per citizen per issue
    other_cat = seeded_pg_session.scalar(
        select(Category).where(Category.organization_id.is_(None), Category.is_other.is_(True))
    )
    issue = Issue(
        tracking_code="CP-2026-99999",
        organization_id=org_a.id,
        reporter_id=citizen.id,
        category_id=other_cat.id,
        title="Broken Lamp",
        description="Street lamp out near gate",
        status=IssueStatus.RESOLVED,
        latitude=28.6,
        longitude=77.2,
    )
    seeded_pg_session.add(issue)
    seeded_pg_session.flush()

    seeded_pg_session.add(
        IssueResolutionFeedback(
            issue_id=issue.id,
            submitted_by_id=citizen.id,
            rating=5,
            is_satisfied=True,
            feedback_text="Fixed promptly",
        )
    )
    seeded_pg_session.flush()

    with pytest.raises(IntegrityError):
        with seeded_pg_session.begin_nested():
            seeded_pg_session.add(
                IssueResolutionFeedback(
                    issue_id=issue.id,
                    submitted_by_id=citizen.id,
                    rating=4,
                    is_satisfied=True,
                )
            )
            seeded_pg_session.flush()
