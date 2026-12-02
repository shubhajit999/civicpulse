"""Authentication endpoints: citizen registration, login, invite acceptance, and profile."""

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_principal
from app.database import get_db
from app.schemas import (
    AcceptInviteRequest,
    CitizenRegisterRequest,
    CurrentUserResponse,
    LoginRequest,
    TokenResponse,
)
from app.services import (
    AuthPrincipal,
    accept_invitation,
    authenticate_user,
    get_current_user_profile,
    register_citizen,
)

router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.post(
    "/register",
    response_model=CurrentUserResponse,
    status_code=status.HTTP_201_CREATED,
)
def register(
    payload: CitizenRegisterRequest,
    db: Session = Depends(get_db),
) -> CurrentUserResponse:
    """Register a new citizen account (public signup is restricted to citizen role)."""
    return register_citizen(db, payload)


@router.post(
    "/login",
    response_model=TokenResponse,
    status_code=status.HTTP_200_OK,
)
def login(
    payload: LoginRequest,
    db: Session = Depends(get_db),
) -> TokenResponse:
    """Authenticate an active user and issue a signed JWT access token."""
    return authenticate_user(db, payload)


@router.post(
    "/accept-invite",
    response_model=CurrentUserResponse,
    status_code=status.HTTP_201_CREATED,
)
def accept_invite(
    payload: AcceptInviteRequest,
    db: Session = Depends(get_db),
) -> CurrentUserResponse:
    """Accept a single-use admin or moderator invitation and activate the account."""
    return accept_invitation(db, payload)


@router.get(
    "/me",
    response_model=CurrentUserResponse,
    status_code=status.HTTP_200_OK,
)
def read_me(
    principal: AuthPrincipal = Depends(get_current_principal),
) -> CurrentUserResponse:
    """Return the authenticated user's profile and active scoped memberships."""
    return get_current_user_profile(principal)
