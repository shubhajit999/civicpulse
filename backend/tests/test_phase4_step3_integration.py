"""PostgreSQL & real FastAPI HTTP integration tests for Phase 4 Step 3 (civicpulse_test_db)."""

from datetime import UTC, datetime
from pathlib import Path
import uuid

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import (
    Category,
    Department,
    Issue,
    IssueResolutionFeedback,
    IssueStatus,
    IssueStatusHistory,
    Organization,
    OrganizationType,
)

pytestmark = pytest.mark.integration

_JPEG_BYTES = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00"
_PNG_BYTES = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01"


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _register_and_login(
    client: TestClient,
    *,
    name: str,
    email: str,
    phone: str = "9876543210",
    password: str = "CitizenPass#2026",
) -> tuple[str, str]:
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "name": name,
            "email": email,
            "phone_number": phone,
            "password": password,
        },
    )
    assert reg.status_code == 201, reg.text
    login = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert login.status_code == 200, login.text
    return reg.json()["id"], login.json()["access_token"]


@pytest.fixture()
def isolated_test_uploads(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    get_settings.cache_clear()
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path))
    monkeypatch.setenv("MAX_UPLOAD_SIZE_MB", "1")
    get_settings.cache_clear()
    yield tmp_path
    get_settings.cache_clear()


def test_http_citizen_issue_submission_tracking_media_and_idor_protection(
    seeded_pg_session: Session,
    pg_client: TestClient,
    isolated_test_uploads: Path,
) -> None:
    citizen_a_id, token_a = _register_and_login(
        pg_client, name="Citizen Alpha", email="alpha.citizen@example.com"
    )
    _, token_b = _register_and_login(
        pg_client, name="Citizen Beta", email="beta.citizen@example.com"
    )

    org_a = Organization(
        name="Alpha College",
        slug="alpha-college-s3",
        type=OrganizationType.COLLEGE,
        center_lat=28.6139,
        center_lng=77.2090,
        is_active=True,
    )
    org_b = Organization(
        name="Beta Municipality",
        slug="beta-muni-s3",
        type=OrganizationType.MUNICIPALITY,
        center_lat=19.0760,
        center_lng=72.8777,
        is_active=True,
    )
    seeded_pg_session.add_all([org_a, org_b])
    seeded_pg_session.flush()

    cat_a = Category(organization_id=org_a.id, name="Hostel Plumbing", is_other=False, is_active=True)
    cat_b = Category(organization_id=org_b.id, name="Street Sweeping", is_other=False, is_active=True)
    seeded_pg_session.add_all([cat_a, cat_b])
    seeded_pg_session.flush()

    other_cat = seeded_pg_session.scalar(
        select(Category).where(Category.organization_id.is_(None), Category.is_other.is_(True))
    )
    roads_cat = seeded_pg_session.scalar(
        select(Category).where(
            Category.organization_id.is_(None), Category.name == "Roads & Infrastructure"
        )
    )

    # 1. Validation: org B category rejected for org A issue (400)
    bad_cat_resp = pg_client.post(
        "/api/v1/citizen/issues",
        headers=_auth(token_a),
        data={
            "organization_id": str(org_a.id),
            "category_id": str(cat_b.id),
            "title": "Wrong org category",
            "description": "Attempting to use Org B category on Org A.",
            "latitude": "28.6139",
            "longitude": "77.2090",
        },
    )
    assert bad_cat_resp.status_code == 400

    # 2. Validation: custom_category_label rejected on non-'Other' category (400)
    bad_label_resp = pg_client.post(
        "/api/v1/citizen/issues",
        headers=_auth(token_a),
        data={
            "organization_id": str(org_a.id),
            "category_id": str(roads_cat.id),
            "custom_category_label": "Custom Text",
            "title": "Invalid custom label",
            "description": "Should reject custom_category_label on Roads.",
            "latitude": "28.6139",
            "longitude": "77.2090",
        },
    )
    assert bad_label_resp.status_code == 400

    # 3. Upload validation: invalid magic bytes (400) and oversized (>1MB -> 413)
    bad_img = pg_client.post(
        "/api/v1/citizen/issues",
        headers=_auth(token_a),
        data={
            "organization_id": str(org_a.id),
            "category_id": str(roads_cat.id),
            "title": "Bad upload",
            "description": "Testing spoofed image upload rejection.",
            "latitude": "28.6139",
            "longitude": "77.2090",
        },
        files={"photo": ("evil.jpg", b"not-a-real-jpeg", "image/jpeg")},
    )
    assert bad_img.status_code == 400

    big_img = pg_client.post(
        "/api/v1/citizen/issues",
        headers=_auth(token_a),
        data={
            "organization_id": str(org_a.id),
            "category_id": str(roads_cat.id),
            "title": "Huge upload",
            "description": "Testing oversized image rejection.",
            "latitude": "28.6139",
            "longitude": "77.2090",
        },
        files={"photo": ("big.jpg", _JPEG_BYTES + b"a" * (1024 * 1024 + 5), "image/jpeg")},
    )
    assert big_img.status_code == 413

    # 4. Citizen A submits valid issue to Org A with custom category and valid PNG photo -> 201
    create_a1 = pg_client.post(
        "/api/v1/citizen/issues",
        headers=_auth(token_a),
        data={
            "organization_id": str(org_a.id),
            "category_id": str(cat_a.id),
            "title": "Leaking pipe in Hostel Block C",
            "description": "Continuous water leak outside room 104 since morning.",
            "latitude": "28.613945",
            "longitude": "77.209012",
            "location_label": "Block C Ground Floor",
        },
        files={"photo": ("leak.png", _PNG_BYTES, "image/png")},
    )
    assert create_a1.status_code == 201, create_a1.text
    issue_a1 = create_a1.json()
    issue_a1_id = issue_a1["id"]
    assert issue_a1["tracking_code"].startswith("CP-")
    assert issue_a1["status"] == "submitted"
    assert issue_a1["has_photo"] is True
    assert issue_a1["has_resolution_proof"] is False
    assert "photo_path" not in issue_a1
    assert "resolution_proof_path" not in issue_a1
    assert str(isolated_test_uploads) not in create_a1.text
    assert len(issue_a1["status_history"]) == 1

    # 5. Citizen A also submits issue to Org B using 'Other' + custom_category_label -> multi-org works
    create_a2 = pg_client.post(
        "/api/v1/citizen/issues",
        headers=_auth(token_a),
        data={
            "organization_id": str(org_b.id),
            "category_id": str(other_cat.id),
            "custom_category_label": "Stray Signage",
            "title": "Damaged directional sign",
            "description": "Fallen metal sign blocking the pedestrian crossing.",
            "latitude": "19.076012",
            "longitude": "72.877745",
        },
    )
    assert create_a2.status_code == 201
    assert create_a2.json()["category_name"] == "Other"
    assert create_a2.json()["custom_category_label"] == "Stray Signage"

    # 6. Citizen B submits their own issue
    create_b1 = pg_client.post(
        "/api/v1/citizen/issues",
        headers=_auth(token_b),
        data={
            "organization_id": str(org_a.id),
            "category_id": str(roads_cat.id),
            "title": "Beta pothole report",
            "description": "Pothole near the main entrance gate.",
            "latitude": "28.614100",
            "longitude": "77.209200",
        },
    )
    assert create_b1.status_code == 201
    issue_b1_id = create_b1.json()["id"]

    # 7. Own-issue listing isolation: A sees 2, B sees 1
    list_a = pg_client.get("/api/v1/citizen/issues", headers=_auth(token_a))
    list_b = pg_client.get("/api/v1/citizen/issues", headers=_auth(token_b))
    assert list_a.status_code == 200 and list_a.json()["total"] == 2
    assert list_b.status_code == 200 and list_b.json()["total"] == 1
    assert {i["id"] for i in list_a.json()["items"]} == {issue_a1_id, create_a2.json()["id"]}
    assert list_b.json()["items"][0]["id"] == issue_b1_id

    # 8. Cross-citizen IDOR protection on detail, photo, and resolution proof
    assert pg_client.get(f"/api/v1/citizen/issues/{issue_a1_id}", headers=_auth(token_b)).status_code == 403
    assert pg_client.get(f"/api/v1/citizen/issues/{issue_a1_id}/photo", headers=_auth(token_b)).status_code == 403
    assert pg_client.get(f"/api/v1/citizen/issues/{issue_a1_id}/photo").status_code == 401
    assert (
        pg_client.get(
            f"/api/v1/citizen/issues/{issue_a1_id}/resolution-proof", headers=_auth(token_b)
        ).status_code
        == 403
    )

    # Owner can download photo cleanly
    photo_resp = pg_client.get(f"/api/v1/citizen/issues/{issue_a1_id}/photo", headers=_auth(token_a))
    assert photo_resp.status_code == 200
    assert photo_resp.content == _PNG_BYTES

    # Nonexistent issue -> 404
    assert pg_client.get(f"/api/v1/citizen/issues/{uuid.uuid4()}", headers=_auth(token_a)).status_code == 404


def test_http_citizen_duplicate_progress_feedback_upsert_and_reopen_requests(
    seeded_pg_session: Session,
    pg_client: TestClient,
    isolated_test_uploads: Path,
) -> None:
    _, token_a = _register_and_login(
        pg_client, name="Original Reporter", email="orig.reporter@example.com"
    )
    _, token_b = _register_and_login(
        pg_client, name="Duplicate Reporter", email="dup.reporter@example.com"
    )

    org = Organization(
        name="Civic City",
        slug="civic-city-s3",
        type=OrganizationType.MUNICIPALITY,
        center_lat=28.6139,
        center_lng=77.2090,
        is_active=True,
    )
    seeded_pg_session.add(org)
    seeded_pg_session.flush()

    dept = Department(organization_id=org.id, name="Water Works", is_active=True)
    seeded_pg_session.add(dept)
    seeded_pg_session.flush()

    roads_cat = seeded_pg_session.scalar(
        select(Category).where(
            Category.organization_id.is_(None), Category.name == "Roads & Infrastructure"
        )
    )

    orig_resp = pg_client.post(
        "/api/v1/citizen/issues",
        headers=_auth(token_a),
        data={
            "organization_id": str(org.id),
            "category_id": str(roads_cat.id),
            "title": "Secret Original Title 999",
            "description": "Private original description mentioning House 77B.",
            "latitude": "28.613999",
            "longitude": "77.209111",
        },
    ).json()
    orig_id = uuid.UUID(orig_resp["id"])

    dup_resp = pg_client.post(
        "/api/v1/citizen/issues",
        headers=_auth(token_b),
        data={
            "organization_id": str(org.id),
            "category_id": str(roads_cat.id),
            "title": "Duplicate report",
            "description": "Same issue reported by citizen B.",
            "latitude": "28.614000",
            "longitude": "77.209100",
        },
    ).json()
    dup_id = uuid.UUID(dup_resp["id"])

    # Simulate staff resolving orig_id (with resolution proof) and marking dup_id as duplicate
    proof_dir = isolated_test_uploads / "resolutions" / str(org.id)
    proof_dir.mkdir(parents=True, exist_ok=True)
    proof_key = f"resolutions/{org.id}/proof.png"
    (isolated_test_uploads / proof_key).write_bytes(_PNG_BYTES)

    db_orig = seeded_pg_session.get(Issue, orig_id)
    db_orig.department_id = dept.id
    db_orig.status = IssueStatus.RESOLVED
    db_orig.resolution_note = "Repaired pipe and resurfaced road."
    db_orig.resolution_proof_path = proof_key
    db_orig.resolved_at = datetime.now(UTC)
    seeded_pg_session.add(
        IssueStatusHistory(
            issue_id=db_orig.id,
            changed_by_id=db_orig.reporter_id,
            old_status="in_progress",
            new_status="resolved",
            note="Sensitive staff note mentioning Original Reporter phone 9876543210",
        )
    )

    db_dup = seeded_pg_session.get(Issue, dup_id)
    db_dup.status = IssueStatus.DUPLICATE
    db_dup.duplicate_of_id = db_orig.id
    seeded_pg_session.flush()

    # 1. Citizen B sees anonymized progress of original issue without Citizen A's private details
    dup_detail = pg_client.get(f"/api/v1/citizen/issues/{dup_id}", headers=_auth(token_b))
    assert dup_detail.status_code == 200
    dup_body = dup_detail.json()
    progress = dup_body["duplicate_of_progress"]
    assert progress["tracking_code"] == orig_resp["tracking_code"]
    assert progress["department_name"] == "Water Works"
    assert progress["status"] == "resolved"
    assert progress["status_milestones"][-1]["note"] is None
    for private_str in (
        "Secret Original Title 999",
        "House 77B",
        "28.613999",
        "9876543210",
        "Original Reporter",
    ):
        assert private_str not in dup_detail.text

    # 2. Citizen A can view resolution proof on their resolved issue; Citizen B cannot (403)
    assert (
        pg_client.get(
            f"/api/v1/citizen/issues/{orig_id}/resolution-proof", headers=_auth(token_a)
        ).status_code
        == 200
    )
    assert (
        pg_client.get(
            f"/api/v1/citizen/issues/{orig_id}/resolution-proof", headers=_auth(token_b)
        ).status_code
        == 403
    )

    # 3. Feedback eligibility & ownership: blocked on duplicate/non-resolved (400) & other citizen (403)
    assert (
        pg_client.put(
            f"/api/v1/citizen/issues/{dup_id}/feedback",
            headers=_auth(token_b),
            json={"rating": 4, "is_satisfied": True},
        ).status_code
        == 400
    )
    assert (
        pg_client.put(
            f"/api/v1/citizen/issues/{orig_id}/feedback",
            headers=_auth(token_b),
            json={"rating": 1, "is_satisfied": False},
        ).status_code
        == 403
    )

    # 4. Feedback creation + upsert (only 1 record in DB) + rating range validation (422)
    assert (
        pg_client.put(
            f"/api/v1/citizen/issues/{orig_id}/feedback",
            headers=_auth(token_a),
            json={"rating": 6, "is_satisfied": True},
        ).status_code
        == 422
    )
    fb1 = pg_client.put(
        f"/api/v1/citizen/issues/{orig_id}/feedback",
        headers=_auth(token_a),
        json={"rating": 2, "is_satisfied": False, "feedback_text": "Still slightly uneven"},
    )
    assert fb1.status_code == 200
    fb_id = fb1.json()["id"]

    fb2 = pg_client.put(
        f"/api/v1/citizen/issues/{orig_id}/feedback",
        headers=_auth(token_a),
        json={"rating": 5, "is_satisfied": True, "feedback_text": "Checked again, looks great!"},
    )
    assert fb2.status_code == 200
    assert fb2.json()["id"] == fb_id
    assert fb2.json()["rating"] == 5
    assert fb2.json()["is_satisfied"] is True
    assert (
        seeded_pg_session.scalar(
            select(func.count())
            .select_from(IssueResolutionFeedback)
            .where(IssueResolutionFeedback.issue_id == orig_id)
        )
        == 1
    )

    # 5. Reopen request: ownership (403), eligibility (400), creation (201), duplicate pending (409)
    assert (
        pg_client.post(
            f"/api/v1/citizen/issues/{dup_id}/reopen",
            headers=_auth(token_b),
            json={"reason": "Trying to reopen non-resolved duplicate issue"},
        ).status_code
        == 400
    )
    assert (
        pg_client.post(
            f"/api/v1/citizen/issues/{orig_id}/reopen",
            headers=_auth(token_b),
            json={"reason": "Citizen B trying to reopen Citizen A issue"},
        ).status_code
        == 403
    )

    reopen1 = pg_client.post(
        f"/api/v1/citizen/issues/{orig_id}/reopen",
        headers=_auth(token_a),
        json={"reason": "Water started leaking again after heavy rain."},
    )
    assert reopen1.status_code == 201
    assert reopen1.json()["review_status"] == "pending"
    assert reopen1.json()["reviewed_at"] is None

    reopen_dup = pg_client.post(
        f"/api/v1/citizen/issues/{orig_id}/reopen",
        headers=_auth(token_a),
        json={"reason": "Submitting a second pending reopen request."},
    )
    assert reopen_dup.status_code == 409
