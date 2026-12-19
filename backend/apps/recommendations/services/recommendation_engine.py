"""
Main Phase 6 route recommendation engine orchestrator.

Deterministic, explainable, and completely independent of external APIs.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from apps.recommendations.services.route_comparator import (
    COMPARISON_CRITERIA,
    MIN_WEATHER_COVERAGE_PERCENT,
    RouteEvaluation,
    comparison_sort_key,
    evaluate_route_eligibility,
    identify_deciding_criterion,
)
from apps.recommendations.services.recommendation_explainer import (
    build_recommendation_explanation,
    explain_non_selection_reason,
)


def recommend_route(routes_input: List[Dict[str, Any]]) -> Dict[str, Any]:
    """
    Compare all submitted route risk summaries using strict lexicographic priority
    and return a deterministic, explainable recommendation payload.
    """
    evaluations: List[RouteEvaluation] = [
        evaluate_route_eligibility(route_data, default_order=idx + 1)
        for idx, route_data in enumerate(routes_input)
    ]

    eligible = sorted(
        [ev for ev in evaluations if ev.eligibility == "eligible"],
        key=comparison_sort_key,
    )
    ineligible_no_travel = sorted(
        [ev for ev in evaluations if ev.eligibility == "ineligible"],
        key=comparison_sort_key,
    )
    insufficient = [ev for ev in evaluations if ev.eligibility == "insufficient_weather_data"]

    recommended_route: Optional[RouteEvaluation] = None
    informational_route: Optional[RouteEvaluation] = None
    deciding_criterion: Optional[str] = None
    comparison_notes: Dict[str, str] = {}

    if eligible:
        recommendation_status = "recommended"
        recommended_route = eligible[0]
        if len(eligible) > 1:
            deciding_criterion = identify_deciding_criterion(eligible[0], eligible[1])
        else:
            deciding_criterion = "only_eligible_route"

        for ev in evaluations:
            if ev.route_id == recommended_route.route_id:
                continue
            if ev.eligibility == "eligible":
                comparison_notes[ev.route_id] = explain_non_selection_reason(recommended_route, ev)
            elif ev.eligibility_reasons:
                comparison_notes[ev.route_id] = ev.eligibility_reasons[0]
    elif ineligible_no_travel:
        recommendation_status = "no_safe_route"
        informational_route = ineligible_no_travel[0]
        if len(ineligible_no_travel) > 1:
            deciding_criterion = identify_deciding_criterion(
                ineligible_no_travel[0], ineligible_no_travel[1]
            )
        else:
            deciding_criterion = "no_travel_exposure"

        for ev in evaluations:
            if ev.route_id == informational_route.route_id:
                comparison_notes[ev.route_id] = (
                    "Lowest-risk available alternative among routes with No Travel exposure "
                    "(informational only — NOT safe)."
                )
            elif ev.eligibility == "ineligible":
                comparison_notes[ev.route_id] = explain_non_selection_reason(informational_route, ev)
            elif ev.eligibility_reasons:
                comparison_notes[ev.route_id] = ev.eligibility_reasons[0]
    elif insufficient:
        recommendation_status = "insufficient_weather_data"
        deciding_criterion = "weather_data_coverage"
        for ev in evaluations:
            if ev.eligibility_reasons:
                comparison_notes[ev.route_id] = ev.eligibility_reasons[0]
    else:
        recommendation_status = "invalid_route_data"
        deciding_criterion = None
        for ev in evaluations:
            if ev.eligibility_reasons:
                comparison_notes[ev.route_id] = ev.eligibility_reasons[0]

    explanation = build_recommendation_explanation(
        recommendation_status=recommendation_status,
        winner=recommended_route,
        informational_alt=informational_route,
        all_routes=evaluations,
        deciding_criterion=deciding_criterion,
        comparison_notes=comparison_notes,
    )

    serialized_routes: List[Dict[str, Any]] = []
    for ev in evaluations:
        row = ev.to_dict()
        # Append comparison reason for non-selected eligible routes without mutating eligibility status.
        if (
            recommended_route is not None
            and ev.route_id != recommended_route.route_id
            and ev.eligibility == "eligible"
            and ev.route_id in comparison_notes
        ):
            row["comparison_note"] = comparison_notes[ev.route_id]
        else:
            row["comparison_note"] = comparison_notes.get(ev.route_id)
        serialized_routes.append(row)

    return {
        "recommendation_status": recommendation_status,
        "recommended_route_id": recommended_route.route_id if recommended_route else None,
        "informational_alternative_route_id": (
            informational_route.route_id if informational_route else None
        ),
        "deciding_criterion": deciding_criterion,
        "min_coverage_threshold_percent": MIN_WEATHER_COVERAGE_PERCENT,
        "comparison_criteria": list(COMPARISON_CRITERIA),
        "routes": serialized_routes,
        "explanation": explanation,
        "disclaimer": (
            "Recommendations are deterministic decision support based on forecast weather and "
            "reported route estimates; they are not a guarantee of road safety."
        ),
    }
