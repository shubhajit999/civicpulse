"""Authentication and citizen registration service."""

import uuid

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import create_access_token, hash_password, verify_password
from app.models import Role, RoleName, User, UserMembership
from app.schemas import (
    CitizenRegisterRequest,
    CurrentUserResponse,
    LoginRequest,
    MembershipSummary,
    TokenResponse,
)
from app.services.rbac_service import AuthPrincipal, load_auth_principal

# Precomputed dummy Argon2id hash used to equalize timing when login email is not found.
_DUMMY_PASSWORD_HASH = hash_password("civicpulse-dummy-timing-guard-2026")


def to_current_user_response(principal: AuthPrincipal) -> CurrentUserResponse:
    """Serialize an AuthPrincipal to CurrentUserResponse without exposing password_hash."""
    memberships = [
        MembershipSummary(
            id=m.id,
            role=m.role,
            scope=m.scope,
            organization_id=m.organization_id,
            organization_name=m.organization_name,
            department_id=m.department_id,
            department_name=m.department_name,
            is_active=m.is_active,
            permissions=sorted(m.permissions),
        )
        for m in principal.memberships
    ]
    return CurrentUserResponse(
        id=principal.user.id,
        name=principal.user.name,
        email=principal.user.email,
        phone_number=principal.user.phone_number,
        is_active=principal.user.is_active,
        created_at=principal.user.created_at,
        memberships=memberships,
    )


def register_citizen(db: Session, payload: CitizenRegisterRequest) -> CurrentUserResponse:
    """Register a new citizen user and assign a platform-scoped citizen membership only."""
    normalized_email = payload.email.strip().lower()

    existing_user_id = db.scalar(
        select(User.id).where(func.lower(User.email) == normalized_email)
    )
    if existing_user_id is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    citizen_role = db.scalar(select(Role).where(Role.name == RoleName.CITIZEN))
    if citizen_role is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="System citizen role is not initialized.",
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
        role_id=citizen_role.id,
        organization_id=None,
        department_id=None,
        is_active=True,
    )
    db.add(membership)

    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        ) from exc

    principal = load_auth_principal(db, user.id)
    if principal is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to load registered citizen profile.",
        )
    return to_current_user_response(principal)


def authenticate_user(db: Session, payload: LoginRequest) -> TokenResponse:
    """Authenticate a user by email/password and return a signed JWT access token."""
    normalized_email = payload.email.strip().lower()
    user = db.scalar(select(User).where(func.lower(User.email) == normalized_email))

    if user is None:
        verify_password(payload.password, _DUMMY_PASSWORD_HASH)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    password_valid = verify_password(payload.password, user.password_hash)
    if not password_valid or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    settings = get_settings()
    access_token = create_access_token(subject=user.id)
    return TokenResponse(
        access_token=access_token,
        token_type="bearer",
        expires_in=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
    )


def get_current_user_profile(principal: AuthPrincipal) -> CurrentUserResponse:
    """Return the authenticated user's profile and active scoped memberships."""
    return to_current_user_response(principal)
