"""Unit tests for Phase 4 Step 3: file cleanup on DB failure and duplicate privacy helper."""

from datetime import UTC, datetime
import io
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock
import uuid

from fastapi import HTTPException, UploadFile
import pytest
from sqlalchemy.exc import IntegrityError

from app.core.config import get_settings
from app.models.enums import IssueStatus, RoleName, RoleScope
from app.schemas import CitizenIssueCreatePayload
from app.scripts.seed_rbac import ROLE_PERMISSION_MAP
from app.services.issue_service import _build_duplicate_progress, create_citizen_issue
from app.services.rbac_service import AuthPrincipal, ScopedMembership

_PNG_BYTES = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01"


def _citizen_principal() -> AuthPrincipal:
    uid = uuid.uuid4()
    return AuthPrincipal(
        user=SimpleNamespace(
            id=uid,
            name="Citizen",
            email="citizen@example.com",
            phone_number="9876543210",
            is_active=True,
            created_at=datetime.now(UTC),
        ),
        memberships=(
            ScopedMembership(
                id=uuid.uuid4(),
                role=RoleName.CITIZEN,
                scope=RoleScope.PLATFORM,
                organization_id=None,
                organization_name=None,
                department_id=None,
                department_name=None,
                is_active=True,
                permissions=frozenset(ROLE_PERMISSION_MAP[RoleName.CITIZEN]),
            ),
        ),
    )


def test_create_citizen_issue_cleans_up_uploaded_file_when_commit_fails(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    get_settings.cache_clear()
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path))
    monkeypatch.setenv("MAX_UPLOAD_SIZE_MB", "2")
    get_settings.cache_clear()

    org_id = uuid.uuid4()
    cat_id = uuid.uuid4()
    principal = _citizen_principal()

    db = MagicMock()
    db.scalar.side_effect = [
        SimpleNamespace(id=org_id, name="Org", is_active=True),
        SimpleNamespace(id=cat_id, organization_id=None, name="Roads", is_other=False, is_active=True),
    ]
    db.commit.side_effect = IntegrityError("INSERT", {}, Exception("simulated db failure"))

    upload = UploadFile(filename="pothole.png", file=io.BytesIO(_PNG_BYTES))
    payload = CitizenIssueCreatePayload(
        organization_id=org_id,
        category_id=cat_id,
        title="Pothole on Main Road",
        description="Large pothole near the central bus stop.",
        latitude=28.6139,
        longitude=77.2090,
    )

    with pytest.raises(HTTPException) as exc:
        create_citizen_issue(db, principal, payload, photo=upload)

    assert exc.value.status_code == 409
    db.rollback.assert_called_once()
    # Uploaded file must have been deleted so zero orphaned files remain on disk
    remaining_files = [p for p in tmp_path.rglob("*") if p.is_file()]
    assert remaining_files == []

    get_settings.cache_clear()


def test_build_duplicate_progress_excludes_original_reporter_pii_and_staff_notes() -> None:
    now = datetime.now(UTC)
    original = SimpleNamespace(
        tracking_code="CP-2026-ORIG0001",
        title="Original Secret Title",
        description="Original private description with Dorm 12 and 9999999999",
        latitude=28.613945,
        longitude=77.209012,
        photo_path="issues/org/secret.jpg",
        organization=SimpleNamespace(name="North Campus"),
        category=SimpleNamespace(name="Other", is_other=True),
        department=SimpleNamespace(name="Electrical"),
        status=IssueStatus.IN_PROGRESS,
        updated_at=now,
        resolved_at=None,
        status_history=[
            SimpleNamespace(
                old_status="submitted",
                new_status="in_progress",
                note="Internal staff note mentioning reporter phone 9999999999",
                created_at=now,
            )
        ],
    )

    progress = _build_duplicate_progress(original)
    dumped = progress.model_dump()
    serialized = str(dumped)

    assert dumped["tracking_code"] == "CP-2026-ORIG0001"
    assert dumped["category_name"] == "Other"
    assert dumped["department_name"] == "Electrical"
    assert dumped["status"] == IssueStatus.IN_PROGRESS
    assert dumped["status_milestones"][0]["note"] is None
    for secret in ("Original Secret Title", "Dorm 12", "9999999999", "secret.jpg", "28.613945"):
        assert secret not in serialized
