"""Password hashing (Argon2id), hardened JWT utilities, and SHA-256 invite token helpers."""

from datetime import UTC, datetime, timedelta
import hashlib
import hmac
import secrets
from typing import Any
import uuid

from jose import JWTError, jwt
from pwdlib import PasswordHash
from pwdlib.hashers.argon2 import Argon2Hasher

from app.core.config import get_settings

_password_hasher = PasswordHash((Argon2Hasher(),))

_ALLOWED_JWT_ALGORITHMS = frozenset({"HS256", "HS384", "HS512"})
_MIN_JWT_SECRET_LENGTH = 16
_ACCESS_TOKEN_TYPE = "access"


class JWTConfigurationError(RuntimeError):
    """Raised when JWT configuration (secret or algorithm) is missing or insecure."""


class TokenValidationError(ValueError):
    """Raised when an access token fails signature, algorithm, expiry, or claim checks."""


def hash_password(plain_password: str) -> str:
    """Hash a plaintext password using Argon2id."""
    return _password_hasher.hash(plain_password)


def verify_password(plain_password: str, password_hash: str) -> bool:
    """Verify a plaintext password against a stored Argon2id hash."""
    return _password_hasher.verify(plain_password, password_hash)


def _get_validated_jwt_config() -> tuple[str, str, int]:
    """Load and strictly validate JWT secret, allowlisted algorithm, and TTL."""
    settings = get_settings()

    algorithm = (settings.JWT_ALGORITHM or "").strip()
    if algorithm not in _ALLOWED_JWT_ALGORITHMS:
        raise JWTConfigurationError(
            "Unsupported JWT_ALGORITHM configuration. Allowed algorithms: HS256, HS384, HS512."
        )

    raw_secret = settings.JWT_SECRET_KEY.get_secret_value() if settings.JWT_SECRET_KEY else ""
    cleaned_secret = raw_secret.strip()
    if not cleaned_secret:
        raise JWTConfigurationError(
            "JWT_SECRET_KEY is not configured. Set a strong secret in backend/.env."
        )
    if "CHANGE_ME" in cleaned_secret:
        raise JWTConfigurationError(
            "JWT_SECRET_KEY still contains placeholder text. Update backend/.env."
        )
    if len(cleaned_secret) < _MIN_JWT_SECRET_LENGTH:
        raise JWTConfigurationError(
            f"JWT_SECRET_KEY must be at least {_MIN_JWT_SECRET_LENGTH} characters long."
        )

    return cleaned_secret, algorithm, settings.ACCESS_TOKEN_EXPIRE_MINUTES


def create_access_token(
    subject: uuid.UUID | str,
    expires_delta: timedelta | None = None,
) -> str:
    """Create a signed JWT access token with validated UUID subject, expiry, and token type."""
    secret, algorithm, default_expire_minutes = _get_validated_jwt_config()

    try:
        normalized_sub = str(uuid.UUID(str(subject)))
    except (ValueError, AttributeError) as exc:
        raise ValueError("JWT subject must be a valid UUID.") from exc

    now = datetime.now(UTC)
    lifetime = expires_delta if expires_delta is not None else timedelta(minutes=default_expire_minutes)
    if lifetime.total_seconds() <= 0:
        raise ValueError("Token lifetime must be positive.")

    expires_at = now + lifetime
    payload: dict[str, Any] = {
        "sub": normalized_sub,
        "type": _ACCESS_TOKEN_TYPE,
        "iat": int(now.timestamp()),
        "exp": int(expires_at.timestamp()),
    }
    return jwt.encode(payload, secret, algorithm=algorithm)


def decode_access_token(token: str) -> dict[str, Any]:
    """Decode and strictly validate an access token (alg allowlist, signature, exp, sub, type)."""
    if not isinstance(token, str) or not token.strip():
        raise TokenValidationError("Missing or empty access token.")

    secret, expected_algorithm, _ = _get_validated_jwt_config()

    try:
        header = jwt.get_unverified_header(token)
    except JWTError as exc:
        raise TokenValidationError("Malformed access token header.") from exc

    token_alg = header.get("alg") if isinstance(header, dict) else None
    if (
        not isinstance(token_alg, str)
        or token_alg not in _ALLOWED_JWT_ALGORITHMS
        or token_alg != expected_algorithm
    ):
        raise TokenValidationError("Invalid or disallowed JWT algorithm.")

    try:
        payload = jwt.decode(
            token,
            secret,
            algorithms=[expected_algorithm],
            options={
                "verify_signature": True,
                "verify_exp": True,
                "require_exp": True,
                "require_sub": True,
            },
        )
    except JWTError as exc:
        raise TokenValidationError("Invalid or expired access token.") from exc

    if payload.get("type") != _ACCESS_TOKEN_TYPE:
        raise TokenValidationError("Invalid token type.")

    raw_sub = payload.get("sub")
    if not isinstance(raw_sub, str) or not raw_sub.strip():
        raise TokenValidationError("Invalid token subject.")
    try:
        uuid.UUID(raw_sub)
    except ValueError as exc:
        raise TokenValidationError("Token subject must be a valid UUID.") from exc

    exp = payload.get("exp")
    if not isinstance(exp, (int, float)):
        raise TokenValidationError("Invalid token expiration claim.")

    return payload


def generate_invite_token() -> tuple[str, str]:
    """Generate a high-entropy raw invitation token and its 64-char SHA-256 hex digest."""
    raw_token = secrets.token_urlsafe(32)
    return raw_token, hash_invite_token(raw_token)


def hash_invite_token(raw_token: str) -> str:
    """Compute the SHA-256 hex digest of a raw invitation token."""
    if not isinstance(raw_token, str) or not raw_token.strip():
        raise ValueError("Invitation token must be a non-empty string.")
    return hashlib.sha256(raw_token.strip().encode("utf-8")).hexdigest()


def verify_invite_token(raw_token: str, expected_hash: str) -> bool:
    """Verify a raw invitation token against a stored SHA-256 hash in constant time."""
    if not isinstance(raw_token, str) or not raw_token.strip() or not isinstance(expected_hash, str):
        return False
    computed = hash_invite_token(raw_token)
    return hmac.compare_digest(computed, expected_hash)
