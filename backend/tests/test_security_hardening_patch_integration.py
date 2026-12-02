"""PostgreSQL & FastAPI HTTP integration tests for the Phase 4 Security Hardening Patch (civicpulse_test_db)."""

from pathlib import Path

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import (
    Category,
    Department,
    Issue,
    IssueStatus,
    Organization,
    OrganizationType,
    User,
)
from app.scripts.create_super_admin import create_platform_super_admin

pytestmark = pytest.mark.integration

_JPEG_BYTES = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00"
_PNG_BYTES = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01"


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _login(client: TestClient, email: str, password: str) -> str:
    resp = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200, resp.text
    return resp.json()["access_token"]


@pytest.fixture()
def isolated_test_uploads(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    get_settings.cache_clear()
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path))
    monkeypatch.setenv("MAX_UPLOAD_SIZE_MB", "1")
    get_settings.cache_clear()
    yield tmp_path
    get_settings.cache_clear()


def test_pg_stats_total_suppression_invite_lock_dept_reject_block_and_media_headers(
    seeded_pg_session: Session,
    pg_client: TestClient,
    isolated_test_uploads: Path,
) -> None:
    create_platform_super_admin(
        seeded_pg_session,
        name="Super Hardening",
        email="super.harden@example.com",
        phone_number="9998887771",
        password="SuperAdminStrong#2026",
    )
    super_token = _login(pg_client, "super.harden@example.com", "SuperAdminStrong#2026")

    org_small = Organization(
        name="Small Org",
        slug="small-org-harden",
        type=OrganizationType.COLLEGE,
        center_lat=28.6139,
        center_lng=77.2090,
        is_active=True,
    )
    org_large = Organization(
        name="Large Org",
        slug="large-org-harden",
        type=OrganizationType.MUNICIPALITY,
        center_lat=19.0760,
        center_lng=72.8777,
        is_active=True,
    )
    seeded_pg_session.add_all([org_small, org_large])
    seeded_pg_session.flush()

    dept = Department(organization_id=org_small.id, name="Civil Works", is_active=True)
    seeded_pg_session.add(dept)
    seeded_pg_session.flush()

    global_cat = seeded_pg_session.scalar(
        select(Category).where(Category.organization_id.is_(None), Category.is_other.is_(False))
    )
    assert global_cat is not None

    # Onboard Org Admin, Moderator, and Dept Admin (exercising FOR UPDATE OF admin_invitations in PG)
    inv_oa = pg_client.post(
        "/api/v1/admin/invites",
        headers=_auth(super_token),
        json={
            "email": "oa.harden@example.com",
            "role": "organization_admin",
            "organization_id": str(org_small.id),
        },
    )
    assert inv_oa.status_code == 201
    oa_raw_token = inv_oa.json()["invite_token"]
    acc_oa = pg_client.post(
        "/api/v1/auth/accept-invite",
        json={
            "token": oa_raw_token,
            "name": "OA Harden",
            "phone_number": "9876543210",
            "password": "StaffPassword#2026",
        },
    )
    assert acc_oa.status_code == 201
    # Replay of same single-use invite token must fail cleanly
    replay = pg_client.post(
        "/api/v1/auth/accept-invite",
        json={
            "token": oa_raw_token,
            "name": "Replay Attempt",
            "phone_number": "9876543210",
            "password": "StaffPassword#2026",
        },
    )
    assert replay.status_code == 400
    oa_token = _login(pg_client, "oa.harden@example.com", "StaffPassword#2026")

    for email, role, dept_id in (
        ("mod.harden@example.com", "moderator", None),
        ("da.harden@example.com", "department_admin", str(dept.id)),
    ):
        payload = {"email": email, "role": role, "organization_id": str(org_small.id)}
        if dept_id is not None:
            payload["department_id"] = dept_id
        inv = pg_client.post("/api/v1/admin/invites", headers=_auth(oa_token), json=payload)
        assert inv.status_code == 201
        acc = pg_client.post(
            "/api/v1/auth/accept-invite",
            json={
                "token": inv.json()["invite_token"],
                "name": role,
                "phone_number": "9876543211",
                "password": "StaffPassword#2026",
            },
        )
        assert acc.status_code == 201

    mod_token = _login(pg_client, "mod.harden@example.com", "StaffPassword#2026")
    da_token = _login(pg_client, "da.harden@example.com", "StaffPassword#2026")

    reg = pg_client.post(
        "/api/v1/auth/register",
        json={
            "name": "Citizen Harden",
            "email": "citizen.harden@example.com",
            "phone_number": "9876543212",
            "password": "CitizenPassword#2026",
        },
    )
    assert reg.status_code == 201
    cit_token = _login(pg_client, "citizen.harden@example.com", "CitizenPassword#2026")
    citizen_id = seeded_pg_session.scalar(
        select(User.id).where(User.email == "citizen.harden@example.com")
    )
    assert citizen_id is not None

    # Create 2 issues in org_small (< 3 threshold) and 3 issues in org_large (>= 3 threshold)
    issue_small_1 = pg_client.post(
        "/api/v1/citizen/issues",
        headers=_auth(cit_token),
        data={
            "organization_id": str(org_small.id),
            "category_id": str(global_cat.id),
            "title": "Small Org Issue One",
            "description": "First issue in small org for stats & headers check.",
            "latitude": "28.6140",
            "longitude": "77.2091",
        },
        files={"photo": ("pic1.jpg", _JPEG_BYTES, "image/jpeg")},
    )
    assert issue_small_1.status_code == 201
    small_1_id = issue_small_1.json()["id"]

    issue_small_2 = pg_client.post(
        "/api/v1/citizen/issues",
        headers=_auth(cit_token),
        data={
            "organization_id": str(org_small.id),
            "category_id": str(global_cat.id),
            "title": "Small Org Issue Two",
            "description": "Second issue in small org for stats suppression check.",
            "latitude": "28.6141",
            "longitude": "77.2092",
        },
    )
    assert issue_small_2.status_code == 201
    small_2_id = issue_small_2.json()["id"]

    for idx in range(3):
        seeded_pg_session.add(
            Issue(
                tracking_code=f"CP-2026-LRG{idx:05d}",
                organization_id=org_large.id,
                reporter_id=citizen_id,
                category_id=global_cat.id,
                title=f"Large Org Issue {idx}",
                description="Large org issue exceeding suppression threshold.",
                status=IssueStatus.SUBMITTED,
                latitude=19.0760,
                longitude=72.8777,
            )
        )
    seeded_pg_session.flush()

    # 1. Public stats total_issues suppressed for org_small (2 < 3), visible for org_large (3 >= 3)
    small_stats = pg_client.get(f"/api/v1/public/stats?organization_id={org_small.id}")
    assert small_stats.status_code == 200
    small_body = small_stats.json()
    assert small_body["total_issues"] is None
    assert small_body["total_issues_suppressed"] is True
    assert all(b["count"] is None and b["is_suppressed"] is True for b in small_body["by_status"])

    large_stats = pg_client.get(f"/api/v1/public/stats?organization_id={org_large.id}")
    assert large_stats.status_code == 200
    large_body = large_stats.json()
    assert large_body["total_issues"] == 3
    assert large_body["total_issues_suppressed"] is False

    # 2. Assign both small-org issues to dept, verify Dept Admin cannot reject via PATCH /status
    for iid in (small_1_id, small_2_id):
        assert (
            pg_client.post(
                f"/api/v1/admin/issues/{iid}/assign",
                headers=_auth(mod_token),
                json={"department_id": str(dept.id)},
            ).status_code
            == 200
        )

    da_reject = pg_client.patch(
        f"/api/v1/admin/issues/{small_1_id}/status",
        headers=_auth(da_token),
        json={"status": "rejected", "note": "Dept admin unauthorized rejection"},
    )
    assert da_reject.status_code == 403

    # Dept Admin legitimate assigned -> in_progress -> resolve preserved
    da_progress = pg_client.patch(
        f"/api/v1/admin/issues/{small_1_id}/status",
        headers=_auth(da_token),
        json={"status": "in_progress", "note": "Crew dispatched."},
    )
    assert da_progress.status_code == 200
    assert da_progress.json()["status"] == "in_progress"

    da_resolve = pg_client.post(
        f"/api/v1/admin/issues/{small_1_id}/resolve",
        headers=_auth(da_token),
        data={"resolution_note": "Resolved with validated proof image."},
        files={"resolution_proof": ("proof.png", _PNG_BYTES, "image/png")},
    )
    assert da_resolve.status_code == 200

    # Org Admin / Moderator CAN reject via PATCH /status when policy dictates
    mod_reject = pg_client.patch(
        f"/api/v1/admin/issues/{small_2_id}/status",
        headers=_auth(mod_token),
        json={"status": "rejected", "note": "Out of jurisdiction per policy."},
    )
    assert mod_reject.status_code == 200
    assert mod_reject.json()["status"] == "rejected"

    # 3. Private image endpoints return X-Content-Type-Options: nosniff + Cache-Control: private, no-store
    for media_url, token in (
        (f"/api/v1/citizen/issues/{small_1_id}/photo", cit_token),
        (f"/api/v1/citizen/issues/{small_1_id}/resolution-proof", cit_token),
        (f"/api/v1/admin/issues/{small_1_id}/photo", da_token),
        (f"/api/v1/admin/issues/{small_1_id}/resolution-proof", da_token),
    ):
        resp = pg_client.get(media_url, headers=_auth(token))
        assert resp.status_code == 200
        assert resp.headers["cache-control"] == "private, no-store"
        assert resp.headers["x-content-type-options"] == "nosniff"
