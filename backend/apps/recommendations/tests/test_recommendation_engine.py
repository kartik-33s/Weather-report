"""Unit tests for recommendation_engine statuses, informational fallback, and explanations."""

from __future__ import annotations

from django.test import SimpleTestCase

from apps.recommendations.services.recommendation_engine import recommend_route
from apps.recommendations.tests.test_route_comparator import _make_route


class RecommendationEngineTests(SimpleTestCase):
    """Covers all recommendation_status branches and mixed-route outcomes."""

    def test_recommends_safest_eligible_route_and_explains_tradeoff(self) -> None:
        routes = [
            _make_route(
                "route-1", route_order=1, distance_miles=100, duration_seconds=5400,
                low_c=6, high_c=2, sev_c=2, low_mi=60, high_mi=20, sev_mi=20,
            ),
            _make_route(
                "route-2", route_order=2, distance_miles=100, duration_seconds=7500,
                low_c=8, high_c=2, sev_c=0, low_mi=80, high_mi=20, sev_mi=0,
            ),
            _make_route(
                "route-3", route_order=3, distance_miles=100, duration_seconds=5000,
                low_c=5, high_c=4, nt_c=1, low_mi=50, high_mi=40, nt_mi=10,
            ),
        ]
        result = recommend_route(routes)
        self.assertEqual(result["recommendation_status"], "recommended")
        self.assertEqual(result["recommended_route_id"], "route-2")
        self.assertIsNone(result["informational_alternative_route_id"])
        self.assertEqual(result["deciding_criterion"], "severe_risk_exposure")
        self.assertIn("Route 2", result["explanation"])
        self.assertIn("longer", result["explanation"])
        # Route 3 must remain in output marked ineligible
        r3 = next(r for r in result["routes"] if r["route_id"] == "route-3")
        self.assertEqual(r3["eligibility"], "ineligible")

    def test_all_routes_no_travel_returns_no_safe_route_with_informational_alt(self) -> None:
        routes = [
            _make_route("r1", route_order=1, low_c=6, nt_c=4, low_mi=60, nt_mi=40),
            _make_route("r2", route_order=2, low_c=8, nt_c=2, low_mi=80, nt_mi=20),
        ]
        result = recommend_route(routes)
        self.assertEqual(result["recommendation_status"], "no_safe_route")
        self.assertIsNone(result["recommended_route_id"])
        self.assertEqual(result["informational_alternative_route_id"], "r2")
        self.assertIn("NOT a safe recommendation", result["explanation"])

    def test_all_routes_insufficient_weather_coverage(self) -> None:
        routes = [
            _make_route(
                "r1", assessed_cp=5, unavail_cp=5, low_c=5, low_mi=50, unavail_mi=50
            ),
            _make_route(
                "r2", assessed_cp=7, unavail_cp=3, low_c=7, low_mi=70, unavail_mi=30
            ),
        ]
        result = recommend_route(routes)
        self.assertEqual(result["recommendation_status"], "insufficient_weather_data")
        self.assertIsNone(result["recommended_route_id"])
        self.assertIsNone(result["informational_alternative_route_id"])

    def test_one_failed_route_and_two_valid_routes(self) -> None:
        routes = [
            {"route_id": "r_failed", "route_order": 1, "distance_miles": 100, "duration_seconds": 6000, "risk_summary": None},
            _make_route("r2", route_order=2, duration_seconds=7200, low_c=8, high_c=2, low_mi=80, high_mi=20),
            _make_route("r3", route_order=3, duration_seconds=6600, low_c=9, high_c=1, low_mi=90, high_mi=10),
        ]
        result = recommend_route(routes)
        self.assertEqual(result["recommendation_status"], "recommended")
        self.assertEqual(result["recommended_route_id"], "r3")
        r_failed = next(r for r in result["routes"] if r["route_id"] == "r_failed")
        self.assertEqual(r_failed["eligibility"], "invalid_route_data")

    def test_all_failed_routes_returns_invalid_route_data(self) -> None:
        routes = [
            {"route_id": "r1", "distance_miles": 100, "duration_seconds": 6000, "risk_summary": None},
        ]
        result = recommend_route(routes)
        self.assertEqual(result["recommendation_status"], "invalid_route_data")
        self.assertIsNone(result["recommended_route_id"])
        self.assertIsNone(result["informational_alternative_route_id"])
