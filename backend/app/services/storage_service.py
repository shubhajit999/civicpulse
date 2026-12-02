"""Hardened local-only image upload validation, UUID storage, and safe cleanup."""

from pathlib import Path
from typing import Literal
import uuid

from fastapi import HTTPException, UploadFile, status

from app.core.config import BACKEND_DIR, get_settings

MediaScope = Literal["issues", "resolutions"]

PRIVATE_IMAGE_HEADERS: dict[str, str] = {
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
}
PRIVATE_IMAGE_OPENAPI_RESPONSES: dict[int | str, dict[str, object]] = {
    200: {
        "description": "Authenticated private image binary stream.",
        "content": {
            "image/jpeg": {"schema": {"type": "string", "format": "binary"}},
            "image/png": {"schema": {"type": "string", "format": "binary"}},
            "image/webp": {"schema": {"type": "string", "format": "binary"}},
        },
    }
}

_ALLOWED_EXTENSIONS = frozenset({".jpg", ".jpeg", ".png", ".webp"})
_EXTENSION_ALIASES = {
    ".jpg": "jpeg",
    ".jpeg": "jpeg",
    ".png": "png",
    ".webp": "webp",
}
_FORMAT_TO_EXTENSION = {
    "jpeg": ".jpg",
    "png": ".png",
    "webp": ".webp",
}


def get_upload_root() -> Path:
    """Resolve the configured local upload root directory inside backend/."""
    settings = get_settings()
    configured = Path(settings.UPLOAD_DIR)
    root = configured if configured.is_absolute() else (BACKEND_DIR / configured)
    return root.resolve()


def _detect_image_format(data: bytes) -> str | None:
    """Identify image format strictly via file magic bytes (never trusting MIME headers)."""
    if len(data) >= 3 and data[:3] == b"\xff\xd8\xff":
        return "jpeg"
    if len(data) >= 8 and data[:8] == b"\x89PNG\r\n\x1a\n":
        return "png"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return None


def _validate_relative_key(relative_key: str) -> Path:
    """Validate and resolve a stored relative upload key strictly within upload root."""
    if not relative_key or "\x00" in relative_key:
        raise ValueError("Invalid media reference.")

    candidate_rel = Path(relative_key)
    if candidate_rel.is_absolute() or ".." in candidate_rel.parts:
        raise ValueError("Path traversal attempt detected.")

    upload_root = get_upload_root()
    resolved = (upload_root / candidate_rel).resolve()
    if not resolved.is_relative_to(upload_root):
        raise ValueError("Resolved media path escapes upload root.")
    return resolved


def save_validated_image(
    upload: UploadFile,
    *,
    media_scope: MediaScope,
    organization_id: uuid.UUID,
) -> str:
    """
    Validate size, extension, and magic bytes, then save under a UUID filename.
    Returns an internal relative storage key (never exposed in API JSON responses).
    """
    settings = get_settings()
    max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024

    original_name = upload.filename or ""
    ext = Path(original_name).suffix.lower()
    if ext not in _ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported image file extension. Allowed: .jpg, .jpeg, .png, .webp.",
        )

    # Read at most max_bytes + 1 so oversized payloads fail immediately without exhausting memory.
    data = upload.file.read(max_bytes + 1)
    if not data:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded image file is empty.",
        )
    if len(data) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail=f"Image exceeds maximum allowed size of {settings.MAX_UPLOAD_SIZE_MB} MB.",
        )

    detected_format = _detect_image_format(data)
    if detected_format is None or detected_format != _EXTENSION_ALIASES[ext]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid image file content or mismatched file extension.",
        )

    canonical_ext = _FORMAT_TO_EXTENSION[detected_format]
    relative_key = f"{media_scope}/{organization_id}/{uuid.uuid4().hex}{canonical_ext}"
    target_path = _validate_relative_key(relative_key)
    target_path.parent.mkdir(parents=True, exist_ok=True)
    target_path.write_bytes(data)
    return relative_key


def resolve_safe_upload_path(relative_key: str | None) -> Path:
    """Resolve an existing stored media key safely for authenticated streaming."""
    if not relative_key:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Requested media file was not found.",
        )
    try:
        resolved = _validate_relative_key(relative_key)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Requested media file was not found.",
        ) from exc

    if not resolved.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Requested media file was not found.",
        )
    return resolved


def delete_stored_file(relative_key: str | None) -> None:
    """Safely remove a stored upload file (e.g., when a DB transaction fails)."""
    if not relative_key:
        return
    try:
        resolved = _validate_relative_key(relative_key)
    except ValueError:
        return
    if resolved.is_file():
        resolved.unlink(missing_ok=True)
