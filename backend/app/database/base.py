"""SQLAlchemy declarative base for CivicPulse ORM models."""

from sqlalchemy.orm import DeclarativeBase


class Base(DeclarativeBase):
    """Shared declarative base class for all synchronous SQLAlchemy models."""
