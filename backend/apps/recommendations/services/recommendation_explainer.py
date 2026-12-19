"""
Deterministic human-readable explanations for Phase 6 route recommendations.

All statements are derived directly from actual comparison metrics — never uses
generic or fabricated AI/LLM phrasing.
"""

from __future__ import annotations

from typing import Dict, List, Optional

from apps.recommendations.services.route_comparator import (
    RouteEvaluation,
    identify_deciding_criterion,
)


def _route_label(route: RouteEvaluation) -> str:
    return f"Route {route.route_order}"


def _format_duration_diff(seconds_diff: float) -> str:
    minutes = int(round(abs(seconds_diff) / 60.0))
    if minutes < 1:
        return "virtually the same travel time"
    if minutes < 60:
        unit = "minute" if minutes == 1 else "minutes"
        return f"{minutes} {unit}"
    hours = minutes // 60
    rem = minutes % 60
    hr_unit = "hr" if hours == 1 else "hrs"
    if rem == 0:
        return f"{hours} {hr_unit}"
    min_unit = "min"
    return f"{hours} {hr_unit} {rem} {min_unit}"


def explain_non_selection_reason(winner: RouteEvaluation, other: RouteEvaluation) -> str:
    """Return a concise explanation of why `other` was not chosen over `winner`."""
    criterion = identify_deciding_criterion(winner, other)

    if criterion == "no_travel_exposure":
        return (
            f"Contains {other.no_travel_count} No Travel checkpoint(s) "
            f"({other.no_travel_miles:.1f} mi exposure), whereas {_route_label(winner)} has "
            f"{winner.no_travel_miles:.1f} mi."
        )
    if criterion == "severe_risk_exposure":
        return (
            f"Severe-risk exposure is greater ({other.severe_miles:.1f} mi vs "
            f"{winner.severe_miles:.1f} mi on {_route_label(winner)})."
        )
    if criterion == "high_risk_exposure":
        return (
            f"High-risk exposure is greater ({other.high_miles:.1f} mi vs "
            f"{winner.high_miles:.1f} mi on {_route_label(winner)})."
        )
    if criterion == "average_assessed_risk":
        w_avg = f"{winner.average_assessed_risk:.2f}" if winner.average_assessed_risk is not None else "N/A"
        o_avg = f"{other.average_assessed_risk:.2f}" if other.average_assessed_risk is not None else "N/A"
        return (
            f"Average assessed risk is higher ({o_avg} vs {w_avg} on {_route_label(winner)})."
        )
    if criterion == "travel_duration":
        diff_text = _format_duration_diff((other.duration_seconds or 0) - (winner.duration_seconds or 0))
        return f"Equal weather-risk profile, but estimated travel time is {diff_text} longer."
    if criterion == "weather_data_coverage":
        return (
            f"Equal risk and duration, but weather coverage is lower "
            f"({other.coverage_percentage:.1f}% vs {winner.coverage_percentage:.1f}%)."
        )
    return (
        f"Tied with {_route_label(winner)} on all weather-risk, duration, and coverage criteria; "
        f"resolved deterministically by route order."
    )


def build_recommendation_explanation(
    recommendation_status: str,
    winner: Optional[RouteEvaluation],
    informational_alt: Optional[RouteEvaluation],
    all_routes: List[RouteEvaluation],
    deciding_criterion: Optional[str],
    comparison_notes: Dict[str, str],
) -> str:
    """Build the top-level deterministic recommendation explanation string."""
    if recommendation_status == "recommended" and winner is not None:
        parts: List[str] = []
        if winner.severe_miles == 0 and winner.no_travel_miles == 0:
            parts.append(
                f"{_route_label(winner)} is recommended because it has zero No Travel exposure "
                f"and zero Severe-risk exposure"
            )
        else:
            parts.append(
                f"{_route_label(winner)} is recommended because it has zero No Travel exposure "
                f"and the lowest Severe-risk exposure ({winner.severe_miles:.1f} mi) among eligible routes"
            )

        criterion_phrases = {
            "severe_risk_exposure": "lower Severe-risk exposure",
            "high_risk_exposure": f"lower High-risk exposure ({winner.high_miles:.1f} mi)",
            "average_assessed_risk": (
                f"a lower average assessed risk ({winner.average_assessed_risk:.2f})"
                if winner.average_assessed_risk is not None
                else "a lower average assessed risk"
            ),
            "travel_duration": "a shorter estimated travel duration with tied weather risk",
            "weather_data_coverage": f"higher weather-data coverage ({winner.coverage_percentage:.1f}%)",
            "route_order_tiebreak": "stable route-order tie-breaking after equal risk, duration, and coverage",
            "only_eligible_route": "it is the only route meeting safety and 80% weather coverage criteria",
        }
        if deciding_criterion in criterion_phrases:
            parts.append(f"decided by {criterion_phrases[deciding_criterion]}")

        summary_sentence = f"{parts[0]}, {parts[1]}." if len(parts) > 1 else f"{parts[0]}."

        # Disclose trade-off if winner takes longer than another eligible route
        eligible_others = [
            r for r in all_routes if r.eligibility == "eligible" and r.route_id != winner.route_id
        ]
        faster_other = min(
            (r for r in eligible_others if r.duration_seconds is not None and winner.duration_seconds is not None and r.duration_seconds < winner.duration_seconds),
            key=lambda r: r.duration_seconds or 0,
            default=None,
        )
        if faster_other is not None and winner.duration_seconds is not None and faster_other.duration_seconds is not None:
            diff_text = _format_duration_diff(winner.duration_seconds - faster_other.duration_seconds)
            summary_sentence += (
                f" Although it takes {diff_text} longer than {_route_label(faster_other)}, "
                f"it offers a safer overall weather-risk profile."
            )

        if winner.coverage_percentage < 100.0 or winner.partial_checkpoints > 0:
            summary_sentence += (
                f" Weather-data coverage is {winner.coverage_percentage:.1f}%"
                + (
                    f" ({winner.partial_checkpoints} partial checkpoint(s))"
                    if winner.partial_checkpoints > 0
                    else ""
                )
                + "; unavailable data is not treated as Low risk."
            )
        else:
            summary_sentence += " Weather-data coverage is complete (100%)."

        return summary_sentence

    if recommendation_status == "no_safe_route":
        base = (
            "No route qualifies for a safe recommendation because all routes with sufficient "
            "weather coverage contain No Travel exposure."
        )
        if informational_alt is not None:
            return (
                f"{base} {_route_label(informational_alt)} is shown solely as an informational "
                f"alternative (NOT a safe recommendation) with "
                f"{informational_alt.no_travel_miles:.1f} mi No Travel exposure and "
                f"{informational_alt.severe_miles:.1f} mi Severe exposure."
            )
        return base

    if recommendation_status == "insufficient_weather_data":
        return (
            "No route can be recommended as verified safe because no route meets the minimum "
            "80% weather-data coverage threshold. Check arrival times, forecast horizon, or weather service availability."
        )

    return (
        "Unable to generate a route recommendation because all submitted routes have invalid "
        "or unavailable risk summaries."
    )
