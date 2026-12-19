"""
Phase 6 route eligibility, weather coverage, average risk, and strict
lexicographic comparison helpers.

Reuses Phase 5's RiskLevel scale (Low=1 .. No Travel=5) without modifying
any Phase 4 weather or Phase 5 risk thresholds.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Tuple

from apps.risk_engine.services.risk_calculator import RiskLevel

MIN_WEATHER_COVERAGE_PERCENT = 80.0
EXPOSURE_SUM_TOLERANCE_MILES = 0.5

COMPARISON_CRITERIA: List[str] = [
    "no_travel_exposure",
    "severe_risk_exposure",
    "high_risk_exposure",
    "average_assessed_risk",
    "travel_duration",
    "weather_data_coverage",
]

# Reuse Phase 5 severity values directly (Low=1 < Moderate=2 < High=3 < Severe=4 < No Travel=5)
SEVERITY_WEIGHTS: Dict[str, int] = {
    "low": int(RiskLevel.LOW),
    "moderate": int(RiskLevel.MODERATE),
    "high": int(RiskLevel.HIGH),
    "severe": int(RiskLevel.SEVERE),
    "no_travel": int(RiskLevel.NO_TRAVEL),
}


@dataclass(frozen=True)
class RouteEvaluation:
    """Normalized Phase 6 evaluation record for a single route alternative."""

    route_id: str
    route_order: int
    distance_miles: Optional[float]
    duration_seconds: Optional[float]
    eligibility: str  # "eligible" | "ineligible" | "insufficient_weather_data" | "invalid_route_data"
    eligibility_reasons: List[str]
    total_checkpoints: int
    assessed_checkpoints: int
    partial_checkpoints: int
    unavailable_checkpoints: int
    coverage_percentage: float
    coverage_raw: float
    low_count: int
    moderate_count: int
    high_count: int
    severe_count: int
    no_travel_count: int
    low_miles: float
    moderate_miles: float
    high_miles: float
    severe_miles: float
    no_travel_miles: float
    unavailable_miles: float
    average_assessed_risk: Optional[float]
    highest_risk: Optional[str]
    summary_label: str = ""
    distance_text: str = ""
    duration_text: str = ""

    def to_dict(self) -> Dict[str, Any]:
        """Serialize evaluation for API output."""
        return {
            "route_id": self.route_id,
            "route_order": self.route_order,
            "distance_miles": round(self.distance_miles, 2) if self.distance_miles is not None else None,
            "duration_seconds": int(round(self.duration_seconds)) if self.duration_seconds is not None else None,
            "eligibility": self.eligibility,
            "eligibility_reasons": list(self.eligibility_reasons),
            "total_checkpoints": self.total_checkpoints,
            "assessed_checkpoints": self.assessed_checkpoints,
            "partial_checkpoints": self.partial_checkpoints,
            "unavailable_checkpoints": self.unavailable_checkpoints,
            "coverage_percentage": round(self.coverage_percentage, 2),
            "low_count": self.low_count,
            "moderate_count": self.moderate_count,
            "high_count": self.high_count,
            "severe_count": self.severe_count,
            "no_travel_count": self.no_travel_count,
            "low_miles": round(self.low_miles, 2),
            "moderate_miles": round(self.moderate_miles, 2),
            "high_miles": round(self.high_miles, 2),
            "severe_miles": round(self.severe_miles, 2),
            "no_travel_miles": round(self.no_travel_miles, 2),
            "unavailable_miles": round(self.unavailable_miles, 2),
            "average_assessed_risk": (
                round(self.average_assessed_risk, 4) if self.average_assessed_risk is not None else None
            ),
            "highest_risk": self.highest_risk,
            "summary_label": self.summary_label,
            "distance_text": self.distance_text,
            "duration_text": self.duration_text,
        }


def _finite_float(value: Any) -> Optional[float]:
    if value is None or isinstance(value, bool):
        return None
    try:
        num = float(value)
    except (TypeError, ValueError):
        return None
    return num if math.isfinite(num) else None


def _extract_exposure_miles(risk_summary: Dict[str, Any]) -> Tuple[float, float, float, float, float, float]:
    """Read exposure miles from Phase 5's nested distance_exposure_miles or flat *_miles fields."""
    nested = risk_summary.get("distance_exposure_miles")
    source = nested if isinstance(nested, dict) else risk_summary

    def read_bucket(nested_key: str, flat_key: str) -> float:
        raw = source.get(nested_key) if isinstance(nested, dict) else risk_summary.get(flat_key)
        val = _finite_float(raw)
        if val is None or val < 0:
            raise ValueError(f"Exposure distance '{nested_key}' must be a non-negative finite number.")
        return val

    return (
        read_bucket("low", "low_miles"),
        read_bucket("moderate", "moderate_miles"),
        read_bucket("high", "high_miles"),
        read_bucket("severe", "severe_miles"),
        read_bucket("no_travel", "no_travel_miles"),
        read_bucket("unavailable", "unavailable_miles"),
    )


def _derive_highest_risk(
    low_c: int,
    mod_c: int,
    high_c: int,
    sev_c: int,
    nt_c: int,
    provided: Any,
) -> Optional[str]:
    if isinstance(provided, str) and provided in SEVERITY_WEIGHTS:
        return provided
    if nt_c > 0:
        return "no_travel"
    if sev_c > 0:
        return "severe"
    if high_c > 0:
        return "high"
    if mod_c > 0:
        return "moderate"
    if low_c > 0:
        return "low"
    return None


def calculate_average_assessed_risk(
    low_miles: float,
    moderate_miles: float,
    high_miles: float,
    severe_miles: float,
    no_travel_miles: float,
) -> Optional[float]:
    """
    Calculate exposure-weighted average risk over assessed distance ONLY.
    Unavailable exposure distance is explicitly excluded (never treated as Low).
    """
    assessed_miles = low_miles + moderate_miles + high_miles + severe_miles + no_travel_miles
    if assessed_miles <= 0:
        return None
    weighted_sum = (
        SEVERITY_WEIGHTS["low"] * low_miles
        + SEVERITY_WEIGHTS["moderate"] * moderate_miles
        + SEVERITY_WEIGHTS["high"] * high_miles
        + SEVERITY_WEIGHTS["severe"] * severe_miles
        + SEVERITY_WEIGHTS["no_travel"] * no_travel_miles
    )
    return weighted_sum / assessed_miles


def _invalid_evaluation(
    route_id: str,
    route_order: int,
    distance_miles: Optional[float],
    duration_seconds: Optional[float],
    reason: str,
    summary_label: str = "",
    distance_text: str = "",
    duration_text: str = "",
) -> RouteEvaluation:
    return RouteEvaluation(
        route_id=route_id,
        route_order=route_order,
        distance_miles=distance_miles,
        duration_seconds=duration_seconds,
        eligibility="invalid_route_data",
        eligibility_reasons=[reason],
        total_checkpoints=0,
        assessed_checkpoints=0,
        partial_checkpoints=0,
        unavailable_checkpoints=0,
        coverage_percentage=0.0,
        coverage_raw=0.0,
        low_count=0,
        moderate_count=0,
        high_count=0,
        severe_count=0,
        no_travel_count=0,
        low_miles=0.0,
        moderate_miles=0.0,
        high_miles=0.0,
        severe_miles=0.0,
        no_travel_miles=0.0,
        unavailable_miles=0.0,
        average_assessed_risk=None,
        highest_risk=None,
        summary_label=summary_label,
        distance_text=distance_text,
        duration_text=duration_text,
    )


def evaluate_route_eligibility(route_data: Dict[str, Any], default_order: int) -> RouteEvaluation:
    """Validate a single route's Phase 5 risk summary and determine recommendation eligibility."""
    route_id = str(route_data.get("route_id") or "").strip()
    route_order = int(route_data.get("route_order") or default_order)
    distance_miles = _finite_float(route_data.get("distance_miles"))
    duration_seconds = _finite_float(route_data.get("duration_seconds"))
    summary_label = str(route_data.get("summary_label") or "").strip()
    distance_text = str(route_data.get("distance_text") or "").strip()
    duration_text = str(route_data.get("duration_text") or "").strip()
    risk_summary = route_data.get("risk_summary")

    if not route_id:
        return _invalid_evaluation(
            route_id="unknown",
            route_order=route_order,
            distance_miles=distance_miles,
            duration_seconds=duration_seconds,
            reason="Route identifier is missing.",
            summary_label=summary_label,
            distance_text=distance_text,
            duration_text=duration_text,
        )

    if distance_miles is None or distance_miles <= 0:
        return _invalid_evaluation(
            route_id=route_id,
            route_order=route_order,
            distance_miles=distance_miles,
            duration_seconds=duration_seconds,
            reason="Route distance must be a positive finite number.",
            summary_label=summary_label,
            distance_text=distance_text,
            duration_text=duration_text,
        )

    if duration_seconds is None or duration_seconds <= 0:
        return _invalid_evaluation(
            route_id=route_id,
            route_order=route_order,
            distance_miles=distance_miles,
            duration_seconds=duration_seconds,
            reason="Route travel duration must be a positive finite number.",
            summary_label=summary_label,
            distance_text=distance_text,
            duration_text=duration_text,
        )

    if not isinstance(risk_summary, dict):
        return _invalid_evaluation(
            route_id=route_id,
            route_order=route_order,
            distance_miles=distance_miles,
            duration_seconds=duration_seconds,
            reason="Phase 5 weather risk summary is unavailable for this route.",
            summary_label=summary_label,
            distance_text=distance_text,
            duration_text=duration_text,
        )

    try:
        total_cp = int(risk_summary["total_checkpoints"])
        assessed_cp = int(risk_summary["assessed_checkpoints"])
        partial_cp = int(risk_summary.get("partial_checkpoints", 0))
        unavailable_cp = int(risk_summary["unavailable_checkpoints"])
        low_c = int(risk_summary.get("low", 0))
        mod_c = int(risk_summary.get("moderate", 0))
        high_c = int(risk_summary.get("high", 0))
        sev_c = int(risk_summary.get("severe", 0))
        nt_c = int(risk_summary.get("no_travel", 0))
    except (KeyError, TypeError, ValueError):
        return _invalid_evaluation(
            route_id=route_id,
            route_order=route_order,
            distance_miles=distance_miles,
            duration_seconds=duration_seconds,
            reason="Risk summary is missing required checkpoint count fields.",
            summary_label=summary_label,
            distance_text=distance_text,
            duration_text=duration_text,
        )

    if (
        total_cp <= 0
        or assessed_cp < 0
        or partial_cp < 0
        or unavailable_cp < 0
        or min(low_c, mod_c, high_c, sev_c, nt_c) < 0
        or assessed_cp + unavailable_cp != total_cp
        or partial_cp > assessed_cp
        or low_c + mod_c + high_c + sev_c + nt_c != assessed_cp
    ):
        return _invalid_evaluation(
            route_id=route_id,
            route_order=route_order,
            distance_miles=distance_miles,
            duration_seconds=duration_seconds,
            reason="Risk summary checkpoint counts are invalid or inconsistent.",
            summary_label=summary_label,
            distance_text=distance_text,
            duration_text=duration_text,
        )

    try:
        low_mi, mod_mi, high_mi, sev_mi, nt_mi, unavail_mi = _extract_exposure_miles(risk_summary)
    except ValueError as exc:
        return _invalid_evaluation(
            route_id=route_id,
            route_order=route_order,
            distance_miles=distance_miles,
            duration_seconds=duration_seconds,
            reason=str(exc),
            summary_label=summary_label,
            distance_text=distance_text,
            duration_text=duration_text,
        )

    total_exposure = low_mi + mod_mi + high_mi + sev_mi + nt_mi + unavail_mi
    if abs(total_exposure - distance_miles) > EXPOSURE_SUM_TOLERANCE_MILES:
        return _invalid_evaluation(
            route_id=route_id,
            route_order=route_order,
            distance_miles=distance_miles,
            duration_seconds=duration_seconds,
            reason=(
                f"Risk exposure distance sum ({total_exposure:.2f} mi) does not match route "
                f"distance ({distance_miles:.2f} mi) within {EXPOSURE_SUM_TOLERANCE_MILES} mi tolerance."
            ),
            summary_label=summary_label,
            distance_text=distance_text,
            duration_text=duration_text,
        )

    coverage_raw = (assessed_cp / total_cp) * 100.0 if total_cp > 0 else 0.0
    average_risk = calculate_average_assessed_risk(low_mi, mod_mi, high_mi, sev_mi, nt_mi)
    highest_risk = _derive_highest_risk(low_c, mod_c, high_c, sev_c, nt_c, risk_summary.get("highest_risk"))

    reasons: List[str] = []
    if assessed_cp == 0:
        eligibility = "insufficient_weather_data"
        reasons.append("Zero checkpoints have assessed weather data; route cannot be verified as safe.")
    elif coverage_raw < MIN_WEATHER_COVERAGE_PERCENT:
        eligibility = "insufficient_weather_data"
        reasons.append(
            f"Weather-data coverage is {coverage_raw:.2f}%, below the required "
            f"{MIN_WEATHER_COVERAGE_PERCENT:.0f}% threshold."
        )
    elif nt_c > 0 or nt_mi > 0:
        eligibility = "ineligible"
        reasons.append(
            f"Contains {nt_c} No Travel checkpoint(s) ({nt_mi:.2f} mi estimated exposure)."
        )
    else:
        eligibility = "eligible"
        if partial_cp > 0:
            reasons.append(
                f"Meets {MIN_WEATHER_COVERAGE_PERCENT:.0f}% coverage threshold with {partial_cp} partial checkpoint(s)."
            )

    return RouteEvaluation(
        route_id=route_id,
        route_order=route_order,
        distance_miles=distance_miles,
        duration_seconds=duration_seconds,
        eligibility=eligibility,
        eligibility_reasons=reasons,
        total_checkpoints=total_cp,
        assessed_checkpoints=assessed_cp,
        partial_checkpoints=partial_cp,
        unavailable_checkpoints=unavailable_cp,
        coverage_percentage=coverage_raw,
        coverage_raw=coverage_raw,
        low_count=low_c,
        moderate_count=mod_c,
        high_count=high_c,
        severe_count=sev_c,
        no_travel_count=nt_c,
        low_miles=low_mi,
        moderate_miles=mod_mi,
        high_miles=high_mi,
        severe_miles=sev_mi,
        no_travel_miles=nt_mi,
        unavailable_miles=unavail_mi,
        average_assessed_risk=average_risk,
        highest_risk=highest_risk,
        summary_label=summary_label,
        distance_text=distance_text,
        duration_text=duration_text,
    )


def comparison_sort_key(route: RouteEvaluation) -> Tuple[Any, ...]:
    """
    Strict lexicographic comparison key (smaller tuple wins):
      1. Zero No Travel exposure / count
      2. Lowest Severe-risk exposure (miles)
      3. Lowest High-risk exposure (miles)
      4. Lowest average assessed risk (weighted over assessed miles only)
      5. Shortest estimated travel duration (seconds)
      6. Highest weather-data coverage percentage (tie-breaker only)
      7. Stable deterministic tie-break (route_order, route_id)
    """
    has_no_travel = 1 if (route.no_travel_count > 0 or route.no_travel_miles > 0) else 0
    avg_risk_key = route.average_assessed_risk if route.average_assessed_risk is not None else float("inf")
    duration_key = route.duration_seconds if route.duration_seconds is not None else float("inf")
    return (
        has_no_travel,
        route.no_travel_miles,
        route.severe_miles,
        route.high_miles,
        avg_risk_key,
        duration_key,
        -route.coverage_raw,
        route.route_order,
        route.route_id,
    )


def identify_deciding_criterion(winner: RouteEvaluation, other: RouteEvaluation) -> str:
    """Identify the highest-priority criterion that separated winner from other."""
    w_nt = 1 if (winner.no_travel_count > 0 or winner.no_travel_miles > 0) else 0
    o_nt = 1 if (other.no_travel_count > 0 or other.no_travel_miles > 0) else 0
    if w_nt != o_nt or not math.isclose(winner.no_travel_miles, other.no_travel_miles, abs_tol=1e-9):
        return "no_travel_exposure"
    if not math.isclose(winner.severe_miles, other.severe_miles, abs_tol=1e-9):
        return "severe_risk_exposure"
    if not math.isclose(winner.high_miles, other.high_miles, abs_tol=1e-9):
        return "high_risk_exposure"
    w_avg = winner.average_assessed_risk if winner.average_assessed_risk is not None else float("inf")
    o_avg = other.average_assessed_risk if other.average_assessed_risk is not None else float("inf")
    if not math.isclose(w_avg, o_avg, abs_tol=1e-9):
        return "average_assessed_risk"
    w_dur = winner.duration_seconds if winner.duration_seconds is not None else float("inf")
    o_dur = other.duration_seconds if other.duration_seconds is not None else float("inf")
    if not math.isclose(w_dur, o_dur, abs_tol=1e-9):
        return "travel_duration"
    if not math.isclose(winner.coverage_raw, other.coverage_raw, abs_tol=1e-9):
        return "weather_data_coverage"
    return "route_order_tiebreak"
