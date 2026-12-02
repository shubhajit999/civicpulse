"""PostgreSQL & real FastAPI HTTP integration tests for Phase 4 Step 2 (civicpulse_test_db)."""

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Category, Issue, IssueStatus, Organization, OrganizationType
from app.scripts.create_super_admin import create_platform_super_admin

pytestmark = pytest.mark.integration


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _login(client: TestClient, email: str, password: str) -> str:
    resp = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200, resp.text
    return resp.json()["access_token"]


def _onboard_staff(
    client: TestClient,
    inviter_token: str,
    *,
    email: str,
    role: str,
    org_id: str,
    name: str,
    password: str,
    dept_id: str | None = None,
) -> str:
    payload = {"email": email, "role": role, "organization_id": org_id}
    if dept_id is not None:
        payload["department_id"] = dept_id
    inv = client.post("/api/v1/admin/invites", headers=_auth(inviter_token), json=payload)
    assert inv.status_code == 201, inv.text
    acc = client.post(
        "/api/v1/auth/accept-invite",
        json={
            "token": inv.json()["invite_token"],
            "name": name,
            "phone_number": "9876543210",
            "password": password,
        },
    )
    assert acc.status_code == 201, acc.text
    return _login(client, email, password)


def test_http_global_and_org_category_management_rbac_and_other_protection(
    seeded_pg_session: Session,
    pg_client: TestClient,
) -> None:
    create_platform_super_admin(
        seeded_pg_session,
        name="Super Admin",
        email="super.cat@example.com",
        phone_number="9998887771",
        password="SuperAdminStrong#2026",
    )
    super_token = _login(pg_client, "super.cat@example.com", "SuperAdminStrong#2026")

    org_a = pg_client.post(
        "/api/v1/platform/organizations",
        headers=_auth(super_token),
        json={
            "name": "Alpha University",
            "slug": "alpha-univ",
            "type": "university",
            "center_lat": 28.6139,
            "center_lng": 77.2090,
        },
    ).json()
    org_b = pg_client.post(
        "/api/v1/platform/organizations",
        headers=_auth(super_token),
        json={
            "name": "Beta Municipality",
            "slug": "beta-city",
            "type": "municipality",
            "center_lat": 19.0760,
            "center_lng": 72.8777,
        },
    ).json()
    org_a_id = org_a["id"]
    org_b_id = org_b["id"]

    oa_a_token = _onboard_staff(
        pg_client,
        super_token,
        email="oa.alpha@example.com",
        role="organization_admin",
        org_id=org_a_id,
        name="Alpha Admin",
        password="OrgAdminPass#2026",
    )
    dept_a = pg_client.post(
        f"/api/v1/admin/organizations/{org_a_id}/departments",
        headers=_auth(oa_a_token),
        json={"name": "Facilities"},
    ).json()
    mod_a_token = _onboard_staff(
        pg_client,
        oa_a_token,
        email="mod.alpha@example.com",
        role="moderator",
        org_id=org_a_id,
        name="Alpha Mod",
        password="ModeratorPass#2026",
    )
    dept_a_token = _onboard_staff(
        pg_client,
        oa_a_token,
        email="dept.alpha@example.com",
        role="department_admin",
        org_id=org_a_id,
        dept_id=dept_a["id"],
        name="Alpha Dept Admin",
        password="DeptAdminPass#2026",
    )

    # 1. Global categories: Platform Super Admin creates/updates/deletes; non-super denied (403)
    g_create = pg_client.post(
        "/api/v1/platform/categories",
        headers=_auth(super_token),
        json={"name": "Public Transport", "description": "Bus stops & transit shelters"},
    )
    assert g_create.status_code == 201
    g_cat_id = g_create.json()["id"]

    assert (
        pg_client.post(
            "/api/v1/platform/categories",
            headers=_auth(oa_a_token),
            json={"name": "Unauthorized Global"},
        ).status_code
        == 403
    )

    # Reserved 'Other' protection
    global_cats = pg_client.get("/api/v1/platform/categories", headers=_auth(super_token)).json()
    other_cat = next(c for c in global_cats if c["is_other"] is True)
    assert other_cat["name"] == "Other"

    assert (
        pg_client.post(
            "/api/v1/platform/categories",
            headers=_auth(super_token),
            json={"name": "other"},
        ).status_code
        == 422
    )
    assert (
        pg_client.patch(
            f"/api/v1/platform/categories/{other_cat['id']}",
            headers=_auth(super_token),
            json={"name": "Anything Else"},
        ).status_code
        == 400
    )
    assert (
        pg_client.patch(
            f"/api/v1/platform/categories/{other_cat['id']}",
            headers=_auth(super_token),
            json={"is_active": False},
        ).status_code
        == 400
    )
    assert (
        pg_client.delete(
            f"/api/v1/platform/categories/{other_cat['id']}",
            headers=_auth(super_token),
        ).status_code
        == 400
    )

    # Global update & unused delete work cleanly
    assert (
        pg_client.patch(
            f"/api/v1/platform/categories/{g_cat_id}",
            headers=_auth(super_token),
            json={"description": "Updated description"},
        ).status_code
        == 200
    )
    assert (
        pg_client.delete(
            f"/api/v1/platform/categories/{g_cat_id}",
            headers=_auth(super_token),
        ).status_code
        == 200
    )

    # 2. Organization-specific categories: Org A Admin creates/lists/updates; Org B isolated
    org_cat_resp = pg_client.post(
        f"/api/v1/admin/organizations/{org_a_id}/categories",
        headers=_auth(oa_a_token),
        json={"name": "Hostel Wi-Fi", "description": "Dormitory network issues"},
    )
    assert org_cat_resp.status_code == 201
    org_cat_id = org_cat_resp.json()["id"]
    assert org_cat_resp.json()["organization_id"] == org_a_id

    # Duplicate org category name (case-insensitive) -> 409
    assert (
        pg_client.post(
            f"/api/v1/admin/organizations/{org_a_id}/categories",
            headers=_auth(oa_a_token),
            json={"name": "hostel wi-fi"},
        ).status_code
        == 409
    )

    # Cross-org isolation -> 403
    assert (
        pg_client.post(
            f"/api/v1/admin/organizations/{org_b_id}/categories",
            headers=_auth(oa_a_token),
            json={"name": "Cross Org Cat"},
        ).status_code
        == 403
    )

    # Moderator can list Org A categories (200), cannot create/modify (403)
    assert (
        pg_client.get(
            f"/api/v1/admin/organizations/{org_a_id}/categories",
            headers=_auth(mod_a_token),
        ).status_code
        == 200
    )
    assert (
        pg_client.post(
            f"/api/v1/admin/organizations/{org_a_id}/categories",
            headers=_auth(mod_a_token),
            json={"name": "Mod Forbidden"},
        ).status_code
        == 403
    )

    # Dept Admin denied category management (403)
    assert (
        pg_client.get(
            f"/api/v1/admin/organizations/{org_a_id}/categories",
            headers=_auth(dept_a_token),
        ).status_code
        == 403
    )

    # Org Admin cannot modify global category ('Other') -> 403
    assert (
        pg_client.patch(
            f"/api/v1/admin/organizations/{org_a_id}/categories/{other_cat['id']}",
            headers=_auth(oa_a_token),
            json={"description": "Tamper"},
        ).status_code
        == 403
    )

    # Org A Admin updates & deletes its own unused custom category
    assert (
        pg_client.patch(
            f"/api/v1/admin/organizations/{org_a_id}/categories/{org_cat_id}",
            headers=_auth(oa_a_token),
            json={"name": "Campus Wi-Fi"},
        ).status_code
        == 200
    )
    assert (
        pg_client.delete(
            f"/api/v1/admin/organizations/{org_a_id}/categories/{org_cat_id}",
            headers=_auth(oa_a_token),
        ).status_code
        == 200
    )


def test_http_public_apis_zero_pii_anonymized_coords_and_stats_suppression(
    seeded_pg_session: Session,
    pg_client: TestClient,
) -> None:
    # Register a real citizen so we can confirm citizen PII never leaks in public responses
    citizen_reg = pg_client.post(
        "/api/v1/auth/register",
        json={
            "name": "Priya Nair Sensitive Name",
            "email": "priya.nair.private@example.com",
            "phone_number": "9811122233",
            "password": "CitizenPassword#2026",
        },
    ).json()
    citizen_id = citizen_reg["id"]

    org_active = Organization(
        name="Active Civic Org",
        slug="active-civic-org",
        type=OrganizationType.MUNICIPALITY,
        center_lat=28.6139,
        center_lng=77.2090,
        is_active=True,
    )
    org_inactive = Organization(
        name="Hidden Inactive Org",
        slug="hidden-inactive-org",
        type=OrganizationType.COLLEGE,
        center_lat=19.0760,
        center_lng=72.8777,
        is_active=False,
    )
    seeded_pg_session.add_all([org_active, org_inactive])
    seeded_pg_session.flush()

    custom_cat = Category(
        organization_id=org_active.id,
        name="Campus Shuttle",
        is_other=False,
        is_active=True,
    )
    inactive_global_cat = Category(
        organization_id=None,
        name="Deprecated Global Category",
        is_other=False,
        is_active=False,
    )
    seeded_pg_session.add_all([custom_cat, inactive_global_cat])
    seeded_pg_session.flush()

    other_cat = seeded_pg_session.scalar(
        select(Category).where(Category.organization_id.is_(None), Category.is_other.is_(True))
    )
    roads_cat = seeded_pg_session.scalar(
        select(Category).where(
            Category.organization_id.is_(None), Category.name == "Roads & Infrastructure"
        )
    )

    # 3 issues in roads_cat (above suppression threshold) + 1 issue in custom_cat using 'Other'
    # + 1 issue in inactive org (must never appear)
    issues = [
        Issue(
            tracking_code=f"CP-2026-000{i}",
            organization_id=org_active.id,
            reporter_id=citizen_id,
            category_id=roads_cat.id,
            title=f"Secret Private Title {i}",
            description=f"Private description mentioning Dorm 402 and phone 9811122233 #{i}",
            status=IssueStatus.SUBMITTED,
            photo_path=f"issues/{org_active.id}/secret_{i}.jpg",
            resolution_proof_path=f"resolutions/{org_active.id}/proof_{i}.png",
            latitude=28.613945,
            longitude=77.209012,
        )
        for i in range(1, 4)
    ]
    issues.append(
        Issue(
            tracking_code="CP-2026-0004",
            organization_id=org_active.id,
            reporter_id=citizen_id,
            category_id=other_cat.id,
            custom_category_label="Sensitive Custom Label Text",
            title="Private Other Title",
            description="Sensitive other issue description",
            status=IssueStatus.IN_PROGRESS,
            latitude=28.613945,
            longitude=77.209012,
        )
    )
    issues.append(
        Issue(
            tracking_code="CP-2026-0005",
            organization_id=org_active.id,
            reporter_id=citizen_id,
            category_id=custom_cat.id,
            title="Private Shuttle Title",
            description="Shuttle issue description",
            status=IssueStatus.IN_PROGRESS,
            latitude=28.613945,
            longitude=77.209012,
        )
    )
    issues.append(
        Issue(
            tracking_code="CP-2026-0006",
            organization_id=org_inactive.id,
            reporter_id=citizen_id,
            category_id=roads_cat.id,
            title="Inactive Org Issue",
            description="Should never show publicly",
            status=IssueStatus.SUBMITTED,
            latitude=19.076012,
            longitude=72.877745,
        )
    )
    seeded_pg_session.add_all(issues)
    seeded_pg_session.flush()

    # 1. Public organizations: active only
    orgs_resp = pg_client.get("/api/v1/public/organizations")
    assert orgs_resp.status_code == 200
    org_names = [o["name"] for o in orgs_resp.json()]
    assert "Active Civic Org" in org_names
    assert "Hidden Inactive Org" not in org_names

    # 1b. Public global categories: active global only, excludes org-specific and inactive global
    global_cats_resp = pg_client.get("/api/v1/public/categories")
    assert global_cats_resp.status_code == 200
    global_cats = global_cats_resp.json()
    global_cat_names = [c["name"] for c in global_cats]
    assert "Roads & Infrastructure" in global_cat_names
    assert "Other" in global_cat_names
    assert global_cat_names[-1] == "Other"
    assert "Campus Shuttle" not in global_cat_names
    assert "Deprecated Global Category" not in global_cat_names
    for item in global_cats:
        assert item["organization_id"] is None
        assert set(item.keys()) == {"id", "organization_id", "name", "is_other"}

    # 2. Public categories for org_active: global (including Other) + org_active custom only
    cats_resp = pg_client.get(f"/api/v1/public/organizations/{org_active.id}/categories")
    assert cats_resp.status_code == 200
    cat_names = [c["name"] for c in cats_resp.json()]
    assert "Other" in cat_names
    assert "Campus Shuttle" in cat_names
    assert "Deprecated Global Category" not in cat_names
    assert pg_client.get(f"/api/v1/public/organizations/{org_inactive.id}/categories").status_code == 404

    # 2b. Public issues can be filtered globally by global category_id without organization_id
    filtered_global_issues = pg_client.get(f"/api/v1/public/issues?category_id={roads_cat.id}")
    assert filtered_global_issues.status_code == 200
    assert filtered_global_issues.json()["total"] == 3

    # 3. Public issues: paginated, anonymized coords, zero PII / tracking codes / titles / paths
    pub_issues = pg_client.get("/api/v1/public/issues?page=1&page_size=2")
    assert pub_issues.status_code == 200
    body = pub_issues.json()
    assert body["total"] == 5  # inactive org excluded
    assert len(body["items"]) == 2
    raw_text = pub_issues.text
    for sensitive in (
        "Priya Nair",
        "priya.nair.private@example.com",
        "9811122233",
        str(citizen_id),
        "CP-2026-",
        "Secret Private Title",
        "Dorm 402",
        "secret_1.jpg",
        "proof_1.png",
        "28.613945",
        "77.209012",
        "Sensitive Custom Label Text",
        "Hidden Inactive Org",
    ):
        assert sensitive not in raw_text

    # Confirm exact rounded coords
    for item in body["items"]:
        assert item["approx_latitude"] == 28.614
        assert item["approx_longitude"] == 77.209

    # 4. Public stats: small groups (<3) suppressed, >=3 exact
    stats_resp = pg_client.get("/api/v1/public/stats")
    assert stats_resp.status_code == 200
    stats = stats_resp.json()
    assert stats["total_issues"] == 5
    assert stats["min_group_threshold"] == 3

    status_buckets = {b["key"]: b for b in stats["by_status"]}
    assert status_buckets["submitted"]["count"] == 3
    assert status_buckets["submitted"]["is_suppressed"] is False
    assert status_buckets["in_progress"]["count"] is None
    assert status_buckets["in_progress"]["is_suppressed"] is True

    cat_buckets = {b["key"]: b for b in stats["by_category"]}
    assert cat_buckets[str(roads_cat.id)]["count"] == 3
    assert cat_buckets[str(roads_cat.id)]["is_suppressed"] is False
    assert cat_buckets[str(custom_cat.id)]["count"] is None
    assert cat_buckets[str(custom_cat.id)]["is_suppressed"] is True
    assert cat_buckets[str(custom_cat.id)]["label"] == "Suppressed Custom Category"
