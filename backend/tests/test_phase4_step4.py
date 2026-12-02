"""Unit tests for Phase 4 Step 4: transition rules, proof upload cleanup, duplicate guards, and double-review protection."""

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
from app.models.enums import IssueStatus, ReopenReviewStatus, RoleName, RoleScope
from app.schemas import MarkDuplicateRequest, ReopenReviewRequest, UpdateIssueStatusRequest
from app.scripts.seed_rbac import ROLE_PERMISSION_MAP
from app.services.admin_issue_service import (
    ALLOWED_STATUS_TRANSITIONS,
    _validate_status_transition,
    mark_issue_duplicate,
    resolve_issue,
    review_reopen_request,
    update_issue_status,
)
from app.services.rbac_service import AuthPrincipal, ScopedMembership

_JPEG_BYTES = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00"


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
            name="Staff User",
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
                organization_name="Test Org",
                department_id=dept_id,
                department_name="Test Dept" if dept_id else None,
                is_active=True,
                permissions=frozenset(ROLE_PERMISSION_MAP[role]),
            ),
        ),
    )


def test_explicit_status_transition_graph_and_generic_update_guards() -> None:
    assert IssueStatus.UNDER_REVIEW in ALLOWED_STATUS_TRANSITIONS[IssueStatus.SUBMITTED]
    assert IssueStatus.RESOLVED not in ALLOWED_STATUS_TRANSITIONS[IssueStatus.SUBMITTED]
    assert IssueStatus.IN_PROGRESS not in ALLOWED_STATUS_TRANSITIONS[IssueStatus.SUBMITTED]
    assert ALLOWED_STATUS_TRANSITIONS[IssueStatus.REJECTED] == frozenset()
    assert ALLOWED_STATUS_TRANSITIONS[IssueStatus.DUPLICATE] == frozenset()
    assert ALLOWED_STATUS_TRANSITIONS[IssueStatus.RESOLVED] == frozenset({IssueStatus.UNDER_REVIEW})

    with pytest.raises(HTTPException) as exc:
        _validate_status_transition(IssueStatus.SUBMITTED, IssueStatus.RESOLVED)
    assert exc.value.status_code == 400

    org_id = uuid.uuid4()
    dept_id = uuid.uuid4()
    principal = _staff_principal(RoleName.DEPARTMENT_ADMIN, org_id=org_id, dept_id=dept_id)

    for forbidden_target in (IssueStatus.RESOLVED, IssueStatus.DUPLICATE):
        db = MagicMock()
        db.scalar.return_value = SimpleNamespace(
            id=uuid.uuid4(),
            organization_id=org_id,
            department_id=dept_id,
            status=IssueStatus.IN_PROGRESS,
        )
        with pytest.raises(HTTPException) as target_exc:
            update_issue_status(
                db,
                principal,
                uuid.uuid4(),
                UpdateIssueStatusRequest(status=forbidden_target, note="Direct attempt"),
            )
        assert target_exc.value.status_code == 400
        db.commit.assert_not_called()


def test_resolve_issue_cleans_up_resolution_proof_when_commit_fails(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    get_settings.cache_clear()
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path))
    monkeypatch.setenv("MAX_UPLOAD_SIZE_MB", "2")
    get_settings.cache_clear()

    org_id = uuid.uuid4()
    dept_id = uuid.uuid4()
    issue_id = uuid.uuid4()
    principal = _staff_principal(RoleName.DEPARTMENT_ADMIN, org_id=org_id, dept_id=dept_id)

    db = MagicMock()
    db.scalar.return_value = SimpleNamespace(
        id=issue_id,
        organization_id=org_id,
        department_id=dept_id,
        status=IssueStatus.IN_PROGRESS,
        resolution_proof_path=None,
        resolution_note=None,
        resolved_at=None,
    )
    db.commit.side_effect = IntegrityError("UPDATE", {}, Exception("simulated commit failure"))

    proof_upload = UploadFile(filename="fixed.jpg", file=io.BytesIO(_JPEG_BYTES))
    with pytest.raises(HTTPException) as exc:
        resolve_issue(
            db,
            principal,
            issue_id,
            resolution_note="Replaced damaged pipe and pressure-tested line.",
            resolution_proof=proof_upload,
        )

    assert exc.value.status_code == 409
    db.rollback.assert_called_once()
    assert [p for p in tmp_path.rglob("*") if p.is_file()] == []
    get_settings.cache_clear()


def test_mark_duplicate_blocks_self_cross_org_chain_and_child_original() -> None:
    org_a = uuid.uuid4()
    org_b = uuid.uuid4()
    mod = _staff_principal(RoleName.MODERATOR, org_id=org_a)

    same_id = uuid.uuid4()
    with pytest.raises(HTTPException) as self_exc:
        mark_issue_duplicate(
            MagicMock(),
            mod,
            same_id,
            MarkDuplicateRequest(original_issue_id=same_id, reason="Same issue id check"),
        )
    assert self_exc.value.status_code == 400

    # Target already duplicate -> chain blocked
    issue_x = SimpleNamespace(
        id=uuid.uuid4(),
        organization_id=org_a,
        status=IssueStatus.SUBMITTED,
        duplicate_of_id=None,
    )
    orig_dup = SimpleNamespace(
        id=uuid.uuid4(),
        organization_id=org_a,
        status=IssueStatus.DUPLICATE,
        duplicate_of_id=uuid.uuid4(),
    )
    db_chain = MagicMock()
    db_chain.scalars.return_value.all.return_value = [issue_x, orig_dup]
    with pytest.raises(HTTPException) as chain_exc:
        mark_issue_duplicate(
            db_chain,
            mod,
            issue_x.id,
            MarkDuplicateRequest(original_issue_id=orig_dup.id, reason="Chain test reason"),
        )
    assert chain_exc.value.status_code == 400
    db_chain.commit.assert_not_called()

    # Cross-org original rejected
    orig_other_org = SimpleNamespace(
        id=uuid.uuid4(),
        organization_id=org_b,
        status=IssueStatus.UNDER_REVIEW,
        duplicate_of_id=None,
    )
    db_cross = MagicMock()
    db_cross.scalars.return_value.all.return_value = [issue_x, orig_other_org]
    with pytest.raises(HTTPException) as cross_exc:
        mark_issue_duplicate(
            db_cross,
            mod,
            issue_x.id,
            MarkDuplicateRequest(original_issue_id=orig_other_org.id, reason="Cross org test"),
        )
    assert cross_exc.value.status_code == 400
    db_cross.commit.assert_not_called()


def test_review_reopen_request_rejects_already_reviewed_with_409() -> None:
    org_id = uuid.uuid4()
    req_id = uuid.uuid4()
    issue_id = uuid.uuid4()
    mod = _staff_principal(RoleName.MODERATOR, org_id=org_id)

    db = MagicMock()
    db.scalar.side_effect = [
        SimpleNamespace(
            id=req_id,
            issue_id=issue_id,
            review_status=ReopenReviewStatus.APPROVED,
        ),
        SimpleNamespace(
            id=issue_id,
            organization_id=org_id,
            status=IssueStatus.UNDER_REVIEW,
        ),
    ]

    with pytest.raises(HTTPException) as exc:
        review_reopen_request(
            db,
            mod,
            req_id,
            ReopenReviewRequest(decision="rejected", review_note="Already processed."),
        )
    assert exc.value.status_code == 409
    db.commit.assert_not_called()
