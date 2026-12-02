"""Admin, moderator, and department-admin issue workflow, duplicate audit, and reopen moderation routes."""

import uuid

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_principal
from app.database import get_db
from app.models.enums import IssueStatus, ReopenReviewStatus
from app.schemas import (
    AdminIssueDetail,
    AdminIssueListResponse,
    AssignDepartmentRequest,
    IssueTriageRequest,
    MarkDuplicateRequest,
    ReopenRequestAdminResponse,
    ReopenRequestListResponse,
    ReopenReviewRequest,
    UpdateIssueStatusRequest,
)
from app.services import (
    PRIVATE_IMAGE_HEADERS,
    PRIVATE_IMAGE_OPENAPI_RESPONSES,
    AuthPrincipal,
    assign_issue_department,
    get_admin_issue,
    get_admin_issue_media_path,
    list_admin_issues,
    list_reopen_requests,
    mark_issue_duplicate,
    resolve_issue,
    review_reopen_request,
    triage_issue,
    update_issue_status,
)

router = APIRouter(tags=["Admin Issue Workflows"])


@router.get(
    "/admin/issues",
    response_model=AdminIssueListResponse,
    status_code=status.HTTP_200_OK,
)
def get_scoped_admin_issues(
    organization_id: uuid.UUID | None = Query(default=None),
    department_id: uuid.UUID | None = Query(default=None),
    status_filter: IssueStatus | None = Query(default=None, alias="status"),
    category_id: uuid.UUID | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    principal: AuthPrincipal = Depends(get_current_principal),
    db: Session = Depends(get_db),
) -> AdminIssueListResponse:
    """List issues filtered strictly at the database layer by the staff caller's org/dept scope."""
    return list_admin_issues(
        db,
        principal,
        organization_id=organization_id,
        department_id=department_id,
        status_filter=status_filter,
        category_id=category_id,
        page=page,
        page_size=page_size,
    )


@router.get(
    "/admin/issues/{issue_id}",
    response_model=AdminIssueDetail,
    status_code=status.HTTP_200_OK,
)
def get_scoped_admin_issue_detail(
    issue_id: uuid.UUID,
    principal: AuthPrincipal = Depends(get_current_principal),
    db: Session = Depends(get_db),
) -> AdminIssueDetail:
    """Retrieve full issue details for authorized org staff or the assigned department admin."""
    return get_admin_issue(db, principal, issue_id)


@router.get(
    "/admin/issues/{issue_id}/photo",
    response_class=FileResponse,
    responses=PRIVATE_IMAGE_OPENAPI_RESPONSES,
    status_code=status.HTTP_200_OK,
)
def download_scoped_issue_photo(
    issue_id: uuid.UUID,
    principal: AuthPrincipal = Depends(get_current_principal),
    db: Session = Depends(get_db),
) -> FileResponse:
    """Stream an issue's private citizen-uploaded photo for authorized org/dept staff."""
    file_path = get_admin_issue_media_path(db, principal, issue_id, media_kind="photo")
    return FileResponse(
        path=file_path,
        headers=PRIVATE_IMAGE_HEADERS,
    )


@router.get(
    "/admin/issues/{issue_id}/resolution-proof",
    response_class=FileResponse,
    responses=PRIVATE_IMAGE_OPENAPI_RESPONSES,
    status_code=status.HTTP_200_OK,
)
def download_scoped_issue_resolution_proof(
    issue_id: uuid.UUID,
    principal: AuthPrincipal = Depends(get_current_principal),
    db: Session = Depends(get_db),
) -> FileResponse:
    """Stream an issue's resolution proof photo for authorized org/dept staff."""
    file_path = get_admin_issue_media_path(
        db, principal, issue_id, media_kind="resolution_proof"
    )
    return FileResponse(
        path=file_path,
        headers=PRIVATE_IMAGE_HEADERS,
    )


@router.post(
    "/admin/issues/{issue_id}/triage",
    response_model=AdminIssueDetail,
    status_code=status.HTTP_200_OK,
)
def triage_org_issue(
    issue_id: uuid.UUID,
    payload: IssueTriageRequest,
    principal: AuthPrincipal = Depends(get_current_principal),
    db: Session = Depends(get_db),
) -> AdminIssueDetail:
    """Triage a submitted issue into under_review or rejected (Org Admin / Moderator only)."""
    return triage_issue(db, principal, issue_id, payload)


@router.post(
    "/admin/issues/{issue_id}/assign",
    response_model=AdminIssueDetail,
    status_code=status.HTTP_200_OK,
)
def assign_org_issue_department(
    issue_id: uuid.UUID,
    payload: AssignDepartmentRequest,
    principal: AuthPrincipal = Depends(get_current_principal),
    db: Session = Depends(get_db),
) -> AdminIssueDetail:
    """Assign or reassign an issue to an active department in the same organization."""
    return assign_issue_department(db, principal, issue_id, payload)


@router.patch(
    "/admin/issues/{issue_id}/status",
    response_model=AdminIssueDetail,
    status_code=status.HTTP_200_OK,
)
def update_scoped_issue_status(
    issue_id: uuid.UUID,
    payload: UpdateIssueStatusRequest,
    principal: AuthPrincipal = Depends(get_current_principal),
    db: Session = Depends(get_db),
) -> AdminIssueDetail:
    """Update issue lifecycle status along the allowed transition graph."""
    return update_issue_status(db, principal, issue_id, payload)


@router.post(
    "/admin/issues/{issue_id}/resolve",
    response_model=AdminIssueDetail,
    status_code=status.HTTP_200_OK,
)
def resolve_scoped_issue(
    issue_id: uuid.UUID,
    resolution_note: str = Form(...),
    resolution_proof: UploadFile = File(...),
    principal: AuthPrincipal = Depends(get_current_principal),
    db: Session = Depends(get_db),
) -> AdminIssueDetail:
    """Upload resolution proof, save resolution note, and mark an issue resolved."""
    return resolve_issue(
        db,
        principal,
        issue_id,
        resolution_note=resolution_note,
        resolution_proof=resolution_proof,
    )


@router.post(
    "/admin/issues/{issue_id}/duplicate",
    response_model=AdminIssueDetail,
    status_code=status.HTTP_200_OK,
)
def mark_org_issue_duplicate(
    issue_id: uuid.UUID,
    payload: MarkDuplicateRequest,
    principal: AuthPrincipal = Depends(get_current_principal),
    db: Session = Depends(get_db),
) -> AdminIssueDetail:
    """Mark an issue as duplicate of a canonical issue in the same organization."""
    return mark_issue_duplicate(db, principal, issue_id, payload)


@router.get(
    "/admin/reopen-requests",
    response_model=ReopenRequestListResponse,
    status_code=status.HTTP_200_OK,
)
def list_org_reopen_requests(
    organization_id: uuid.UUID | None = Query(default=None),
    review_status: ReopenReviewStatus | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    principal: AuthPrincipal = Depends(get_current_principal),
    db: Session = Depends(get_db),
) -> ReopenRequestListResponse:
    """List reopen moderation requests strictly within the caller's organizations."""
    return list_reopen_requests(
        db,
        principal,
        organization_id=organization_id,
        review_status=review_status,
        page=page,
        page_size=page_size,
    )


@router.post(
    "/admin/reopen-requests/{reopen_request_id}/review",
    response_model=ReopenRequestAdminResponse,
    status_code=status.HTTP_200_OK,
)
def moderate_reopen_request(
    reopen_request_id: uuid.UUID,
    payload: ReopenReviewRequest,
    principal: AuthPrincipal = Depends(get_current_principal),
    db: Session = Depends(get_db),
) -> ReopenRequestAdminResponse:
    """Approve or reject a pending reopen request (Org Admin / Moderator only)."""
    return review_reopen_request(db, principal, reopen_request_id, payload)
