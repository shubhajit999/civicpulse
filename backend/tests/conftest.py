"""Pytest fixtures for isolated PostgreSQL integration testing against civicpulse_test_db."""

from collections.abc import Generator
from urllib.parse import urlsplit

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.database import dispose_engine, get_db
from app.database.session import create_db_engine
from app.main import app
from app.scripts.seed_rbac import seed_defaults

_EXPECTED_TEST_DB = "civicpulse_test_db"
_EXPECTED_MIGRATION_REV = "1d625319c0be"
_INTEGRATION_JWT_SECRET = "pg-integration-test-jwt-secret-32chars!"


def _resolve_verified_test_url() -> str:
    """Resolve TEST_DATABASE_URL and strictly forbid fallback to civicpulse_db."""
    get_settings.cache_clear()
    settings = get_settings()
    raw_test = settings.TEST_DATABASE_URL.get_secret_value() if settings.TEST_DATABASE_URL else None
    if not raw_test or not raw_test.strip():
        raise RuntimeError(
            "TEST_DATABASE_URL is not configured in backend/.env. "
            "Refusing to run PostgreSQL integration tests or fall back to civicpulse_db."
        )

    test_url = raw_test.strip()
    if "CHANGE_ME" in test_url:
        raise RuntimeError("TEST_DATABASE_URL still contains placeholder text.")

    parsed = urlsplit(test_url)
    db_name = parsed.path.lstrip("/")
    if db_name != _EXPECTED_TEST_DB:
        raise RuntimeError(
            f"Safety guard: TEST_DATABASE_URL must target '{_EXPECTED_TEST_DB}', got '{db_name}'."
        )

    if settings.DATABASE_URL and test_url == settings.DATABASE_URL.get_secret_value().strip():
        raise RuntimeError("Safety guard: TEST_DATABASE_URL must not match DATABASE_URL.")

    return test_url


@pytest.fixture(scope="session")
def pg_test_engine() -> Generator[Engine, None, None]:
    """Session-scoped SQLAlchemy engine connected strictly to civicpulse_test_db."""
    test_url = _resolve_verified_test_url()
    engine = create_db_engine(database_url=test_url)

    try:
        with engine.connect() as conn:
            cur_db = conn.execute(text("SELECT current_database()")).scalar_one()
            if cur_db != _EXPECTED_TEST_DB:
                raise RuntimeError(
                    f"Safety guard: connected database '{cur_db}' != '{_EXPECTED_TEST_DB}'."
                )
            alembic_ver = conn.execute(text("SELECT version_num FROM alembic_version")).scalar_one()
            if alembic_ver != _EXPECTED_MIGRATION_REV:
                raise RuntimeError(
                    f"Unexpected Alembic revision '{alembic_ver}' on '{cur_db}'. "
                    f"Expected '{_EXPECTED_MIGRATION_REV}'."
                )
        yield engine
    finally:
        engine.dispose()


@pytest.fixture()
def pg_session(pg_test_engine: Engine) -> Generator[Session, None, None]:
    """
    Per-test isolated PostgreSQL Session wrapped in an outer transaction + SAVEPOINT.
    Any commit() or rollback() inside services only affects the SAVEPOINT, and the
    outer transaction is always rolled back after the test so no data leaks or persists.
    """
    connection = pg_test_engine.connect()
    outer_tx = connection.begin()
    session = Session(
        bind=connection,
        join_transaction_mode="create_savepoint",
        expire_on_commit=False,
    )

    try:
        cur_db = session.execute(text("SELECT current_database()")).scalar_one()
        assert cur_db == _EXPECTED_TEST_DB
        yield session
    finally:
        session.close()
        if outer_tx.is_active:
            outer_tx.rollback()
        connection.close()


@pytest.fixture()
def seeded_pg_session(pg_session: Session) -> Session:
    """Isolated civicpulse_test_db session pre-seeded with RBAC roles, permissions, and categories."""
    seed_defaults(pg_session)
    return pg_session


@pytest.fixture()
def pg_client(
    seeded_pg_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> Generator[TestClient, None, None]:
    """
    Real FastAPI TestClient wired to the isolated civicpulse_test_db session.
    Overrides DATABASE_URL to TEST_DATABASE_URL so even /health never touches civicpulse_db.
    """
    test_url = _resolve_verified_test_url()
    dispose_engine()
    get_settings.cache_clear()
    monkeypatch.setenv("DATABASE_URL", test_url)
    monkeypatch.setenv("JWT_SECRET_KEY", _INTEGRATION_JWT_SECRET)
    monkeypatch.setenv("JWT_ALGORITHM", "HS256")
    monkeypatch.setenv("ACCESS_TOKEN_EXPIRE_MINUTES", "60")
    get_settings.cache_clear()

    def override_get_db() -> Generator[Session, None, None]:
        yield seeded_pg_session

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as client:
            yield client
    finally:
        app.dependency_overrides.clear()
        dispose_engine()
        get_settings.cache_clear()
