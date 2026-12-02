"""Scoped admin/moderator invitation service."""

from datetime import UTC, datetime, timedelta
import uuid

from fastapi import HTTPException, status
from sqlalchemy import and_, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.core.security import generate_invite_token, hash_invite_token, hash_password
from app.models import (
    AdminInvitation,
    Department,
    Organization,
    Role,
    RoleName,
    User,
    UserMembership,
)
from app.schemas import (
    AcceptInviteRequest,
    CurrentUserResponse,
    InviteCreateRequest,
    InviteCreateResponse,
    InviteSummaryResponse,
)
from app.services.auth_service import to_current_user_response
from app.services.rbac_service import AuthPrincipal, load_auth_principal

_ORG_ADMIN_INVITABLE_ROLES = frozenset({RoleName.DEPARTMENT_ADMIN, RoleName.MODERATOR})


def _to_invite_summary(invitation: AdminInvitation) -> InviteSummaryResponse:
    return InviteSummaryResponse(
        id=invitation.id,
        email=invitation.email,
        role=invitation.role.name,
        organization_id=invitation.organization_id,
        organization_name=invitation.organization.name if invitation.organization else None,
        department_id=invitation.department_id,
        department_name=invitation.department.name if invitation.department else None,
        invited_by_id=invitation.invited_by_id,
        expires_at=invitation.expires_at,
        accepted_at=invitation.accepted_at,
        revoked_at=invitation.revoked_at,
        created_at=invitation.created_at,
    )


def _authorize_invite_creation(
    principal: AuthPrincipal,
    payload: InviteCreateRequest,
) -> None:
    """Enforce strict inviter role and organization boundaries."""
    if payload.role == RoleName.ORGANIZATION_ADMIN:
        if not principal.has_platform_permission("invite:create_org_admin"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only a Platform Super Admin can invite an Organization Admin.",
            )
        return

    if payload.role in _ORG_ADMIN_INVITABLE_ROLES:
        if not principal.has_org_permission(payload.organization_id, "invite:create_org_staff"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only an Organization Admin of this organization can invite staff.",
            )
        return

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="This role cannot be invited.",
    )


def create_invitation(
    db: Session,
    principal: AuthPrincipal,
    payload: InviteCreateRequest,
) -> InviteCreateResponse:
    """Create a scoped single-use invitation storing only the SHA-256 token hash."""
    _authorize_invite_creation(principal, payload)

    org = db.scalar(select(Organization).where(Organization.id == payload.organization_id))
    if org is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Target organization was not found.",
        )
    if not org.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot create invitations for an inactive organization.",
        )

    dept: Department | None = None
    if payload.role == RoleName.DEPARTMENT_ADMIN:
        if payload.department_id is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="department_id is required when inviting a department_admin.",
            )
        dept = db.scalar(select(Department).where(Department.id == payload.department_id))
        if dept is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Target department was not found.",
            )
        if dept.organization_id != org.id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Department does not belong to the specified organization.",
            )
        if not dept.is_active:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot create invitations for an inactive department.",
            )
    elif payload.department_id is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="department_id must be omitted for organization-wide roles.",
        )

    normalized_email = payload.email.strip().lower()
    existing_user_id = db.scalar(
        select(User.id).where(func.lower(User.email) == normalized_email)
    )
    if existing_user_id is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    target_role = db.scalar(select(Role).where(Role.name == payload.role))
    if target_role is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Target RBAC role is not initialized.",
        )

    now = datetime.now(UTC)
    existing_pending = db.scalar(
        select(AdminInvitation.id).where(
            func.lower(AdminInvitation.email) == normalized_email,
            AdminInvitation.organization_id == org.id,
            AdminInvitation.role_id == target_role.id,
            AdminInvitation.accepted_at.is_(None),
            AdminInvitation.revoked_at.is_(None),
            AdminInvitation.expires_at > now,
        )
    )
    if existing_pending is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An active pending invitation already exists for this email and role.",
        )

    raw_token, token_hash = generate_invite_token()
    expires_at = now + timedelta(hours=payload.expires_in_hours)

    invitation = AdminInvitation(
        email=normalized_email,
        role_id=target_role.id,
        organization_id=org.id,
        department_id=dept.id if dept is not None else None,
        token_hash=token_hash,
        invited_by_id=principal.user_id,
        expires_at=expires_at,
    )
    db.add(invitation)
    db.commit()
    db.refresh(invitation)

    # Populate relationships safely for response serialization.
    invitation.role = target_role
    invitation.organization = org
    invitation.department = dept
    summary = _to_invite_summary(invitation)
    return InviteCreateResponse(**summary.model_dump(), invite_token=raw_token)


def accept_invitation(db: Session, payload: AcceptInviteRequest) -> CurrentUserResponse:
    """Validate single-use invite token and atomically create User + scoped UserMembership."""
    token_hash = hash_invite_token(payload.token)
    invitation = db.scalar(
        select(AdminInvitation)
        .where(AdminInvitation.token_hash == token_hash)
        .with_for_update(of=AdminInvitation)
        .execution_options(populate_existing=True)
        .options(
            joinedload(AdminInvitation.role),
            joinedload(AdminInvitation.organization),
            joinedload(AdminInvitation.department),
        )
    )

    if invitation is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid invitation token.",
        )
    if invitation.revoked_at is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This invitation has been revoked.",
        )
    if invitation.accepted_at is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This invitation has already been accepted.",
        )

    now = datetime.now(UTC)
    expires_at = (
        invitation.expires_at
        if invitation.expires_at.tzinfo is not None
        else invitation.expires_at.replace(tzinfo=UTC)
    )
    if expires_at <= now:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This invitation has expired.",
        )

    if invitation.organization_id is not None:
        if invitation.organization is None or not invitation.organization.is_active:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Target organization is inactive or unavailable.",
            )
    if invitation.department_id is not None:
        if (
            invitation.department is None
            or not invitation.department.is_active
            or invitation.department.organization_id != invitation.organization_id
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Target department is inactive or invalid.",
            )

    normalized_email = invitation.email.strip().lower()
    existing_user_id = db.scalar(
        select(User.id).where(func.lower(User.email) == normalized_email)
    )
    if existing_user_id is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    user = User(
        name=payload.name,
        email=normalized_email,
        phone_number=payload.phone_number,
        password_hash=hash_password(payload.password),
        is_active=True,
    )
    db.add(user)
    db.flush()

    membership = UserMembership(
        user_id=user.id,
        role_id=invitation.role_id,
        organization_id=invitation.organization_id,
        department_id=invitation.department_id,
        is_active=True,
    )
    db.add(membership)
    invitation.accepted_at = now

    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Unable to activate invitation due to a conflicting account or membership.",
        ) from exc

    principal = load_auth_principal(db, user.id)
    if principal is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to load activated user profile.",
        )
    return to_current_user_response(principal)


def list_invitations(
    db: Session,
    principal: AuthPrincipal,
    organization_id: uuid.UUID | None = None,
) -> list[InviteSummaryResponse]:
    """List invitations strictly within the inviter's authorized roles and organization scope."""
    is_super = principal.has_platform_permission("invite:create_org_admin")
    authorized_org_ids = principal.authorized_org_ids("invite:create_org_staff")

    if not is_super and not authorized_org_ids:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Insufficient permissions to view invitations.",
        )

    if organization_id is not None:
        if not is_super and organization_id not in authorized_org_ids:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied for invitations outside your organization.",
            )

    stmt = (
        select(AdminInvitation)
        .join(AdminInvitation.role)
        .options(
            joinedload(AdminInvitation.role),
            joinedload(AdminInvitation.organization),
            joinedload(AdminInvitation.department),
        )
        .order_by(AdminInvitation.created_at.desc())
    )

    if organization_id is not None:
        stmt = stmt.where(AdminInvitation.organization_id == organization_id)
        if is_super and organization_id in authorized_org_ids:
            stmt = stmt.where(
                Role.name.in_(_ORG_ADMIN_INVITABLE_ROLES | {RoleName.ORGANIZATION_ADMIN})
            )
        elif is_super:
            stmt = stmt.where(Role.name == RoleName.ORGANIZATION_ADMIN)
        else:
            stmt = stmt.where(Role.name.in_(_ORG_ADMIN_INVITABLE_ROLES))
    else:
        if is_super and authorized_org_ids:
            stmt = stmt.where(
                or_(
                    Role.name == RoleName.ORGANIZATION_ADMIN,
                    and_(
                        AdminInvitation.organization_id.in_(authorized_org_ids),
                        Role.name.in_(_ORG_ADMIN_INVITABLE_ROLES),
                    ),
                )
            )
        elif is_super:
            stmt = stmt.where(Role.name == RoleName.ORGANIZATION_ADMIN)
        else:
            stmt = stmt.where(
                AdminInvitation.organization_id.in_(authorized_org_ids),
                Role.name.in_(_ORG_ADMIN_INVITABLE_ROLES),
            )

    invitations = db.scalars(stmt).unique().all()
    return [_to_invite_summary(inv) for inv in invitations]


def revoke_invitation(
    db: Session,
    principal: AuthPrincipal,
    invitation_id: uuid.UUID,
) -> InviteSummaryResponse:
    """Revoke a pending invitation if authorized for its role and organization."""
    invitation = db.scalar(
        select(AdminInvitation)
        .where(AdminInvitation.id == invitation_id)
        .options(
            joinedload(AdminInvitation.role),
            joinedload(AdminInvitation.organization),
            joinedload(AdminInvitation.department),
        )
    )
    if invitation is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Invitation was not found.",
        )

    role_name = invitation.role.name
    if role_name == RoleName.ORGANIZATION_ADMIN:
        if not principal.has_platform_permission("invite:create_org_admin"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only a Platform Super Admin can revoke Organization Admin invitations.",
            )
    elif role_name in _ORG_ADMIN_INVITABLE_ROLES:
        if invitation.organization_id is None or not principal.has_org_permission(
            invitation.organization_id, "invite:create_org_staff"
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only an Organization Admin of this organization can revoke this invitation.",
            )
    else:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Insufficient permissions to revoke this invitation.",
        )

    if invitation.accepted_at is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot revoke an invitation that has already been accepted.",
        )
    if invitation.revoked_at is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invitation is already revoked.",
        )

    invitation.revoked_at = datetime.now(UTC)
    db.commit()
    db.refresh(invitation)
    return _to_invite_summary(invitation)
