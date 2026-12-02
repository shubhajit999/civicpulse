"""Focused unit and FastAPI dependency tests for RBAC resolution and scope isolation."""

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import MagicMock
import uuid

from fastapi import Depends, FastAPI, HTTPException
from fastapi.routing import APIRoute
from jose import jwt
import pytest
from starlette.requests import Request

from app.core.config import get_settings
from app.core.dependencies import (
    _bearer_scheme,
    ensure_issue_scope_access,
    get_current_principal,
    require_dept_permission,
    require_org_or_dept_permission,
    require_org_permission,
    require_platform_permission,
)
from app.core.security import create_access_token
from app.models.enums import RoleName, RoleScope
from app.scripts.seed_rbac import ROLE_PERMISSION_MAP
from app.services.rbac_service import AuthPrincipal, ScopedMembership, load_auth_principal

_TEST_JWT_SECRET = "rbac-unit-test-secret-key-32-chars!!"


@pytest.fixture(autouse=True)
def configure_jwt_env(monkeypatch: pytest.MonkeyPatch):
    get_settings.cache_clear()
    monkeypatch.setenv("JWT_SECRET_KEY", _TEST_JWT_SECRET)
    monkeypatch.setenv("JWT_ALGORITHM", "HS256")
    monkeypatch.setenv("ACCESS_TOKEN_EXPIRE_MINUTES", "60")
    yield
    get_settings.cache_clear()


def _make_orm_user(user_id: uuid.UUID, *, is_active: bool = True) -> SimpleNamespace:
    return SimpleNamespace(
        id=user_id,
        name="Test User",
        email="user@example.com",
        phone_number="9876543210",
        password_hash="$argon2id$hash",
        is_active=is_active,
        created_at=datetime.now(UTC),
    )


def _make_orm_membership(
    *,
    role_name: RoleName,
    scope: RoleScope,
    org_id: uuid.UUID | None = None,
    org_active: bool = True,
    dept_id: uuid.UUID | None = None,
    dept_org_id: uuid.UUID | None = None,
    dept_active: bool = True,
    membership_active: bool = True,
) -> SimpleNamespace:
    role_perms = [
        SimpleNamespace(permission=SimpleNamespace(code=code))
        for code in ROLE_PERMISSION_MAP[role_name]
    ]
    role = SimpleNamespace(name=role_name, scope=scope, role_permissions=role_perms)
    org = (
        SimpleNamespace(id=org_id, name="Org", is_active=org_active)
        if org_id is not None
        else None
    )
    dept = (
        SimpleNamespace(
            id=dept_id,
            organization_id=dept_org_id if dept_org_id is not None else org_id,
            name="Dept",
            is_active=dept_active,
        )
        if dept_id is not None
        else None
    )
    return SimpleNamespace(
        id=uuid.uuid4(),
        role=role,
        organization_id=org_id,
        organization=org,
        department_id=dept_id,
        department=dept,
        is_active=membership_active,
    )


def _mock_db_returning(user: SimpleNamespace | None, memberships: list[SimpleNamespace]) -> MagicMock:
    db = MagicMock()
    db.scalar.return_value = user
    scalars_result = MagicMock()
    unique_result = MagicMock()
    unique_result.all.return_value = memberships
    scalars_result.unique.return_value = unique_result
    db.scalars.return_value = scalars_result
    return db


def test_load_auth_principal_filters_inactive_memberships_orgs_and_depts() -> None:
    user_id = uuid.uuid4()
    org_active_id = uuid.uuid4()
    org_inactive_id = uuid.uuid4()
    dept_active_id = uuid.uuid4()
    dept_inactive_id = uuid.uuid4()

    user = _make_orm_user(user_id, is_active=True)
    memberships = [
        # Active citizen membership -> kept
        _make_orm_membership(role_name=RoleName.CITIZEN, scope=RoleScope.PLATFORM),
        # Inactive membership -> filtered
        _make_orm_membership(
            role_name=RoleName.MODERATOR,
            scope=RoleScope.ORGANIZATION,
            org_id=org_active_id,
            membership_active=False,
        ),
        # Inactive organization -> filtered
        _make_orm_membership(
            role_name=RoleName.ORGANIZATION_ADMIN,
            scope=RoleScope.ORGANIZATION,
            org_id=org_inactive_id,
            org_active=False,
        ),
        # Inactive department -> filtered
        _make_orm_membership(
            role_name=RoleName.DEPARTMENT_ADMIN,
            scope=RoleScope.DEPARTMENT,
            org_id=org_active_id,
            dept_id=dept_inactive_id,
            dept_active=False,
        ),
        # Active department_admin -> kept
        _make_orm_membership(
            role_name=RoleName.DEPARTMENT_ADMIN,
            scope=RoleScope.DEPARTMENT,
            org_id=org_active_id,
            dept_id=dept_active_id,
        ),
        # Mismatched department org -> filtered
        _make_orm_membership(
            role_name=RoleName.DEPARTMENT_ADMIN,
            scope=RoleScope.DEPARTMENT,
            org_id=org_active_id,
            dept_id=uuid.uuid4(),
            dept_org_id=org_inactive_id,
        ),
    ]
    db = _mock_db_returning(user, memberships)

    principal = load_auth_principal(db, user_id)

    assert principal is not None
    assert len(principal.memberships) == 2
    assert principal.has_platform_permission("issue:create") is True
    assert principal.has_org_permission(org_active_id, "issue:view_org") is False
    assert principal.has_org_permission(org_inactive_id, "dept:manage") is False
    assert principal.has_dept_permission(org_active_id, dept_inactive_id, "issue:view_dept") is False
    assert principal.has_dept_permission(org_active_id, dept_active_id, "issue:view_dept") is True


def test_load_auth_principal_returns_none_for_inactive_or_missing_user() -> None:
    db = _mock_db_returning(None, [])
    assert load_auth_principal(db, uuid.uuid4()) is None


def test_all_five_roles_permission_and_scope_isolation() -> None:
    org_a = uuid.uuid4()
    org_b = uuid.uuid4()
    dept_a1 = uuid.uuid4()
    dept_a2 = uuid.uuid4()

    def build_principal(
        role_name: RoleName,
        scope: RoleScope,
        org_id: uuid.UUID | None = None,
        dept_id: uuid.UUID | None = None,
    ) -> AuthPrincipal:
        return AuthPrincipal(
            user=_make_orm_user(uuid.uuid4()),
            memberships=(
                ScopedMembership(
                    id=uuid.uuid4(),
                    role=role_name,
                    scope=scope,
                    organization_id=org_id,
                    organization_name="Org" if org_id else None,
                    department_id=dept_id,
                    department_name="Dept" if dept_id else None,
                    is_active=True,
                    permissions=frozenset(ROLE_PERMISSION_MAP[role_name]),
                ),
            ),
        )

    super_admin = build_principal(RoleName.PLATFORM_SUPER_ADMIN, RoleScope.PLATFORM)
    org_admin_a = build_principal(RoleName.ORGANIZATION_ADMIN, RoleScope.ORGANIZATION, org_a)
    mod_a = build_principal(RoleName.MODERATOR, RoleScope.ORGANIZATION, org_a)
    dept_admin_a1 = build_principal(RoleName.DEPARTMENT_ADMIN, RoleScope.DEPARTMENT, org_a, dept_a1)
    citizen = build_principal(RoleName.CITIZEN, RoleScope.PLATFORM)

    # Platform super admin: platform permissions only, not org/issue triage
    assert super_admin.has_platform_permission("org:create") is True
    assert super_admin.has_platform_permission("invite:create_org_admin") is True
    assert super_admin.has_org_permission(org_a, "issue:view_org") is False

    # Org admin A: scoped strictly to org A
    assert org_admin_a.has_org_permission(org_a, "dept:manage") is True
    assert org_admin_a.has_org_permission(org_b, "dept:manage") is False
    assert org_admin_a.authorize_issue_scope(
        organization_id=org_a, department_id=None, permission_code="issue:view_org"
    ) is True
    assert org_admin_a.authorize_issue_scope(
        organization_id=org_b, department_id=None, permission_code="issue:view_org"
    ) is False

    # Moderator A: can triage/review_reopen in org A, cannot manage departments or resolve
    assert mod_a.has_org_permission(org_a, "issue:review_reopen") is True
    assert mod_a.has_org_permission(org_a, "dept:manage") is False
    assert mod_a.has_org_permission(org_a, "issue:resolve") is False
    assert mod_a.has_org_permission(org_b, "issue:view_org") is False

    # Department admin A1: strictly (org_a, dept_a1), denied on unassigned or dept_a2 or org_b
    assert dept_admin_a1.has_org_permission(org_a, "issue:update_status") is False
    assert dept_admin_a1.has_dept_permission(org_a, dept_a1, "issue:view_dept") is True
    assert dept_admin_a1.has_dept_permission(org_a, dept_a2, "issue:view_dept") is False
    assert dept_admin_a1.authorize_issue_scope(
        organization_id=org_a, department_id=dept_a1, permission_code="issue:resolve"
    ) is True
    assert dept_admin_a1.authorize_issue_scope(
        organization_id=org_a, department_id=dept_a2, permission_code="issue:resolve"
    ) is False
    assert dept_admin_a1.authorize_issue_scope(
        organization_id=org_a, department_id=None, permission_code="issue:resolve"
    ) is False
    assert dept_admin_a1.authorize_issue_scope(
        organization_id=org_b, department_id=dept_a1, permission_code="issue:resolve"
    ) is False
    assert dept_admin_a1.authorized_dept_pairs("issue:view_dept") == {(org_a, dept_a1)}
    assert dept_admin_a1.authorized_org_ids("issue:view_org") == set()

    # Citizen: platform citizen permissions only
    assert citizen.has_platform_permission("issue:create") is True
    assert citizen.has_platform_permission("org:create") is False
    assert citizen.has_org_permission(org_a, "issue:view_org") is False


def _run_sync_no_loop(coro):
    """Step a non-suspending ASGI helper coroutine without spawning an asyncio loop."""
    try:
        coro.send(None)
    except StopIteration as stop:
        return stop.value
    finally:
        coro.close()
    raise AssertionError("Coroutine suspended unexpectedly inside sandbox-safe test helper.")


def _invoke_dependency_flow(
    db: MagicMock,
    *,
    headers: dict[str, str] | None = None,
    guard_dependency=None,
    guard_kwargs: dict | None = None,
    object_check=None,
) -> int:
    """Execute HTTPBearer -> get_current_principal -> RBAC guard and return HTTP status code."""
    raw_headers = [
        (k.lower().encode("latin-1"), v.encode("latin-1"))
        for k, v in (headers or {}).items()
    ]
    request = Request({"type": "http", "method": "GET", "path": "/", "headers": raw_headers})

    try:
        credentials = _run_sync_no_loop(_bearer_scheme(request))
        principal = get_current_principal(credentials=credentials, db=db)
        if guard_dependency is not None:
            guard_dependency(**(guard_kwargs or {}), principal=principal)
        if object_check is not None:
            object_check(principal)
    except HTTPException as exc:
        if exc.status_code == 401:
            assert (exc.headers or {}).get("WWW-Authenticate") == "Bearer"
        return exc.status_code
    return 200


def test_fastapi_dependencies_enforce_401_and_403_boundaries() -> None:
    app = FastAPI()
    platform_dep = require_platform_permission("org:create")
    org_dep = require_org_permission("dept:manage")
    dept_dep = require_dept_permission("issue:view_dept")
    shared_dep = require_org_or_dept_permission("issue:resolve")

    @app.get("/platform/orgs")
    def platform_route(principal: AuthPrincipal = Depends(platform_dep)):
        return {"user_id": str(principal.user_id)}

    @app.get("/orgs/{org_id}/departments")
    def org_route(org_id: uuid.UUID, principal: AuthPrincipal = Depends(org_dep)):
        return {"org_id": str(org_id)}

    @app.get("/orgs/{org_id}/departments/{dept_id}/items")
    def dept_route(
        org_id: uuid.UUID,
        dept_id: uuid.UUID,
        principal: AuthPrincipal = Depends(dept_dep),
    ):
        return {"dept_id": str(dept_id)}

    @app.get("/orgs/{org_id}/departments/{dept_id}/shared")
    def shared_route(
        org_id: uuid.UUID,
        dept_id: uuid.UUID,
        principal: AuthPrincipal = Depends(shared_dep),
    ):
        return {"ok": True}

    @app.get("/issues/{issue_org_id}")
    def issue_object_route(
        issue_org_id: uuid.UUID,
        issue_dept_id: uuid.UUID | None = None,
        principal: AuthPrincipal = Depends(get_current_principal),
    ):
        ensure_issue_scope_access(
            principal,
            organization_id=issue_org_id,
            department_id=issue_dept_id,
            permission_code="issue:resolve",
        )
        return {"ok": True}

    # Verify FastAPI route dependency graph binds path params and guards cleanly.
    api_routes = {r.path: r for r in app.routes if isinstance(r, APIRoute)}
    assert api_routes["/platform/orgs"].dependant.dependencies[0].call is platform_dep
    assert api_routes["/orgs/{org_id}/departments"].dependant.dependencies[0].call is org_dep
    assert api_routes["/orgs/{org_id}/departments/{dept_id}/items"].dependant.dependencies[0].call is dept_dep
    assert api_routes["/orgs/{org_id}/departments/{dept_id}/shared"].dependant.dependencies[0].call is shared_dep
    assert api_routes["/issues/{issue_org_id}"].dependant.dependencies[0].call is get_current_principal

    org_a = uuid.uuid4()
    org_b = uuid.uuid4()
    dept_a1 = uuid.uuid4()
    dept_a2 = uuid.uuid4()

    users_store: dict[uuid.UUID, tuple[SimpleNamespace | None, list[SimpleNamespace]]] = {}
    super_id = uuid.uuid4()
    org_admin_id = uuid.uuid4()
    dept_admin_id = uuid.uuid4()
    inactive_user_id = uuid.uuid4()

    users_store[super_id] = (
        _make_orm_user(super_id),
        [_make_orm_membership(role_name=RoleName.PLATFORM_SUPER_ADMIN, scope=RoleScope.PLATFORM)],
    )
    users_store[org_admin_id] = (
        _make_orm_user(org_admin_id),
        [_make_orm_membership(role_name=RoleName.ORGANIZATION_ADMIN, scope=RoleScope.ORGANIZATION, org_id=org_a)],
    )
    users_store[dept_admin_id] = (
        _make_orm_user(dept_admin_id),
        [
            _make_orm_membership(
                role_name=RoleName.DEPARTMENT_ADMIN,
                scope=RoleScope.DEPARTMENT,
                org_id=org_a,
                dept_id=dept_a1,
            )
        ],
    )
    users_store[inactive_user_id] = (None, [])

    mock_db = MagicMock()

    def fake_scalar(stmt):
        params = stmt.compile().params
        for val in params.values():
            if isinstance(val, uuid.UUID) and val in users_store:
                return users_store[val][0]
        return None

    def fake_scalars(stmt):
        params = stmt.compile().params
        mems: list[SimpleNamespace] = []
        for val in params.values():
            if isinstance(val, uuid.UUID) and val in users_store:
                mems = users_store[val][1]
                break
        res = MagicMock()
        uniq = MagicMock()
        uniq.all.return_value = mems
        res.unique.return_value = uniq
        return res

    mock_db.scalar.side_effect = fake_scalar
    mock_db.scalars.side_effect = fake_scalars

    # 1. Unauthenticated / wrong scheme / invalid / expired / inactive user -> 401
    assert _invoke_dependency_flow(mock_db, guard_dependency=platform_dep) == 401
    assert _invoke_dependency_flow(
        mock_db, headers={"Authorization": "Basic dXNlcjpwYXNz"}, guard_dependency=platform_dep
    ) == 401
    assert _invoke_dependency_flow(
        mock_db, headers={"Authorization": "Bearer bad.token"}, guard_dependency=platform_dep
    ) == 401

    inactive_tok = create_access_token(inactive_user_id)
    assert _invoke_dependency_flow(
        mock_db, headers={"Authorization": f"Bearer {inactive_tok}"}, guard_dependency=platform_dep
    ) == 401

    expired_tok = jwt.encode(
        {
            "sub": str(super_id),
            "type": "access",
            "iat": int((datetime.now(UTC) - timedelta(minutes=10)).timestamp()),
            "exp": int((datetime.now(UTC) - timedelta(minutes=1)).timestamp()),
        },
        _TEST_JWT_SECRET,
        algorithm="HS256",
    )
    assert _invoke_dependency_flow(
        mock_db, headers={"Authorization": f"Bearer {expired_tok}"}, guard_dependency=platform_dep
    ) == 401

    super_hdr = {"Authorization": f"Bearer {create_access_token(super_id)}"}
    org_admin_hdr = {"Authorization": f"Bearer {create_access_token(org_admin_id)}"}
    dept_admin_hdr = {"Authorization": f"Bearer {create_access_token(dept_admin_id)}"}

    # 2. Platform permission checks
    assert _invoke_dependency_flow(mock_db, headers=super_hdr, guard_dependency=platform_dep) == 200
    assert _invoke_dependency_flow(mock_db, headers=org_admin_hdr, guard_dependency=platform_dep) == 403
    assert _invoke_dependency_flow(mock_db, headers=dept_admin_hdr, guard_dependency=platform_dep) == 403

    # 3. Organization isolation checks
    assert _invoke_dependency_flow(
        mock_db, headers=org_admin_hdr, guard_dependency=org_dep, guard_kwargs={"org_id": org_a}
    ) == 200
    assert _invoke_dependency_flow(
        mock_db, headers=org_admin_hdr, guard_dependency=org_dep, guard_kwargs={"org_id": org_b}
    ) == 403
    assert _invoke_dependency_flow(
        mock_db, headers=dept_admin_hdr, guard_dependency=org_dep, guard_kwargs={"org_id": org_a}
    ) == 403
    assert _invoke_dependency_flow(
        mock_db, headers=super_hdr, guard_dependency=org_dep, guard_kwargs={"org_id": org_a}
    ) == 403

    # 4. Department isolation checks
    assert _invoke_dependency_flow(
        mock_db,
        headers=dept_admin_hdr,
        guard_dependency=dept_dep,
        guard_kwargs={"org_id": org_a, "dept_id": dept_a1},
    ) == 200
    assert _invoke_dependency_flow(
        mock_db,
        headers=dept_admin_hdr,
        guard_dependency=dept_dep,
        guard_kwargs={"org_id": org_a, "dept_id": dept_a2},
    ) == 403
    assert _invoke_dependency_flow(
        mock_db,
        headers=dept_admin_hdr,
        guard_dependency=dept_dep,
        guard_kwargs={"org_id": org_b, "dept_id": dept_a1},
    ) == 403

    # 5. Object-level issue scope checks (shared org_admin + dept_admin route)
    assert _invoke_dependency_flow(
        mock_db,
        headers=org_admin_hdr,
        guard_dependency=shared_dep,
        guard_kwargs={"org_id": org_a, "dept_id": dept_a2},
    ) == 200
    assert _invoke_dependency_flow(
        mock_db,
        headers=dept_admin_hdr,
        guard_dependency=shared_dep,
        guard_kwargs={"org_id": org_a, "dept_id": dept_a2},
    ) == 403
    assert _invoke_dependency_flow(
        mock_db,
        headers=dept_admin_hdr,
        object_check=lambda p: ensure_issue_scope_access(
            p, organization_id=org_a, department_id=dept_a1, permission_code="issue:resolve"
        ),
    ) == 200
    assert _invoke_dependency_flow(
        mock_db,
        headers=dept_admin_hdr,
        object_check=lambda p: ensure_issue_scope_access(
            p, organization_id=org_a, department_id=None, permission_code="issue:resolve"
        ),
    ) == 403
    assert _invoke_dependency_flow(
        mock_db,
        headers=dept_admin_hdr,
        object_check=lambda p: ensure_issue_scope_access(
            p, organization_id=org_a, department_id=dept_a2, permission_code="issue:resolve"
        ),
    ) == 403
