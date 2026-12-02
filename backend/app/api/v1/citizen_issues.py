"""Citizen issue reporting, private tracking, media retrieval, feedback, and reopen routes."""

import uuid

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.core.dependencies import require_platform_permission
from app.database import get_db
from app.models.enums import IssueStatus
from app.schemas import (
    CitizenIssueCreatePayload,
    CitizenIssueDetail,
    CitizenIssueListResponse,
    ReopenRequestCitizenResponse,
    ReopenRequestCreate,
    ResolutionFeedbackResponse,
    ResolutionFeedbackUpsertRequest,
)
from app.services import (
    PRIVATE_IMAGE_HEADERS,
    PRIVATE_IMAGE_OPENAPI_RESPONSES,
    AuthPrincipal,
    create_citizen_issue,
    create_reopen_request,
    get_citizen_issue,
    get_citizen_issue_media_path,
    list_citizen_issues,
    upsert_resolution_feedback,
)

router = APIRouter(prefix="/citizen/issues", tags=["Citizen Issues"])


@router.post(
    "",
    response_model=CitizenIssueDetail,
    status_code=status.HTTP_201_CREATED,
)
def submit_issue(
    organization_id: uuid.UUID = Form(...),
    category_id: uuid.UUID = Form(...),
    custom_category_label: str | None = Form(default=None),
    title: str = Form(...),
    description: str = Form(...),
    latitude: float = Form(...),
    longitude: float = Form(...),
    location_label: str | None = Form(default=None),
    photo: UploadFile | None = File(default=None),
    principal: AuthPrincipal = Depends(require_platform_permission("issue:create")),
    db: Session = Depends(get_db),
) -> CitizenIssueDetail:
    """Submit a new civic/campus issue report to any active organization."""
    try:
        payload = CitizenIssueCreatePayload(
            organization_id=organization_id,
            category_id=category_id,
            custom_category_label=custom_category_label,
            title=title,
            description=description,
            latitude=latitude,
            longitude=longitude,
            location_label=location_label,
        )
    except ValidationError as exc:
        raise RequestValidationError(exc.errors()) from exc

    return create_citizen_issue(db, principal, payload, photo=photo)


@router.get(
    "",
    response_model=CitizenIssueListResponse,
    status_code=status.HTTP_200_OK,
)
def get_my_issues(
    organization_id: uuid.UUID | None = Query(default=None),
    status_filter: IssueStatus | None = Query(default=None, alias="status"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    principal: AuthPrincipal = Depends(require_platform_permission("issue:view_own")),
    db: Session = Depends(get_db),
) -> CitizenIssueListResponse:
    """List only the authenticated citizen's own submitted issues."""
    return list_citizen_issues(
        db,
        principal,
        organization_id=organization_id,
        status_filter=status_filter,
        page=page,
        page_size=page_size,
    )


@router.get(
    "/{issue_id}",
    response_model=CitizenIssueDetail,
    status_code=status.HTTP_200_OK,
)
def get_my_issue_detail(
    issue_id: uuid.UUID,
    principal: AuthPrincipal = Depends(require_platform_permission("issue:view_own")),
    db: Session = Depends(get_db),
) -> CitizenIssueDetail:
    """Retrieve detailed tracking information for an issue owned by the authenticated citizen."""
    return get_citizen_issue(db, principal, issue_id)


@router.get(
    "/{issue_id}/photo",
    response_class=FileResponse,
    responses=PRIVATE_IMAGE_OPENAPI_RESPONSES,
    status_code=status.HTTP_200_OK,
)
def download_my_issue_photo(
    issue_id: uuid.UUID,
    principal: AuthPrincipal = Depends(require_platform_permission("issue:view_own")),
    db: Session = Depends(get_db),
) -> FileResponse:
    """Stream the private uploaded issue photo strictly for the owning citizen."""
    file_path = get_citizen_issue_media_path(db, principal, issue_id, media_kind="photo")
    return FileResponse(
        path=file_path,
        headers=PRIVATE_IMAGE_HEADERS,
    )


@router.get(
    "/{issue_id}/resolution-proof",
    response_class=FileResponse,
    responses=PRIVATE_IMAGE_OPENAPI_RESPONSES,
    status_code=status.HTTP_200_OK,
)
def download_my_issue_resolution_proof(
    issue_id: uuid.UUID,
    principal: AuthPrincipal = Depends(require_platform_permission("issue:view_own")),
    db: Session = Depends(get_db),
) -> FileResponse:
    """Stream the private resolution proof image strictly for the owning citizen."""
    file_path = get_citizen_issue_media_path(
        db, principal, issue_id, media_kind="resolution_proof"
    )
    return FileResponse(
        path=file_path,
        headers=PRIVATE_IMAGE_HEADERS,
    )


@router.put(
    "/{issue_id}/feedback",
    response_model=ResolutionFeedbackResponse,
    status_code=status.HTTP_200_OK,
)
def submit_or_update_feedback(
    issue_id: uuid.UUID,
    payload: ResolutionFeedbackUpsertRequest,
    principal: AuthPrincipal = Depends(require_platform_permission("issue:feedback")),
    db: Session = Depends(get_db),
) -> ResolutionFeedbackResponse:
    """Submit or update the single resolution feedback record for an own resolved issue."""
    return upsert_resolution_feedback(db, principal, issue_id, payload)


@router.post(
    "/{issue_id}/reopen",
    response_model=ReopenRequestCitizenResponse,
    status_code=status.HTTP_201_CREATED,
)
def request_issue_reopen(
    issue_id: uuid.UUID,
    payload: ReopenRequestCreate,
    principal: AuthPrincipal = Depends(require_platform_permission("issue:request_reopen")),
    db: Session = Depends(get_db),
) -> ReopenRequestCitizenResponse:
    """Request reopening an own resolved issue (queued as pending for staff review)."""
    return create_reopen_request(db, principal, issue_id, payload)
