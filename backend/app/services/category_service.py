"""Global and organization-specific issue category management service."""

import uuid

from fastapi import HTTPException, status
from sqlalchemy import and_, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import Category, Issue, Organization
from app.schemas import CategoryCreateRequest, CategoryResponse, CategoryUpdateRequest


def _ensure_not_reserved_other(name: str) -> None:
    if name.strip().lower() == "other":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The 'Other' category is reserved as a global system category.",
        )


def create_global_category(db: Session, payload: CategoryCreateRequest) -> CategoryResponse:
    """Create a platform-wide global category (Platform Super Admin only)."""
    _ensure_not_reserved_other(payload.name)

    existing = db.scalar(
        select(Category.id).where(
            Category.organization_id.is_(None),
            func.lower(Category.name) == payload.name.lower(),
        )
    )
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A global category with this name already exists.",
        )

    category = Category(
        organization_id=None,
        name=payload.name,
        description=payload.description,
        is_other=False,
        is_active=True,
    )
    db.add(category)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A global category with this name already exists.",
        ) from exc

    db.refresh(category)
    return CategoryResponse.model_validate(category)


def list_global_categories(
    db: Session,
    *,
    include_inactive: bool = True,
) -> list[CategoryResponse]:
    """List global categories ordered alphabetically with reserved 'Other' last."""
    stmt = select(Category).where(Category.organization_id.is_(None))
    if not include_inactive:
        stmt = stmt.where(Category.is_active.is_(True))
    stmt = stmt.order_by(Category.is_other.asc(), Category.name.asc())
    rows = db.scalars(stmt).all()
    return [CategoryResponse.model_validate(row) for row in rows]


def update_global_category(
    db: Session,
    category_id: uuid.UUID,
    payload: CategoryUpdateRequest,
) -> CategoryResponse:
    """Update a global category while protecting the reserved 'Other' category."""
    category = db.scalar(
        select(Category).where(
            Category.id == category_id,
            Category.organization_id.is_(None),
        )
    )
    if category is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Global category was not found.",
        )

    if category.is_other:
        if payload.name is not None and payload.name.strip().lower() != "other":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="The reserved 'Other' category cannot be renamed.",
            )
        if payload.is_active is False:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="The reserved 'Other' category cannot be deactivated.",
            )

    if payload.name is not None:
        _ensure_not_reserved_other(payload.name)
        duplicate = db.scalar(
            select(Category.id).where(
                Category.organization_id.is_(None),
                Category.id != category.id,
                func.lower(Category.name) == payload.name.lower(),
            )
        )
        if duplicate is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A global category with this name already exists.",
            )
        category.name = payload.name

    if payload.description is not None:
        category.description = payload.description
    if payload.is_active is not None:
        category.is_active = payload.is_active

    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A global category with this name already exists.",
        ) from exc

    db.refresh(category)
    return CategoryResponse.model_validate(category)


def delete_global_category(db: Session, category_id: uuid.UUID) -> CategoryResponse:
    """Delete an unused global category (or reject if reserved 'Other' or referenced)."""
    category = db.scalar(
        select(Category).where(
            Category.id == category_id,
            Category.organization_id.is_(None),
        )
    )
    if category is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Global category was not found.",
        )
    if category.is_other:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The reserved 'Other' category cannot be deleted.",
        )

    in_use = db.scalar(select(Issue.id).where(Issue.category_id == category.id).limit(1))
    if in_use is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete a category referenced by existing issues; deactivate it instead.",
        )

    snapshot = CategoryResponse.model_validate(category)
    db.delete(category)
    db.commit()
    return snapshot


def create_org_category(
    db: Session,
    organization_id: uuid.UUID,
    payload: CategoryCreateRequest,
) -> CategoryResponse:
    """Create a custom category scoped strictly to an active organization."""
    _ensure_not_reserved_other(payload.name)

    org = db.scalar(select(Organization).where(Organization.id == organization_id))
    if org is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Organization was not found.",
        )
    if not org.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot create categories for an inactive organization.",
        )

    existing = db.scalar(
        select(Category.id).where(
            or_(
                Category.organization_id == organization_id,
                Category.organization_id.is_(None),
            ),
            func.lower(Category.name) == payload.name.lower(),
        )
    )
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A category with this name already exists for this organization or globally.",
        )

    category = Category(
        organization_id=organization_id,
        name=payload.name,
        description=payload.description,
        is_other=False,
        is_active=True,
    )
    db.add(category)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A category with this name already exists for this organization.",
        ) from exc

    db.refresh(category)
    return CategoryResponse.model_validate(category)


def list_org_categories(
    db: Session,
    organization_id: uuid.UUID,
    *,
    include_global: bool = False,
    include_inactive: bool = True,
) -> list[CategoryResponse]:
    """List custom categories for organization_id (optionally alongside active global categories)."""
    org_exists = db.scalar(select(Organization.id).where(Organization.id == organization_id))
    if org_exists is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Organization was not found.",
        )

    if include_global:
        org_filter = (
            Category.organization_id == organization_id
            if include_inactive
            else and_(Category.organization_id == organization_id, Category.is_active.is_(True))
        )
        stmt = select(Category).where(
            or_(
                org_filter,
                and_(Category.organization_id.is_(None), Category.is_active.is_(True)),
            )
        )
    else:
        stmt = select(Category).where(Category.organization_id == organization_id)
        if not include_inactive:
            stmt = stmt.where(Category.is_active.is_(True))

    stmt = stmt.order_by(Category.is_other.asc(), Category.name.asc())
    rows = db.scalars(stmt).all()
    return [CategoryResponse.model_validate(row) for row in rows]


def _get_owned_org_category(
    db: Session,
    organization_id: uuid.UUID,
    category_id: uuid.UUID,
) -> Category:
    """Fetch category and verify it belongs strictly to organization_id (not global or other org)."""
    category = db.scalar(select(Category).where(Category.id == category_id))
    if category is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Category was not found.",
        )
    if category.organization_id is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Organization admins cannot modify or delete global categories.",
        )
    if category.organization_id != organization_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: category belongs to another organization.",
        )
    return category


def update_org_category(
    db: Session,
    organization_id: uuid.UUID,
    category_id: uuid.UUID,
    payload: CategoryUpdateRequest,
) -> CategoryResponse:
    """Update an organization-owned custom category while enforcing strict org isolation."""
    category = _get_owned_org_category(db, organization_id, category_id)

    if payload.name is not None:
        _ensure_not_reserved_other(payload.name)
        duplicate = db.scalar(
            select(Category.id).where(
                Category.id != category.id,
                or_(
                    Category.organization_id == organization_id,
                    Category.organization_id.is_(None),
                ),
                func.lower(Category.name) == payload.name.lower(),
            )
        )
        if duplicate is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A category with this name already exists for this organization or globally.",
            )
        category.name = payload.name

    if payload.description is not None:
        category.description = payload.description
    if payload.is_active is not None:
        category.is_active = payload.is_active

    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A category with this name already exists for this organization.",
        ) from exc

    db.refresh(category)
    return CategoryResponse.model_validate(category)


def delete_org_category(
    db: Session,
    organization_id: uuid.UUID,
    category_id: uuid.UUID,
) -> CategoryResponse:
    """Delete an unused organization-owned custom category."""
    category = _get_owned_org_category(db, organization_id, category_id)

    in_use = db.scalar(select(Issue.id).where(Issue.category_id == category.id).limit(1))
    if in_use is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete a category referenced by existing issues; deactivate it instead.",
        )

    snapshot = CategoryResponse.model_validate(category)
    db.delete(category)
    db.commit()
    return snapshot
