"""Unit tests for Argon2id preservation, JWT hardening, config checks, and SHA-256 invite tokens."""

from datetime import UTC, datetime, timedelta
import uuid

from jose import jwt
import pytest

from app.core.config import Settings, get_settings
from app.core.security import (
    JWTConfigurationError,
    TokenValidationError,
    create_access_token,
    decode_access_token,
    generate_invite_token,
    hash_invite_token,
    hash_password,
    verify_invite_token,
    verify_password,
)

_TEST_JWT_SECRET = "local-unit-test-jwt-secret-key-32bytes!"


@pytest.fixture(autouse=True)
def reset_settings_cache(monkeypatch: pytest.MonkeyPatch):
    """Clear Settings cache and configure deterministic test JWT env vars."""
    get_settings.cache_clear()
    monkeypatch.setenv("JWT_SECRET_KEY", _TEST_JWT_SECRET)
    monkeypatch.setenv("JWT_ALGORITHM", "HS256")
    monkeypatch.setenv("ACCESS_TOKEN_EXPIRE_MINUTES", "60")
    yield
    get_settings.cache_clear()


def test_argon2_password_hashing_preserved() -> None:
    pw = "CivicPulseArgon2#2026"
    hashed = hash_password(pw)
    assert hashed.startswith("$argon2id$")
    assert verify_password(pw, hashed) is True
    assert verify_password("WrongPassword!", hashed) is False


def test_test_database_url_is_masked_in_settings() -> None:
    secret_pw = "TestDbSecretPw#77"
    settings = Settings(
        TEST_DATABASE_URL=f"postgresql+psycopg2://postgres:{secret_pw}@localhost:5432/civicpulse_test_db"
    )
    assert settings.TEST_DATABASE_URL is not None
    assert "civicpulse_test_db" in settings.TEST_DATABASE_URL.get_secret_value()
    assert secret_pw not in repr(settings)


def test_jwt_create_and_decode_roundtrip() -> None:
    user_id = uuid.uuid4()
    token = create_access_token(user_id)
    payload = decode_access_token(token)

    assert payload["sub"] == str(user_id)
    assert payload["type"] == "access"
    assert isinstance(payload["iat"], int)
    assert isinstance(payload["exp"], int)
    assert payload["exp"] > payload["iat"]


def test_missing_placeholder_or_short_jwt_secret_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    user_id = uuid.uuid4()

    monkeypatch.delenv("JWT_SECRET_KEY", raising=False)
    monkeypatch.setattr(
        "app.core.security.get_settings",
        lambda: Settings(_env_file=None, JWT_SECRET_KEY=None),
    )
    with pytest.raises(JWTConfigurationError):
        create_access_token(user_id)

    monkeypatch.setattr(
        "app.core.security.get_settings",
        lambda: Settings(_env_file=None, JWT_SECRET_KEY="CHANGE_ME_LOCAL_JWT_SECRET_KEY"),
    )
    with pytest.raises(JWTConfigurationError):
        create_access_token(user_id)

    short_secret = "too-short"
    monkeypatch.setattr(
        "app.core.security.get_settings",
        lambda: Settings(_env_file=None, JWT_SECRET_KEY=short_secret),
    )
    with pytest.raises(JWTConfigurationError) as exc_info:
        create_access_token(user_id)
    assert short_secret not in str(exc_info.value)


@pytest.mark.parametrize("bad_alg", ["none", "None", "RS256", "HS1"])
def test_disallowed_jwt_algorithm_in_config_rejected(
    monkeypatch: pytest.MonkeyPatch,
    bad_alg: str,
) -> None:
    monkeypatch.setenv("JWT_ALGORITHM", bad_alg)
    get_settings.cache_clear()

    with pytest.raises(JWTConfigurationError):
        create_access_token(uuid.uuid4())


def test_alg_none_forged_token_rejected() -> None:
    import base64
    import json

    now = datetime.now(UTC)
    header_b64 = base64.urlsafe_b64encode(
        json.dumps({"alg": "none", "typ": "JWT"}).encode("utf-8")
    ).rstrip(b"=").decode("ascii")
    payload_b64 = base64.urlsafe_b64encode(
        json.dumps(
            {
                "sub": str(uuid.uuid4()),
                "type": "access",
                "iat": int(now.timestamp()),
                "exp": int((now + timedelta(minutes=30)).timestamp()),
            }
        ).encode("utf-8")
    ).rstrip(b"=").decode("ascii")
    forged_token = f"{header_b64}.{payload_b64}."

    with pytest.raises(TokenValidationError):
        decode_access_token(forged_token)


def test_mismatched_allowed_algorithm_token_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    hs384_token = jwt.encode(
        {
            "sub": str(uuid.uuid4()),
            "type": "access",
            "iat": int(datetime.now(UTC).timestamp()),
            "exp": int((datetime.now(UTC) + timedelta(minutes=15)).timestamp()),
        },
        _TEST_JWT_SECRET,
        algorithm="HS384",
    )
    # Config expects HS256, so HS384 header must be rejected.
    with pytest.raises(TokenValidationError):
        decode_access_token(hs384_token)

    monkeypatch.setenv("JWT_ALGORITHM", "HS384")
    get_settings.cache_clear()
    decoded = decode_access_token(hs384_token)
    assert decoded["type"] == "access"


def test_expired_and_tampered_tokens_rejected() -> None:
    now = datetime.now(UTC)
    expired_token = jwt.encode(
        {
            "sub": str(uuid.uuid4()),
            "type": "access",
            "iat": int((now - timedelta(minutes=20)).timestamp()),
            "exp": int((now - timedelta(minutes=1)).timestamp()),
        },
        _TEST_JWT_SECRET,
        algorithm="HS256",
    )
    with pytest.raises(TokenValidationError):
        decode_access_token(expired_token)

    valid_token = create_access_token(uuid.uuid4())
    tampered = f"{valid_token[:-4]}XXXX"
    with pytest.raises(TokenValidationError):
        decode_access_token(tampered)


def test_missing_invalid_sub_exp_or_wrong_type_rejected() -> None:
    now = datetime.now(UTC)
    exp = int((now + timedelta(minutes=15)).timestamp())

    wrong_type = jwt.encode(
        {"sub": str(uuid.uuid4()), "type": "refresh", "iat": int(now.timestamp()), "exp": exp},
        _TEST_JWT_SECRET,
        algorithm="HS256",
    )
    with pytest.raises(TokenValidationError):
        decode_access_token(wrong_type)

    non_uuid_sub = jwt.encode(
        {"sub": "not-a-uuid", "type": "access", "iat": int(now.timestamp()), "exp": exp},
        _TEST_JWT_SECRET,
        algorithm="HS256",
    )
    with pytest.raises(TokenValidationError):
        decode_access_token(non_uuid_sub)

    missing_exp = jwt.encode(
        {"sub": str(uuid.uuid4()), "type": "access", "iat": int(now.timestamp())},
        _TEST_JWT_SECRET,
        algorithm="HS256",
    )
    with pytest.raises(TokenValidationError):
        decode_access_token(missing_exp)

    missing_sub = jwt.encode(
        {"type": "access", "iat": int(now.timestamp()), "exp": exp},
        _TEST_JWT_SECRET,
        algorithm="HS256",
    )
    with pytest.raises(TokenValidationError):
        decode_access_token(missing_sub)


def test_invite_token_generation_and_sha256_verification() -> None:
    raw_1, hash_1 = generate_invite_token()
    raw_2, hash_2 = generate_invite_token()

    assert raw_1 != raw_2
    assert hash_1 != hash_2
    assert len(hash_1) == 64
    assert hash_1 != raw_1
    assert hash_invite_token(raw_1) == hash_1
    assert verify_invite_token(raw_1, hash_1) is True
    assert verify_invite_token(raw_2, hash_1) is False

    with pytest.raises(ValueError):
        hash_invite_token("   ")
