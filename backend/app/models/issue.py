"""Issue, status history, duplicate audit history, resolution feedback, and reopen request models."""

from datetime import datetime
import uuid

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Enum,
    Float,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base
from app.models.enums import DuplicateAction, IssueStatus, ReopenReviewStatus


def _enum_values(enum_cls: type) -> list[str]:
    return [member.value for member in enum_cls]


class Issue(Base):
    """Citizen-reported civic or campus issue."""

    __tablename__ = "issues"
    __table_args__ = (
        ForeignKeyConstraint(
            ["department_id", "organization_id"],
            ["departments.id", "departments.organization_id"],
            ondelete="RESTRICT",
            name="fk_issue_dept_org",
        ),
        CheckConstraint(
            "duplicate_of_id IS NULL OR duplicate_of_id <> id",
            name="ck_issue_no_self_duplicate",
        ),
        CheckConstraint(
            "(status = 'duplicate' AND duplicate_of_id IS NOT NULL) "
            "OR (status <> 'duplicate' AND duplicate_of_id IS NULL)",
            name="ck_issue_duplicate_status_consistency",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tracking_code: Mapped[str] = mapped_column(String(32), unique=True, index=True, nullable=False)
    organization_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("organizations.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    reporter_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    category_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("categories.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    custom_category_label: Mapped[str | None] = mapped_column(String(120), nullable=True)
    department_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("departments.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    duplicate_of_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("issues.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[IssueStatus] = mapped_column(
        Enum(IssueStatus, name="issue_status_enum", values_callable=_enum_values),
        default=IssueStatus.SUBMITTED,
        server_default=text("'submitted'"),
        nullable=False,
        index=True,
    )
    photo_path: Mapped[str | None] = mapped_column(String(500), nullable=True)
    latitude: Mapped[float] = mapped_column(Float, nullable=False)
    longitude: Mapped[float] = mapped_column(Float, nullable=False)
    location_label: Mapped[str | None] = mapped_column(String(255), nullable=True)
    resolution_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    resolution_proof_path: Mapped[str | None] = mapped_column(String(500), nullable=True)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    organization: Mapped["Organization"] = relationship(
        back_populates="issues",
        overlaps="department",
    )
    reporter: Mapped["User"] = relationship(
        back_populates="reported_issues",
        foreign_keys=[reporter_id],
    )
    category: Mapped["Category"] = relationship(back_populates="issues")
    department: Mapped["Department | None"] = relationship(
        back_populates="issues",
        foreign_keys=[department_id],
        primaryjoin="Issue.department_id == Department.id",
        overlaps="organization",
    )
    duplicate_of: Mapped["Issue | None"] = relationship(
        remote_side=[id],
        foreign_keys=[duplicate_of_id],
    )
    status_history: Mapped[list["IssueStatusHistory"]] = relationship(
        back_populates="issue",
        cascade="all, delete-orphan",
        order_by="IssueStatusHistory.created_at",
    )
    duplicate_history: Mapped[list["IssueDuplicateHistory"]] = relationship(
        back_populates="issue",
        foreign_keys="IssueDuplicateHistory.issue_id",
        cascade="all, delete-orphan",
        order_by="IssueDuplicateHistory.created_at",
    )
    resolution_feedbacks: Mapped[list["IssueResolutionFeedback"]] = relationship(
        back_populates="issue",
        cascade="all, delete-orphan",
    )
    reopen_requests: Mapped[list["IssueReopenRequest"]] = relationship(
        back_populates="issue",
        cascade="all, delete-orphan",
        order_by="IssueReopenRequest.created_at",
    )


class IssueStatusHistory(Base):
    """Chronological status transition log for an issue."""

    __tablename__ = "issue_status_history"
    __table_args__ = (
        Index("ix_status_history_issue_created", "issue_id", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    issue_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("issues.id", ondelete="CASCADE"),
        nullable=False,
    )
    changed_by_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
    )
    old_status: Mapped[str | None] = mapped_column(String(32), nullable=True)
    new_status: Mapped[str] = mapped_column(String(32), nullable=False)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    issue: Mapped["Issue"] = relationship(back_populates="status_history")
    changed_by: Mapped["User"] = relationship()


class IssueDuplicateHistory(Base):
    """Immutable audit log recording duplicate markings, relinks, and unmarks."""

    __tablename__ = "issue_duplicate_history"
    __table_args__ = (
        CheckConstraint("issue_id <> original_issue_id", name="ck_duplicate_history_not_self"),
        Index("ix_duplicate_history_issue_created", "issue_id", "created_at"),
        Index("ix_duplicate_history_original", "original_issue_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    issue_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("issues.id", ondelete="CASCADE"),
        nullable=False,
    )
    original_issue_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("issues.id", ondelete="RESTRICT"),
        nullable=False,
    )
    marked_by_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
    )
    action: Mapped[DuplicateAction] = mapped_column(
        Enum(DuplicateAction, name="duplicate_action_enum", values_callable=_enum_values),
        default=DuplicateAction.MARKED_DUPLICATE,
        server_default=text("'marked_duplicate'"),
        nullable=False,
    )
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    issue: Mapped["Issue"] = relationship(
        back_populates="duplicate_history",
        foreign_keys=[issue_id],
    )
    original_issue: Mapped["Issue"] = relationship(foreign_keys=[original_issue_id])
    marked_by: Mapped["User"] = relationship()


class IssueResolutionFeedback(Base):
    """Citizen feedback on a resolved issue (at most one record per citizen per issue)."""

    __tablename__ = "issue_resolution_feedback"
    __table_args__ = (
        UniqueConstraint("issue_id", "submitted_by_id", name="uq_feedback_issue_citizen"),
        CheckConstraint("rating BETWEEN 1 AND 5", name="ck_feedback_rating_range"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    issue_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("issues.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    submitted_by_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
    )
    rating: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    is_satisfied: Mapped[bool] = mapped_column(Boolean, nullable=False)
    feedback_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    issue: Mapped["Issue"] = relationship(back_populates="resolution_feedbacks")
    submitted_by: Mapped["User"] = relationship()


class IssueReopenRequest(Base):
    """Citizen request to reopen a resolved issue, moderated by org admins/moderators."""

    __tablename__ = "issue_reopen_requests"
    __table_args__ = (
        Index(
            "uq_reopen_one_pending_per_issue",
            "issue_id",
            unique=True,
            postgresql_where=text("review_status = 'pending'"),
        ),
        CheckConstraint(
            "(review_status = 'pending' AND reviewed_by_id IS NULL AND reviewed_at IS NULL) "
            "OR (review_status IN ('approved', 'rejected') AND reviewed_by_id IS NOT NULL AND reviewed_at IS NOT NULL)",
            name="ck_reopen_review_audit_consistency",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    issue_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("issues.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    requested_by_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
    )
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    review_status: Mapped[ReopenReviewStatus] = mapped_column(
        Enum(ReopenReviewStatus, name="reopen_review_status_enum", values_callable=_enum_values),
        default=ReopenReviewStatus.PENDING,
        server_default=text("'pending'"),
        nullable=False,
        index=True,
    )
    reviewed_by_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=True,
    )
    review_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    issue: Mapped["Issue"] = relationship(back_populates="reopen_requests")
    requested_by: Mapped["User"] = relationship(foreign_keys=[requested_by_id])
    reviewed_by: Mapped["User | None"] = relationship(foreign_keys=[reviewed_by_id])
