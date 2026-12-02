"""Scoped admin and moderator invitation management endpoints."""

import uuid

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_principal
from app.database import get_db
from app.schemas import InviteCreateRequest, InviteCreateResponse, InviteSummaryResponse
from app.services import (
    AuthPrincipal,
    create_invitation,
    list_invitations,
    revoke_invitation,
)

router = APIRouter(prefix="/admin/invites", tags=["Admin Invitations"])


@router.post(
    "",
    response_model=InviteCreateResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_invite(
    payload: InviteCreateRequest,
    principal: AuthPrincipal = Depends(get_current_principal),
    db: Session = Depends(get_db),
) -> InviteCreateResponse:
    """Create a strictly scoped admin or moderator invitation."""
    return create_invitation(db, principal, payload)


@router.get(
    "",
    response_model=list[InviteSummaryResponse],
    status_code=status.HTTP_200_OK,
)
def get_invites(
    organization_id: uuid.UUID | None = Query(default=None),
    principal: AuthPrincipal = Depends(get_current_principal),
    db: Session = Depends(get_db),
) -> list[InviteSummaryResponse]:
    """List invitations within the caller's authorized roles and organization scope."""
    return list_invitations(db, principal, organization_id=organization_id)


@router.delete(
    "/{invite_id}",
    response_model=InviteSummaryResponse,
    status_code=status.HTTP_200_OK,
)
def revoke_invite(
    invite_id: uuid.UUID,
    principal: AuthPrincipal = Depends(get_current_principal),
    db: Session = Depends(get_db),
) -> InviteSummaryResponse:
    """Revoke a pending invitation within the caller's authorized scope."""
    return revoke_invitation(db, principal, invite_id)
