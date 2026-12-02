"""PasswordResetOTP ORM model for hashed, single-use password reset OTPs."""

from datetime import datetime
import uuid

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    SmallInteger,
    String,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base


class PasswordResetOTP(Base):
    """Additive table storing HMAC-hashed 6-digit password reset OTPs and reset state."""

    __tablename__ = "password_reset_otps"
    __table_args__ = (
        CheckConstraint("attempt_count >= 0", name="ck_password_reset_attempt_non_negative"),
        CheckConstraint("max_attempts >= 1", name="ck_password_reset_max_attempts_positive"),
        CheckConstraint("attempt_count <= max_attempts", name="ck_password_reset_attempt_within_max"),
        Index("ix_password_reset_otps_email_created", "email", "created_at"),
        Index("ix_password_reset_otps_user_used", "user_id", "used_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    email: Mapped[str] = mapped_column(String(255), index=True, nullable=False)
    otp_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    reset_token_hash: Mapped[str | None] = mapped_column(String(64), unique=True, nullable=True)
    attempt_count: Mapped[int] = mapped_column(
        SmallInteger,
        default=0,
        server_default=text("0"),
        nullable=False,
    )
    max_attempts: Mapped[int] = mapped_column(
        SmallInteger,
        default=5,
        server_default=text("5"),
        nullable=False,
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    invalidated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    user: Mapped["User"] = relationship()
