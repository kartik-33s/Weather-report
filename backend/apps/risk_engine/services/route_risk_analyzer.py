"""
Route- and checkpoint-level weather risk orchestration service (Phase 5).

Consumes normalized Phase 4 weather data without making any external API calls.
Never fabricates missing measurements and never treats unavailable weather as Low risk.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional, Tuple

from apps.risk_engine.services.load_risk_rules import apply_load_risk_rules
from apps.risk_engine.services.risk_calculator import (
    RiskLevel,
    calculate_rain_risk,
    calculate_snow_risk,
    calculate_wind_risk,
    convert_cm_to_inches,
    convert_kph_to_mph,
    convert_mm_to_inches,
)

DISTANCE_EXPOSURE_NOTE = (
    "Estimated risk-exposure distance allocated across route checkpoints using "
    "midpoint segments derived from actual checkpoint distances."
)

RISK_SLUG_BY_LEVEL: Dict[RiskLevel, str] = {
    RiskLevel.LOW: "low",
    RiskLevel.MODERATE: "moderate",
    RiskLevel.HIGH: "high",
    RiskLevel.SEVERE: "severe",
    RiskLevel.NO_TRAVEL: "no_travel",
}

RISK_LEVEL_BY_SLUG: Dict[str, RiskLevel] = {v: k for k, v in RISK_SLUG_BY_LEVEL.items()}


def _as_optional_float(value: Any) -> Optional[float]:
    """Return float without rounding when numeric and finite, else None."""
    if value is None or isinstance(value, bool):
        return None
    try:
        numeric = float(value)
    except (TypeError, ValueError):
        return None
    if numeric != numeric or numeric in (float("inf"), float("-inf")):
        return None
    return numeric


def _extract_measurements(
    weather: Optional[Dict[str, Any]],
) -> Tuple[Optional[float], Optional[float], Optional[float]]:
    """
    Extract (wind_mph, precip_in_per_hour, snowfall_in_per_hour) without rounding.

    Converts units only when the source unit is explicitly known:
      - wind_kph -> mph (1 mi = 1.609344 km)
      - precip_mm -> in/hr (1 in = 25.4 mm)
      - snow_cm -> in/hr (1 in = 2.54 cm)
    Never infers snowfall or rainfall from condition_text.
    """
    if not isinstance(weather, dict):
        return (None, None, None)

    wind_mph = _as_optional_float(weather.get("wind_mph"))
    if wind_mph is None:
        wind_kph = _as_optional_float(weather.get("wind_kph"))
        wind_mph = convert_kph_to_mph(wind_kph)

    precip_in = _as_optional_float(weather.get("precip_in"))
    if precip_in is None:
        precip_mm = _as_optional_float(weather.get("precip_mm"))
        precip_in = convert_mm_to_inches(precip_mm)

    snowfall_in = _as_optional_float(weather.get("snowfall_in_per_hour"))
    if snowfall_in is None:
        snow_cm = _as_optional_float(weather.get("snow_cm"))
        snowfall_in = convert_cm_to_inches(snow_cm)

    return (wind_mph, precip_in, snowfall_in)


def _format_unavailable_reason(weather_status: str, message: Optional[str]) -> str:
    """Produce a clear explanation when weather data cannot support risk scoring."""
    if message and message.strip():
        return message.strip()
    if weather_status == "arrival_time_missing":
        return "Weather risk unavailable because checkpoint estimated arrival time is missing."
    if weather_status == "api_error":
        return "Weather risk unavailable because the weather forecast request failed."
    if weather_status == "configuration_error":
        return "Weather risk unavailable because WeatherAPI is not configured."
    return "Weather risk unavailable because forecast weather data was not available for this checkpoint."


def _compute_midpoint_segment_miles(checkpoints: List[Dict[str, Any]]) -> Dict[str, float]:
    """
    Allocate estimated risk-exposure distance (miles) to each checkpoint using
    midpoint boundaries along actual checkpoint distances.

    Guarantees the sum of all segments equals the exact span from first to last
    checkpoint even when the final segment is shorter than the configured interval.
    """
    if not checkpoints:
        return {}

    valid_points: List[Tuple[str, float]] = []
    for cp in checkpoints:
        dist = _as_optional_float(cp.get("distance_from_start_miles"))
        if dist is not None and dist >= 0:
            valid_points.append((str(cp["checkpoint_id"]), dist))

    if not valid_points:
        return {}

    valid_points.sort(key=lambda item: item[1])
    if len(valid_points) == 1:
        return {valid_points[0][0]: 0.0}

    segments: Dict[str, float] = {}
    count = len(valid_points)
    for idx, (cp_id, dist) in enumerate(valid_points):
        left = valid_points[0][1] if idx == 0 else (valid_points[idx - 1][1] + dist) / 2.0
        right = dist if idx == count - 1 else (dist + valid_points[idx + 1][1]) / 2.0
        segments[cp_id] = max(0.0, right - left)

    return segments


def calculate_checkpoint_risk(
    checkpoint: Dict[str, Any],
    load_weight_lbs: float,
) -> Dict[str, Any]:
    """
    Calculate explainable weather and load-adjusted risk for a single checkpoint.

    Returns:
      - risk_status: "assessed" | "partial" | "unavailable"
      - wind_risk / rain_risk / snow_risk / load_adjustment / final_risk
      - reasons: human-readable explanations
      - missing_measurements: list of unavailable required measurement names
    """
    checkpoint_id = str(checkpoint["checkpoint_id"])
    weather_status = str(checkpoint.get("weather_status") or "forecast_unavailable").strip()
    weather = checkpoint.get("weather") if isinstance(checkpoint.get("weather"), dict) else None
    upstream_message = checkpoint.get("message") if isinstance(checkpoint.get("message"), str) else None

    wind_mph, precip_in, snowfall_in = _extract_measurements(weather)

    if weather_status != "available" or weather is None:
        return {
            "checkpoint_id": checkpoint_id,
            "distance_from_start_miles": _as_optional_float(checkpoint.get("distance_from_start_miles")),
            "estimated_arrival_time": checkpoint.get("estimated_arrival_time"),
            "risk_status": "unavailable",
            "wind_risk": None,
            "rain_risk": None,
            "snow_risk": None,
            "load_adjustment": None,
            "final_risk": None,
            "measurements": {
                "wind_mph": None,
                "precip_in": None,
                "snowfall_in_per_hour": None,
            },
            "reasons": [_format_unavailable_reason(weather_status, upstream_message)],
            "missing_measurements": ["wind_mph", "precip_in", "snowfall_in_per_hour"],
        }

    missing_measurements: List[str] = []
    if wind_mph is None:
        missing_measurements.append("wind_mph")
    if precip_in is None:
        missing_measurements.append("precip_in")
    if snowfall_in is None:
        missing_measurements.append("snowfall_in_per_hour")

    if len(missing_measurements) == 3:
        return {
            "checkpoint_id": checkpoint_id,
            "distance_from_start_miles": _as_optional_float(checkpoint.get("distance_from_start_miles")),
            "estimated_arrival_time": checkpoint.get("estimated_arrival_time"),
            "risk_status": "unavailable",
            "wind_risk": None,
            "rain_risk": None,
            "snow_risk": None,
            "load_adjustment": None,
            "final_risk": None,
            "measurements": {
                "wind_mph": None,
                "precip_in": None,
                "snowfall_in_per_hour": None,
            },
            "reasons": [
                "Weather risk unavailable because wind, rainfall, and snowfall measurements were all missing."
            ],
            "missing_measurements": missing_measurements,
        }

    wind_risk = calculate_wind_risk(wind_mph)
    rain_risk = calculate_rain_risk(precip_in)
    snow_risk = calculate_snow_risk(snowfall_in)
    load_result = apply_load_risk_rules(wind_mph=wind_mph, load_weight_lbs=load_weight_lbs)

    reasons: List[str] = []
    if wind_mph is not None and wind_risk is not None:
        reasons.append(f"Wind speed is {wind_mph:g} mph ({wind_risk.label}).")
    if precip_in is not None and rain_risk is not None:
        reasons.append(f"Rainfall intensity is {precip_in:g} in/hr ({rain_risk.label}).")
    if snowfall_in is not None and snow_risk is not None:
        reasons.append(f"Snowfall intensity is {snowfall_in:g} in/hr ({snow_risk.label}).")

    # Record load_adjustment when load rules produce a Severe/No Travel wind escalation.
    load_adjustment_level: Optional[RiskLevel] = None
    if load_result.adjusted_risk is not None:
        load_adjustment_level = load_result.adjusted_risk
        reasons.extend(load_result.reasons)

    candidate_levels: List[RiskLevel] = [
        lvl
        for lvl in (wind_risk, rain_risk, snow_risk, load_adjustment_level)
        if lvl is not None
    ]
    final_level = max(candidate_levels)

    risk_status = "partial" if missing_measurements else "assessed"
    if missing_measurements:
        missing_labels = ", ".join(missing_measurements)
        reasons.append(
            f"Partial assessment only: unavailable measurement(s) ({missing_labels}) were not treated as Low risk."
        )

    return {
        "checkpoint_id": checkpoint_id,
        "distance_from_start_miles": _as_optional_float(checkpoint.get("distance_from_start_miles")),
        "estimated_arrival_time": checkpoint.get("estimated_arrival_time"),
        "risk_status": risk_status,
        "wind_risk": wind_risk.slug if wind_risk is not None else None,
        "rain_risk": rain_risk.slug if rain_risk is not None else None,
        "snow_risk": snow_risk.slug if snow_risk is not None else None,
        "load_adjustment": load_adjustment_level.slug if load_adjustment_level is not None else None,
        "final_risk": final_level.slug,
        "measurements": {
            "wind_mph": round(wind_mph, 4) if wind_mph is not None else None,
            "precip_in": round(precip_in, 4) if precip_in is not None else None,
            "snowfall_in_per_hour": round(snowfall_in, 4) if snowfall_in is not None else None,
        },
        "reasons": reasons,
        "missing_measurements": missing_measurements,
    }


def calculate_route_risk_summary(
    checkpoint_results: List[Dict[str, Any]],
    segment_miles_by_id: Optional[Dict[str, float]] = None,
) -> Dict[str, Any]:
    """
    Aggregate route-level checkpoint counts, highest risk level, and estimated
    distance-based risk exposure. Unavailable checkpoints are never counted as Low.
    """
    total = len(checkpoint_results)
    counts = {
        "low": 0,
        "moderate": 0,
        "high": 0,
        "severe": 0,
        "no_travel": 0,
    }
    exposure_miles = {
        "low": 0.0,
        "moderate": 0.0,
        "high": 0.0,
        "severe": 0.0,
        "no_travel": 0.0,
        "unavailable": 0.0,
    }
    assessed = 0
    partial = 0
    unavailable = 0
    highest_level: Optional[RiskLevel] = None

    segments = (
        segment_miles_by_id
        if segment_miles_by_id is not None
        else _compute_midpoint_segment_miles(checkpoint_results)
    )

    for cp in checkpoint_results:
        cp_id = str(cp["checkpoint_id"])
        seg_mi = segments.get(cp_id, 0.0)
        status = cp.get("risk_status")
        final_slug = cp.get("final_risk")

        if status == "unavailable" or final_slug not in counts:
            unavailable += 1
            exposure_miles["unavailable"] += seg_mi
            continue

        assessed += 1
        if status == "partial":
            partial += 1
        counts[final_slug] += 1
        exposure_miles[final_slug] += seg_mi

        level = RISK_LEVEL_BY_SLUG[final_slug]
        if highest_level is None or level > highest_level:
            highest_level = level

    total_distance = sum(exposure_miles.values())

    return {
        "total_checkpoints": total,
        "assessed_checkpoints": assessed,
        "partial_checkpoints": partial,
        "unavailable_checkpoints": unavailable,
        "low": counts["low"],
        "moderate": counts["moderate"],
        "high": counts["high"],
        "severe": counts["severe"],
        "no_travel": counts["no_travel"],
        "highest_risk": highest_level.slug if highest_level is not None else None,
        "distance_exposure_miles": {k: round(v, 2) for k, v in exposure_miles.items()},
        "total_distance_miles": round(total_distance, 2),
        "distance_note": DISTANCE_EXPOSURE_NOTE,
    }


def analyze_route_risk(
    route_id: str,
    load_weight_lbs: float,
    checkpoints: List[Dict[str, Any]],
) -> Dict[str, Any]:
    """Evaluate all checkpoints for a single route and return checkpoint + route summaries."""
    if load_weight_lbs <= 0:
        raise ValueError("Truck load weight must be a positive number in pounds.")

    segment_miles_by_id = _compute_midpoint_segment_miles(checkpoints)
    checkpoint_results: List[Dict[str, Any]] = []

    for cp in checkpoints:
        evaluated = calculate_checkpoint_risk(checkpoint=cp, load_weight_lbs=load_weight_lbs)
        evaluated["estimated_risk_exposure_miles"] = round(
            segment_miles_by_id.get(evaluated["checkpoint_id"], 0.0), 2
        )
        checkpoint_results.append(evaluated)

    return {
        "route_id": route_id,
        "load_weight_lbs": load_weight_lbs,
        "risk_summary": calculate_route_risk_summary(
            checkpoint_results, segment_miles_by_id=segment_miles_by_id
        ),
        "checkpoints": checkpoint_results,
    }
