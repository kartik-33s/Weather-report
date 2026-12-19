"""Unit tests for route eligibility, coverage, average risk, and comparison ordering."""

from __future__ import annotations

from django.test import SimpleTestCase

from apps.recommendations.services.route_comparator import (
    calculate_average_assessed_risk,
    comparison_sort_key,
    evaluate_route_eligibility,
)


def _make_route(
    route_id: str,
    *,
    route_order: int = 1,
    distance_miles: float = 100.0,
    duration_seconds: int = 7200,
    total_cp: int = 10,
    assessed_cp: int = 10,
    partial_cp: int = 0,
    unavail_cp: int = 0,
    low_c: int = 10,
    mod_c: int = 0,
    high_c: int = 0,
    sev_c: int = 0,
    nt_c: int = 0,
    low_mi: float = 100.0,
    mod_mi: float = 0.0,
    high_mi: float = 0.0,
    sev_mi: float = 0.0,
    nt_mi: float = 0.0,
    unavail_mi: float = 0.0,
) -> dict:
    return {
        "route_id": route_id,
        "route_order": route_order,
        "distance_miles": distance_miles,
        "duration_seconds": duration_seconds,
        "risk_summary": {
            "total_checkpoints": total_cp,
            "assessed_checkpoints": assessed_cp,
            "partial_checkpoints": partial_cp,
            "unavailable_checkpoints": unavail_cp,
            "low": low_c,
            "moderate": mod_c,
            "high": high_c,
            "severe": sev_c,
            "no_travel": nt_c,
            "distance_exposure_miles": {
                "low": low_mi,
                "moderate": mod_mi,
                "high": high_mi,
                "severe": sev_mi,
                "no_travel": nt_mi,
                "unavailable": unavail_mi,
            },
        },
    }


class RouteComparatorTests(SimpleTestCase):
    """Covers eligibility rules, coverage threshold, average risk, and strict tie-breaking."""

    def test_valid_route_with_complete_coverage_is_eligible(self) -> None:
        ev = evaluate_route_eligibility(_make_route("r1"), default_order=1)
        self.assertEqual(ev.eligibility, "eligible")
        self.assertEqual(ev.coverage_percentage, 100.0)
        self.assertEqual(ev.average_assessed_risk, 1.0)

    def test_no_travel_exposure_marks_route_ineligible(self) -> None:
        ev = evaluate_route_eligibility(
            _make_route("r_nt", low_c=9, nt_c=1, low_mi=90.0, nt_mi=10.0), default_order=1
        )
        self.assertEqual(ev.eligibility, "ineligible")
        self.assertIn("no travel", ev.eligibility_reasons[0].lower())

    def test_coverage_below_80_percent_marks_insufficient_weather_data(self) -> None:
        # 7 / 10 = 70%
        ev_70 = evaluate_route_eligibility(
            _make_route(
                "r_70", assessed_cp=7, unavail_cp=3, low_c=7, low_mi=70.0, unavail_mi=30.0
            ),
            default_order=1,
        )
        self.assertEqual(ev_70.eligibility, "insufficient_weather_data")

        # Exact 8 / 10 = 80% is eligible
        ev_80 = evaluate_route_eligibility(
            _make_route(
                "r_80", assessed_cp=8, unavail_cp=2, low_c=8, low_mi=80.0, unavail_mi=20.0
            ),
            default_order=1,
        )
        self.assertEqual(ev_80.eligibility, "eligible")

    def test_zero_assessed_checkpoints_is_insufficient_weather_data(self) -> None:
        ev = evaluate_route_eligibility(
            _make_route(
                "r_zero", assessed_cp=0, unavail_cp=10, low_c=0, low_mi=0.0, unavail_mi=100.0
            ),
            default_order=1,
        )
        self.assertEqual(ev.eligibility, "insufficient_weather_data")
        self.assertIsNone(ev.average_assessed_risk)

    def test_invalid_duration_distance_and_missing_summary(self) -> None:
        bad_dur = evaluate_route_eligibility(_make_route("r1", duration_seconds=0), 1)
        self.assertEqual(bad_dur.eligibility, "invalid_route_data")

        bad_dist = evaluate_route_eligibility(_make_route("r2", distance_miles=-10.0), 2)
        self.assertEqual(bad_dist.eligibility, "invalid_route_data")

        missing_sum = evaluate_route_eligibility(
            {"route_id": "r3", "distance_miles": 100.0, "duration_seconds": 3600, "risk_summary": None},
            3,
        )
        self.assertEqual(missing_sum.eligibility, "invalid_route_data")

    def test_average_risk_excludes_unavailable_exposure(self) -> None:
        # 50 mi low (1) + 50 mi high (3) = 2.0 average; 100 mi unavailable MUST be ignored
        avg = calculate_average_assessed_risk(50.0, 0.0, 50.0, 0.0, 0.0)
        self.assertEqual(avg, 2.0)
        self.assertIsNone(calculate_average_assessed_risk(0.0, 0.0, 0.0, 0.0, 0.0))

    def test_strict_lexicographic_comparison_priorities(self) -> None:
        # Priority 2: Severe beats High
        low_sev = evaluate_route_eligibility(
            _make_route("low_sev", low_c=5, high_c=5, low_mi=50, high_mi=50), 1
        )
        has_sev = evaluate_route_eligibility(
            _make_route("has_sev", low_c=9, sev_c=1, low_mi=90, sev_mi=10), 2
        )
        self.assertLess(comparison_sort_key(low_sev), comparison_sort_key(has_sev))

        # Priority 3: High beats average/duration
        low_high = evaluate_route_eligibility(
            _make_route("low_high", low_c=8, high_c=2, low_mi=80, high_mi=20, duration_seconds=9000), 1
        )
        more_high = evaluate_route_eligibility(
            _make_route("more_high", low_c=7, high_c=3, low_mi=70, high_mi=30, duration_seconds=5000), 2
        )
        self.assertLess(comparison_sort_key(low_high), comparison_sort_key(more_high))

        # Priority 4: Average risk beats duration
        low_avg = evaluate_route_eligibility(
            _make_route("low_avg", low_c=8, mod_c=2, low_mi=80, mod_mi=20, duration_seconds=8000), 1
        )
        high_avg = evaluate_route_eligibility(
            _make_route("high_avg", low_c=5, mod_c=5, low_mi=50, mod_mi=50, duration_seconds=5000), 2
        )
        self.assertLess(comparison_sort_key(low_avg), comparison_sort_key(high_avg))

        # Priority 5: Shorter duration wins when risk is equal
        faster = evaluate_route_eligibility(_make_route("faster", duration_seconds=6000), 2)
        slower = evaluate_route_eligibility(_make_route("slower", duration_seconds=7000), 1)
        self.assertLess(comparison_sort_key(faster), comparison_sort_key(slower))

        # Priority 6: Higher coverage wins when risk and duration are equal
        cov100 = evaluate_route_eligibility(_make_route("cov100", duration_seconds=6000), 2)
        cov90 = evaluate_route_eligibility(
            _make_route(
                "cov90", duration_seconds=6000, assessed_cp=9, unavail_cp=1, low_c=9, low_mi=90, unavail_mi=10
            ),
            1,
        )
        self.assertLess(comparison_sort_key(cov100), comparison_sort_key(cov90))

        # Priority 7: Stable route_order tie-break
        first = evaluate_route_eligibility(_make_route("r_a", route_order=1), 1)
        second = evaluate_route_eligibility(_make_route("r_b", route_order=2), 2)
        self.assertLess(comparison_sort_key(first), comparison_sort_key(second))
