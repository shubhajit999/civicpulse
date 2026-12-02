"""PostgreSQL & real FastAPI HTTP integration tests for Phase 4 Step 4 (civicpulse_test_db)."""

from pathlib import Path

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import (
    Category,
    Department,
    DuplicateAction,
    IssueDuplicateHistory,
    IssueReopenRequest,
    IssueStatus,
    IssueStatusHistory,
    Organization,
    OrganizationType,
    ReopenReviewStatus,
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


def _register_citizen(
    client: TestClient,
    *,
    name: str,
    email: str,
    password: str = "CitizenPass#2026",
) -> str:
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "name": name,
            "email": email,
            "phone_number": "9876543210",
            "password": password,
        },
    )
    assert reg.status_code == 201, reg.text
    return _login(client, email, password)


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
    payload: dict[str, str] = {"email": email, "role": role, "organization_id": org_id}
    if dept_id is not None:
        payload["department_id"] = dept_id
    inv = client.post("/api/v1/admin/invites", headers=_auth(inviter_token), json=payload)
    assert inv.status_code == 201, inv.text
    acc = client.post(
        "/api/v1/auth/accept-invite",
        json={
            "token": inv.json()["invite_token"],
            "name": name,
            "phone_number": "9876543211",
            "password": password,
        },
    )
    assert acc.status_code == 201, acc.text
    return _login(client, email, password)


@pytest.fixture()
def isolated_test_uploads(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    get_settings.cache_clear()
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path))
    monkeypatch.setenv("MAX_UPLOAD_SIZE_MB", "1")
    get_settings.cache_clear()
    yield tmp_path
    get_settings.cache_clear()


def _setup_orgs_depts_and_staff(
    seeded_pg_session: Session,
    pg_client: TestClient,
) -> dict[str, str]:
    create_platform_super_admin(
        seeded_pg_session,
        name="Platform Super Admin",
        email="super.s4@example.com",
        phone_number="9998887771",
        password="SuperAdminStrong#2026",
    )
    super_token = _login(pg_client, "super.s4@example.com", "SuperAdminStrong#2026")

    org_a = Organization(
        name="Alpha Institute",
        slug="alpha-inst-s4",
        type=OrganizationType.COLLEGE,
        center_lat=28.6139,
        center_lng=77.2090,
        is_active=True,
    )
    org_b = Organization(
        name="Beta City",
        slug="beta-city-s4",
        type=OrganizationType.MUNICIPALITY,
        center_lat=19.0760,
        center_lng=72.8777,
        is_active=True,
    )
    seeded_pg_session.add_all([org_a, org_b])
    seeded_pg_session.flush()

    dept_a1 = Department(organization_id=org_a.id, name="Water Works", is_active=True)
    dept_a2 = Department(organization_id=org_a.id, name="Electrical", is_active=True)
    dept_a_inactive = Department(organization_id=org_a.id, name="Archived Dept", is_active=False)
    dept_b1 = Department(organization_id=org_b.id, name="Roads Beta", is_active=True)
    seeded_pg_session.add_all([dept_a1, dept_a2, dept_a_inactive, dept_b1])
    seeded_pg_session.flush()

    global_cat = seeded_pg_session.scalar(
        select(Category).where(Category.organization_id.is_(None), Category.is_other.is_(False))
    )
    assert global_cat is not None

    oa_a_token = _onboard_staff(
        pg_client,
        super_token,
        email="oa.a.s4@example.com",
        role="organization_admin",
        org_id=str(org_a.id),
        name="Org Admin A",
        password="StaffPassword#2026",
    )
    oa_b_token = _onboard_staff(
        pg_client,
        super_token,
        email="oa.b.s4@example.com",
        role="organization_admin",
        org_id=str(org_b.id),
        name="Org Admin B",
        password="StaffPassword#2026",
    )
    mod_a_token = _onboard_staff(
        pg_client,
        oa_a_token,
        email="mod.a.s4@example.com",
        role="moderator",
        org_id=str(org_a.id),
        name="Moderator A",
        password="StaffPassword#2026",
    )
    da_a1_token = _onboard_staff(
        pg_client,
        oa_a_token,
        email="da.a1.s4@example.com",
        role="department_admin",
        org_id=str(org_a.id),
        dept_id=str(dept_a1.id),
        name="Dept Admin A1",
        password="StaffPassword#2026",
    )
    da_a2_token = _onboard_staff(
        pg_client,
        oa_a_token,
        email="da.a2.s4@example.com",
        role="department_admin",
        org_id=str(org_a.id),
        dept_id=str(dept_a2.id),
        name="Dept Admin A2",
        password="StaffPassword#2026",
    )
    citizen_token = _register_citizen(pg_client, name="Citizen One", email="citizen.s4@example.com")

    return {
        "super_token": super_token,
        "oa_a_token": oa_a_token,
        "oa_b_token": oa_b_token,
        "mod_a_token": mod_a_token,
        "da_a1_token": da_a1_token,
        "da_a2_token": da_a2_token,
        "citizen_token": citizen_token,
        "org_a_id": str(org_a.id),
        "org_b_id": str(org_b.id),
        "dept_a1_id": str(dept_a1.id),
        "dept_a2_id": str(dept_a2.id),
        "dept_a_inactive_id": str(dept_a_inactive.id),
        "dept_b1_id": str(dept_b1.id),
        "cat_id": str(global_cat.id),
    }


def _submit_issue(
    client: TestClient,
    token: str,
    *,
    org_id: str,
    cat_id: str,
    title: str,
    with_photo: bool = True,
) -> str:
    files = {"photo": ("issue.jpg", _JPEG_BYTES, "image/jpeg")} if with_photo else None
    resp = client.post(
        "/api/v1/citizen/issues",
        headers=_auth(token),
        data={
            "organization_id": org_id,
            "category_id": cat_id,
            "title": title,
            "description": f"Detailed report for {title} requiring inspection.",
            "latitude": "28.6140",
            "longitude": "77.2091",
            "location_label": "Block C Courtyard",
        },
        files=files,
    )
    assert resp.status_code == 201, resp.text
    return resp.json()["id"]


def test_http_admin_scope_isolation_triage_assignment_transitions_and_resolution(
    seeded_pg_session: Session,
    pg_client: TestClient,
    isolated_test_uploads: Path,
) -> None:
    env = _setup_orgs_depts_and_staff(seeded_pg_session, pg_client)

    issue_a1_id = _submit_issue(
        pg_client,
        env["citizen_token"],
        org_id=env["org_a_id"],
        cat_id=env["cat_id"],
        title="Broken water main near gate",
    )
    issue_a2_id = _submit_issue(
        pg_client,
        env["citizen_token"],
        org_id=env["org_a_id"],
        cat_id=env["cat_id"],
        title="Duplicate style false alarm",
        with_photo=False,
    )
    issue_b_id = _submit_issue(
        pg_client,
        env["citizen_token"],
        org_id=env["org_b_id"],
        cat_id=env["cat_id"],
        title="Org B broken hydrant",
        with_photo=False,
    )

    # Platform Super Admin and Citizens are denied access to org/dept staff issue endpoints.
    for denied_token in (env["super_token"], env["citizen_token"]):
        assert pg_client.get("/api/v1/admin/issues", headers=_auth(denied_token)).status_code == 403
        assert (
            pg_client.get(f"/api/v1/admin/issues/{issue_a1_id}", headers=_auth(denied_token)).status_code
            == 403
        )

    # Org Admin B cannot access Org A issues or filter by Org A / Dept A1.
    list_b = pg_client.get("/api/v1/admin/issues", headers=_auth(env["oa_b_token"]))
    assert list_b.status_code == 200
    assert [item["id"] for item in list_b.json()["items"]] == [issue_b_id]
    assert (
        pg_client.get(
            f"/api/v1/admin/issues?organization_id={env['org_a_id']}",
            headers=_auth(env["oa_b_token"]),
        ).status_code
        == 403
    )
    assert (
        pg_client.get(f"/api/v1/admin/issues/{issue_a1_id}", headers=_auth(env["oa_b_token"])).status_code
        == 403
    )

    # Dept Admin A1 cannot view unassigned issues, cannot triage, and cannot assign departments.
    assert pg_client.get("/api/v1/admin/issues", headers=_auth(env["da_a1_token"])).json()["items"] == []
    assert (
        pg_client.get(f"/api/v1/admin/issues/{issue_a1_id}", headers=_auth(env["da_a1_token"])).status_code
        == 403
    )
    assert (
        pg_client.post(
            f"/api/v1/admin/issues/{issue_a1_id}/triage",
            headers=_auth(env["da_a1_token"]),
            json={"action": "under_review"},
        ).status_code
        == 403
    )
    assert (
        pg_client.post(
            f"/api/v1/admin/issues/{issue_a1_id}/assign",
            headers=_auth(env["da_a1_token"]),
            json={"department_id": env["dept_a1_id"]},
        ).status_code
        == 403
    )

    # Invalid direct transitions before assignment must fail cleanly.
    assert (
        pg_client.patch(
            f"/api/v1/admin/issues/{issue_a1_id}/status",
            headers=_auth(env["oa_a_token"]),
            json={"status": "in_progress"},
        ).status_code
        == 400
    )

    # Moderator A triages issue_a1 to under_review, and rejects issue_a2 with mandatory note.
    triage_ok = pg_client.post(
        f"/api/v1/admin/issues/{issue_a1_id}/triage",
        headers=_auth(env["mod_a_token"]),
        json={"action": "under_review", "note": "Verified location photo."},
    )
    assert triage_ok.status_code == 200, triage_ok.text
    assert triage_ok.json()["status"] == "under_review"

    reject_no_note = pg_client.post(
        f"/api/v1/admin/issues/{issue_a2_id}/triage",
        headers=_auth(env["mod_a_token"]),
        json={"action": "rejected"},
    )
    assert reject_no_note.status_code == 422

    reject_ok = pg_client.post(
        f"/api/v1/admin/issues/{issue_a2_id}/triage",
        headers=_auth(env["mod_a_token"]),
        json={"action": "rejected", "note": "Spam test submission."},
    )
    assert reject_ok.status_code == 200
    assert reject_ok.json()["status"] == "rejected"
    # Rejected issue is terminal; cannot assign or update further.
    assert (
        pg_client.post(
            f"/api/v1/admin/issues/{issue_a2_id}/assign",
            headers=_auth(env["mod_a_token"]),
            json={"department_id": env["dept_a1_id"]},
        ).status_code
        == 400
    )

    # Moderator A cannot assign to inactive department or cross-org department.
    assert (
        pg_client.post(
            f"/api/v1/admin/issues/{issue_a1_id}/assign",
            headers=_auth(env["mod_a_token"]),
            json={"department_id": env["dept_a_inactive_id"]},
        ).status_code
        == 400
    )
    assert (
        pg_client.post(
            f"/api/v1/admin/issues/{issue_a1_id}/assign",
            headers=_auth(env["mod_a_token"]),
            json={"department_id": env["dept_b1_id"]},
        ).status_code
        == 400
    )

    # Moderator A assigns issue_a1 to Dept A1.
    assign_ok = pg_client.post(
        f"/api/v1/admin/issues/{issue_a1_id}/assign",
        headers=_auth(env["mod_a_token"]),
        json={"department_id": env["dept_a1_id"], "note": "Dispatched to Water Works."},
    )
    assert assign_ok.status_code == 200, assign_ok.text
    assert assign_ok.json()["status"] == "assigned"
    assert assign_ok.json()["department_id"] == env["dept_a1_id"]

    # Strict dept isolation: Dept Admin A1 sees issue_a1; Dept Admin A2 cannot.
    list_da1 = pg_client.get("/api/v1/admin/issues", headers=_auth(env["da_a1_token"]))
    assert list_da1.status_code == 200
    assert [item["id"] for item in list_da1.json()["items"]] == [issue_a1_id]

    assert pg_client.get("/api/v1/admin/issues", headers=_auth(env["da_a2_token"])).json()["items"] == []
    assert (
        pg_client.get(f"/api/v1/admin/issues/{issue_a1_id}", headers=_auth(env["da_a2_token"])).status_code
        == 403
    )
    assert (
        pg_client.get(
            f"/api/v1/admin/issues?department_id={env['dept_a2_id']}",
            headers=_auth(env["da_a1_token"]),
        ).status_code
        == 403
    )

    # Dept Admin A1 views issue photo; Dept Admin A2 gets 403.
    photo_da1 = pg_client.get(
        f"/api/v1/admin/issues/{issue_a1_id}/photo",
        headers=_auth(env["da_a1_token"]),
    )
    assert photo_da1.status_code == 200
    assert photo_da1.content == _JPEG_BYTES
    assert photo_da1.headers["cache-control"] == "private, no-store"
    assert (
        pg_client.get(
            f"/api/v1/admin/issues/{issue_a1_id}/photo",
            headers=_auth(env["da_a2_token"]),
        ).status_code
        == 403
    )

    # Moderator does NOT have issue:update_status or issue:resolve -> 403.
    assert (
        pg_client.patch(
            f"/api/v1/admin/issues/{issue_a1_id}/status",
            headers=_auth(env["mod_a_token"]),
            json={"status": "in_progress"},
        ).status_code
        == 403
    )
    assert (
        pg_client.post(
            f"/api/v1/admin/issues/{issue_a1_id}/resolve",
            headers=_auth(env["mod_a_token"]),
            data={"resolution_note": "Moderator trying resolve"},
            files={"resolution_proof": ("proof.png", _PNG_BYTES, "image/png")},
        ).status_code
        == 403
    )

    # Dept Admin A1 moves issue_a1 to in_progress.
    in_prog = pg_client.patch(
        f"/api/v1/admin/issues/{issue_a1_id}/status",
        headers=_auth(env["da_a1_token"]),
        json={"status": "in_progress", "note": "Crew on site replacing valve."},
    )
    assert in_prog.status_code == 200
    assert in_prog.json()["status"] == "in_progress"

    # Bad resolution proof (spoofed extension/magic bytes) rejected with 400 and leaves no file.
    bad_resolve = pg_client.post(
        f"/api/v1/admin/issues/{issue_a1_id}/resolve",
        headers=_auth(env["da_a1_token"]),
        data={"resolution_note": "Completed repair with spoofed proof."},
        files={"resolution_proof": ("fake.png", b"NOT_A_PNG", "image/png")},
    )
    assert bad_resolve.status_code == 400

    # Dept Admin A2 cannot resolve Dept A1's issue.
    assert (
        pg_client.post(
            f"/api/v1/admin/issues/{issue_a1_id}/resolve",
            headers=_auth(env["da_a2_token"]),
            data={"resolution_note": "Wrong department trying to resolve."},
            files={"resolution_proof": ("proof.png", _PNG_BYTES, "image/png")},
        ).status_code
        == 403
    )

    # Dept Admin A1 resolves issue_a1 with valid PNG proof.
    resolved = pg_client.post(
        f"/api/v1/admin/issues/{issue_a1_id}/resolve",
        headers=_auth(env["da_a1_token"]),
        data={"resolution_note": "Installed new valve and restored water pressure."},
        files={"resolution_proof": ("proof.png", _PNG_BYTES, "image/png")},
    )
    assert resolved.status_code == 200, resolved.text
    resolved_body = resolved.json()
    assert resolved_body["status"] == "resolved"
    assert resolved_body["has_resolution_proof"] is True
    assert resolved_body["resolved_at"] is not None
    assert "resolution_proof_path" not in resolved_body
    assert "photo_path" not in resolved_body

    # Verify history chain: submitted -> under_review -> assigned -> in_progress -> resolved
    statuses = [h["new_status"] for h in resolved_body["status_history"]]
    assert statuses == ["submitted", "under_review", "assigned", "in_progress", "resolved"]

    # Resolution proof streams safely to Dept Admin A1 and fails 403 for Dept Admin A2 & Org Admin B.
    proof_resp = pg_client.get(
        f"/api/v1/admin/issues/{issue_a1_id}/resolution-proof",
        headers=_auth(env["da_a1_token"]),
    )
    assert proof_resp.status_code == 200
    assert proof_resp.content == _PNG_BYTES
    assert (
        pg_client.get(
            f"/api/v1/admin/issues/{issue_a1_id}/resolution-proof",
            headers=_auth(env["da_a2_token"]),
        ).status_code
        == 403
    )
    assert (
        pg_client.get(
            f"/api/v1/admin/issues/{issue_a1_id}/resolution-proof",
            headers=_auth(env["oa_b_token"]),
        ).status_code
        == 403
    )

    # Verify DB persistence of IssueStatusHistory count for issue_a1
    history_count = seeded_pg_session.scalar(
        select(func.count())
        .select_from(IssueStatusHistory)
        .where(IssueStatusHistory.issue_id == resolved_body["id"])
    )
    assert history_count == 5


def test_http_duplicate_audit_chain_cycle_prevention_and_reopen_moderation(
    seeded_pg_session: Session,
    pg_client: TestClient,
    isolated_test_uploads: Path,
) -> None:
    env = _setup_orgs_depts_and_staff(seeded_pg_session, pg_client)

    orig_id = _submit_issue(
        pg_client,
        env["citizen_token"],
        org_id=env["org_a_id"],
        cat_id=env["cat_id"],
        title="Primary streetlight outage",
        with_photo=False,
    )
    dup_id = _submit_issue(
        pg_client,
        env["citizen_token"],
        org_id=env["org_a_id"],
        cat_id=env["cat_id"],
        title="Duplicate streetlight report",
        with_photo=False,
    )
    third_id = _submit_issue(
        pg_client,
        env["citizen_token"],
        org_id=env["org_a_id"],
        cat_id=env["cat_id"],
        title="Third streetlight report",
        with_photo=False,
    )
    other_org_id = _submit_issue(
        pg_client,
        env["citizen_token"],
        org_id=env["org_b_id"],
        cat_id=env["cat_id"],
        title="Org B unrelated report",
        with_photo=False,
    )

    # Assign orig_id & dup_id to Dept A1 to prove Dept Admin still cannot mark duplicates (403).
    assert (
        pg_client.post(
            f"/api/v1/admin/issues/{orig_id}/assign",
            headers=_auth(env["mod_a_token"]),
            json={"department_id": env["dept_a1_id"]},
        ).status_code
        == 200
    )
    assert (
        pg_client.post(
            f"/api/v1/admin/issues/{dup_id}/assign",
            headers=_auth(env["mod_a_token"]),
            json={"department_id": env["dept_a1_id"]},
        ).status_code
        == 200
    )
    assert (
        pg_client.post(
            f"/api/v1/admin/issues/{dup_id}/duplicate",
            headers=_auth(env["da_a1_token"]),
            json={"original_issue_id": orig_id, "reason": "Dept admin attempt"},
        ).status_code
        == 403
    )

    # Cross-org & self-duplication rejected (400).
    assert (
        pg_client.post(
            f"/api/v1/admin/issues/{dup_id}/duplicate",
            headers=_auth(env["mod_a_token"]),
            json={"original_issue_id": dup_id, "reason": "Self link test"},
        ).status_code
        == 400
    )
    assert (
        pg_client.post(
            f"/api/v1/admin/issues/{dup_id}/duplicate",
            headers=_auth(env["mod_a_token"]),
            json={"original_issue_id": other_org_id, "reason": "Cross org link test"},
        ).status_code
        == 400
    )

    # Moderator A marks dup_id -> duplicate of orig_id.
    mark_resp = pg_client.post(
        f"/api/v1/admin/issues/{dup_id}/duplicate",
        headers=_auth(env["mod_a_token"]),
        json={"original_issue_id": orig_id, "reason": "Same pole number outside north block."},
    )
    assert mark_resp.status_code == 200, mark_resp.text
    mark_body = mark_resp.json()
    assert mark_body["status"] == "duplicate"
    assert mark_body["duplicate_of_id"] == orig_id
    assert len(mark_body["duplicate_history"]) == 1
    assert mark_body["duplicate_history"][0]["action"] == DuplicateAction.MARKED_DUPLICATE.value
    assert mark_body["status_history"][-1]["new_status"] == "duplicate"

    # Chain prevention: cannot mark third_id as duplicate of dup_id.
    assert (
        pg_client.post(
            f"/api/v1/admin/issues/{third_id}/duplicate",
            headers=_auth(env["mod_a_token"]),
            json={"original_issue_id": dup_id, "reason": "Chain attempt"},
        ).status_code
        == 400
    )
    # Cycle / canonical-parent prevention: cannot mark orig_id as duplicate of dup_id or third_id.
    assert (
        pg_client.post(
            f"/api/v1/admin/issues/{orig_id}/duplicate",
            headers=_auth(env["mod_a_token"]),
            json={"original_issue_id": dup_id, "reason": "Cycle attempt"},
        ).status_code
        == 400
    )
    assert (
        pg_client.post(
            f"/api/v1/admin/issues/{orig_id}/duplicate",
            headers=_auth(env["mod_a_token"]),
            json={"original_issue_id": third_id, "reason": "Orphaning child duplicate attempt"},
        ).status_code
        == 400
    )

    # Resolve orig_id so citizen can submit reopen requests.
    res_orig = pg_client.post(
        f"/api/v1/admin/issues/{orig_id}/resolve",
        headers=_auth(env["da_a1_token"]),
        data={"resolution_note": "Replaced faulty ballast and tested lamp."},
        files={"resolution_proof": ("lamp_fixed.png", _PNG_BYTES, "image/png")},
    )
    assert res_orig.status_code == 200

    reopen_1 = pg_client.post(
        f"/api/v1/citizen/issues/{orig_id}/reopen",
        headers=_auth(env["citizen_token"]),
        json={"reason": "Light flickered and went out again tonight."},
    )
    assert reopen_1.status_code == 201
    reopen_1_id = reopen_1.json()["id"]

    # Dept Admin & Citizen & Platform Super Admin & Org Admin B denied reopen moderation.
    for denied in (env["da_a1_token"], env["citizen_token"], env["super_token"]):
        assert pg_client.get("/api/v1/admin/reopen-requests", headers=_auth(denied)).status_code == 403
        assert (
            pg_client.post(
                f"/api/v1/admin/reopen-requests/{reopen_1_id}/review",
                headers=_auth(denied),
                json={"decision": "rejected", "review_note": "Unauthorized review"},
            ).status_code
            == 403
        )
    assert (
        pg_client.post(
            f"/api/v1/admin/reopen-requests/{reopen_1_id}/review",
            headers=_auth(env["oa_b_token"]),
            json={"decision": "rejected", "review_note": "Cross-org review"},
        ).status_code
        == 403
    )

    # Moderator A lists queue, fails reject without note (422), then rejects with note -> issue stays resolved.
    queue = pg_client.get("/api/v1/admin/reopen-requests", headers=_auth(env["mod_a_token"]))
    assert queue.status_code == 200
    assert [item["id"] for item in queue.json()["items"]] == [reopen_1_id]

    assert (
        pg_client.post(
            f"/api/v1/admin/reopen-requests/{reopen_1_id}/review",
            headers=_auth(env["mod_a_token"]),
            json={"decision": "rejected"},
        ).status_code
        == 422
    )
    reject_review = pg_client.post(
        f"/api/v1/admin/reopen-requests/{reopen_1_id}/review",
        headers=_auth(env["mod_a_token"]),
        json={"decision": "rejected", "review_note": "Main grid outage across campus tonight."},
    )
    assert reject_review.status_code == 200
    assert reject_review.json()["review_status"] == ReopenReviewStatus.REJECTED.value

    orig_after_reject = pg_client.get(
        f"/api/v1/admin/issues/{orig_id}",
        headers=_auth(env["mod_a_token"]),
    )
    assert orig_after_reject.json()["status"] == IssueStatus.RESOLVED.value

    # Double review on rejected request blocked with 409 Conflict.
    assert (
        pg_client.post(
            f"/api/v1/admin/reopen-requests/{reopen_1_id}/review",
            headers=_auth(env["oa_a_token"]),
            json={"decision": "approved", "review_note": "Double review attempt"},
        ).status_code
        == 409
    )

    # Second reopen request -> approved by Moderator A -> transitions issue to under_review + history.
    reopen_2 = pg_client.post(
        f"/api/v1/citizen/issues/{orig_id}/reopen",
        headers=_auth(env["citizen_token"]),
        json={"reason": "Grid is restored across campus but this pole stays dark."},
    )
    assert reopen_2.status_code == 201
    reopen_2_id = reopen_2.json()["id"]

    approve_review = pg_client.post(
        f"/api/v1/admin/reopen-requests/{reopen_2_id}/review",
        headers=_auth(env["mod_a_token"]),
        json={"decision": "approved", "review_note": "Approved for Electrical inspection."},
    )
    assert approve_review.status_code == 200
    assert approve_review.json()["review_status"] == ReopenReviewStatus.APPROVED.value

    # Double review on approved request blocked with 409 Conflict.
    assert (
        pg_client.post(
            f"/api/v1/admin/reopen-requests/{reopen_2_id}/review",
            headers=_auth(env["oa_a_token"]),
            json={"decision": "rejected", "review_note": "Late conflicting decision"},
        ).status_code
        == 409
    )

    orig_after_approve = pg_client.get(
        f"/api/v1/admin/issues/{orig_id}",
        headers=_auth(env["mod_a_token"]),
    ).json()
    assert orig_after_approve["status"] == IssueStatus.UNDER_REVIEW.value
    assert orig_after_approve["resolved_at"] is None
    assert orig_after_approve["status_history"][-1]["old_status"] == "resolved"
    assert orig_after_approve["status_history"][-1]["new_status"] == "under_review"

    dup_audit_rows = seeded_pg_session.scalar(
        select(func.count())
        .select_from(IssueDuplicateHistory)
        .where(IssueDuplicateHistory.issue_id == dup_id)
    )
    assert dup_audit_rows == 1
    reopen_rows = seeded_pg_session.scalar(
        select(func.count())
        .select_from(IssueReopenRequest)
        .where(IssueReopenRequest.issue_id == orig_id)
    )
    assert reopen_rows == 2
