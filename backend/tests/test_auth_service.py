"""Service-level tests for citizen registration, authentication, and user profile serialization."""

from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
import uuid

from fastapi import HTTPException
import pytest
from sqlalchemy.exc import IntegrityError

from app.core.config import get_settings
from app.core.security import decode_access_token, hash_password, verify_password
from app.models import RoleName, RoleScope, User, UserMembership
from app.schemas import CitizenRegisterRequest, LoginRequest
from app.scripts.seed_rbac import ROLE_PERMISSION_MAP
from app.services.auth_service import (
    authenticate_user,
    get_current_user_profile,
    register_citizen,
)
from app.services.rbac_service import AuthPrincipal, ScopedMembership

_TEST_JWT_SECRET = "auth-service-test-jwt-secret-32chars!"


@pytest.fixture(autouse=True)
def configure_jwt_env(monkeypatch: pytest.MonkeyPatch):
    get_settings.cache_clear()
    monkeypatch.setenv("JWT_SECRET_KEY", _TEST_JWT_SECRET)
    monkeypatch.setenv("JWT_ALGORITHM", "HS256")
    monkeypatch.setenv("ACCESS_TOKEN_EXPIRE_MINUTES", "60")
    yield
    get_settings.cache_clear()


def test_register_citizen_normalizes_email_hashes_argon2_and_creates_citizen_membership() -> None:
    db = MagicMock()
    citizen_role = SimpleNamespace(id=5, name=RoleName.CITIZEN, scope=RoleScope.PLATFORM)
    # 1st scalar: existing user check -> None; 2nd scalar: citizen role -> citizen_role
    db.scalar.side_effect = [None, citizen_role]

    added_objects: list[object] = []

    def track_add(obj: object) -> None:
        if isinstance(obj, User) and obj.id is None:
            obj.id = uuid.uuid4()
            obj.created_at = datetime.now(UTC)
        added_objects.append(obj)

    db.add.side_effect = track_add

    def fake_load_principal(_db, user_id: uuid.UUID) -> AuthPrincipal:
        user_obj = next(o for o in added_objects if isinstance(o, User))
        membership_obj = next(o for o in added_objects if isinstance(o, UserMembership))
        return AuthPrincipal(
            user=user_obj,
            memberships=(
                ScopedMembership(
                    id=membership_obj.id or uuid.uuid4(),
                    role=RoleName.CITIZEN,
                    scope=RoleScope.PLATFORM,
                    organization_id=None,
                    organization_name=None,
                    department_id=None,
                    department_name=None,
                    is_active=True,
                    permissions=frozenset(ROLE_PERMISSION_MAP[RoleName.CITIZEN]),
                ),
            ),
        )

    payload = CitizenRegisterRequest(
        name="Asha Verma",
        email="ASHA.Verma@Example.com",
        phone_number="+91 9876543210",
        password="CitizenPassword#2026",
    )

    with patch("app.services.auth_service.load_auth_principal", side_effect=fake_load_principal):
        result = register_citizen(db, payload)

    db.commit.assert_called_once()
    created_user = next(o for o in added_objects if isinstance(o, User))
    created_membership = next(o for o in added_objects if isinstance(o, UserMembership))

    assert created_user.email == "asha.verma@example.com"
    assert created_user.password_hash.startswith("$argon2id$")
    assert verify_password("CitizenPassword#2026", created_user.password_hash) is True
    assert created_membership.role_id == citizen_role.id
    assert created_membership.organization_id is None
    assert created_membership.department_id is None

    dumped = result.model_dump()
    assert "password_hash" not in dumped
    assert dumped["email"] == "asha.verma@example.com"
    assert len(dumped["memberships"]) == 1
    assert dumped["memberships"][0]["role"] == RoleName.CITIZEN


def test_register_citizen_rejects_duplicate_email() -> None:
    db = MagicMock()
    db.scalar.return_value = uuid.uuid4()  # existing user found

    payload = CitizenRegisterRequest(
        name="Asha Verma",
        email="existing@example.com",
        phone_number="9876543210",
        password="CitizenPassword#2026",
    )

    with pytest.raises(HTTPException) as exc_info:
        register_citizen(db, payload)

    assert exc_info.value.status_code == 409
    db.commit.assert_not_called()


def test_register_citizen_rolls_back_on_integrity_error() -> None:
    db = MagicMock()
    citizen_role = SimpleNamespace(id=5, name=RoleName.CITIZEN, scope=RoleScope.PLATFORM)
    db.scalar.side_effect = [None, citizen_role]
    db.commit.side_effect = IntegrityError("INSERT", {}, Exception("duplicate key"))

    payload = CitizenRegisterRequest(
        name="Race User",
        email="race@example.com",
        phone_number="9876543210",
        password="CitizenPassword#2026",
    )

    with pytest.raises(HTTPException) as exc_info:
        register_citizen(db, payload)

    assert exc_info.value.status_code == 409
    db.rollback.assert_called_once()


def test_authenticate_user_success_and_uniform_401_failures() -> None:
    user_id = uuid.uuid4()
    active_user = SimpleNamespace(
        id=user_id,
        email="citizen@example.com",
        password_hash=hash_password("ValidPass#2026"),
        is_active=True,
    )
    inactive_user = SimpleNamespace(
        id=uuid.uuid4(),
        email="inactive@example.com",
        password_hash=hash_password("ValidPass#2026"),
        is_active=False,
    )

    db = MagicMock()
    db.scalar.return_value = active_user
    token_resp = authenticate_user(
        db,
        LoginRequest(email="CITIZEN@Example.com", password="ValidPass#2026"),
    )
    assert token_resp.token_type == "bearer"
    assert token_resp.expires_in == 3600
    decoded = decode_access_token(token_resp.access_token)
    assert decoded["sub"] == str(user_id)

    # Wrong password
    db.scalar.return_value = active_user
    with pytest.raises(HTTPException) as wrong_pw_exc:
        authenticate_user(db, LoginRequest(email="citizen@example.com", password="WrongPassword!"))

    # Unknown email
    db.scalar.return_value = None
    with pytest.raises(HTTPException) as missing_user_exc:
        authenticate_user(db, LoginRequest(email="nobody@example.com", password="ValidPass#2026"))

    # Inactive user
    db.scalar.return_value = inactive_user
    with pytest.raises(HTTPException) as inactive_exc:
        authenticate_user(db, LoginRequest(email="inactive@example.com", password="ValidPass#2026"))

    for exc in (wrong_pw_exc.value, missing_user_exc.value, inactive_exc.value):
        assert exc.status_code == 401
        assert exc.detail == "Invalid email or password."


def test_get_current_user_profile_excludes_password_hash() -> None:
    user = SimpleNamespace(
        id=uuid.uuid4(),
        name="Profile User",
        email="profile@example.com",
        phone_number="9876543210",
        password_hash="$argon2id$must-not-leak",
        is_active=True,
        created_at=datetime.now(UTC),
    )
    principal = AuthPrincipal(
        user=user,
        memberships=(
            ScopedMembership(
                id=uuid.uuid4(),
                role=RoleName.CITIZEN,
                scope=RoleScope.PLATFORM,
                organization_id=None,
                organization_name=None,
                department_id=None,
                department_name=None,
                is_active=True,
                permissions=frozenset(ROLE_PERMISSION_MAP[RoleName.CITIZEN]),
            ),
        ),
    )
    profile = get_current_user_profile(principal)
    assert "password_hash" not in profile.model_dump()
    assert profile.email == "profile@example.com"
