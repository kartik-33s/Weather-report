"""DRF API validation and contract tests for POST /api/recommendations/."""

from __future__ import annotations

from django.test import SimpleTestCase
from rest_framework.test import APIClient

from apps.recommendations.tests.test_route_comparator import _make_route


class RecommendationApiTests(SimpleTestCase):
    """Covers API success responses and strict input validation."""

    def setUp(self) -> None:
        self.client = APIClient()

    def test_api_returns_recommendation_with_expected_schema(self) -> None:
        payload = {
            "routes": [
                _make_route(
                    "route-1", route_order=1, distance_miles=100, duration_seconds=7200,
                    low_c=7, sev_c=3, low_mi=70, sev_mi=30,
                ),
                _make_route(
                    "route-2", route_order=2, distance_miles=100, duration_seconds=7500,
                    low_c=9, high_c=1, low_mi=90, high_mi=10,
                ),
            ]
        }
        resp = self.client.post("/api/recommendations/", data=payload, format="json")
        self.assertEqual(resp.status_code, 200)
        self.assertTrue(resp.data["success"])
        self.assertEqual(resp.data["recommendation_status"], "recommended")
        self.assertEqual(resp.data["recommended_route_id"], "route-2")
        self.assertIn("comparison_criteria", resp.data)
        self.assertIn("explanation", resp.data)

    def test_api_accepts_flat_miles_aliases(self) -> None:
        payload = {
            "routes": [
                {
                    "route_id": "route-flat",
                    "route_order": 1,
                    "distance_miles": 100.0,
                    "duration_seconds": 6000,
                    "risk_summary": {
                        "total_checkpoints": 10,
                        "assessed_checkpoints": 10,
                        "partial_checkpoints": 0,
                        "unavailable_checkpoints": 0,
                        "low": 10,
                        "moderate": 0,
                        "high": 0,
                        "severe": 0,
                        "no_travel": 0,
                        "low_miles": 100.0,
                        "moderate_miles": 0.0,
                        "high_miles": 0.0,
                        "severe_miles": 0.0,
                        "no_travel_miles": 0.0,
                        "unavailable_miles": 0.0,
                    },
                }
            ]
        }
        resp = self.client.post("/api/recommendations/", data=payload, format="json")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data["recommended_route_id"], "route-flat")

    def test_api_rejects_duplicate_route_ids(self) -> None:
        payload = {"routes": [_make_route("dup"), _make_route("dup")]}
        resp = self.client.post("/api/recommendations/", data=payload, format="json")
        self.assertEqual(resp.status_code, 400)
        self.assertFalse(resp.data["success"])

    def test_api_rejects_negative_distance_duration_and_exposure(self) -> None:
        resp_dist = self.client.post(
            "/api/recommendations/", data={"routes": [_make_route("r1", distance_miles=-5)]}, format="json"
        )
        self.assertEqual(resp_dist.status_code, 400)

        resp_dur = self.client.post(
            "/api/recommendations/", data={"routes": [_make_route("r1", duration_seconds=-60)]}, format="json"
        )
        self.assertEqual(resp_dur.status_code, 400)

        resp_exp = self.client.post(
            "/api/recommendations/", data={"routes": [_make_route("r1", low_mi=-1, unavail_mi=101)]}, format="json"
        )
        self.assertEqual(resp_exp.status_code, 400)

    def test_api_rejects_inconsistent_exposure_and_checkpoint_counts(self) -> None:
        resp_exp_sum = self.client.post(
            "/api/recommendations/",
            data={"routes": [_make_route("r1", distance_miles=100, low_mi=50)]},
            format="json",
        )
        self.assertEqual(resp_exp_sum.status_code, 400)

        resp_counts = self.client.post(
            "/api/recommendations/",
            data={"routes": [_make_route("r1", total_cp=10, assessed_cp=8, unavail_cp=5, low_c=8)]},
            format="json",
        )
        self.assertEqual(resp_counts.status_code, 400)

    def test_api_rejects_all_missing_risk_summaries(self) -> None:
        resp = self.client.post(
            "/api/recommendations/",
            data={"routes": [{"route_id": "r1", "distance_miles": 100, "duration_seconds": 3600, "risk_summary": None}]},
            format="json",
        )
        self.assertEqual(resp.status_code, 400)
        self.assertFalse(resp.data["success"])

    def test_api_rejects_non_finite_and_boolean_values(self) -> None:
        resp_bool = self.client.post(
            "/api/recommendations/",
            data={"routes": [_make_route("r1", distance_miles=True)]},  # type: ignore[arg-type]
            format="json",
        )
        self.assertEqual(resp_bool.status_code, 400)
