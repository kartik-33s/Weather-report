"""
Normalized weather retrieval and forecast-matching service.

Decouples checkpoint weather logic from WeatherAPI's raw schema, matches hourly
forecast entries using UTC epochs while preserving original timezone offsets,
caches responses per coordinate grid cell, and isolates per-checkpoint failures.
"""

from __future__ import annotations

from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
import logging
import threading
import time
from typing import Any, Dict, List, Optional, Tuple

from django.conf import settings
from django.core.cache import cache

from apps.weather.services.weatherapi_client import (
    WeatherApiClientError,
    ensure_api_key,
    fetch_forecast,
)

logger = logging.getLogger(__name__)

DEFAULT_CACHE_TTL_SECONDS = 1800
DEFAULT_MAX_FORECAST_DAYS = 14
DEFAULT_GRID_PRECISION = 1  # ~11 km grid cell reduces redundant highway calls
DEFAULT_MAX_WORKERS = 6
MAX_MATCH_DELTA_SECONDS = 3600
MIN_FORECAST_OFFSET_HOURS = 0
MAX_FORECAST_OFFSET_HOURS = 48

# Singleflight registry to coalesce concurrent upstream fetches for the same cell+days key.
_inflight_lock = threading.Lock()
_inflight_events: Dict[str, threading.Event] = {}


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


def _get_grid_precision() -> int:
    """Return configured coordinate rounding decimals clamped to [0, 3]."""
    raw = getattr(settings, "WEATHERAPI_GRID_PRECISION", DEFAULT_GRID_PRECISION)
    try:
        return max(0, min(3, int(raw)))
    except (TypeError, ValueError):
        return DEFAULT_GRID_PRECISION


def _get_max_workers() -> int:
    """Return bounded concurrency limit for WeatherAPI upstream fetches."""
    raw = getattr(settings, "WEATHERAPI_MAX_WORKERS", DEFAULT_MAX_WORKERS)
    try:
        return max(1, min(10, int(raw)))
    except (TypeError, ValueError):
        return DEFAULT_MAX_WORKERS


def _grid_cell(lat: float, lng: float, precision: Optional[int] = None) -> Tuple[float, float]:
    """Round coordinates to the configured WeatherAPI grid cell."""
    digits = _get_grid_precision() if precision is None else precision
    return (round(float(lat), digits), round(float(lng), digits))


def _cache_key(lat: float, lng: float, days: int, precision: Optional[int] = None) -> str:
    """Build a stable cache key aligned to the configured coordinate grid precision."""
    digits = _get_grid_precision() if precision is None else precision
    cell_lat, cell_lng = _grid_cell(lat, lng, precision=digits)
    return f"weatherapi:v1:p{digits}:forecast:{cell_lat:.{digits}f}:{cell_lng:.{digits}f}:d{days}"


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


def _lookup_cached_forecast(
    lat: float,
    lng: float,
    min_days: int,
    local_cache: Dict[str, Dict[str, Any]],
    precision: Optional[int] = None,
) -> Optional[Dict[str, Any]]:
    """
    Reuse a cached WeatherAPI forecast covering at least `min_days` for the cell.

    Allows moving the 0-48h slider or switching hours without issuing redundant
    upstream requests when a sufficient multi-day payload is already cached.
    """
    for candidate_days in range(min_days, 15):
        key = _cache_key(lat, lng, candidate_days, precision=precision)
        if key in local_cache:
            return local_cache[key]
        cached_payload = cache.get(key)
        if isinstance(cached_payload, dict):
            local_cache[key] = cached_payload
            return cached_payload
    return None


def _fetch_forecast_cached(
    lat: float,
    lng: float,
    days: int,
    local_cache: Dict[str, Dict[str, Any]],
    cache_ttl_seconds: int,
    precision: Optional[int] = None,
) -> Tuple[Dict[str, Any], bool]:
    """
    Fetch WeatherAPI forecast using in-request dedup, Django cache, and singleflight coalescing.

    Returns (payload, was_cache_hit).
    """
    cached_payload = _lookup_cached_forecast(lat, lng, days, local_cache, precision=precision)
    if cached_payload is not None:
        return cached_payload, True

    key = _cache_key(lat, lng, days, precision=precision)
    is_leader = False
    with _inflight_lock:
        existing_event = _inflight_events.get(key)
        if existing_event is None:
            existing_event = threading.Event()
            _inflight_events[key] = existing_event
            is_leader = True

    if not is_leader:
        existing_event.wait(timeout=30.0)
        cached_after_wait = _lookup_cached_forecast(lat, lng, days, local_cache, precision=precision)
        if cached_after_wait is not None:
            return cached_after_wait, True

    try:
        payload = fetch_forecast(latitude=lat, longitude=lng, days=days)
        local_cache[key] = payload
        cache.set(key, payload, timeout=cache_ttl_seconds)
        return payload, False
    finally:
        if is_leader:
            with _inflight_lock:
                event = _inflight_events.pop(key, None)
                if event is not None:
                    event.set()


def _prefetch_cells_concurrently(
    tasks: Dict[Tuple[float, float], Tuple[float, float, int]],
    local_cache: Dict[str, Dict[str, Any]],
    cache_ttl_seconds: int,
    precision: int,
    max_workers: int,
) -> Tuple[Dict[Tuple[float, float], Dict[str, Any]], Dict[Tuple[float, float], WeatherApiClientError], int, int]:
    """
    Resolve unique coordinate grid cells concurrently with bounded workers.

    Aborts scheduling further cells immediately if a fatal error (invalid key,
    access denied, or 429 rate limit) occurs so quota is not wasted.
    """
    payloads: Dict[Tuple[float, float], Dict[str, Any]] = {}
    errors: Dict[Tuple[float, float], WeatherApiClientError] = {}
    cache_hits = 0
    upstream_calls = 0
    missing_cells: List[Tuple[Tuple[float, float], float, float, int]] = []

    for cell, (lat, lng, req_days) in tasks.items():
        cached_payload = _lookup_cached_forecast(lat, lng, req_days, local_cache, precision=precision)
        if cached_payload is not None:
            payloads[cell] = cached_payload
            cache_hits += 1
        else:
            missing_cells.append((cell, lat, lng, req_days))

    if not missing_cells:
        return payloads, errors, cache_hits, upstream_calls

    worker_count = min(max_workers, len(missing_cells))
    if worker_count <= 1:
        for cell, lat, lng, req_days in missing_cells:
            try:
                payload, was_hit = _fetch_forecast_cached(
                    lat=lat,
                    lng=lng,
                    days=req_days,
                    local_cache=local_cache,
                    cache_ttl_seconds=cache_ttl_seconds,
                    precision=precision,
                )
                payloads[cell] = payload
                if was_hit:
                    cache_hits += 1
                else:
                    upstream_calls += 1
            except WeatherApiClientError as exc:
                if exc.is_fatal:
                    raise
                errors[cell] = exc
        return payloads, errors, cache_hits, upstream_calls

    fatal_error: Optional[WeatherApiClientError] = None
    with ThreadPoolExecutor(max_workers=worker_count) as executor:
        future_to_cell = {
            executor.submit(
                _fetch_forecast_cached,
                lat,
                lng,
                req_days,
                {},
                cache_ttl_seconds,
                precision,
            ): (cell, lat, lng, req_days)
            for cell, lat, lng, req_days in missing_cells
        }
        for future in as_completed(future_to_cell):
            cell, lat, lng, req_days = future_to_cell[future]
            try:
                payload, was_hit = future.result()
                payloads[cell] = payload
                local_cache[_cache_key(lat, lng, req_days, precision=precision)] = payload
                if was_hit:
                    cache_hits += 1
                else:
                    upstream_calls += 1
            except WeatherApiClientError as exc:
                if exc.is_fatal:
                    if fatal_error is None:
                        fatal_error = exc
                    for pending in future_to_cell:
                        pending.cancel()
                else:
                    errors[cell] = exc

    if fatal_error is not None:
        raise fatal_error

    return payloads, errors, cache_hits, upstream_calls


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

    started = time.monotonic()
    precision = _get_grid_precision()
    max_workers = _get_max_workers()

    # First pass: plan required forecast horizon per coordinate grid cell to minimize calls.
    planned_days_by_cell: Dict[Tuple[float, float], int] = {}
    representative_coords_by_cell: Dict[Tuple[float, float], Tuple[float, float]] = {}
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
            lat = float(cp["latitude"])
            lng = float(cp["longitude"])
            cell = _grid_cell(lat, lng, precision=precision)
            planned_days_by_cell[cell] = max(planned_days_by_cell.get(cell, 1), days_needed)
            representative_coords_by_cell.setdefault(cell, (lat, lng))

    local_cache: Dict[str, Dict[str, Any]] = {}
    cell_tasks: Dict[Tuple[float, float], Tuple[float, float, int]] = {
        cell: (
            representative_coords_by_cell[cell][0],
            representative_coords_by_cell[cell][1],
            req_days,
        )
        for cell, req_days in planned_days_by_cell.items()
    }
    payloads_by_cell, errors_by_cell, cache_hits, upstream_calls = _prefetch_cells_concurrently(
        tasks=cell_tasks,
        local_cache=local_cache,
        cache_ttl_seconds=cache_ttl_seconds,
        precision=precision,
        max_workers=max_workers,
    )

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

        cell = _grid_cell(float(cp["latitude"]), float(cp["longitude"]), precision=precision)
        cell_error = errors_by_cell.get(cell)
        if cell_error is not None:
            results.append(
                {
                    **base_entry,
                    "weather_status": "api_error",
                    "weather": None,
                    "message": cell_error.message,
                }
            )
            continue

        payload = payloads_by_cell.get(cell)
        matched_hour = match_forecast_hour(payload, arrival_dt) if isinstance(payload, dict) else None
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

    elapsed_ms = int((time.monotonic() - started) * 1000)
    logger.info(
        "Route weather resolved (route_id=%s, checkpoints=%s, unique_cells=%s, cache_hits=%s, upstream_calls=%s, elapsed_ms=%s)",
        route_id,
        len(checkpoints),
        len(cell_tasks),
        cache_hits,
        upstream_calls,
        elapsed_ms,
    )

    return {
        "route_id": route_id,
        "weather_summary": _build_weather_summary(results),
        "checkpoints": results,
    }


def get_route_forecast(
    route_id: str,
    checkpoints: List[Dict[str, Any]],
    departure_datetime: datetime,
    forecast_offset_hours: int,
    now_utc: Optional[datetime] = None,
) -> Dict[str, Any]:
    """
    Retrieve normalized weather for every checkpoint at departure_datetime + offset.

    Keeps the Phase 7 forecast timeline separate from checkpoint arrival ETAs,
    preserves departure_datetime's original timezone offset, matches hourly entries
    via UTC epoch, and prefetches up to the 48-hour slider horizon (when within
    provider limits) so subsequent slider changes reuse cached responses.
    """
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

    if (
        isinstance(forecast_offset_hours, bool)
        or not isinstance(forecast_offset_hours, int)
        or forecast_offset_hours < MIN_FORECAST_OFFSET_HOURS
        or forecast_offset_hours > MAX_FORECAST_OFFSET_HOURS
    ):
        raise ValueError(
            f"forecast_offset_hours must be an integer between {MIN_FORECAST_OFFSET_HOURS} and {MAX_FORECAST_OFFSET_HOURS}."
        )

    forecast_target_dt = departure_datetime + timedelta(hours=forecast_offset_hours)
    days_needed, unavailable_reason = _required_forecast_days(
        forecast_target_dt, current_utc, max_forecast_days
    )

    # Plan a prefetch horizon covering up to +48h from departure when within max_forecast_days
    # so moving the slider from 0h to 48h reuses the same cached forecast payload.
    prefetch_days = days_needed
    if days_needed is not None:
        max_slider_dt = departure_datetime + timedelta(hours=MAX_FORECAST_OFFSET_HOURS)
        slider_days, _ = _required_forecast_days(max_slider_dt, current_utc, max_forecast_days)
        if slider_days is not None:
            prefetch_days = max(days_needed, slider_days)
        else:
            max_possible_delta = (max_slider_dt.astimezone(timezone.utc).date() - current_utc.date()).days
            if max_possible_delta >= 0:
                prefetch_days = max(days_needed, min(max_forecast_days, max_possible_delta + 1))

    started = time.monotonic()
    precision = _get_grid_precision()
    max_workers = _get_max_workers()

    local_cache: Dict[str, Dict[str, Any]] = {}
    results: List[Dict[str, Any]] = []
    cache_hits = 0
    upstream_calls = 0

    payloads_by_cell: Dict[Tuple[float, float], Dict[str, Any]] = {}
    errors_by_cell: Dict[Tuple[float, float], WeatherApiClientError] = {}

    if days_needed is not None and prefetch_days is not None:
        cell_tasks: Dict[Tuple[float, float], Tuple[float, float, int]] = {}
        for cp in checkpoints:
            lat = float(cp["latitude"])
            lng = float(cp["longitude"])
            cell = _grid_cell(lat, lng, precision=precision)
            cell_tasks.setdefault(cell, (lat, lng, prefetch_days))

        payloads_by_cell, errors_by_cell, cell_hits, upstream_calls = _prefetch_cells_concurrently(
            tasks=cell_tasks,
            local_cache=local_cache,
            cache_ttl_seconds=cache_ttl_seconds,
            precision=precision,
            max_workers=max_workers,
        )
        # Count per-checkpoint cache hits (including checkpoints sharing a newly fetched cell).
        reused_within_request = len(checkpoints) - len(cell_tasks)
        cache_hits = cell_hits + max(0, reused_within_request)

    for cp in checkpoints:
        arrival_dt: Optional[datetime] = cp.get("estimated_arrival_time")
        base_entry: Dict[str, Any] = {
            "checkpoint_id": cp["checkpoint_id"],
            "latitude": cp["latitude"],
            "longitude": cp["longitude"],
            "distance_from_start_miles": cp["distance_from_start_miles"],
            "estimated_arrival_time": arrival_dt.isoformat() if isinstance(arrival_dt, datetime) else None,
            "forecast_time": forecast_target_dt.isoformat(),
        }

        if days_needed is None or prefetch_days is None:
            results.append(
                {
                    **base_entry,
                    "weather_status": "forecast_unavailable",
                    "weather": None,
                    "message": unavailable_reason
                    or "Forecast is not available for the selected forecast time.",
                }
            )
            continue

        cell = _grid_cell(float(cp["latitude"]), float(cp["longitude"]), precision=precision)
        cell_error = errors_by_cell.get(cell)
        if cell_error is not None:
            results.append(
                {
                    **base_entry,
                    "weather_status": "api_error",
                    "weather": None,
                    "message": cell_error.message,
                }
            )
            continue

        payload = payloads_by_cell.get(cell)
        matched_hour = match_forecast_hour(payload, forecast_target_dt) if isinstance(payload, dict) else None
        if matched_hour is None:
            results.append(
                {
                    **base_entry,
                    "weather_status": "forecast_unavailable",
                    "weather": None,
                    "message": "Forecast Unavailable: provider did not return an hourly entry for the selected forecast time.",
                }
            )
            continue

        results.append(
            {
                **base_entry,
                "weather_status": "available",
                "weather": normalize_hour_weather(matched_hour, forecast_target_dt),
                "message": None,
            }
        )

    elapsed_ms = int((time.monotonic() - started) * 1000)
    logger.info(
        "Route forecast resolved (route_id=%s, offset_h=%s, checkpoints=%s, cache_hits=%s, upstream_calls=%s, elapsed_ms=%s)",
        route_id,
        forecast_offset_hours,
        len(checkpoints),
        cache_hits,
        upstream_calls,
        elapsed_ms,
    )

    return {
        "route_id": route_id,
        "departure_datetime": departure_datetime.isoformat(),
        "forecast_offset_hours": forecast_offset_hours,
        "forecast_time": forecast_target_dt.isoformat(),
        "cache_hits": cache_hits,
        "upstream_calls": upstream_calls,
        "weather_summary": _build_weather_summary(results),
        "checkpoints": results,
    }
