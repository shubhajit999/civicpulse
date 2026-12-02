"""Synchronous SQLAlchemy engine, session management, and safe connectivity checks."""

from collections.abc import Generator
import logging
import re
from urllib.parse import urlsplit

from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine
from sqlalchemy.exc import OperationalError, SQLAlchemyError
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import get_settings

logger = logging.getLogger(__name__)

_CREDENTIAL_PATTERN = re.compile(r"://[^:@/\s]+:[^@/\s]+@")
_ALLOWED_SCHEMES = {"postgresql", "postgresql+psycopg2"}

_engine: Engine | None = None
_session_factory: sessionmaker[Session] | None = None


class DatabaseConfigurationError(RuntimeError):
    """Raised when DATABASE_URL is missing, invalid, or still uses a placeholder."""


class DatabaseConnectionError(RuntimeError):
    """Raised when a database operation fails, without exposing credentials."""


def _redact_credentials(text_value: str) -> str:
    """Strip any user:password@ pattern from strings before logging or displaying."""
    return _CREDENTIAL_PATTERN.sub("://[REDACTED]@", text_value)


def _describe_safe_target(database_url: str) -> str:
    """Return non-sensitive target metadata (host:port/db) without credentials."""
    parsed = urlsplit(database_url)
    host = parsed.hostname or "localhost"
    port = parsed.port or 5432
    db_name = parsed.path.lstrip("/") or "<unspecified>"
    return f"{host}:{port}/{db_name}"


def _validate_database_url(raw_url: str | None) -> str:
    """Validate that DATABASE_URL is configured for local PostgreSQL and not a placeholder."""
    if not raw_url or not raw_url.strip():
        raise DatabaseConfigurationError(
            "DATABASE_URL is not configured. Copy backend/.env.example to backend/.env "
            "and set your local PostgreSQL connection string."
        )

    cleaned = raw_url.strip()
    if "CHANGE_ME" in cleaned:
        raise DatabaseConfigurationError(
            "DATABASE_URL still contains placeholder text. Update backend/.env with your "
            "local PostgreSQL credentials."
        )

    parsed = urlsplit(cleaned)
    if parsed.scheme not in _ALLOWED_SCHEMES:
        raise DatabaseConfigurationError(
            "Unsupported DATABASE_URL scheme. Expected 'postgresql' or 'postgresql+psycopg2'."
        )
    if not parsed.path or parsed.path == "/":
        raise DatabaseConfigurationError("DATABASE_URL must specify a database name.")

    return cleaned


def create_db_engine(database_url: str | None = None) -> Engine:
    """Create a synchronous SQLAlchemy Engine with safe pooling and connect timeout."""
    settings = get_settings()
    raw_url = (
        database_url
        if database_url is not None
        else (settings.DATABASE_URL.get_secret_value() if settings.DATABASE_URL else None)
    )
    validated_url = _validate_database_url(raw_url)

    return create_engine(
        validated_url,
        echo=settings.DB_ECHO,
        pool_pre_ping=True,
        pool_size=settings.DB_POOL_SIZE,
        max_overflow=settings.DB_MAX_OVERFLOW,
        pool_recycle=1800,
        connect_args={"connect_timeout": settings.DB_CONNECT_TIMEOUT_SECONDS},
    )


def get_engine() -> Engine:
    """Return the cached synchronous SQLAlchemy Engine, initializing it on first use."""
    global _engine
    if _engine is None:
        _engine = create_db_engine()
    return _engine


def get_session_factory() -> sessionmaker[Session]:
    """Return the cached sessionmaker bound to the synchronous Engine."""
    global _session_factory
    if _session_factory is None:
        _session_factory = sessionmaker(
            bind=get_engine(),
            autocommit=False,
            autoflush=False,
            expire_on_commit=False,
        )
    return _session_factory


def dispose_engine() -> None:
    """Dispose the cached Engine and reset session factory state (useful in tests/shutdown)."""
    global _engine, _session_factory
    if _engine is not None:
        _engine.dispose()
    _engine = None
    _session_factory = None


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency yielding a synchronous SQLAlchemy Session with safe cleanup."""
    session_factory = get_session_factory()
    db = session_factory()
    try:
        yield db
    except SQLAlchemyError as exc:
        db.rollback()
        logger.error("Database session error: %s", _redact_credentials(str(exc)))
        raise DatabaseConnectionError("A database error occurred while processing the request.") from exc
    finally:
        db.close()


def verify_database_connection() -> tuple[bool, str]:
    """Verify PostgreSQL connectivity via `SELECT 1` without exposing credentials."""
    settings = get_settings()
    raw_url = settings.DATABASE_URL.get_secret_value() if settings.DATABASE_URL else None

    try:
        validated_url = _validate_database_url(raw_url)
        target = _describe_safe_target(validated_url)
        engine = get_engine()
        with engine.connect() as connection:
            result = connection.execute(text("SELECT 1")).scalar_one()
        if result == 1:
            return True, f"Connected to PostgreSQL at {target}."
        return False, f"Unexpected health-check response from PostgreSQL at {target}."
    except DatabaseConfigurationError as exc:
        return False, str(exc)
    except OperationalError as exc:
        logger.warning("PostgreSQL connection failed: %s", _redact_credentials(str(exc)))
        return False, "Unable to connect to PostgreSQL. Verify the server is running and backend/.env credentials are valid."
    except SQLAlchemyError as exc:
        logger.error("PostgreSQL verification error: %s", _redact_credentials(str(exc)))
        return False, "Database connectivity check failed due to an internal SQLAlchemy error."
