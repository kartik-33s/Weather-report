"""
Google Routes API service.

Calls https://routes.googleapis.com/directions/v2:computeRoutes from the backend
only so GOOGLE_MAPS_API_KEY is never exposed to browser clients or API payloads.

Note: Google Routes API's standard DRIVE travel mode does not enforce commercial
truck height, width, weight, axle, or restricted-road limits.
"""

from __future__ import annotations

import json
import logging
import urllib.error
import urllib.request
from typing import Any, Dict, List

from django.conf import settings

logger = logging.getLogger(__name__)

GOOGLE_ROUTES_ENDPOINT = "https://routes.googleapis.com/directions/v2:computeRoutes"
GOOGLE_ROUTES_TIMEOUT_SECONDS = 12
MAX_ROUTES = 3

# Minimal field mask containing only the data required for Phase 2 route comparison and rendering.
GOOGLE_ROUTES_FIELD_MASK = ",".join(
    [
        "routes.routeLabels",
        "routes.description",
        "routes.distanceMeters",
        "routes.duration",
        "routes.polyline.encodedPolyline",
        "routes.legs.distanceMeters",
        "routes.legs.duration",
        "routes.legs.startLocation",
        "routes.legs.endLocation",
    ]
)


class GoogleRoutesServiceError(Exception):
    """Raised when route computation fails with a safe client-facing message and HTTP status."""

    def __init__(self, message: str, status_code: int = 502, error_code: str = "ROUTES_API_ERROR"):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.error_code = error_code


def parse_duration_seconds(duration_value: str | None) -> int:
    """Parse a Google Routes duration string (e.g. '18000s' or '18000.5s') into integer seconds."""
    if not duration_value or not isinstance(duration_value, str):
        return 0
    cleaned = duration_value.strip().rstrip("s")
    try:
        return max(0, int(round(float(cleaned))))
    except ValueError:
        return 0


def format_distance_text(distance_meters: int) -> str:
    """Format meters into a readable metric distance string."""
    if distance_meters < 1000:
        return f"{distance_meters} m"
    kilometers = distance_meters / 1000.0
    if kilometers >= 100:
        return f"{round(kilometers)} km"
    return f"{kilometers:.1f} km"


def format_duration_text(duration_seconds: int) -> str:
    """Format integer seconds into a concise hours/minutes string."""
    if duration_seconds < 60:
        return "Less than 1 min"
    total_minutes = int(round(duration_seconds / 60))
    hours, minutes = divmod(total_minutes, 60)
    if hours == 0:
        return f"{minutes} min"
    if minutes == 0:
        return f"{hours} hr" if hours == 1 else f"{hours} hrs"
    hour_label = "hr" if hours == 1 else "hrs"
    return f"{hours} {hour_label} {minutes} min"


def _extract_lat_lng(location_obj: Dict[str, Any] | None) -> Dict[str, float] | None:
    """Extract {lat, lng} from a Google Routes location payload if present."""
    if not isinstance(location_obj, dict):
        return None
    lat_lng = location_obj.get("latLng")
    if not isinstance(lat_lng, dict):
        return None
    latitude = lat_lng.get("latitude")
    longitude = lat_lng.get("longitude")
    if isinstance(latitude, (int, float)) and isinstance(longitude, (int, float)):
        return {"lat": float(latitude), "lng": float(longitude)}
    return None


def normalize_routes(raw_routes: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Normalize up to MAX_ROUTES Google Routes API items into the Phase 2 API contract."""
    normalized: List[Dict[str, Any]] = []

    for index, route in enumerate(raw_routes[:MAX_ROUTES], start=1):
        distance_meters = int(route.get("distanceMeters") or 0)
        duration_seconds = parse_duration_seconds(route.get("duration"))
        polyline_obj = route.get("polyline") if isinstance(route.get("polyline"), dict) else {}
        encoded_polyline = str(polyline_obj.get("encodedPolyline") or "")
        legs = route.get("legs") if isinstance(route.get("legs"), list) else []

        origin_location = None
        destination_location = None
        if legs:
            first_leg = legs[0] if isinstance(legs[0], dict) else {}
            last_leg = legs[-1] if isinstance(legs[-1], dict) else {}
            origin_location = _extract_lat_lng(first_leg.get("startLocation"))
            destination_location = _extract_lat_lng(last_leg.get("endLocation"))

        description = str(route.get("description") or "").strip()
        summary = description if description else f"Route option {index}"
        route_labels = route.get("routeLabels") if isinstance(route.get("routeLabels"), list) else []

        normalized.append(
            {
                "route_id": f"route_{index}",
                "distance_meters": distance_meters,
                "duration_seconds": duration_seconds,
                "distance_text": format_distance_text(distance_meters),
                "duration_text": format_duration_text(duration_seconds),
                "encoded_polyline": encoded_polyline,
                "summary": summary,
                "route_labels": [str(label) for label in route_labels],
                "origin_location": origin_location,
                "destination_location": destination_location,
            }
        )

    return normalized


def _parse_google_error(status_code: int, raw_body: bytes) -> GoogleRoutesServiceError:
    """Translate Google Routes API HTTP errors into safe, actionable client errors without key leaks."""
    provider_status = ""
    try:
        parsed = json.loads(raw_body.decode("utf-8"))
        error_obj = parsed.get("error") if isinstance(parsed, dict) else None
        if isinstance(error_obj, dict):
            provider_status = str(error_obj.get("status") or "")
    except (UnicodeDecodeError, ValueError):
        provider_status = ""

    # Never log or return raw API keys; log only status metadata for server diagnostics.
    logger.warning(
        "Google Routes API returned HTTP %s (status=%s)",
        status_code,
        provider_status or "UNKNOWN",
    )

    if status_code == 429 or provider_status == "RESOURCE_EXHAUSTED":
        return GoogleRoutesServiceError(
            "Google Routes API quota limit reached. Please wait and try again.",
            status_code=429,
            error_code="RESOURCE_EXHAUSTED",
        )
    if status_code == 403 or provider_status == "PERMISSION_DENIED":
        return GoogleRoutesServiceError(
            "Google Routes API access denied. Verify Routes API is enabled and key restrictions allow server requests.",
            status_code=403,
            error_code="PERMISSION_DENIED",
        )
    if status_code == 400 or provider_status == "INVALID_ARGUMENT":
        return GoogleRoutesServiceError(
            "Invalid origin or destination supplied. Check both locations and try again.",
            status_code=400,
            error_code="INVALID_ARGUMENT",
        )

    return GoogleRoutesServiceError(
        "Google Routes API is temporarily unavailable. Please try again shortly.",
        status_code=502,
        error_code="UPSTREAM_ERROR",
    )


def _build_waypoint(address: str, location: Dict[str, float] | None = None) -> Dict[str, Any]:
    """Build a Google Routes API v2 waypoint using exact lat/lng when provided."""
    if (
        isinstance(location, dict)
        and isinstance(location.get("lat"), (int, float))
        and isinstance(location.get("lng"), (int, float))
    ):
        return {
            "location": {
                "latLng": {
                    "latitude": float(location["lat"]),
                    "longitude": float(location["lng"]),
                }
            }
        }
    return {"address": address.strip()}


def compute_routes(
    origin: str,
    destination: str,
    origin_location: Dict[str, float] | None = None,
    destination_location: Dict[str, float] | None = None,
) -> List[Dict[str, Any]]:
    """
    Request driving route alternatives from Google Routes API.

    Halts immediately on 400, 403, and 429 responses without automatic retries.
    """
    api_key = getattr(settings, "GOOGLE_MAPS_API_KEY", "").strip()
    if not api_key:
        raise GoogleRoutesServiceError(
            "GOOGLE_MAPS_API_KEY is not configured on the backend server. Set it in backend/.env.",
            status_code=503,
            error_code="API_KEY_MISSING",
        )

    payload = {
        "origin": _build_waypoint(origin, origin_location),
        "destination": _build_waypoint(destination, destination_location),
        "travelMode": "DRIVE",
        "routingPreference": "TRAFFIC_AWARE",
        "computeAlternativeRoutes": True,
        "units": "METRIC",
    }

    request = urllib.request.Request(
        GOOGLE_ROUTES_ENDPOINT,
        data=json.dumps(payload).encode("utf-8"),
        method="POST",
        headers={
            "Content-Type": "application/json",
            "X-Goog-Api-Key": api_key,
            "X-Goog-FieldMask": GOOGLE_ROUTES_FIELD_MASK,
            "X-Goog-Maps-Solution-ID": "gmp_mcp_codeassist_v1_aistudio",
        },
    )

    timeout_seconds = float(
        getattr(settings, "GOOGLE_ROUTES_TIMEOUT_SECONDS", GOOGLE_ROUTES_TIMEOUT_SECONDS)
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout_seconds) as response:
            raw_data = response.read().decode("utf-8")
    except urllib.error.HTTPError as exc:
        raise _parse_google_error(exc.code, exc.read()) from exc
    except TimeoutError as exc:
        logger.warning("Google Routes API request timed out.")
        raise GoogleRoutesServiceError(
            "Route calculation timed out. Please try again.",
            status_code=504,
            error_code="TIMEOUT",
        ) from exc
    except urllib.error.URLError as exc:
        if isinstance(exc.reason, TimeoutError):
            logger.warning("Google Routes API request timed out.")
            raise GoogleRoutesServiceError(
                "Route calculation timed out. Please try again.",
                status_code=504,
                error_code="TIMEOUT",
            ) from exc
        logger.warning("Google Routes API network error: %s", exc.reason)
        raise GoogleRoutesServiceError(
            "Unable to reach Google Routes API. Check server network connectivity.",
            status_code=503,
            error_code="SERVICE_UNAVAILABLE",
        ) from exc

    try:
        parsed_response = json.loads(raw_data)
    except ValueError as exc:
        logger.warning("Google Routes API returned invalid JSON.")
        raise GoogleRoutesServiceError(
            "Received an invalid response from Google Routes API.",
            status_code=502,
            error_code="INVALID_RESPONSE",
        ) from exc

    raw_routes = parsed_response.get("routes") if isinstance(parsed_response, dict) else None
    if not isinstance(raw_routes, list):
        return []

    return normalize_routes(raw_routes)
