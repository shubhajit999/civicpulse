"""Unit tests for backend database configuration, session dependency, and safe error handling."""

from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.database.base import Base
from app.database.session import (
    DatabaseConfigurationError,
    DatabaseConnectionError,
    _redact_credentials,
    dispose_engine,
    get_db,
    verify_database_connection,
)


@pytest.fixture(autouse=True)
def reset_db_singletons(monkeypatch: pytest.MonkeyPatch):
    """Ensure cached settings and engine state are cleared around each test."""
    dispose_engine()
    get_settings.cache_clear()
    monkeypatch.delenv("DATABASE_URL", raising=False)
    yield
    dispose_engine()
    get_settings.cache_clear()


def test_settings_reads_database_url_from_env_file_and_masks_secret(tmp_path: Path) -> None:
    env_file = tmp_path / ".env"
    secret_pw = "SuperSecretLocalPw99"
    env_file.write_text(
        f"DATABASE_URL=postgresql+psycopg2://postgres:{secret_pw}@localhost:5432/civicpulse_db\n",
        encoding="utf-8",
    )

    settings = Settings(_env_file=env_file)

    assert settings.DATABASE_URL is not None
    assert "civicpulse_db" in settings.DATABASE_URL.get_secret_value()
    assert secret_pw not in repr(settings)
    assert secret_pw not in str(settings.DATABASE_URL)


def test_missing_database_url_fails_safely(tmp_path: Path) -> None:
    empty_env = tmp_path / ".env"
    empty_env.write_text("", encoding="utf-8")

    with patch("app.database.session.get_settings", return_value=Settings(_env_file=empty_env)):
        ok, message = verify_database_connection()

    assert ok is False
    assert "DATABASE_URL is not configured" in message


def test_placeholder_database_url_is_rejected(tmp_path: Path) -> None:
    env_file = tmp_path / ".env"
    env_file.write_text(
        "DATABASE_URL=postgresql+psycopg2://postgres:CHANGE_ME_LOCAL_PASSWORD@localhost:5432/civicpulse_db\n",
        encoding="utf-8",
    )

    with patch("app.database.session.get_settings", return_value=Settings(_env_file=env_file)):
        ok, message = verify_database_connection()

    assert ok is False
    assert "placeholder" in message.lower()


def test_verify_connection_masks_password_on_operational_error(monkeypatch: pytest.MonkeyPatch) -> None:
    secret_pw = "TopSecretPgPassword123!"
    monkeypatch.setenv(
        "DATABASE_URL",
        f"postgresql+psycopg2://postgres:{secret_pw}@127.0.0.1:59999/civicpulse_db",
    )

    mock_engine = MagicMock()
    mock_engine.connect.side_effect = OperationalError(
        "SELECT 1",
        {},
        Exception(f"connection to postgresql+psycopg2://postgres:{secret_pw}@127.0.0.1:59999/civicpulse_db failed"),
    )

    with patch("app.database.session.get_engine", return_value=mock_engine):
        ok, message = verify_database_connection()

    assert ok is False
    assert secret_pw not in message
    assert "Unable to connect to PostgreSQL" in message


def test_redact_credentials_strips_user_and_password() -> None:
    raw = "FATAL: postgresql+psycopg2://civic_user:MySecret#1@localhost:5432/civicpulse_db"
    redacted = _redact_credentials(raw)
    assert "MySecret#1" not in redacted
    assert "civic_user" not in redacted
    assert "://[REDACTED]@localhost:5432/civicpulse_db" in redacted


def test_get_db_yields_session_and_closes_on_exit(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(
        "DATABASE_URL",
        "postgresql+psycopg2://postgres:TestOnlyPass@localhost:5432/civicpulse_db",
    )

    gen = get_db()
    session = next(gen)
    assert isinstance(session, Session)
    assert Base.metadata is not None

    with pytest.raises(StopIteration):
        next(gen)


def test_get_db_rolls_back_and_wraps_sqlalchemy_error(monkeypatch: pytest.MonkeyPatch) -> None:
    secret_pw = "SensitivePass456"
    mock_session = MagicMock(spec=Session)
    mock_factory = MagicMock(return_value=mock_session)
    monkeypatch.setattr("app.database.session.get_session_factory", lambda: mock_factory)

    gen = get_db()
    session = next(gen)
    assert session is mock_session

    with pytest.raises(DatabaseConnectionError) as exc_info:
        gen.throw(OperationalError("SELECT 1", {}, Exception(f"postgresql://u:{secret_pw}@localhost/db")))

    mock_session.rollback.assert_called_once()
    mock_session.close.assert_called_once()
    assert secret_pw not in str(exc_info.value)


def test_invalid_scheme_raises_configuration_error(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DATABASE_URL", "sqlite:///./local.db")
    from app.database.session import create_db_engine

    with pytest.raises(DatabaseConfigurationError):
        create_db_engine()
