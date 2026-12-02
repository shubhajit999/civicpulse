"""FastAPI authentication and RBAC authorization dependencies."""

from collections.abc import Callable
import uuid

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.security import JWTConfigurationError, TokenValidationError, decode_access_token
from app.database import get_db
from app.services.rbac_service import AuthPrincipal, load_auth_principal

_bearer_scheme = HTTPBearer(auto_error=False)


def _unauthorized_error(detail: str = "Could not validate credentials.") -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=detail,
        headers={"WWW-Authenticate": "Bearer"},
    )


def _forbidden_error(detail: str = "Insufficient permissions for this resource.") -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail=detail,
    )


def get_current_principal(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
    db: Session = Depends(get_db),
) -> AuthPrincipal:
    """Validate Bearer JWT and resolve the active AuthPrincipal from the database."""
    if credentials is None or credentials.scheme.lower() != "bearer" or not credentials.credentials:
        raise _unauthorized_error("Authentication required.")

    try:
        payload = decode_access_token(credentials.credentials)
        user_id = uuid.UUID(str(payload["sub"]))
    except (TokenValidationError, JWTConfigurationError, ValueError, KeyError) as exc:
        raise _unauthorized_error("Invalid or expired authentication token.") from exc

    principal = load_auth_principal(db, user_id)
    if principal is None:
        raise _unauthorized_error("User account is inactive or does not exist.")

    return principal


def require_platform_permission(permission_code: str) -> Callable[..., AuthPrincipal]:
    """Dependency factory requiring an active platform-level permission."""

    def _dependency(
        principal: AuthPrincipal = Depends(get_current_principal),
    ) -> AuthPrincipal:
        if not principal.has_platform_permission(permission_code):
            raise _forbidden_error()
        return principal

    return _dependency


def require_org_permission(permission_code: str) -> Callable[..., AuthPrincipal]:
    """Dependency factory requiring an active organization-scoped permission for path `org_id`."""

    def _dependency(
        org_id: uuid.UUID,
        principal: AuthPrincipal = Depends(get_current_principal),
    ) -> AuthPrincipal:
        if not principal.has_org_permission(org_id, permission_code):
            raise _forbidden_error()
        return principal

    return _dependency


def require_dept_permission(permission_code: str) -> Callable[..., AuthPrincipal]:
    """Dependency factory requiring an active department-scoped permission for `(org_id, dept_id)`."""

    def _dependency(
        org_id: uuid.UUID,
        dept_id: uuid.UUID,
        principal: AuthPrincipal = Depends(get_current_principal),
    ) -> AuthPrincipal:
        if not principal.has_dept_permission(org_id, dept_id, permission_code):
            raise _forbidden_error()
        return principal

    return _dependency


def require_org_or_dept_permission(permission_code: str) -> Callable[..., AuthPrincipal]:
    """Dependency factory allowing org-wide OR specific department membership for `(org_id, dept_id)`."""

    def _dependency(
        org_id: uuid.UUID,
        dept_id: uuid.UUID,
        principal: AuthPrincipal = Depends(get_current_principal),
    ) -> AuthPrincipal:
        if not principal.authorize_issue_scope(
            organization_id=org_id,
            department_id=dept_id,
            permission_code=permission_code,
        ):
            raise _forbidden_error()
        return principal

    return _dependency


def ensure_issue_scope_access(
    principal: AuthPrincipal,
    *,
    organization_id: uuid.UUID,
    department_id: uuid.UUID | None,
    permission_code: str,
) -> None:
    """Enforce object-level issue authorization inside services/endpoints; raises 403 on denial."""
    if not principal.authorize_issue_scope(
        organization_id=organization_id,
        department_id=department_id,
        permission_code=permission_code,
    ):
        raise _forbidden_error("Access denied for this organization or department resource.")
