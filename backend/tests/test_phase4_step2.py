"""Unit tests for Phase 4 Step 2: category_service and public_service logic."""

from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import MagicMock
import uuid

from fastapi import HTTPException
import pytest

from app.models.enums import IssueStatus, OrganizationType
from app.schemas import CategoryCreateRequest, CategoryUpdateRequest
from app.services.category_service import (
    create_global_category,
    create_org_category,
    delete_global_category,
    update_global_category,
    update_org_category,
)
from app.services.public_service import get_public_stats, list_public_issues


def test_reserved_other_category_protected_in_service() -> None:
    other_id = uuid.uuid4()
    other_cat = SimpleNamespace(
        id=other_id,
        organization_id=None,
        name="Other",
        description="General",
        is_other=True,
        is_active=True,
        created_at=datetime.now(UTC),
    )

    db = MagicMock()
    db.scalar.return_value = other_cat

    with pytest.raises(HTTPException) as exc_rename:
        update_global_category(db, other_id, CategoryUpdateRequest(name="Miscellaneous"))
    assert exc_rename.value.status_code == 400

    with pytest.raises(HTTPException) as exc_deact:
        update_global_category(db, other_id, CategoryUpdateRequest(is_active=False))
    assert exc_deact.value.status_code == 400

    with pytest.raises(HTTPException) as exc_del:
        delete_global_category(db, other_id)
    assert exc_del.value.status_code == 400
    db.delete.assert_not_called()


def test_org_category_cannot_modify_global_or_other_org_category() -> None:
    org_a = uuid.uuid4()
    org_b = uuid.uuid4()
    cat_id = uuid.uuid4()

    db = MagicMock()
    # Global category -> 403
    db.scalar.return_value = SimpleNamespace(
        id=cat_id,
        organization_id=None,
        name="Roads",
        is_other=False,
        is_active=True,
    )
    with pytest.raises(HTTPException) as exc_global:
        update_org_category(db, org_a, cat_id, CategoryUpdateRequest(name="My Roads"))
    assert exc_global.value.status_code == 403

    # Other org's category -> 403
    db.scalar.return_value = SimpleNamespace(
        id=cat_id,
        organization_id=org_b,
        name="Hostel Wi-Fi",
        is_other=False,
        is_active=True,
    )
    with pytest.raises(HTTPException) as exc_cross:
        update_org_category(db, org_a, cat_id, CategoryUpdateRequest(name="Campus Wi-Fi"))
    assert exc_cross.value.status_code == 403


def test_duplicate_global_and_org_category_rejected() -> None:
    db_global = MagicMock()
    db_global.scalar.return_value = uuid.uuid4()
    with pytest.raises(HTTPException) as exc_g:
        create_global_category(db_global, CategoryCreateRequest(name="Water Supply"))
    assert exc_g.value.status_code == 409

    org_id = uuid.uuid4()
    db_org = MagicMock()
    db_org.scalar.side_effect = [
        SimpleNamespace(id=org_id, is_active=True),
        uuid.uuid4(),
    ]
    with pytest.raises(HTTPException) as exc_o:
        create_org_category(db_org, org_id, CategoryCreateRequest(name="Water Supply"))
    assert exc_o.value.status_code == 409


def test_public_issue_listing_strips_pii_and_anonymizes_coordinates() -> None:
    org_id = uuid.uuid4()
    now = datetime(2026, 11, 30, 12, 15, 30, tzinfo=UTC)
    row = SimpleNamespace(
        organization_id=org_id,
        organization_name="Metro City",
        organization_type=OrganizationType.MUNICIPALITY,
        category_name="Other",
        category_is_other=True,
        status=IssueStatus.SUBMITTED,
        latitude=28.613945,
        longitude=77.209012,
        created_at=now,
        resolved_at=None,
    )

    db = MagicMock()
    db.scalar.return_value = 1
    db.execute.return_value.all.return_value = [row]

    resp = list_public_issues(db, page=1, page_size=20)
    assert resp.total == 1
    assert len(resp.items) == 1
    item = resp.items[0].model_dump()
    assert item["approx_latitude"] == 28.614
    assert item["approx_longitude"] == 77.209
    assert item["category_name"] == "Other"
    assert str(item["created_date"]) == "2026-11-30"
    assert "tracking_code" not in item
    assert "latitude" not in item
    assert "description" not in item


def test_public_stats_suppresses_small_groups_and_masks_custom_category_names() -> None:
    org_id = uuid.uuid4()
    cat_custom_id = uuid.uuid4()
    cat_global_id = uuid.uuid4()

    db = MagicMock()
    db.scalar.return_value = 4
    db.execute.side_effect = [
        # status_rows
        MagicMock(
            all=lambda: [
                SimpleNamespace(status=IssueStatus.SUBMITTED, cnt=1),
                SimpleNamespace(status=IssueStatus.RESOLVED, cnt=3),
            ]
        ),
        # category_rows
        MagicMock(
            all=lambda: [
                SimpleNamespace(
                    id=cat_custom_id,
                    organization_id=org_id,
                    name="Secret Hostel 7 Issue",
                    is_other=False,
                    cnt=1,
                ),
                SimpleNamespace(
                    id=cat_global_id,
                    organization_id=None,
                    name="Roads & Infrastructure",
                    is_other=False,
                    cnt=3,
                ),
            ]
        ),
        # org_rows
        MagicMock(
            all=lambda: [
                SimpleNamespace(id=org_id, name="Campus A", cnt=2),
            ]
        ),
    ]

    stats = get_public_stats(db)
    assert stats.total_issues == 4
    assert stats.min_group_threshold == 3

    status_map = {b.key: b for b in stats.by_status}
    assert status_map["submitted"].count is None
    assert status_map["submitted"].is_suppressed is True
    assert status_map["resolved"].count == 3
    assert status_map["resolved"].is_suppressed is False

    cat_map = {b.key: b for b in stats.by_category}
    assert cat_map[str(cat_custom_id)].count is None
    assert cat_map[str(cat_custom_id)].is_suppressed is True
    assert cat_map[str(cat_custom_id)].label == "Suppressed Custom Category"
    assert cat_map[str(cat_global_id)].count == 3
    assert cat_map[str(cat_global_id)].is_suppressed is False

    assert stats.by_organization[0].count is None
    assert stats.by_organization[0].is_suppressed is True
