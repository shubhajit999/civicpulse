"""Public privacy helpers: coordinate anonymization and small-group statistics suppression."""

from app.core.config import get_settings

DEFAULT_MIN_PUBLIC_GROUP_SIZE = 3


def anonymize_coordinates(
    latitude: float,
    longitude: float,
    precision: int | None = None,
) -> tuple[float, float]:
    """
    Consistently anonymize exact GPS coordinates by rounding to a coarse grid.
    With default precision=3, coordinates snap to ~110m cells deterministically.
    """
    if not (-90.0 <= latitude <= 90.0):
        raise ValueError("Latitude must be between -90 and 90 degrees.")
    if not (-180.0 <= longitude <= 180.0):
        raise ValueError("Longitude must be between -180 and 180 degrees.")

    effective_precision = (
        precision if precision is not None else get_settings().PUBLIC_COORD_PRECISION
    )
    if effective_precision < 1 or effective_precision > 3:
        effective_precision = min(max(effective_precision, 1), 3)

    return round(float(latitude), effective_precision), round(float(longitude), effective_precision)


def suppress_small_group_count(
    count: int,
    *,
    threshold: int = DEFAULT_MIN_PUBLIC_GROUP_SIZE,
) -> tuple[int | None, bool]:
    """
    Suppress non-zero counts smaller than threshold to prevent re-identification
    via small groups in public statistics.
    """
    if count < 0:
        raise ValueError("Count cannot be negative.")
    if 0 < count < threshold:
        return None, True
    return count, False
