"""API v1 route, schema, authentication, invitation, and RBAC isolation tests."""

from datetime import UTC, datetime, timedelta
import inspect
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
import uuid

from fastapi import Depends, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.params import Param
from fastapi.routing import APIRoute
from pydantic import BaseModel, TypeAdapter, ValidationError
import pytest
from starlette.requests import Request

from app.core.config import get_settings
from app.core.dependencies import _bearer_scheme, get_current_principal
from app.core.security import create_access_token, hash_invite_token, hash_password
from app.main import app, create_app
from app.models import (
    AdminInvitation,
    Department,
    Organization,
    OrganizationType,
    RoleName,
    RoleScope,
    User,
    UserMembership,
)
from app.scripts.seed_rbac import ROLE_PERMISSION_MAP
from app.services.rbac_service import AuthPrincipal, ScopedMembership

_TEST_JWT_SECRET = "api-v1-unit-test-jwt-secret-32chars!"


@pytest.fixture(autouse=True)
def configure_jwt_env(monkeypatch: pytest.MonkeyPatch):
    get_settings.cache_clear()
    monkeypatch.setenv("JWT_SECRET_KEY", _TEST_JWT_SECRET)
    monkeypatch.setenv("JWT_ALGORITHM", "HS256")
    monkeypatch.setenv("ACCESS_TOKEN_EXPIRE_MINUTES", "60")
    yield
    get_settings.cache_clear()


def _run_sync_no_loop(coro):
    try:
        coro.send(None)
    except StopIteration as stop:
        return stop.value
    finally:
        coro.close()
    raise AssertionError("Unexpected coroutine suspension inside sandbox-safe test helper.")


def _make_principal(
    role_name: RoleName,
    scope: RoleScope,
    *,
    user_id: uuid.UUID | None = None,
    org_id: uuid.UUID | None = None,
    dept_id: uuid.UUID | None = None,
    email: str | None = None,
) -> AuthPrincipal:
    uid = user_id or uuid.uuid4()
    user = SimpleNamespace(
        id=uid,
        name=f"{role_name.value} User",
        email=email or f"{role_name.value}.{uid.hex[:6]}@example.com",
        phone_number="9876543210",
        password_hash="$argon2id$must-never-expose",
        is_active=True,
        created_at=datetime.now(UTC),
    )
    membership = ScopedMembership(
        id=uuid.uuid4(),
        role=role_name,
        scope=scope,
        organization_id=org_id,
        organization_name="Test Org" if org_id else None,
        department_id=dept_id,
        department_name="Test Dept" if dept_id else None,
        is_active=True,
        permissions=frozenset(ROLE_PERMISSION_MAP[role_name]),
    )
    return AuthPrincipal(user=user, memberships=(membership,))


def _collect_api_routes(routes, prefix: str = "") -> list[tuple[str, APIRoute]]:
    collected: list[tuple[str, APIRoute]] = []
    for route in routes:
        if isinstance(route, APIRoute):
            collected.append((prefix + route.path, route))
        elif hasattr(route, "original_router"):
            inc_prefix = getattr(getattr(route, "include_context", None), "prefix", "")
            collected.extend(_collect_api_routes(route.original_router.routes, prefix + inc_prefix))
    return collected


def _find_route(method: str, path: str) -> APIRoute:
    for full_path, route in _collect_api_routes(app.routes):
        if full_path == path and method.upper() in route.methods:
            return route
    raise AssertionError(f"Route {method} {path} not found on FastAPI app")


def _call_api_route(
    method: str,
    path: str,
    *,
    db: MagicMock,
    json_body: dict | None = None,
    path_params: dict | None = None,
    query_params: dict | None = None,
    headers: dict[str, str] | None = None,
    principals_by_id: dict[uuid.UUID, AuthPrincipal] | None = None,
) -> tuple[int, dict | list | None]:
    """
    Invoke a real FastAPI APIRoute synchronously (no asyncio loop / BlockingPortal):
    - Validates JSON body using route's Pydantic schema (422 on invalid input).
    - Resolves HTTPBearer + get_current_principal + RBAC dependency guards.
    - Executes endpoint handler and serializes output via route.response_model.
    """
    route = _find_route(method, path)
    path_params = path_params or {}
    query_params = query_params or {}

    raw_headers = [
        (k.lower().encode("latin-1"), v.encode("latin-1"))
        for k, v in (headers or {}).items()
    ]
    request = Request({"type": "http", "method": method.upper(), "path": path, "headers": raw_headers})

    resolved_kwargs: dict = {}
    sig = inspect.signature(route.endpoint)

    try:
        # Resolve FastAPI dependencies declared in endpoint signature.
        principal_cache: AuthPrincipal | None = None

        def resolve_principal() -> AuthPrincipal:
            nonlocal principal_cache
            if principal_cache is not None:
                return principal_cache
            creds = _run_sync_no_loop(_bearer_scheme(request))
            if principals_by_id is not None:
                with patch(
                    "app.core.dependencies.load_auth_principal",
                    side_effect=lambda _db, uid: principals_by_id.get(uid),
                ):
                    principal_cache = get_current_principal(credentials=creds, db=db)
            else:
                principal_cache = get_current_principal(credentials=creds, db=db)
            return principal_cache

        for param_name, param in sig.parameters.items():
            default = param.default
            if param_name in path_params:
                resolved_kwargs[param_name] = path_params[param_name]
            elif param_name in query_params:
                resolved_kwargs[param_name] = query_params[param_name]
            elif isinstance(default, Param):
                resolved_kwargs[param_name] = default.default
            elif isinstance(default, Depends.__class__) or type(default).__name__ == "Depends":
                dep_fn = default.dependency
                dep_sig = inspect.signature(dep_fn)
                dep_name = getattr(dep_fn, "__name__", "")
                if dep_fn is get_current_principal:
                    resolved_kwargs[param_name] = resolve_principal()
                elif dep_name == "get_db":
                    resolved_kwargs[param_name] = db
                elif "principal" in dep_sig.parameters:
                    dep_kwargs = {"principal": resolve_principal()}
                    for p_key in dep_sig.parameters:
                        if p_key != "principal" and p_key in path_params:
                            dep_kwargs[p_key] = path_params[p_key]
                    resolved_kwargs[param_name] = dep_fn(**dep_kwargs)
                else:
                    resolved_kwargs[param_name] = dep_fn()
            elif isinstance(param.annotation, type) and issubclass(param.annotation, BaseModel):
                try:
                    resolved_kwargs[param_name] = param.annotation.model_validate(json_body or {})
                except ValidationError as exc:
                    return 422, {"detail": exc.errors()}

        result = route.endpoint(**resolved_kwargs)
    except HTTPException as exc:
        return exc.status_code, {"detail": exc.detail}

    status_code = route.status_code or 200
    if route.response_model is not None:
        serialized = TypeAdapter(route.response_model).dump_python(result, mode="json")
        return status_code, serialized
    return status_code, result


def test_app_configuration_routes_and_cors_middleware() -> None:
    expected_routes = {
        ("GET", "/health"),
        ("POST", "/api/v1/auth/register"),
        ("POST", "/api/v1/auth/login"),
        ("POST", "/api/v1/auth/accept-invite"),
        ("GET", "/api/v1/auth/me"),
        ("POST", "/api/v1/admin/invites"),
        ("GET", "/api/v1/admin/invites"),
        ("DELETE", "/api/v1/admin/invites/{invite_id}"),
        ("POST", "/api/v1/platform/organizations"),
        ("GET", "/api/v1/platform/organizations"),
        ("POST", "/api/v1/admin/organizations/{org_id}/departments"),
        ("GET", "/api/v1/admin/organizations/{org_id}/departments"),
        ("GET", "/api/v1/admin/organizations/{org_id}/departments/{dept_id}"),
    }
    actual_routes = {
        (m, full_path)
        for full_path, r in _collect_api_routes(app.routes)
        for m in r.methods
    }
    assert expected_routes.issubset(actual_routes)
    assert any(m.cls is CORSMiddleware for m in app.user_middleware)


def test_health_endpoint_reports_ok_and_degraded_without_secrets() -> None:
    route = _find_route("GET", "/health")
    with patch("app.main.verify_database_connection", return_value=(True, "Connected")):
        resp_ok = route.endpoint()
    assert resp_ok.status_code == 200
    assert resp_ok.body == b'{"status":"ok","database":"connected"}'

    with patch("app.main.verify_database_connection", return_value=(False, "Secret-free error")):
        resp_down = route.endpoint()
    assert resp_down.status_code == 503
    assert resp_down.body == b'{"status":"degraded","database":"unavailable"}'
    assert create_app() is not None


def test_auth_endpoints_register_login_me_and_escalation_rejection() -> None:
    user_id = uuid.uuid4()
    citizen_role = SimpleNamespace(id=5, name=RoleName.CITIZEN, scope=RoleScope.PLATFORM)
    citizen_principal = _make_principal(
        RoleName.CITIZEN, RoleScope.PLATFORM, user_id=user_id, email="asha@example.com"
    )

    # 1. Public registration blocks extra role/org fields (422)
    status_422, _ = _call_api_route(
        "POST",
        "/api/v1/auth/register",
        db=MagicMock(),
        json_body={
            "name": "Attacker",
            "email": "attacker@example.com",
            "phone_number": "9876543210",
            "password": "StrongPassword#2026",
            "role": "platform_super_admin",
        },
    )
    assert status_422 == 422

    # 2. Valid citizen registration -> 201 and no password_hash
    db_reg = MagicMock()
    db_reg.scalar.side_effect = [None, citizen_role]

    def track_add(obj):
        if isinstance(obj, User):
            obj.id = user_id
            obj.created_at = datetime.now(UTC)

    db_reg.add.side_effect = track_add
    with patch("app.services.auth_service.load_auth_principal", return_value=citizen_principal):
        status_201, reg_data = _call_api_route(
            "POST",
            "/api/v1/auth/register",
            db=db_reg,
            json_body={
                "name": "Asha Verma",
                "email": "ASHA@Example.com",
                "phone_number": "9876543210",
                "password": "StrongPassword#2026",
            },
        )
    assert status_201 == 201
    assert reg_data["email"] == "asha@example.com"
    assert "password_hash" not in reg_data
    assert reg_data["memberships"][0]["role"] == "citizen"

    # 3. Login -> 200 JWT, wrong password -> 401
    db_login = MagicMock()
    db_login.scalar.return_value = SimpleNamespace(
        id=user_id,
        email="asha@example.com",
        password_hash=hash_password("StrongPassword#2026"),
        is_active=True,
    )
    status_login, tok_data = _call_api_route(
        "POST",
        "/api/v1/auth/login",
        db=db_login,
        json_body={"email": "asha@example.com", "password": "StrongPassword#2026"},
    )
    assert status_login == 200
    assert tok_data["token_type"] == "bearer"

    status_bad_pw, _ = _call_api_route(
        "POST",
        "/api/v1/auth/login",
        db=db_login,
        json_body={"email": "asha@example.com", "password": "WrongPassword!"},
    )
    assert status_bad_pw == 401

    # 4. /auth/me requires valid auth (401 unauthenticated, 200 authenticated)
    status_unauth, _ = _call_api_route("GET", "/api/v1/auth/me", db=MagicMock())
    assert status_unauth == 401

    status_me, me_data = _call_api_route(
        "GET",
        "/api/v1/auth/me",
        db=MagicMock(),
        headers={"Authorization": f"Bearer {tok_data['access_token']}"},
        principals_by_id={user_id: citizen_principal},
    )
    assert status_me == 200
    assert me_data["id"] == str(user_id)
    assert "password_hash" not in me_data


def test_platform_and_org_department_endpoints_enforce_strict_rbac_isolation() -> None:
    org_a = uuid.uuid4()
    org_b = uuid.uuid4()
    dept_a1 = uuid.uuid4()
    dept_a2 = uuid.uuid4()

    super_p = _make_principal(RoleName.PLATFORM_SUPER_ADMIN, RoleScope.PLATFORM)
    org_admin_a = _make_principal(RoleName.ORGANIZATION_ADMIN, RoleScope.ORGANIZATION, org_id=org_a)
    mod_a = _make_principal(RoleName.MODERATOR, RoleScope.ORGANIZATION, org_id=org_a)
    dept_admin_a1 = _make_principal(
        RoleName.DEPARTMENT_ADMIN, RoleScope.DEPARTMENT, org_id=org_a, dept_id=dept_a1
    )
    citizen_p = _make_principal(RoleName.CITIZEN, RoleScope.PLATFORM)

    principals = {
        super_p.user_id: super_p,
        org_admin_a.user_id: org_admin_a,
        mod_a.user_id: mod_a,
        dept_admin_a1.user_id: dept_admin_a1,
        citizen_p.user_id: citizen_p,
    }
    hdr = lambda p: {"Authorization": f"Bearer {create_access_token(p.user_id)}"}

    # 1. Platform endpoints: only platform_super_admin allowed
    db_org = MagicMock()
    db_org.scalar.return_value = None
    db_org.refresh.side_effect = lambda o: (
        setattr(o, "id", org_a),
        setattr(o, "created_at", datetime.now(UTC)),
    )
    st, created_org = _call_api_route(
        "POST",
        "/api/v1/platform/organizations",
        db=db_org,
        headers=hdr(super_p),
        json_body={
            "name": "Metro Municipality",
            "slug": "metro-municipality",
            "type": "municipality",
            "center_lat": 28.6139,
            "center_lng": 77.2090,
        },
        principals_by_id=principals,
    )
    assert st == 201
    assert created_org["slug"] == "metro-municipality"

    for denied_p in (org_admin_a, mod_a, dept_admin_a1, citizen_p):
        st_deny, _ = _call_api_route(
            "POST",
            "/api/v1/platform/organizations",
            db=MagicMock(),
            headers=hdr(denied_p),
            json_body={
                "name": "Unauthorized Org",
                "slug": "unauth-org",
                "type": "college",
                "center_lat": 10.0,
                "center_lng": 10.0,
            },
            principals_by_id=principals,
        )
        assert st_deny == 403

    # 2. Org department creation: only org_admin of org_a
    db_dept = MagicMock()
    db_dept.scalar.side_effect = [
        SimpleNamespace(id=org_a, name="Org A", is_active=True),
        None,
    ]
    db_dept.refresh.side_effect = lambda d: (
        setattr(d, "id", dept_a1),
        setattr(d, "created_at", datetime.now(UTC)),
    )
    st_dept, created_dept = _call_api_route(
        "POST",
        "/api/v1/admin/organizations/{org_id}/departments",
        db=db_dept,
        path_params={"org_id": org_a},
        headers=hdr(org_admin_a),
        json_body={"name": "Sanitation"},
        principals_by_id=principals,
    )
    assert st_dept == 201
    assert created_dept["organization_id"] == str(org_a)

    # Cross-org department creation denied (403)
    st_cross, _ = _call_api_route(
        "POST",
        "/api/v1/admin/organizations/{org_id}/departments",
        db=MagicMock(),
        path_params={"org_id": org_b},
        headers=hdr(org_admin_a),
        json_body={"name": "Sanitation"},
        principals_by_id=principals,
    )
    assert st_cross == 403

    # Moderator cannot create departments (403), but can list departments in own org (200)
    st_mod_post, _ = _call_api_route(
        "POST",
        "/api/v1/admin/organizations/{org_id}/departments",
        db=MagicMock(),
        path_params={"org_id": org_a},
        headers=hdr(mod_a),
        json_body={"name": "Water"},
        principals_by_id=principals,
    )
    assert st_mod_post == 403

    db_dept_list = MagicMock()
    db_dept_list.scalar.return_value = org_a
    db_dept_list.scalars.return_value.all.return_value = [
        SimpleNamespace(
            id=dept_a1,
            organization_id=org_a,
            name="Sanitation",
            is_active=True,
            created_at=datetime.now(UTC),
        )
    ]
    st_mod_list, dept_list_data = _call_api_route(
        "GET",
        "/api/v1/admin/organizations/{org_id}/departments",
        db=db_dept_list,
        path_params={"org_id": org_a},
        headers=hdr(mod_a),
        principals_by_id=principals,
    )
    assert st_mod_list == 200
    assert len(dept_list_data) == 1

    # 3. Department admin isolation: allowed on own (org_a, dept_a1), denied on dept_a2, org list, and org_b
    db_one_dept = MagicMock()
    db_one_dept.scalar.return_value = SimpleNamespace(
        id=dept_a1,
        organization_id=org_a,
        name="Sanitation",
        is_active=True,
        created_at=datetime.now(UTC),
    )
    st_own_dept, _ = _call_api_route(
        "GET",
        "/api/v1/admin/organizations/{org_id}/departments/{dept_id}",
        db=db_one_dept,
        path_params={"org_id": org_a, "dept_id": dept_a1},
        headers=hdr(dept_admin_a1),
        principals_by_id=principals,
    )
    assert st_own_dept == 200

    for forbidden_path in (
        {"org_id": org_a, "dept_id": dept_a2},
        {"org_id": org_b, "dept_id": dept_a1},
    ):
        st_forb, _ = _call_api_route(
            "GET",
            "/api/v1/admin/organizations/{org_id}/departments/{dept_id}",
            db=MagicMock(),
            path_params=forbidden_path,
            headers=hdr(dept_admin_a1),
            principals_by_id=principals,
        )
        assert st_forb == 403

    st_dept_org_list, _ = _call_api_route(
        "GET",
        "/api/v1/admin/organizations/{org_id}/departments",
        db=MagicMock(),
        path_params={"org_id": org_a},
        headers=hdr(dept_admin_a1),
        principals_by_id=principals,
    )
    assert st_dept_org_list == 403


def test_invitation_endpoints_enforce_role_scope_and_secret_safety() -> None:
    org_a = uuid.uuid4()
    dept_a = uuid.uuid4()
    super_p = _make_principal(RoleName.PLATFORM_SUPER_ADMIN, RoleScope.PLATFORM)
    org_admin_a = _make_principal(RoleName.ORGANIZATION_ADMIN, RoleScope.ORGANIZATION, org_id=org_a)
    mod_a = _make_principal(RoleName.MODERATOR, RoleScope.ORGANIZATION, org_id=org_a)
    principals = {
        super_p.user_id: super_p,
        org_admin_a.user_id: org_admin_a,
        mod_a.user_id: mod_a,
    }
    hdr = lambda p: {"Authorization": f"Bearer {create_access_token(p.user_id)}"}

    # 1. Super Admin creates organization_admin invite -> 201 (exposes invite_token once, never token_hash)
    db_create = MagicMock()
    db_create.scalar.side_effect = [
        SimpleNamespace(id=org_a, name="Org A", is_active=True),
        None,
        SimpleNamespace(id=2, name=RoleName.ORGANIZATION_ADMIN, scope=RoleScope.ORGANIZATION),
        None,
    ]
    db_create.refresh.side_effect = lambda inv: (
        setattr(inv, "id", uuid.uuid4()),
        setattr(inv, "created_at", datetime.now(UTC)),
    )
    st_inv, inv_data = _call_api_route(
        "POST",
        "/api/v1/admin/invites",
        db=db_create,
        headers=hdr(super_p),
        json_body={
            "email": "lead@orga.edu",
            "role": "organization_admin",
            "organization_id": str(org_a),
        },
        principals_by_id=principals,
    )
    assert st_inv == 201
    assert "invite_token" in inv_data
    assert "token_hash" not in inv_data

    # 2. Organization Admin cannot invite another organization_admin -> 403
    st_oa_esc, _ = _call_api_route(
        "POST",
        "/api/v1/admin/invites",
        db=MagicMock(),
        headers=hdr(org_admin_a),
        json_body={
            "email": "other@orga.edu",
            "role": "organization_admin",
            "organization_id": str(org_a),
        },
        principals_by_id=principals,
    )
    assert st_oa_esc == 403

    # 3. Moderator cannot create or list invites -> 403
    st_mod_inv, _ = _call_api_route(
        "POST",
        "/api/v1/admin/invites",
        db=MagicMock(),
        headers=hdr(mod_a),
        json_body={
            "email": "dept@orga.edu",
            "role": "department_admin",
            "organization_id": str(org_a),
            "department_id": str(dept_a),
        },
        principals_by_id=principals,
    )
    assert st_mod_inv == 403

    # 4. List invites returns InviteSummaryResponse without token_hash or invite_token
    db_list = MagicMock()
    inv_row = SimpleNamespace(
        id=uuid.uuid4(),
        email="dept@orga.edu",
        role=SimpleNamespace(name=RoleName.DEPARTMENT_ADMIN),
        organization_id=org_a,
        organization=SimpleNamespace(name="Org A"),
        department_id=dept_a,
        department=SimpleNamespace(name="Dept A"),
        token_hash="secret-sha256-hash",
        invited_by_id=org_admin_a.user_id,
        expires_at=datetime.now(UTC) + timedelta(hours=24),
        accepted_at=None,
        revoked_at=None,
        created_at=datetime.now(UTC),
    )
    db_list.scalars.return_value.unique.return_value.all.return_value = [inv_row]
    st_list, list_data = _call_api_route(
        "GET",
        "/api/v1/admin/invites",
        db=db_list,
        headers=hdr(org_admin_a),
        principals_by_id=principals,
    )
    assert st_list == 200
    assert len(list_data) == 1
    assert "token_hash" not in list_data[0]
    assert "invite_token" not in list_data[0]

    # Cross-org invite listing denied (403)
    st_list_cross, _ = _call_api_route(
        "GET",
        "/api/v1/admin/invites",
        db=MagicMock(),
        query_params={"organization_id": uuid.uuid4()},
        headers=hdr(org_admin_a),
        principals_by_id=principals,
    )
    assert st_list_cross == 403

    # 5. Revoke invitation via DELETE -> 200
    db_rev = MagicMock()
    db_rev.scalar.return_value = inv_row
    st_rev, rev_data = _call_api_route(
        "DELETE",
        "/api/v1/admin/invites/{invite_id}",
        db=db_rev,
        path_params={"invite_id": inv_row.id},
        headers=hdr(org_admin_a),
        principals_by_id=principals,
    )
    assert st_rev == 200
    assert rev_data["revoked_at"] is not None

    # 6. Accept invitation via /api/v1/auth/accept-invite -> 201
    raw_token = inv_data["invite_token"]
    new_staff_id = uuid.uuid4()
    staff_principal = _make_principal(
        RoleName.ORGANIZATION_ADMIN, RoleScope.ORGANIZATION, user_id=new_staff_id, org_id=org_a
    )
    valid_inv = SimpleNamespace(
        id=uuid.uuid4(),
        email="lead@orga.edu",
        role_id=2,
        role=SimpleNamespace(name=RoleName.ORGANIZATION_ADMIN, scope=RoleScope.ORGANIZATION),
        organization_id=org_a,
        organization=SimpleNamespace(id=org_a, name="Org A", is_active=True),
        department_id=None,
        department=None,
        token_hash=hash_invite_token(raw_token),
        expires_at=datetime.now(UTC) + timedelta(hours=24),
        accepted_at=None,
        revoked_at=None,
    )
    db_accept = MagicMock()
    db_accept.scalar.side_effect = [valid_inv, None]
    db_accept.add.side_effect = lambda o: (
        setattr(o, "id", new_staff_id),
        setattr(o, "created_at", datetime.now(UTC)),
    ) if isinstance(o, User) else None

    with patch("app.services.invite_service.load_auth_principal", return_value=staff_principal):
        st_acc, acc_data = _call_api_route(
            "POST",
            "/api/v1/auth/accept-invite",
            db=db_accept,
            json_body={
                "token": raw_token,
                "name": "Lead Admin",
                "phone_number": "9876543210",
                "password": "StrongAdminPassword#2026",
            },
        )
    assert st_acc == 201
    assert "password_hash" not in acc_data
    assert acc_data["memberships"][0]["role"] == "organization_admin"
