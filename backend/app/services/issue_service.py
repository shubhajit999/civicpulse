"""Issue reporting, tracking, feedback upsert, and reopen request service."""

from datetime import UTC, datetime
from pathlib import Path
import secrets
from typing import Literal
import uuid

from fastapi import HTTPException, UploadFile, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload, selectinload

from app.models import (
    Category,
    Department,
    Issue,
    IssueReopenRequest,
    IssueResolutionFeedback,
    IssueStatus,
    IssueStatusHistory,
    Organization,
    ReopenReviewStatus,
)
from app.schemas import (
    CitizenIssueCreatePayload,
    CitizenIssueDetail,
    CitizenIssueListResponse,
    CitizenIssueSummary,
    CitizenStatusHistoryItem,
    DuplicateOriginalProgress,
    ReopenRequestCitizenResponse,
    ReopenRequestCreate,
    ResolutionFeedbackResponse,
    ResolutionFeedbackUpsertRequest,
)
from app.services.rbac_service import AuthPrincipal
from app.services.storage_service import (
    delete_stored_file,
    resolve_safe_upload_path,
    save_validated_image,
)


def _generate_tracking_code() -> str:
    """Generate a unique human-readable tracking code (CP-YYYY-XXXXXXXX)."""
    year = datetime.now(UTC).year
    return f"CP-{year}-{secrets.token_hex(4).upper()}"


def _to_citizen_summary(issue: Issue) -> CitizenIssueSummary:
    return CitizenIssueSummary(
        id=issue.id,
        tracking_code=issue.tracking_code,
        organization_id=issue.organization_id,
        organization_name=issue.organization.name,
        category_id=issue.category_id,
        category_name="Other" if issue.category.is_other else issue.category.name,
        custom_category_label=issue.custom_category_label,
        department_name=issue.department.name if issue.department else None,
        title=issue.title,
        status=issue.status,
        has_photo=bool(issue.photo_path),
        has_resolution_proof=bool(issue.resolution_proof_path),
        created_at=issue.created_at,
        updated_at=issue.updated_at,
        resolved_at=issue.resolved_at,
    )


def _build_duplicate_progress(original: Issue) -> DuplicateOriginalProgress:
    """
    Build strictly anonymized progress for a linked canonical original issue.
    Excludes reporter identity, private descriptions, staff notes, media, and exact GPS coords.
    """
    milestones = [
        CitizenStatusHistoryItem(
            old_status=entry.old_status,
            new_status=entry.new_status,
            note=None,
            created_at=entry.created_at,
        )
        for entry in original.status_history
    ]
    return DuplicateOriginalProgress(
        tracking_code=original.tracking_code,
        organization_name=original.organization.name,
        category_name="Other" if original.category.is_other else original.category.name,
        department_name=original.department.name if original.department else None,
        status=original.status,
        updated_at=original.updated_at,
        resolved_at=original.resolved_at,
        status_milestones=milestones,
    )


def _to_citizen_detail(issue: Issue, citizen_id: uuid.UUID) -> CitizenIssueDetail:
    summary = _to_citizen_summary(issue)
    status_history = [
        CitizenStatusHistoryItem(
            old_status=entry.old_status,
            new_status=entry.new_status,
            note=entry.note,
            created_at=entry.created_at,
        )
        for entry in issue.status_history
    ]

    duplicate_progress = (
        _build_duplicate_progress(issue.duplicate_of)
        if issue.status == IssueStatus.DUPLICATE and issue.duplicate_of is not None
        else None
    )

    own_feedback = next(
        (fb for fb in issue.resolution_feedbacks if fb.submitted_by_id == citizen_id),
        None,
    )
    reopen_items = [
        ReopenRequestCitizenResponse.model_validate(req)
        for req in issue.reopen_requests
    ]

    return CitizenIssueDetail(
        **summary.model_dump(),
        description=issue.description,
        latitude=issue.latitude,
        longitude=issue.longitude,
        location_label=issue.location_label,
        resolution_note=issue.resolution_note,
        status_history=status_history,
        duplicate_of_progress=duplicate_progress,
        feedback=(
            ResolutionFeedbackResponse.model_validate(own_feedback)
            if own_feedback is not None
            else None
        ),
        reopen_requests=reopen_items,
    )


def _get_owned_issue(
    db: Session,
    *,
    issue_id: uuid.UUID,
    citizen_id: uuid.UUID,
    with_details: bool = False,
) -> Issue:
    """Load issue by ID and strictly enforce citizen ownership."""
    stmt = select(Issue).where(Issue.id == issue_id)
    if with_details:
        stmt = stmt.options(
            joinedload(Issue.organization),
            joinedload(Issue.category),
            joinedload(Issue.department),
            selectinload(Issue.status_history),
            selectinload(Issue.resolution_feedbacks),
            selectinload(Issue.reopen_requests),
            joinedload(Issue.duplicate_of).joinedload(Issue.organization),
            joinedload(Issue.duplicate_of).joinedload(Issue.category),
            joinedload(Issue.duplicate_of).joinedload(Issue.department),
            joinedload(Issue.duplicate_of).selectinload(Issue.status_history),
        )

    issue = db.scalar(stmt)
    if issue is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Issue was not found.",
        )
    if issue.reporter_id != citizen_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: you can only access your own reported issues.",
        )
    return issue


def create_citizen_issue(
    db: Session,
    principal: AuthPrincipal,
    payload: CitizenIssueCreatePayload,
    *,
    photo: UploadFile | None = None,
) -> CitizenIssueDetail:
    """Submit a new citizen issue to any active organization with optional validated photo."""
    org = db.scalar(select(Organization).where(Organization.id == payload.organization_id))
    if org is None or not org.is_active:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Target organization was not found or is inactive.",
        )

    category = db.scalar(select(Category).where(Category.id == payload.category_id))
    if category is None or not category.is_active:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Selected category was not found or is inactive.",
        )
    if category.organization_id is not None and category.organization_id != org.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Selected category does not belong to the chosen organization.",
        )

    if payload.custom_category_label is not None and not category.is_other:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="custom_category_label is only allowed when selecting the 'Other' category.",
        )

    saved_photo_key: str | None = None
    if photo is not None:
        saved_photo_key = save_validated_image(
            photo,
            media_scope="issues",
            organization_id=org.id,
        )

    issue = Issue(
        tracking_code=_generate_tracking_code(),
        organization_id=org.id,
        reporter_id=principal.user_id,
        category_id=category.id,
        custom_category_label=payload.custom_category_label if category.is_other else None,
        department_id=None,
        duplicate_of_id=None,
        title=payload.title,
        description=payload.description,
        status=IssueStatus.SUBMITTED,
        photo_path=saved_photo_key,
        latitude=payload.latitude,
        longitude=payload.longitude,
        location_label=payload.location_label,
    )

    try:
        db.add(issue)
        db.flush()
        db.add(
            IssueStatusHistory(
                issue_id=issue.id,
                changed_by_id=principal.user_id,
                old_status=None,
                new_status=IssueStatus.SUBMITTED.value,
                note="Issue submitted.",
            )
        )
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        delete_stored_file(saved_photo_key)
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Unable to create issue due to a conflicting record.",
        ) from exc
    except Exception:
        db.rollback()
        delete_stored_file(saved_photo_key)
        raise

    created_issue = _get_owned_issue(
        db,
        issue_id=issue.id,
        citizen_id=principal.user_id,
        with_details=True,
    )
    return _to_citizen_detail(created_issue, principal.user_id)


def list_citizen_issues(
    db: Session,
    principal: AuthPrincipal,
    *,
    organization_id: uuid.UUID | None = None,
    status_filter: IssueStatus | None = None,
    page: int = 1,
    page_size: int = 20,
) -> CitizenIssueListResponse:
    """List paginated issue summaries owned strictly by the authenticated citizen."""
    filters = [Issue.reporter_id == principal.user_id]
    if organization_id is not None:
        filters.append(Issue.organization_id == organization_id)
    if status_filter is not None:
        filters.append(Issue.status == status_filter)

    total = db.scalar(select(func.count()).select_from(Issue).where(*filters)) or 0

    stmt = (
        select(Issue)
        .where(*filters)
        .options(
            joinedload(Issue.organization),
            joinedload(Issue.category),
            joinedload(Issue.department),
        )
        .order_by(Issue.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    issues = db.scalars(stmt).unique().all()

    return CitizenIssueListResponse(
        items=[_to_citizen_summary(issue) for issue in issues],
        total=total,
        page=page,
        page_size=page_size,
    )


def get_citizen_issue(
    db: Session,
    principal: AuthPrincipal,
    issue_id: uuid.UUID,
) -> CitizenIssueDetail:
    """Retrieve a single issue detail strictly when owned by the authenticated citizen."""
    issue = _get_owned_issue(
        db,
        issue_id=issue_id,
        citizen_id=principal.user_id,
        with_details=True,
    )
    return _to_citizen_detail(issue, principal.user_id)


def get_citizen_issue_media_path(
    db: Session,
    principal: AuthPrincipal,
    issue_id: uuid.UUID,
    *,
    media_kind: Literal["photo", "resolution_proof"],
) -> Path:
    """Resolve private photo or resolution-proof path strictly for the owning citizen."""
    issue = _get_owned_issue(
        db,
        issue_id=issue_id,
        citizen_id=principal.user_id,
        with_details=False,
    )
    relative_key = issue.photo_path if media_kind == "photo" else issue.resolution_proof_path
    return resolve_safe_upload_path(relative_key)


def upsert_resolution_feedback(
    db: Session,
    principal: AuthPrincipal,
    issue_id: uuid.UUID,
    payload: ResolutionFeedbackUpsertRequest,
) -> ResolutionFeedbackResponse:
    """
    Create or update the single feedback record for (issue_id, citizen_id).
    Restricted strictly to the issue reporter when status == resolved.
    """
    issue = _get_owned_issue(
        db,
        issue_id=issue_id,
        citizen_id=principal.user_id,
        with_details=False,
    )
    if issue.status != IssueStatus.RESOLVED:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Resolution feedback can only be submitted for resolved issues.",
        )

    now = datetime.now(UTC)
    existing = db.scalar(
        select(IssueResolutionFeedback).where(
            IssueResolutionFeedback.issue_id == issue.id,
            IssueResolutionFeedback.submitted_by_id == principal.user_id,
        )
    )

    if existing is not None:
        existing.rating = payload.rating
        existing.is_satisfied = payload.is_satisfied
        existing.feedback_text = payload.feedback_text
        existing.updated_at = now
        db.commit()
        db.refresh(existing)
        return ResolutionFeedbackResponse.model_validate(existing)

    feedback = IssueResolutionFeedback(
        issue_id=issue.id,
        submitted_by_id=principal.user_id,
        rating=payload.rating,
        is_satisfied=payload.is_satisfied,
        feedback_text=payload.feedback_text,
    )
    db.add(feedback)
    try:
        db.commit()
        db.refresh(feedback)
        return ResolutionFeedbackResponse.model_validate(feedback)
    except IntegrityError:
        db.rollback()
        # Concurrent submission hit uq_feedback_issue_citizen; update the existing row cleanly.
        raced = db.scalar(
            select(IssueResolutionFeedback).where(
                IssueResolutionFeedback.issue_id == issue.id,
                IssueResolutionFeedback.submitted_by_id == principal.user_id,
            )
        )
        if raced is None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Unable to save resolution feedback due to a concurrent update.",
            )
        raced.rating = payload.rating
        raced.is_satisfied = payload.is_satisfied
        raced.feedback_text = payload.feedback_text
        raced.updated_at = datetime.now(UTC)
        db.commit()
        db.refresh(raced)
        return ResolutionFeedbackResponse.model_validate(raced)


def create_reopen_request(
    db: Session,
    principal: AuthPrincipal,
    issue_id: uuid.UUID,
    payload: ReopenRequestCreate,
) -> ReopenRequestCitizenResponse:
    """
    Create a pending reopen request for a resolved issue owned by the citizen.
    Enforces at most one pending request per issue via uq_reopen_one_pending_per_issue.
    """
    issue = _get_owned_issue(
        db,
        issue_id=issue_id,
        citizen_id=principal.user_id,
        with_details=False,
    )
    if issue.status != IssueStatus.RESOLVED:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only resolved issues can be requested to reopen.",
        )

    existing_pending = db.scalar(
        select(IssueReopenRequest.id).where(
            IssueReopenRequest.issue_id == issue.id,
            IssueReopenRequest.review_status == ReopenReviewStatus.PENDING,
        )
    )
    if existing_pending is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A pending reopen request already exists for this issue.",
        )

    reopen_req = IssueReopenRequest(
        issue_id=issue.id,
        requested_by_id=principal.user_id,
        reason=payload.reason,
        review_status=ReopenReviewStatus.PENDING,
        reviewed_by_id=None,
        review_note=None,
        reviewed_at=None,
    )
    db.add(reopen_req)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A pending reopen request already exists for this issue.",
        ) from exc

    db.refresh(reopen_req)
    return ReopenRequestCitizenResponse.model_validate(reopen_req)
