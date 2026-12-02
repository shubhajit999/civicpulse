"""Alembic migration environment configured for CivicPulse SQLAlchemy models."""

from logging.config import fileConfig
from urllib.parse import urlsplit

from alembic import context
from sqlalchemy import create_engine, pool

import app.models  # noqa: F401 - ensures all 14 ORM models register on Base.metadata
from app.core.config import get_settings
from app.database import Base
from app.database.session import _validate_database_url

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata

_ALLOWED_SCHEMES = {"postgresql", "postgresql+psycopg2"}


def _get_test_database_url() -> str:
    """Strictly resolve TEST_DATABASE_URL without ever falling back to DATABASE_URL."""
    settings = get_settings()
    raw_url = settings.TEST_DATABASE_URL.get_secret_value() if settings.TEST_DATABASE_URL else None
    if not raw_url or not raw_url.strip():
        raise RuntimeError(
            "TEST_DATABASE_URL is not configured in backend/.env. "
            "Refusing to fall back to DATABASE_URL."
        )

    cleaned = raw_url.strip()
    if "CHANGE_ME" in cleaned:
        raise RuntimeError(
            "TEST_DATABASE_URL still contains placeholder text. "
            "Configure separate local test credentials in backend/.env."
        )

    parsed = urlsplit(cleaned)
    if parsed.scheme not in _ALLOWED_SCHEMES:
        raise RuntimeError(
            "Unsupported TEST_DATABASE_URL scheme. Expected 'postgresql' or 'postgresql+psycopg2'."
        )

    db_name = parsed.path.lstrip("/")
    if not db_name:
        raise RuntimeError("TEST_DATABASE_URL must specify a test database name.")
    if db_name == "civicpulse_db":
        raise RuntimeError(
            "Safety guard: TEST_DATABASE_URL must not point to development database 'civicpulse_db'."
        )

    if settings.DATABASE_URL and cleaned == settings.DATABASE_URL.get_secret_value().strip():
        raise RuntimeError(
            "Safety guard: TEST_DATABASE_URL must not match DATABASE_URL."
        )

    return cleaned


def _get_database_url() -> str:
    """Resolve Alembic target URL based on explicit `-x db_target=...` argument."""
    x_args = context.get_x_argument(as_dictionary=True)
    db_target = (x_args.get("db_target") or "default").strip().lower()

    if db_target == "test":
        return _get_test_database_url()

    if db_target in {"default", "dev"}:
        settings = get_settings()
        raw_url = settings.DATABASE_URL.get_secret_value() if settings.DATABASE_URL else None
        return _validate_database_url(raw_url)

    raise RuntimeError(
        f"Unsupported Alembic -x db_target='{db_target}'. Expected 'default' or 'test'."
    )


def run_migrations_offline() -> None:
    """Run migrations in 'offline' mode."""
    url = _get_database_url()
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
        compare_server_default=True,
    )

    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """Run migrations in 'online' mode."""
    connectable = create_engine(
        _get_database_url(),
        poolclass=pool.NullPool,
    )

    with connectable.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            compare_type=True,
            compare_server_default=True,
        )

        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
