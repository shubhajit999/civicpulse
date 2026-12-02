"""Application configuration loaded from backend/.env via pydantic-settings."""

from functools import lru_cache
from pathlib import Path

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]
ENV_FILE_PATH = BACKEND_DIR / ".env"
_LOCAL_DEV_ENVS = frozenset({"local", "dev", "development"})


class Settings(BaseSettings):
    """Local environment configuration with secret values masked."""

    model_config = SettingsConfigDict(
        env_file=ENV_FILE_PATH,
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    APP_NAME: str = "CivicPulse API"
    APP_ENV: str = "local"
    DEBUG: bool = False

    # Sensitive values use SecretStr so passwords and keys are never exposed in repr/logs.
    DATABASE_URL: SecretStr | None = None
    TEST_DATABASE_URL: SecretStr | None = None
    DB_ECHO: bool = False
    DB_POOL_SIZE: int = Field(default=5, ge=1, le=50)
    DB_MAX_OVERFLOW: int = Field(default=10, ge=0, le=100)
    DB_CONNECT_TIMEOUT_SECONDS: int = Field(default=5, ge=1, le=60)

    JWT_SECRET_KEY: SecretStr | None = None
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = Field(default=60, ge=1)

    CORS_ORIGINS: str = "http://localhost:5173"
    UPLOAD_DIR: str = "uploads"
    MAX_UPLOAD_SIZE_MB: int = Field(default=5, ge=1, le=50)
    PUBLIC_COORD_PRECISION: int = Field(default=3, ge=1, le=6)

    @model_validator(mode="after")
    def resolve_environment_debug(self) -> "Settings":
        """Default DEBUG to False outside local development and forbid unsafe production debug."""
        normalized_env = self.APP_ENV.strip().lower()
        is_local_dev = normalized_env in _LOCAL_DEV_ENVS
        if "DEBUG" not in self.model_fields_set:
            self.DEBUG = is_local_dev
        elif self.DEBUG and not is_local_dev:
            raise ValueError(
                "DEBUG=true is not allowed when APP_ENV is non-development or production."
            )
        return self

    @property
    def cors_origins_list(self) -> list[str]:
        """Parse comma-separated CORS origins into a clean list."""
        return [origin.strip() for origin in self.CORS_ORIGINS.split(",") if origin.strip()]


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return a cached Settings instance loaded from backend/.env."""
    return Settings()
