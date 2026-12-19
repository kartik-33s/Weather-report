"""
Route checkpoint generation service.

Decodes Google Routes API encoded polylines, computes cumulative geographical
distances using the Haversine formula, interpolates evenly spaced checkpoints
along the actual road geometry, and estimates proportional arrival times.
"""

from __future__ import annotations

import math
from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional, Tuple

MILES_TO_KM: float = 1.609344
EARTH_RADIUS_KM: float = 6371.0088
ALLOWED_INTERVAL_MILES: Tuple[int, ...] = (10, 25, 50)
# Avoid emitting an intermediate checkpoint that essentially overlaps the destination.
DUPLICATE_EPSILON_KM: float = 0.05


class CheckpointGenerationError(Exception):
    """Raised when route geometry cannot be decoded or checkpoints cannot be generated."""

    def __init__(self, message: str, status_code: int = 400, error_code: str = "CHECKPOINT_ERROR"):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.error_code = error_code


def decode_encoded_polyline(encoded: str) -> List[Tuple[float, float]]:
    """
    Decode a Google Encoded Polyline string (precision 1e-5) into (lat, lng) tuples.

    Raises CheckpointGenerationError if the string is empty, malformed, truncated,
    yields out-of-range coordinates, or contains fewer than two points.
    """
    if not isinstance(encoded, str) or not encoded.strip():
        raise CheckpointGenerationError(
            "Encoded polyline must be a non-empty string.",
            status_code=400,
            error_code="INVALID_POLYLINE",
        )

    coordinates: List[Tuple[float, float]] = []
    index = 0
    length = len(encoded)
    lat = 0
    lng = 0

    try:
        while index < length:
            result = 0
            shift = 0
            while True:
                if index >= length:
                    raise CheckpointGenerationError(
                        "Encoded polyline is truncated or malformed.",
                        status_code=400,
                        error_code="INVALID_POLYLINE",
                    )
                byte = ord(encoded[index]) - 63
                index += 1
                if byte < 0 or byte > 63:
                    raise CheckpointGenerationError(
                        "Encoded polyline contains invalid characters.",
                        status_code=400,
                        error_code="INVALID_POLYLINE",
                    )
                result |= (byte & 0x1F) << shift
                shift += 5
                if shift > 35:
                    raise CheckpointGenerationError(
                        "Encoded polyline coordinate overflow.",
                        status_code=400,
                        error_code="INVALID_POLYLINE",
                    )
                if byte < 0x20:
                    break
            delta_lat = ~(result >> 1) if (result & 1) else (result >> 1)
            lat += delta_lat

            result = 0
            shift = 0
            while True:
                if index >= length:
                    raise CheckpointGenerationError(
                        "Encoded polyline is truncated or malformed.",
                        status_code=400,
                        error_code="INVALID_POLYLINE",
                    )
                byte = ord(encoded[index]) - 63
                index += 1
                if byte < 0 or byte > 63:
                    raise CheckpointGenerationError(
                        "Encoded polyline contains invalid characters.",
                        status_code=400,
                        error_code="INVALID_POLYLINE",
                    )
                result |= (byte & 0x1F) << shift
                shift += 5
                if shift > 35:
                    raise CheckpointGenerationError(
                        "Encoded polyline coordinate overflow.",
                        status_code=400,
                        error_code="INVALID_POLYLINE",
                    )
                if byte < 0x20:
                    break
            delta_lng = ~(result >> 1) if (result & 1) else (result >> 1)
            lng += delta_lng

            decoded_lat = lat / 1e5
            decoded_lng = lng / 1e5
            if not (-90.0 <= decoded_lat <= 90.0) or not (-180.0 <= decoded_lng <= 180.0):
                raise CheckpointGenerationError(
                    "Decoded polyline coordinate is out of valid latitude/longitude bounds.",
                    status_code=400,
                    error_code="INVALID_POLYLINE",
                )
            coordinates.append((decoded_lat, decoded_lng))
    except CheckpointGenerationError:
        raise
    except Exception as exc:  # pragma: no cover - defensive guard
        raise CheckpointGenerationError(
            "Unable to decode encoded polyline.",
            status_code=400,
            error_code="INVALID_POLYLINE",
        ) from exc

    if len(coordinates) < 2:
        raise CheckpointGenerationError(
            "Encoded polyline must contain at least two coordinates.",
            status_code=400,
            error_code="INVALID_POLYLINE",
        )

    return coordinates


def haversine_distance_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Calculate the great-circle distance in kilometers between two WGS84 points."""
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    delta_phi = math.radians(lat2 - lat1)
    delta_lambda = math.radians(lng2 - lng1)

    sin_half_phi = math.sin(delta_phi / 2.0)
    sin_half_lambda = math.sin(delta_lambda / 2.0)
    a = sin_half_phi * sin_half_phi + math.cos(phi1) * math.cos(phi2) * sin_half_lambda * sin_half_lambda
    a = min(1.0, max(0.0, a))
    central_angle = 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))
    return EARTH_RADIUS_KM * central_angle


def interpolate_coordinate(
    start: Tuple[float, float],
    end: Tuple[float, float],
    fraction: float,
) -> Tuple[float, float]:
    """Linearly interpolate between two adjacent route coordinates for fraction in [0, 1]."""
    clamped = min(1.0, max(0.0, fraction))
    lat = start[0] + (end[0] - start[0]) * clamped
    lng = start[1] + (end[1] - start[1]) * clamped
    return (lat, lng)


def _estimate_arrival_iso(
    departure_datetime: Optional[datetime],
    duration_seconds: int,
    distance_km: float,
    total_distance_km: float,
) -> Optional[str]:
    """Calculate proportional estimated arrival time ISO string, or None if no departure time."""
    if departure_datetime is None:
        return None
    if total_distance_km <= 0.0:
        ratio = 0.0
    else:
        ratio = min(1.0, max(0.0, distance_km / total_distance_km))
    elapsed_seconds = round(duration_seconds * ratio)
    return (departure_datetime + timedelta(seconds=elapsed_seconds)).isoformat()


def _build_checkpoint(
    route_id: str,
    sequence_number: int,
    lat: float,
    lng: float,
    distance_km: float,
    distance_miles: float,
    checkpoint_type: str,
    estimated_arrival_time: Optional[str],
) -> Dict[str, Any]:
    """Build a normalized checkpoint dictionary matching the Phase 3 contract."""
    return {
        "checkpoint_id": f"{route_id}_cp_{sequence_number:03d}",
        "route_id": route_id,
        "sequence_number": sequence_number,
        "latitude": round(lat, 6),
        "longitude": round(lng, 6),
        "distance_from_origin_miles": round(distance_miles, 2),
        "distance_from_origin_km": round(distance_km, 2),
        "checkpoint_type": checkpoint_type,
        "estimated_arrival_time": estimated_arrival_time,
    }


def generate_route_checkpoints(
    route_id: str,
    encoded_polyline: str,
    distance_meters: int,
    duration_seconds: int,
    interval_miles: int,
    departure_datetime: Optional[datetime] = None,
) -> Dict[str, Any]:
    """
    Generate evenly spaced checkpoints along an actual road route polyline.

    Walks decoded polyline segments by cumulative Haversine distance, interpolating
    exact checkpoint coordinates whenever a target interval falls within a segment.
    Always includes the START and DESTINATION endpoints without duplicates.
    """
    if interval_miles not in ALLOWED_INTERVAL_MILES:
        raise CheckpointGenerationError(
            "Interval must be one of 10, 25, or 50 miles.",
            status_code=400,
            error_code="INVALID_INTERVAL",
        )
    if distance_meters <= 0:
        raise CheckpointGenerationError(
            "Route distance must be greater than zero.",
            status_code=400,
            error_code="INVALID_ROUTE_DATA",
        )
    if duration_seconds <= 0:
        raise CheckpointGenerationError(
            "Route duration must be greater than zero.",
            status_code=400,
            error_code="INVALID_ROUTE_DATA",
        )

    coordinates = decode_encoded_polyline(encoded_polyline)
    interval_km = interval_miles * MILES_TO_KM

    # Compute cumulative Haversine distances along the decoded polyline.
    cumulative_km: List[float] = [0.0]
    for idx in range(1, len(coordinates)):
        prev_lat, prev_lng = coordinates[idx - 1]
        curr_lat, curr_lng = coordinates[idx]
        segment_km = haversine_distance_km(prev_lat, prev_lng, curr_lat, curr_lng)
        cumulative_km.append(cumulative_km[-1] + segment_km)

    total_polyline_km = cumulative_km[-1]
    if total_polyline_km <= 0.0:
        raise CheckpointGenerationError(
            "Decoded route polyline has zero total length.",
            status_code=400,
            error_code="INVALID_POLYLINE",
        )

    checkpoints: List[Dict[str, Any]] = []

    # START checkpoint (sequence_number 1, distance 0)
    start_lat, start_lng = coordinates[0]
    checkpoints.append(
        _build_checkpoint(
            route_id=route_id,
            sequence_number=1,
            lat=start_lat,
            lng=start_lng,
            distance_km=0.0,
            distance_miles=0.0,
            checkpoint_type="START",
            estimated_arrival_time=_estimate_arrival_iso(
                departure_datetime, duration_seconds, 0.0, total_polyline_km
            ),
        )
    )

    # INTERMEDIATE checkpoints at exact multiples of interval_miles along the road geometry.
    next_step = 1
    next_target_km = next_step * interval_km
    seg_index = 0
    num_segments = len(coordinates) - 1

    while seg_index < num_segments and next_target_km < total_polyline_km - DUPLICATE_EPSILON_KM:
        seg_start_km = cumulative_km[seg_index]
        seg_end_km = cumulative_km[seg_index + 1]
        seg_length_km = seg_end_km - seg_start_km

        if seg_length_km <= 0.0 or seg_end_km < next_target_km:
            seg_index += 1
            continue

        fraction = (next_target_km - seg_start_km) / seg_length_km
        interp_lat, interp_lng = interpolate_coordinate(
            coordinates[seg_index], coordinates[seg_index + 1], fraction
        )
        target_miles = float(next_step * interval_miles)

        checkpoints.append(
            _build_checkpoint(
                route_id=route_id,
                sequence_number=len(checkpoints) + 1,
                lat=interp_lat,
                lng=interp_lng,
                distance_km=next_target_km,
                distance_miles=target_miles,
                checkpoint_type="INTERMEDIATE",
                estimated_arrival_time=_estimate_arrival_iso(
                    departure_datetime, duration_seconds, next_target_km, total_polyline_km
                ),
            )
        )

        next_step += 1
        next_target_km = next_step * interval_km

    # DESTINATION checkpoint (final polyline coordinate, exact route ETA)
    end_lat, end_lng = coordinates[-1]
    total_distance_miles = total_polyline_km / MILES_TO_KM
    checkpoints.append(
        _build_checkpoint(
            route_id=route_id,
            sequence_number=len(checkpoints) + 1,
            lat=end_lat,
            lng=end_lng,
            distance_km=total_polyline_km,
            distance_miles=total_distance_miles,
            checkpoint_type="DESTINATION",
            estimated_arrival_time=_estimate_arrival_iso(
                departure_datetime, duration_seconds, total_polyline_km, total_polyline_km
            ),
        )
    )

    return {
        "route_id": route_id,
        "interval_miles": interval_miles,
        "total_distance_miles": round(total_distance_miles, 2),
        "total_distance_km": round(total_polyline_km, 2),
        "route_distance_meters": distance_meters,
        "duration_seconds": duration_seconds,
        "checkpoint_count": len(checkpoints),
        "checkpoints": checkpoints,
    }
