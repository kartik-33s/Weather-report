"""
Normalized weather retrieval and forecast-matching service.

Decouples checkpoint weather logic from WeatherAPI's raw schema, matches hourly
forecast entries using UTC epochs while preserving original timezone offsets,
caches responses per coordinate grid cell, and isolates per-checkpoint failures.
"""

from __future__ import annotations

from collections import Counter
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from django.conf import settings
from django.core.cache import cache

from apps.weather.services.weatherapi_client import (
    WeatherApiClientError,
    ensure_api_key,
    fetch_forecast,
)

DEFAULT_CACHE_TTL_SECONDS = 1800
DEFAULT_MAX_FORECAST_DAYS = 14
MAX_MATCH_DELTA_SECONDS = 3600


def _safe_float(value: Any) -> Optional[float]:
    """Convert numeric values to float, returning None when absent or invalid."""
    if value is None or isinstance(value, bool):
        return None
    try:
        return round(float(value), 2)
    except (TypeError, ValueError):
        return None


def _safe_int(value: Any) -> Optional[int]:
    """Convert numeric values to int, returning None when absent or invalid."""
    if value is None or isinstance(value, bool):
        return None
    try:
        return int(round(float(value)))
    except (TypeError, ValueError):
        return None


def _normalize_icon_url(raw_icon: Any) -> Optional[str]:
    """Ensure WeatherAPI protocol-relative icon URLs use HTTPS."""
    if not isinstance(raw_icon, str) or not raw_icon.strip():
        return None
    icon = raw_icon.strip()
    if icon.startswith("//"):
        return f"https:{icon}"
    return icon


def _cache_key(lat: float, lng: float, days: int) -> str:
    """Build a stable cache key rounded to ~1.1 km coordinate precision."""
    return f"weatherapi:v1:forecast:{round(lat, 2):.2f}:{round(lng, 2):.2f}:d{days}"


def _required_forecast_days(
    target_dt: datetime,
    now_utc: datetime,
    max_forecast_days: int,
) -> Tuple[Optional[int], Optional[str]]:
    """
    Determine required WeatherAPI forecast `days` parameter for target_dt.

    Returns (days, None) when inside the forecast horizon, or (None, reason)
    when the requested arrival time is outside forecast availability.
    """
    target_utc = target_dt.astimezone(timezone.utc)
    if target_utc < now_utc - timedelta(hours=1):
        return (
            None,
            "Forecast is not available because the estimated arrival time is in the past.",
        )

    day_delta = (target_utc.date() - now_utc.date()).days
    if day_delta < 0:
        day_delta = 0

    if day_delta >= max_forecast_days:
        return (
            None,
            f"Forecast is not available beyond the configured {max_forecast_days}-day forecast horizon.",
        )

    return (max(1, min(14, day_delta + 1)), None)


def match_forecast_hour(
    forecast_payload: Dict[str, Any],
    target_dt: datetime,
) -> Optional[Dict[str, Any]]:
    """
    Match the closest hourly forecast entry to target_dt within +/- 60 minutes.

    Uses Unix epoch comparison so timezone offsets (+05:30, -04:00, UTC, etc.)
    always align accurately without silently substituting current weather.
    """
    forecast_obj = forecast_payload.get("forecast")
    if not isinstance(forecast_obj, dict):
        return None
    forecast_days = forecast_obj.get("forecastday")
    if not isinstance(forecast_days, list):
        return None

    target_epoch = int(target_dt.timestamp())
    best_entry: Optional[Dict[str, Any]] = None
    best_delta: Optional[int] = None

    for day_entry in forecast_days:
        if not isinstance(day_entry, dict):
            continue
        hours = day_entry.get("hour")
        if not isinstance(hours, list):
            continue
        for hour_entry in hours:
            if not isinstance(hour_entry, dict):
                continue
            entry_epoch = hour_entry.get("time_epoch")
            if not isinstance(entry_epoch, (int, float)):
                continue
            delta = abs(int(entry_epoch) - target_epoch)
            if best_delta is None or delta < best_delta:
                best_delta = delta
                best_entry = hour_entry

    if best_entry is None or best_delta is None or best_delta > MAX_MATCH_DELTA_SECONDS:
        return None

    return best_entry


def normalize_hour_weather(
    hour_entry: Dict[str, Any],
    target_dt: datetime,
) -> Dict[str, Any]:
    """
    Normalize a raw WeatherAPI hourly object into the internal Phase 4 schema.

    Never fabricates missing rainfall, snowfall, or atmospheric fields; absent
    fields are explicitly serialized as None. Preserves target_dt's timezone offset.
    """
    condition = hour_entry.get("condition") if isinstance(hour_entry.get("condition"), dict) else {}
    condition_text_raw = condition.get("text")
    condition_text = (
        condition_text_raw.strip()
        if isinstance(condition_text_raw, str) and condition_text_raw.strip()
        else None
    )

    wind_dir_raw = hour_entry.get("wind_dir")
    wind_dir = (
        wind_dir_raw.strip()
        if isinstance(wind_dir_raw, str) and wind_dir_raw.strip()
        else None
    )

    is_day_raw = hour_entry.get("is_day")
    is_day: Optional[bool]
    if isinstance(is_day_raw, bool):
        is_day = is_day_raw
    elif isinstance(is_day_raw, int) and is_day_raw in {0, 1}:
        is_day = bool(is_day_raw)
    else:
        is_day = None

    entry_epoch = hour_entry.get("time_epoch")
    if isinstance(entry_epoch, (int, float)):
        weather_time = datetime.fromtimestamp(int(entry_epoch), tz=target_dt.tzinfo).isoformat()
    else:
        raw_time = hour_entry.get("time")
        weather_time = raw_time.strip() if isinstance(raw_time, str) and raw_time.strip() else None

    precip_mm = _safe_float(hour_entry.get("precip_mm"))
    snow_cm = _safe_float(hour_entry.get("snow_cm"))

    return {
        "temperature_c": _safe_float(hour_entry.get("temp_c")),
        "feelslike_c": _safe_float(hour_entry.get("feelslike_c")),
        "wind_mph": _safe_float(hour_entry.get("wind_mph")),
        "wind_kph": _safe_float(hour_entry.get("wind_kph")),
        "wind_degree": _safe_int(hour_entry.get("wind_degree")),
        "wind_dir": wind_dir,
        "precip_mm": precip_mm,
        "precip_in": _safe_float(hour_entry.get("precip_in")),
        "snow_cm": snow_cm,
        "chance_of_rain": _safe_int(hour_entry.get("chance_of_rain")),
        "chance_of_snow": _safe_int(hour_entry.get("chance_of_snow")),
        "humidity": _safe_int(hour_entry.get("humidity")),
        "cloud": _safe_int(hour_entry.get("cloud")),
        "vis_km": _safe_float(hour_entry.get("vis_km")),
        "gust_mph": _safe_float(hour_entry.get("gust_mph")),
        "condition_text": condition_text,
        "condition_icon": _normalize_icon_url(condition.get("icon")),
        "is_day": is_day,
        "weather_time": weather_time,
    }


def _build_weather_summary(checkpoint_results: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Aggregate a non-risk route weather overview from normalized checkpoint entries."""
    total = len(checkpoint_results)
    available_weather = [
        item["weather"]
        for item in checkpoint_results
        if item["weather_status"] == "available" and isinstance(item.get("weather"), dict)
    ]
    available_count = len(available_weather)
    unavailable_count = total - available_count

    wind_mph_values = [w["wind_mph"] for w in available_weather if w.get("wind_mph") is not None]
    wind_kph_values = [w["wind_kph"] for w in available_weather if w.get("wind_kph") is not None]
    precip_values = [w["precip_mm"] for w in available_weather if w.get("precip_mm") is not None]
    snow_values = [w["snow_cm"] for w in available_weather if w.get("snow_cm") is not None]
    conditions = [w["condition_text"] for w in available_weather if w.get("condition_text")]

    if not available_weather:
        overview = "Weather data is currently unavailable for this route."
    elif conditions:
        most_common_condition, _ = Counter(conditions).most_common(1)[0]
        overview = f"Mostly {most_common_condition.lower()} across {available_count} of {total} checkpoints."
    else:
        overview = f"Weather retrieved for {available_count} of {total} checkpoints."

    return {
        "total_checkpoints": total,
        "available": available_count,
        "unavailable": unavailable_count,
        "max_wind_mph": max(wind_mph_values) if wind_mph_values else None,
        "max_wind_kph": max(wind_kph_values) if wind_kph_values else None,
        "max_precip_mm": max(precip_values) if precip_values else None,
        "max_snow_cm": max(snow_values) if snow_values else None,
        "overview": overview,
    }


def _fetch_forecast_cached(
    lat: float,
    lng: float,
    days: int,
    local_cache: Dict[str, Dict[str, Any]],
    cache_ttl_seconds: int,
) -> Dict[str, Any]:
    """Fetch WeatherAPI forecast using in-request dedup + Django cache backend."""
    key = _cache_key(lat, lng, days)
    if key in local_cache:
        return local_cache[key]

    cached_payload = cache.get(key)
    if isinstance(cached_payload, dict):
        local_cache[key] = cached_payload
        return cached_payload

    payload = fetch_forecast(latitude=lat, longitude=lng, days=days)
    local_cache[key] = payload
    cache.set(key, payload, timeout=cache_ttl_seconds)
    return payload


def get_route_weather(
    route_id: str,
    checkpoints: List[Dict[str, Any]],
    now_utc: Optional[datetime] = None,
) -> Dict[str, Any]:
    """
    Retrieve normalized arrival-time weather for every checkpoint in a route.

    Pre-computes the maximum forecast `days` needed per rounded coordinate grid
    cell to avoid redundant upstream API requests. Fatal configuration/auth/quota
    errors propagate so the API returns an appropriate HTTP status code; single
    checkpoint forecast/network failures remain isolated to that checkpoint.
    """
    # Validate WEATHERAPI_KEY upfront so warm caches or unfetchable checkpoints
    # never bypass missing-key configuration errors (always returns 503).
    ensure_api_key()

    current_utc = now_utc.astimezone(timezone.utc) if now_utc else datetime.now(timezone.utc)
    max_forecast_days = max(
        1,
        min(14, int(getattr(settings, "WEATHERAPI_MAX_FORECAST_DAYS", DEFAULT_MAX_FORECAST_DAYS))),
    )
    cache_ttl_seconds = max(
        0,
        int(getattr(settings, "WEATHERAPI_CACHE_TTL_SECONDS", DEFAULT_CACHE_TTL_SECONDS)),
    )

    # First pass: plan required forecast horizon per coordinate grid cell to minimize calls.
    planned_days_by_cell: Dict[Tuple[float, float], int] = {}
    checkpoint_plans: List[Tuple[Dict[str, Any], Optional[int], Optional[str]]] = []

    for cp in checkpoints:
        arrival_dt: Optional[datetime] = cp.get("estimated_arrival_time")
        if arrival_dt is None:
            checkpoint_plans.append((cp, None, None))
            continue

        days_needed, unavailable_reason = _required_forecast_days(
            arrival_dt, current_utc, max_forecast_days
        )
        checkpoint_plans.append((cp, days_needed, unavailable_reason))
        if days_needed is not None:
            cell = (round(float(cp["latitude"]), 2), round(float(cp["longitude"]), 2))
            planned_days_by_cell[cell] = max(planned_days_by_cell.get(cell, 1), days_needed)

    local_cache: Dict[str, Dict[str, Any]] = {}
    results: List[Dict[str, Any]] = []

    for cp, days_needed, unavailable_reason in checkpoint_plans:
        arrival_dt = cp.get("estimated_arrival_time")
        base_entry: Dict[str, Any] = {
            "checkpoint_id": cp["checkpoint_id"],
            "latitude": cp["latitude"],
            "longitude": cp["longitude"],
            "distance_from_start_miles": cp["distance_from_start_miles"],
            "estimated_arrival_time": arrival_dt.isoformat() if isinstance(arrival_dt, datetime) else None,
        }

        if arrival_dt is None:
            results.append(
                {
                    **base_entry,
                    "weather_status": "arrival_time_missing",
                    "weather": None,
                    "message": "Departure date and time are required to fetch arrival-time weather.",
                }
            )
            continue

        if days_needed is None:
            results.append(
                {
                    **base_entry,
                    "weather_status": "forecast_unavailable",
                    "weather": None,
                    "message": unavailable_reason or "Forecast is not available for the requested arrival time.",
                }
            )
            continue

        cell = (round(float(cp["latitude"]), 2), round(float(cp["longitude"]), 2))
        request_days = planned_days_by_cell.get(cell, days_needed)

        try:
            payload = _fetch_forecast_cached(
                lat=float(cp["latitude"]),
                lng=float(cp["longitude"]),
                days=request_days,
                local_cache=local_cache,
                cache_ttl_seconds=cache_ttl_seconds,
            )
        except WeatherApiClientError as exc:
            if exc.is_fatal:
                raise
            results.append(
                {
                    **base_entry,
                    "weather_status": "api_error",
                    "weather": None,
                    "message": exc.message,
                }
            )
            continue

        matched_hour = match_forecast_hour(payload, arrival_dt)
        if matched_hour is None:
            results.append(
                {
                    **base_entry,
                    "weather_status": "forecast_unavailable",
                    "weather": None,
                    "message": "WeatherAPI did not return a forecast entry matching the estimated arrival time.",
                }
            )
            continue

        results.append(
            {
                **base_entry,
                "weather_status": "available",
                "weather": normalize_hour_weather(matched_hour, arrival_dt),
                "message": None,
            }
        )

    return {
        "route_id": route_id,
        "weather_summary": _build_weather_summary(results),
        "checkpoints": results,
    }
