"""Focused Phase 4 Step 1 tests: storage security, public anonymization, and schemas."""

from datetime import UTC, date, datetime
import io
from pathlib import Path
import uuid

from fastapi import HTTPException, UploadFile
from pydantic import ValidationError
import pytest

from app.core.config import get_settings
from app.models.enums import DuplicateAction, IssueStatus, OrganizationType, ReopenReviewStatus
from app.schemas import (
    AdminIssueDetail,
    CategoryCreateRequest,
    CategoryUpdateRequest,
    CitizenIssueCreatePayload,
    CitizenIssueDetail,
    IssueTriageRequest,
    MarkDuplicateRequest,
    PublicIssueSummary,
    ReopenReviewRequest,
    ResolutionFeedbackUpsertRequest,
)
from app.services.anonymizer import anonymize_coordinates, suppress_small_group_count
from app.services.storage_service import (
    delete_stored_file,
    resolve_safe_upload_path,
    save_validated_image,
)

_JPEG_BYTES = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00"
_PNG_BYTES = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"
_WEBP_BYTES = b"RIFF\x24\x00\x00\x00WEBP"


def _make_upload(filename: str, content: bytes) -> UploadFile:
    return UploadFile(filename=filename, file=io.BytesIO(content))


@pytest.fixture()
def isolated_upload_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    get_settings.cache_clear()
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path))
    monkeypatch.setenv("MAX_UPLOAD_SIZE_MB", "1")
    get_settings.cache_clear()
    yield tmp_path
    get_settings.cache_clear()


def test_storage_saves_valid_images_with_uuid_filenames_and_cleans_up(
    isolated_upload_dir: Path,
) -> None:
    org_id = uuid.uuid4()

    for orig_name, payload, expected_ext in (
        ("../../evil_name.jpeg", _JPEG_BYTES, ".jpg"),
        ("photo.PNG", _PNG_BYTES, ".png"),
        ("pic.webp", _WEBP_BYTES, ".webp"),
    ):
        rel_key = save_validated_image(
            _make_upload(orig_name, payload),
            media_scope="issues",
            organization_id=org_id,
        )
        assert rel_key.startswith(f"issues/{org_id}/")
        assert rel_key.endswith(expected_ext)
        assert "evil_name" not in rel_key
        assert str(isolated_upload_dir) not in rel_key

        resolved = resolve_safe_upload_path(rel_key)
        assert resolved.is_file()
        assert resolved.read_bytes() == payload

        delete_stored_file(rel_key)
        assert not resolved.exists()


def test_storage_rejects_bad_extensions_spoofed_magic_bytes_empty_and_oversized(
    isolated_upload_dir: Path,
) -> None:
    org_id = uuid.uuid4()

    # Unsupported extension
    with pytest.raises(HTTPException) as exc_ext:
        save_validated_image(
            _make_upload("script.svg", b"<svg></svg>"),
            media_scope="issues",
            organization_id=org_id,
        )
    assert exc_ext.value.status_code == 400

    # Empty file
    with pytest.raises(HTTPException) as exc_empty:
        save_validated_image(
            _make_upload("empty.png", b""),
            media_scope="issues",
            organization_id=org_id,
        )
    assert exc_empty.value.status_code == 400

    # Spoofed extension: .jpg containing PNG magic bytes or arbitrary executable bytes
    for fake_bytes in (_PNG_BYTES, b"MZ\x90\x00not-an-image"):
        with pytest.raises(HTTPException) as exc_spoof:
            save_validated_image(
                _make_upload("fake.jpg", fake_bytes),
                media_scope="issues",
                organization_id=org_id,
            )
        assert exc_spoof.value.status_code == 400

    # Oversized payload (> 1 MB)
    oversized = _JPEG_BYTES + (b"x" * (1024 * 1024 + 10))
    with pytest.raises(HTTPException) as exc_big:
        save_validated_image(
            _make_upload("huge.jpg", oversized),
            media_scope="resolutions",
            organization_id=org_id,
        )
    assert exc_big.value.status_code == 413


def test_storage_blocks_path_traversal_and_hides_filesystem_paths(
    isolated_upload_dir: Path,
) -> None:
    for bad_key in (
        None,
        "",
        "../secret.txt",
        "issues/../../etc/passwd",
        str(isolated_upload_dir / "outside.jpg"),
        "issues/abc\x00.png",
    ):
        with pytest.raises(HTTPException) as exc:
            resolve_safe_upload_path(bad_key)
        assert exc.value.status_code == 404
        assert str(isolated_upload_dir) not in str(exc.value.detail)


def test_anonymizer_consistent_coordinates_and_small_group_suppression() -> None:
    lat1, lng1 = anonymize_coordinates(28.613945, 77.209012, precision=3)
    lat2, lng2 = anonymize_coordinates(28.613945, 77.209012, precision=3)
    assert (lat1, lng1) == (lat2, lng2) == (28.614, 77.209)

    # Excessive precision (> 3) is clamped so exact coordinates cannot leak via config
    clamped_lat, clamped_lng = anonymize_coordinates(28.613945, 77.209012, precision=6)
    assert (clamped_lat, clamped_lng) == (28.614, 77.209)

    with pytest.raises(ValueError):
        anonymize_coordinates(91.0, 77.2)

    assert suppress_small_group_count(0) == (0, False)
    assert suppress_small_group_count(1) == (None, True)
    assert suppress_small_group_count(2) == (None, True)
    assert suppress_small_group_count(3) == (3, False)


def test_public_citizen_and_admin_schemas_enforce_privacy_and_validation() -> None:
    # PublicIssueSummary has zero tracking_code, zero reporter PII, zero media paths, zero exact coords
    pub_fields = set(PublicIssueSummary.model_fields.keys())
    assert "tracking_code" not in pub_fields
    assert "id" not in pub_fields
    assert "reporter_id" not in pub_fields
    assert "title" not in pub_fields
    assert "description" not in pub_fields
    assert "photo_path" not in pub_fields
    assert "resolution_proof_path" not in pub_fields
    assert "latitude" not in pub_fields
    assert "longitude" not in pub_fields

    pub = PublicIssueSummary(
        organization_id=uuid.uuid4(),
        organization_name="Metro City",
        organization_type=OrganizationType.MUNICIPALITY,
        category_name="Other",
        status=IssueStatus.SUBMITTED,
        approx_latitude=28.614,
        approx_longitude=77.209,
        created_date=date.today(),
    )
    assert pub.category_name == "Other"

    # Citizen & Admin schemas expose boolean media flags, never filesystem paths
    cit_fields = set(CitizenIssueDetail.model_fields.keys())
    adm_fields = set(AdminIssueDetail.model_fields.keys())
    for forbidden in ("photo_path", "resolution_proof_path", "password_hash"):
        assert forbidden not in cit_fields
        assert forbidden not in adm_fields
    assert {"has_photo", "has_resolution_proof", "duplicate_of_progress"}.issubset(cit_fields)
    assert {"has_photo", "has_resolution_proof", "duplicate_history"}.issubset(adm_fields)

    # Category validation blocks reserved 'Other'
    with pytest.raises(ValidationError):
        CategoryCreateRequest(name="other")
    with pytest.raises(ValidationError):
        CategoryUpdateRequest(name="OTHER")

    # Triage & reopen rejection require notes; feedback validates rating 1..5
    with pytest.raises(ValidationError):
        IssueTriageRequest(action="rejected", note="   ")
    with pytest.raises(ValidationError):
        ReopenReviewRequest(decision="rejected", review_note=None)
    with pytest.raises(ValidationError):
        ResolutionFeedbackUpsertRequest(rating=6, is_satisfied=True)
    with pytest.raises(ValidationError):
        MarkDuplicateRequest(original_issue_id=uuid.uuid4(), reason="dup")

    issue_payload = CitizenIssueCreatePayload(
        organization_id=uuid.uuid4(),
        category_id=uuid.uuid4(),
        title="  Streetlight broken  ",
        description="  The lamp outside Block B has been out for 3 days.  ",
        latitude=28.6139,
        longitude=77.2090,
    )
    assert issue_payload.title == "Streetlight broken"

    # Verify enums serialize cleanly for audit schemas
    assert DuplicateAction.MARKED_DUPLICATE.value == "marked_duplicate"
    assert ReopenReviewStatus.PENDING.value == "pending"
