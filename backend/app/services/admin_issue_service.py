"""Admin, moderator, and department-admin issue workflows, duplicate audit, and reopen moderation."""

from datetime import UTC, datetime
from pathlib import Path
from typing import Literal
import uuid

from fastapi import HTTPException, UploadFile, status
from sqlalchemy import func, or_, select, tuple_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload, selectinload

from app.models import (
    Department,
    DuplicateAction,
    Issue,
    IssueDuplicateHistory,
    IssueReopenRequest,
    IssueStatus,
    IssueStatusHistory,
    ReopenReviewStatus,
)
from app.schemas import (
    AdminIssueDetail,
    AdminIssueListResponse,
    AdminIssueSummary,
    AdminStatusHistoryItem,
    AssignDepartmentRequest,
    DuplicateHistoryItem,
    IssueTriageRequest,
    MarkDuplicateRequest,
    ReopenRequestAdminResponse,
    ReopenRequestListResponse,
    ReopenReviewRequest,
    ResolutionFeedbackResponse,
    UpdateIssueStatusRequest,
)
from app.services.rbac_service import AuthPrincipal
from app.services.storage_service import (
    delete_stored_file,
    resolve_safe_upload_path,
    save_validated_image,
)

# Explicit lifecycle transition graph enforced across all administrative workflows.
ALLOWED_STATUS_TRANSITIONS: dict[IssueStatus, frozenset[IssueStatus]] = {
    IssueStatus.SUBMITTED: frozenset(
        {
            IssueStatus.UNDER_REVIEW,
            IssueStatus.ASSIGNED,
            IssueStatus.REJECTED,
            IssueStatus.DUPLICATE,
        }
    ),
    IssueStatus.UNDER_REVIEW: frozenset(
        {
            IssueStatus.ASSIGNED,
            IssueStatus.IN_PROGRESS,
            IssueStatus.REJECTED,
            IssueStatus.DUPLICATE,
        }
    ),
    IssueStatus.ASSIGNED: frozenset(
        {
            IssueStatus.IN_PROGRESS,
            IssueStatus.RESOLVED,
            IssueStatus.REJECTED,
            IssueStatus.DUPLICATE,
        }
    ),
    IssueStatus.IN_PROGRESS: frozenset(
        {
            IssueStatus.ASSIGNED,
            IssueStatus.RESOLVED,
            IssueStatus.REJECTED,
            IssueStatus.DUPLICATE,
        }
    ),
    IssueStatus.RESOLVED: frozenset(
        {
            IssueStatus.UNDER_REVIEW,  # Only permitted via approved reopen request.
        }
    ),
    IssueStatus.REJECTED: frozenset(),
    IssueStatus.DUPLICATE: frozenset(),
}


def _forbidden(detail: str = "Insufficient permissions for this organization or department resource.") -> HTTPException:
    return HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=detail)


def _validate_status_transition(current_status: IssueStatus, target_status: IssueStatus) -> None:
    allowed = ALLOWED_STATUS_TRANSITIONS.get(current_status, frozenset())
    if target_status not in allowed:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Invalid status transition from '{current_status.value}' "
                f"to '{target_status.value}'."
            ),
        )


def _ensure_admin_view_scope(principal: AuthPrincipal, issue: Issue) -> None:
    """Allow view access strictly to scoped Org Admin/Moderator or matching Dept Admin."""
    allowed = principal.has_org_permission(issue.organization_id, "issue:view_org") or (
        issue.department_id is not None
        and principal.has_dept_permission(
            issue.organization_id,
            issue.department_id,
            "issue:view_dept",
        )
    )
    if not allowed:
        raise _forbidden("Access denied for this organization or department issue.")


def _ensure_org_permission(
    principal: AuthPrincipal,
    *,
    organization_id: uuid.UUID,
    permission_code: str,
) -> None:
    if not principal.has_org_permission(organization_id, permission_code):
        raise _forbidden("Access denied: organization-level permission required.")


def _ensure_issue_scope_access(
    principal: AuthPrincipal,
    *,
    organization_id: uuid.UUID,
    department_id: uuid.UUID | None,
    permission_code: str,
) -> None:
    if not principal.authorize_issue_scope(
        organization_id=organization_id,
        department_id=department_id,
        permission_code=permission_code,
    ):
        raise _forbidden("Access denied for this organization or department resource.")


def _issue_detail_options():
    return (
        joinedload(Issue.organization),
        joinedload(Issue.category),
        joinedload(Issue.department),
        joinedload(Issue.reporter),
        selectinload(Issue.status_history).joinedload(IssueStatusHistory.changed_by),
        selectinload(Issue.duplicate_history).joinedload(IssueDuplicateHistory.original_issue),
        selectinload(Issue.duplicate_history).joinedload(IssueDuplicateHistory.marked_by),
        selectinload(Issue.resolution_feedbacks),
        selectinload(Issue.reopen_requests),
    )


def _load_issue_with_details(db: Session, issue_id: uuid.UUID) -> Issue:
    stmt = select(Issue).where(Issue.id == issue_id).options(*_issue_detail_options())
    issue = db.scalar(stmt)
    if issue is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Issue was not found.",
        )
    return issue


def _lock_issue_for_update(db: Session, issue_id: uuid.UUID) -> Issue:
    stmt = (
        select(Issue)
        .where(Issue.id == issue_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    issue = db.scalar(stmt)
    if issue is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Issue was not found.",
        )
    return issue


def _to_admin_summary(issue: Issue) -> AdminIssueSummary:
    return AdminIssueSummary(
        id=issue.id,
        tracking_code=issue.tracking_code,
        organization_id=issue.organization_id,
        organization_name=issue.organization.name,
        category_id=issue.category_id,
        category_name="Other" if issue.category.is_other else issue.category.name,
        custom_category_label=issue.custom_category_label,
        department_id=issue.department_id,
        department_name=issue.department.name if issue.department else None,
        duplicate_of_id=issue.duplicate_of_id,
        title=issue.title,
        status=issue.status,
        has_photo=bool(issue.photo_path),
        has_resolution_proof=bool(issue.resolution_proof_path),
        created_at=issue.created_at,
        updated_at=issue.updated_at,
        resolved_at=issue.resolved_at,
    )


def _to_reopen_admin_response(
    req: IssueReopenRequest,
    *,
    issue: Issue,
) -> ReopenRequestAdminResponse:
    return ReopenRequestAdminResponse(
        id=req.id,
        issue_id=req.issue_id,
        issue_tracking_code=issue.tracking_code,
        organization_id=issue.organization_id,
        requested_by_id=req.requested_by_id,
        reason=req.reason,
        review_status=req.review_status,
        reviewed_by_id=req.reviewed_by_id,
        review_note=req.review_note,
        created_at=req.created_at,
        reviewed_at=req.reviewed_at,
    )


def _to_admin_detail(issue: Issue) -> AdminIssueDetail:
    summary = _to_admin_summary(issue)
    status_history = [
        AdminStatusHistoryItem(
            id=entry.id,
            old_status=entry.old_status,
            new_status=entry.new_status,
            changed_by_id=entry.changed_by_id,
            changed_by_name=entry.changed_by.name,
            note=entry.note,
            created_at=entry.created_at,
        )
        for entry in issue.status_history
    ]
    duplicate_history = [
        DuplicateHistoryItem(
            id=entry.id,
            issue_id=entry.issue_id,
            original_issue_id=entry.original_issue_id,
            original_tracking_code=entry.original_issue.tracking_code,
            marked_by_id=entry.marked_by_id,
            marked_by_name=entry.marked_by.name,
            action=entry.action,
            reason=entry.reason,
            created_at=entry.created_at,
        )
        for entry in issue.duplicate_history
    ]
    reporter_feedback = next(
        (fb for fb in issue.resolution_feedbacks if fb.submitted_by_id == issue.reporter_id),
        next(iter(issue.resolution_feedbacks), None),
    )
    reopen_items = [
        _to_reopen_admin_response(req, issue=issue)
        for req in issue.reopen_requests
    ]

    return AdminIssueDetail(
        **summary.model_dump(),
        description=issue.description,
        latitude=issue.latitude,
        longitude=issue.longitude,
        location_label=issue.location_label,
        reporter_name=issue.reporter.name,
        reporter_email=issue.reporter.email,
        reporter_phone=issue.reporter.phone_number,
        resolution_note=issue.resolution_note,
        status_history=status_history,
        duplicate_history=duplicate_history,
        feedback=(
            ResolutionFeedbackResponse.model_validate(reporter_feedback)
            if reporter_feedback is not None
            else None
        ),
        reopen_requests=reopen_items,
    )


def list_admin_issues(
    db: Session,
    principal: AuthPrincipal,
    *,
    organization_id: uuid.UUID | None = None,
    department_id: uuid.UUID | None = None,
    status_filter: IssueStatus | None = None,
    category_id: uuid.UUID | None = None,
    page: int = 1,
    page_size: int = 20,
) -> AdminIssueListResponse:
    """List issues strictly constrained in SQL to the caller's authorized org/dept scopes."""
    org_ids = principal.authorized_org_ids("issue:view_org")
    dept_pairs = principal.authorized_dept_pairs("issue:view_dept")
    if not org_ids and not dept_pairs:
        raise _forbidden("Access denied: staff issue viewing permission required.")

    if organization_id is not None:
        has_org_scope = organization_id in org_ids or any(
            pair_org_id == organization_id for pair_org_id, _ in dept_pairs
        )
        if not has_org_scope:
            raise _forbidden("Access denied for the requested organization.")

    if department_id is not None:
        dept_org_ids = {pair_org_id for pair_org_id, pair_dept_id in dept_pairs if pair_dept_id == department_id}
        if not dept_org_ids:
            # Allow org-scoped staff only if the target department belongs to an org they control.
            if not org_ids:
                raise _forbidden("Access denied for the requested department.")
            dept_org_id = db.scalar(
                select(Department.organization_id).where(Department.id == department_id)
            )
            if dept_org_id is None or dept_org_id not in org_ids:
                raise _forbidden("Access denied for the requested department.")
            if organization_id is not None and dept_org_id != organization_id:
                raise _forbidden("Access denied for the requested organization and department.")
        elif organization_id is not None and organization_id not in dept_org_ids and organization_id not in org_ids:
            raise _forbidden("Access denied for the requested organization and department.")

    scope_clauses = []
    if org_ids:
        scope_clauses.append(Issue.organization_id.in_(org_ids))
    if dept_pairs:
        scope_clauses.append(tuple_(Issue.organization_id, Issue.department_id).in_(dept_pairs))

    filters = [or_(*scope_clauses)]
    if organization_id is not None:
        filters.append(Issue.organization_id == organization_id)
    if department_id is not None:
        filters.append(Issue.department_id == department_id)
    if status_filter is not None:
        filters.append(Issue.status == status_filter)
    if category_id is not None:
        filters.append(Issue.category_id == category_id)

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

    return AdminIssueListResponse(
        items=[_to_admin_summary(issue) for issue in issues],
        total=total,
        page=page,
        page_size=page_size,
    )


def get_admin_issue(
    db: Session,
    principal: AuthPrincipal,
    issue_id: uuid.UUID,
) -> AdminIssueDetail:
    """Fetch full issue detail for authorized org staff or the assigned department admin."""
    issue = _load_issue_with_details(db, issue_id)
    _ensure_admin_view_scope(principal, issue)
    return _to_admin_detail(issue)


def get_admin_issue_media_path(
    db: Session,
    principal: AuthPrincipal,
    issue_id: uuid.UUID,
    *,
    media_kind: Literal["photo", "resolution_proof"],
) -> Path:
    """Resolve an issue's private photo or resolution-proof path for authorized staff."""
    issue = db.scalar(select(Issue).where(Issue.id == issue_id))
    if issue is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Issue was not found.",
        )
    _ensure_admin_view_scope(principal, issue)
    relative_key = issue.photo_path if media_kind == "photo" else issue.resolution_proof_path
    return resolve_safe_upload_path(relative_key)


def triage_issue(
    db: Session,
    principal: AuthPrincipal,
    issue_id: uuid.UUID,
    payload: IssueTriageRequest,
) -> AdminIssueDetail:
    """Triage a submitted issue to under_review or rejected (Org Admin / Moderator only)."""
    issue = _lock_issue_for_update(db, issue_id)
    _ensure_org_permission(
        principal,
        organization_id=issue.organization_id,
        permission_code="issue:triage",
    )

    target_status = (
        IssueStatus.UNDER_REVIEW
        if payload.action == "under_review"
        else IssueStatus.REJECTED
    )
    if target_status == IssueStatus.UNDER_REVIEW and issue.status != IssueStatus.SUBMITTED:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot triage issue from '{issue.status.value}' to 'under_review'.",
        )
    if target_status == IssueStatus.REJECTED and issue.status not in {
        IssueStatus.SUBMITTED,
        IssueStatus.UNDER_REVIEW,
    }:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot reject issue via triage from status '{issue.status.value}'.",
        )
    if target_status == IssueStatus.REJECTED and not payload.note:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A reason note is required when rejecting an issue.",
        )

    _validate_status_transition(issue.status, target_status)
    old_status = issue.status
    issue.status = target_status
    db.add(
        IssueStatusHistory(
            issue_id=issue.id,
            changed_by_id=principal.user_id,
            old_status=old_status.value,
            new_status=target_status.value,
            note=payload.note or "Issue placed under review.",
        )
    )
    db.commit()
    return _to_admin_detail(_load_issue_with_details(db, issue.id))


def assign_issue_department(
    db: Session,
    principal: AuthPrincipal,
    issue_id: uuid.UUID,
    payload: AssignDepartmentRequest,
) -> AdminIssueDetail:
    """Assign or reassign an issue to an active department within the same organization."""
    issue = _lock_issue_for_update(db, issue_id)
    _ensure_org_permission(
        principal,
        organization_id=issue.organization_id,
        permission_code="issue:assign_dept",
    )

    if issue.status not in {
        IssueStatus.SUBMITTED,
        IssueStatus.UNDER_REVIEW,
        IssueStatus.ASSIGNED,
        IssueStatus.IN_PROGRESS,
    }:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot assign a department when issue status is '{issue.status.value}'.",
        )

    dept = db.scalar(select(Department).where(Department.id == payload.department_id))
    if dept is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Target department was not found.",
        )
    if dept.organization_id != issue.organization_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Target department does not belong to the issue's organization.",
        )
    if not dept.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot assign an issue to an inactive department.",
        )

    if issue.department_id == dept.id and issue.status == IssueStatus.ASSIGNED:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Issue is already assigned to this department.",
        )

    if issue.status != IssueStatus.ASSIGNED:
        _validate_status_transition(issue.status, IssueStatus.ASSIGNED)

    old_status = issue.status
    issue.department_id = dept.id
    issue.status = IssueStatus.ASSIGNED
    db.add(
        IssueStatusHistory(
            issue_id=issue.id,
            changed_by_id=principal.user_id,
            old_status=old_status.value,
            new_status=IssueStatus.ASSIGNED.value,
            note=payload.note or f"Assigned to department '{dept.name}'.",
        )
    )
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Unable to assign department due to a conflicting database state.",
        ) from exc

    return _to_admin_detail(_load_issue_with_details(db, issue.id))


def update_issue_status(
    db: Session,
    principal: AuthPrincipal,
    issue_id: uuid.UUID,
    payload: UpdateIssueStatusRequest,
) -> AdminIssueDetail:
    """Advance or update issue processing status along the explicit transition graph."""
    issue = _lock_issue_for_update(db, issue_id)
    if payload.status == IssueStatus.REJECTED:
        _ensure_org_permission(
            principal,
            organization_id=issue.organization_id,
            permission_code="issue:triage",
        )
    else:
        _ensure_issue_scope_access(
            principal,
            organization_id=issue.organization_id,
            department_id=issue.department_id,
            permission_code="issue:update_status",
        )

    if payload.status == IssueStatus.RESOLVED:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Use the resolution endpoint to upload resolution proof and resolve an issue.",
        )
    if payload.status == IssueStatus.DUPLICATE:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Use the duplicate-marking endpoint to link an issue as duplicate.",
        )
    if payload.status == issue.status:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Issue is already in status '{issue.status.value}'.",
        )
    if issue.status == IssueStatus.RESOLVED and payload.status == IssueStatus.UNDER_REVIEW:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Resolved issues can only transition to under_review via an approved reopen request.",
        )

    _validate_status_transition(issue.status, payload.status)

    if payload.status in {IssueStatus.ASSIGNED, IssueStatus.IN_PROGRESS} and issue.department_id is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Issue must be assigned to a department before updating to this status.",
        )
    if payload.status == IssueStatus.REJECTED and not payload.note:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A reason note is required when rejecting an issue.",
        )

    old_status = issue.status
    issue.status = payload.status
    db.add(
        IssueStatusHistory(
            issue_id=issue.id,
            changed_by_id=principal.user_id,
            old_status=old_status.value,
            new_status=payload.status.value,
            note=payload.note,
        )
    )
    db.commit()
    return _to_admin_detail(_load_issue_with_details(db, issue.id))


def resolve_issue(
    db: Session,
    principal: AuthPrincipal,
    issue_id: uuid.UUID,
    *,
    resolution_note: str,
    resolution_proof: UploadFile,
) -> AdminIssueDetail:
    """Upload resolution proof, record resolution note, and mark an assigned/in-progress issue resolved."""
    cleaned_note = resolution_note.strip()
    if len(cleaned_note) < 5 or len(cleaned_note) > 2000:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Resolution note must be between 5 and 2000 characters.",
        )

    issue = _lock_issue_for_update(db, issue_id)
    _ensure_issue_scope_access(
        principal,
        organization_id=issue.organization_id,
        department_id=issue.department_id,
        permission_code="issue:resolve",
    )

    _validate_status_transition(issue.status, IssueStatus.RESOLVED)
    if issue.department_id is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Issue must be assigned to a department before resolution.",
        )

    saved_proof_key = save_validated_image(
        resolution_proof,
        media_scope="resolutions",
        organization_id=issue.organization_id,
    )
    previous_proof_key = issue.resolution_proof_path
    old_status = issue.status
    now = datetime.now(UTC)

    issue.status = IssueStatus.RESOLVED
    issue.resolution_note = cleaned_note
    issue.resolution_proof_path = saved_proof_key
    issue.resolved_at = now
    db.add(
        IssueStatusHistory(
            issue_id=issue.id,
            changed_by_id=principal.user_id,
            old_status=old_status.value,
            new_status=IssueStatus.RESOLVED.value,
            note=cleaned_note,
        )
    )

    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        delete_stored_file(saved_proof_key)
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Unable to resolve issue due to a conflicting database state.",
        ) from exc
    except Exception:
        db.rollback()
        delete_stored_file(saved_proof_key)
        raise

    if previous_proof_key and previous_proof_key != saved_proof_key:
        delete_stored_file(previous_proof_key)

    return _to_admin_detail(_load_issue_with_details(db, issue.id))


def mark_issue_duplicate(
    db: Session,
    principal: AuthPrincipal,
    issue_id: uuid.UUID,
    payload: MarkDuplicateRequest,
) -> AdminIssueDetail:
    """
    Mark an issue as a duplicate of a canonical original issue in the same organization.
    Acquires deterministic row locks on both issues to eliminate chains, cycles, and races.
    """
    if issue_id == payload.original_issue_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="An issue cannot be marked as a duplicate of itself.",
        )

    # Lock both rows in deterministic UUID order to prevent deadlocks under concurrent edits.
    locked_stmt = (
        select(Issue)
        .where(Issue.id.in_([issue_id, payload.original_issue_id]))
        .order_by(Issue.id.asc())
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    locked_rows = {row.id: row for row in db.scalars(locked_stmt).all()}

    issue = locked_rows.get(issue_id)
    if issue is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Issue was not found.",
        )

    _ensure_org_permission(
        principal,
        organization_id=issue.organization_id,
        permission_code="issue:mark_duplicate",
    )

    original_issue = locked_rows.get(payload.original_issue_id)
    if original_issue is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Original canonical issue was not found.",
        )

    if original_issue.organization_id != issue.organization_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Duplicate and original issues must belong to the same organization.",
        )

    if (
        original_issue.status == IssueStatus.DUPLICATE
        or original_issue.duplicate_of_id is not None
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Target original issue is itself marked as duplicate; link to the canonical issue instead.",
        )

    if original_issue.status == IssueStatus.REJECTED:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot mark an issue as duplicate of a rejected issue.",
        )

    existing_child_id = db.scalar(
        select(Issue.id).where(Issue.duplicate_of_id == issue.id).limit(1)
    )
    if existing_child_id is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot mark an issue as duplicate while other duplicate issues reference it as their original.",
        )

    if issue.status == IssueStatus.DUPLICATE:
        if issue.duplicate_of_id == original_issue.id:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Issue is already marked as duplicate of this original issue.",
            )
        action = DuplicateAction.RELINKED
        old_status = IssueStatus.DUPLICATE
        note = f"Relinked duplicate to {original_issue.tracking_code}: {payload.reason}"
    else:
        _validate_status_transition(issue.status, IssueStatus.DUPLICATE)
        action = DuplicateAction.MARKED_DUPLICATE
        old_status = issue.status
        note = f"Marked as duplicate of {original_issue.tracking_code}: {payload.reason}"

    issue.status = IssueStatus.DUPLICATE
    issue.duplicate_of_id = original_issue.id
    db.add(
        IssueDuplicateHistory(
            issue_id=issue.id,
            original_issue_id=original_issue.id,
            marked_by_id=principal.user_id,
            action=action,
            reason=payload.reason,
        )
    )
    db.add(
        IssueStatusHistory(
            issue_id=issue.id,
            changed_by_id=principal.user_id,
            old_status=old_status.value,
            new_status=IssueStatus.DUPLICATE.value,
            note=note,
        )
    )

    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Unable to mark duplicate due to a conflicting database state.",
        ) from exc

    return _to_admin_detail(_load_issue_with_details(db, issue.id))


def list_reopen_requests(
    db: Session,
    principal: AuthPrincipal,
    *,
    organization_id: uuid.UUID | None = None,
    review_status: ReopenReviewStatus | None = None,
    page: int = 1,
    page_size: int = 20,
) -> ReopenRequestListResponse:
    """List reopen requests strictly within the Org Admin or Moderator's organizations."""
    allowed_org_ids = principal.authorized_org_ids("issue:review_reopen")
    if not allowed_org_ids:
        raise _forbidden("Access denied: reopen moderation permission required.")

    if organization_id is not None and organization_id not in allowed_org_ids:
        raise _forbidden("Access denied for the requested organization.")

    filters = [Issue.organization_id.in_(allowed_org_ids)]
    if organization_id is not None:
        filters.append(Issue.organization_id == organization_id)
    if review_status is not None:
        filters.append(IssueReopenRequest.review_status == review_status)

    total = (
        db.scalar(
            select(func.count())
            .select_from(IssueReopenRequest)
            .join(Issue, IssueReopenRequest.issue_id == Issue.id)
            .where(*filters)
        )
        or 0
    )

    stmt = (
        select(IssueReopenRequest)
        .join(Issue, IssueReopenRequest.issue_id == Issue.id)
        .where(*filters)
        .options(joinedload(IssueReopenRequest.issue))
        .order_by(IssueReopenRequest.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    rows = db.scalars(stmt).all()

    return ReopenRequestListResponse(
        items=[_to_reopen_admin_response(row, issue=row.issue) for row in rows],
        total=total,
        page=page,
        page_size=page_size,
    )


def review_reopen_request(
    db: Session,
    principal: AuthPrincipal,
    reopen_request_id: uuid.UUID,
    payload: ReopenReviewRequest,
) -> ReopenRequestAdminResponse:
    """
    Approve or reject a pending reopen request with row-level locking to block double reviews.
    Only Organization Admin and Moderator may moderate reopen requests.
    """
    req_stmt = (
        select(IssueReopenRequest)
        .where(IssueReopenRequest.id == reopen_request_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    reopen_req = db.scalar(req_stmt)
    if reopen_req is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Reopen request was not found.",
        )

    issue = _lock_issue_for_update(db, reopen_req.issue_id)
    _ensure_org_permission(
        principal,
        organization_id=issue.organization_id,
        permission_code="issue:review_reopen",
    )

    if reopen_req.review_status != ReopenReviewStatus.PENDING:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Reopen request has already been reviewed ({reopen_req.review_status.value}).",
        )

    now = datetime.now(UTC)
    if payload.decision == "approved":
        if issue.status != IssueStatus.RESOLVED:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Only resolved issues can be reopened (current status: '{issue.status.value}').",
            )
        _validate_status_transition(issue.status, IssueStatus.UNDER_REVIEW)
        reopen_req.review_status = ReopenReviewStatus.APPROVED
        reopen_req.reviewed_by_id = principal.user_id
        reopen_req.review_note = payload.review_note
        reopen_req.reviewed_at = now

        issue.status = IssueStatus.UNDER_REVIEW
        issue.resolved_at = None
        db.add(
            IssueStatusHistory(
                issue_id=issue.id,
                changed_by_id=principal.user_id,
                old_status=IssueStatus.RESOLVED.value,
                new_status=IssueStatus.UNDER_REVIEW.value,
                note=payload.review_note or "Citizen reopen request approved.",
            )
        )
    else:
        if not payload.review_note:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="A review_note is required when rejecting a reopen request.",
            )
        reopen_req.review_status = ReopenReviewStatus.REJECTED
        reopen_req.reviewed_by_id = principal.user_id
        reopen_req.review_note = payload.review_note
        reopen_req.reviewed_at = now

    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Unable to record reopen review due to a conflicting update.",
        ) from exc

    db.refresh(reopen_req)
    return _to_reopen_admin_response(reopen_req, issue=issue)
