"""Unit and DRF API tests for checkpoint/route risk analysis and distance exposure."""

from __future__ import annotations

from django.test import SimpleTestCase
from rest_framework.test import APIClient

from apps.risk_engine.services.route_risk_analyzer import (
    analyze_route_risk,
    calculate_checkpoint_risk,
)


class RouteRiskAnalyzerAndApiTests(SimpleTestCase):
    """Comprehensive deterministic tests for Phase 5 risk API and aggregation."""

    def setUp(self) -> None:
        self.client = APIClient()

    def test_multiple_hazards_and_highest_risk_selection(self) -> None:
        cp = {
            "checkpoint_id": "cp_multi",
            "distance_from_start_miles": 25.0,
            "estimated_arrival_time": "2026-12-20T09:00:00+05:30",
            "weather_status": "available",
            "weather": {
                "wind_mph": 30.0,           # moderate
                "precip_in": 0.60,          # severe
                "snowfall_in_per_hour": 1.5 # high
            },
        }
        result = calculate_checkpoint_risk(cp, load_weight_lbs=25000.0)
        self.assertEqual(result["risk_status"], "assessed")
        self.assertEqual(result["wind_risk"], "moderate")
        self.assertEqual(result["rain_risk"], "severe")
        self.assertEqual(result["snow_risk"], "high")
        self.assertIsNone(result["load_adjustment"])
        self.assertEqual(result["final_risk"], "severe")
        self.assertEqual(result["missing_measurements"], [])

    def test_null_individual_measurements_produce_partial_status(self) -> None:
        base_cp = {
            "checkpoint_id": "cp_partial",
            "distance_from_start_miles": 0.0,
            "estimated_arrival_time": "2026-12-20T08:00:00+05:30",
            "weather_status": "available",
        }

        no_wind = calculate_checkpoint_risk(
            {**base_cp, "weather": {"wind_mph": None, "precip_in": 0.05, "snowfall_in_per_hour": 0.0}},
            load_weight_lbs=20000.0,
        )
        self.assertEqual(no_wind["risk_status"], "partial")
        self.assertIsNone(no_wind["wind_risk"])
        self.assertEqual(no_wind["rain_risk"], "low")
        self.assertEqual(no_wind["snow_risk"], "low")
        self.assertEqual(no_wind["missing_measurements"], ["wind_mph"])

        no_rain = calculate_checkpoint_risk(
            {**base_cp, "weather": {"wind_mph": 10.0, "precip_in": None, "snowfall_in_per_hour": 0.0}},
            load_weight_lbs=20000.0,
        )
        self.assertEqual(no_rain["risk_status"], "partial")
        self.assertIsNone(no_rain["rain_risk"])
        self.assertEqual(no_rain["missing_measurements"], ["precip_in"])

        no_snow = calculate_checkpoint_risk(
            {**base_cp, "weather": {"wind_mph": 10.0, "precip_in": 0.05, "snowfall_in_per_hour": None, "condition_text": "Heavy snow"}},
            load_weight_lbs=20000.0,
        )
        self.assertEqual(no_snow["risk_status"], "partial")
        self.assertIsNone(no_snow["snow_risk"])
        self.assertEqual(no_snow["missing_measurements"], ["snowfall_in_per_hour"])
        # Must NOT infer snowfall from condition_text
        self.assertEqual(no_snow["final_risk"], "low")

    def test_all_measurements_missing_or_weather_unavailable_not_low_risk(self) -> None:
        all_null = calculate_checkpoint_risk(
            {
                "checkpoint_id": "cp_all_null",
                "distance_from_start_miles": 0.0,
                "weather_status": "available",
                "weather": {"wind_mph": None, "precip_in": None, "snowfall_in_per_hour": None},
            },
            load_weight_lbs=25000.0,
        )
        self.assertEqual(all_null["risk_status"], "unavailable")
        self.assertIsNone(all_null["final_risk"])
        self.assertEqual(len(all_null["missing_measurements"]), 3)

        timeout_cp = calculate_checkpoint_risk(
            {
                "checkpoint_id": "cp_timeout",
                "distance_from_start_miles": 25.0,
                "weather_status": "api_error",
                "weather": None,
                "message": "WeatherAPI timed out.",
            },
            load_weight_lbs=25000.0,
        )
        self.assertEqual(timeout_cp["risk_status"], "unavailable")
        self.assertIsNone(timeout_cp["final_risk"])
        self.assertIn("timed out", timeout_cp["reasons"][0].lower())

    def test_phase_4_snow_cm_conversion_matches_exact_threshold(self) -> None:
        # 5.08 cm = exact 2.00 in/hr -> High; 5.10 cm > 2.00 in/hr -> Severe
        at_two_in = calculate_checkpoint_risk(
            {
                "checkpoint_id": "cp_cm_high",
                "distance_from_start_miles": 0.0,
                "weather_status": "available",
                "weather": {"wind_mph": 10.0, "precip_in": 0.0, "snow_cm": 5.08},
            },
            load_weight_lbs=20000.0,
        )
        self.assertEqual(at_two_in["snow_risk"], "high")

        above_two_in = calculate_checkpoint_risk(
            {
                "checkpoint_id": "cp_cm_severe",
                "distance_from_start_miles": 25.0,
                "weather_status": "available",
                "weather": {"wind_mph": 10.0, "precip_in": 0.0, "snow_cm": 5.10},
            },
            load_weight_lbs=20000.0,
        )
        self.assertEqual(above_two_in["snow_risk"], "severe")

    def test_distance_exposure_handles_shorter_final_segment_accurately(self) -> None:
        checkpoints = [
            {
                "checkpoint_id": "cp_0",
                "distance_from_start_miles": 0.0,
                "weather_status": "available",
                "weather": {"wind_mph": 10.0, "precip_in": 0.0, "snowfall_in_per_hour": 0.0},
            },
            {
                "checkpoint_id": "cp_25",
                "distance_from_start_miles": 25.0,
                "weather_status": "available",
                "weather": {"wind_mph": 40.0, "precip_in": 0.0, "snowfall_in_per_hour": 0.0},
            },
            {
                "checkpoint_id": "cp_40",
                "distance_from_start_miles": 40.0,
                "weather_status": "forecast_unavailable",
                "weather": None,
            },
        ]
        # Midpoint segments: 0..12.5 (12.5 mi low), 12.5..32.5 (20.0 mi severe w/ 42k lb), 32.5..40 (7.5 mi unavailable)
        result = analyze_route_risk("route_dist", load_weight_lbs=42000.0, checkpoints=checkpoints)
        summary = result["risk_summary"]
        self.assertEqual(summary["total_checkpoints"], 3)
        self.assertEqual(summary["assessed_checkpoints"], 2)
        self.assertEqual(summary["unavailable_checkpoints"], 1)
        self.assertEqual(summary["low"], 1)
        self.assertEqual(summary["severe"], 1)
        self.assertEqual(summary["highest_risk"], "severe")
        self.assertEqual(summary["distance_exposure_miles"]["low"], 12.5)
        self.assertEqual(summary["distance_exposure_miles"]["severe"], 20.0)
        self.assertEqual(summary["distance_exposure_miles"]["unavailable"], 7.5)
        self.assertEqual(summary["total_distance_miles"], 40.0)

    def test_api_endpoint_prompt_example_and_multiple_routes(self) -> None:
        payload = {
            "route_id": "route-1",
            "load_weight_lbs": 42000,
            "checkpoints": [
                {
                    "checkpoint_id": "cp-001",
                    "distance_from_start_miles": 0,
                    "estimated_arrival_time": "2026-12-20T08:30:00+05:30",
                    "weather_status": "available",
                    "weather": {
                        "wind_mph": 40,
                        "precip_in": 0.05,
                        "snowfall_in_per_hour": 0.0,
                    },
                },
                {
                    "checkpoint_id": "cp-002",
                    "distance_from_start_miles": 25,
                    "estimated_arrival_time": "2026-12-20T09:30:00+05:30",
                    "weather_status": "available",
                    "weather": {
                        "wind_mph": 47,
                        "precip_in": 0.12,
                        "snowfall_in_per_hour": 0.0,
                    },
                },
            ],
        }
        resp = self.client.post("/api/risk/route/", data=payload, format="json")
        self.assertEqual(resp.status_code, 200)
        self.assertTrue(resp.data["success"])
        self.assertEqual(resp.data["risk_summary"]["severe"], 1)
        self.assertEqual(resp.data["risk_summary"]["no_travel"], 1)
        self.assertEqual(resp.data["risk_summary"]["highest_risk"], "no_travel")

        cp1, cp2 = resp.data["checkpoints"]
        self.assertEqual(cp1["wind_risk"], "high")
        self.assertEqual(cp1["rain_risk"], "low")
        self.assertEqual(cp1["snow_risk"], "low")
        self.assertEqual(cp1["load_adjustment"], "severe")
        self.assertEqual(cp1["final_risk"], "severe")

        self.assertEqual(cp2["wind_risk"], "severe")
        self.assertEqual(cp2["rain_risk"], "moderate")
        self.assertEqual(cp2["snow_risk"], "low")
        self.assertEqual(cp2["load_adjustment"], "no_travel")
        self.assertEqual(cp2["final_risk"], "no_travel")

        # Second route with same load weight
        resp2 = self.client.post(
            "/api/risk/route/",
            data={
                "route_id": "route-2",
                "load_weight_lbs": 42000,
                "checkpoints": [
                    {
                        "checkpoint_id": "cp-201",
                        "distance_from_start_miles": 0,
                        "weather_status": "available",
                        "weather": {"wind_mph": 12, "precip_in": 0.0, "snow_cm": 0.0},
                    }
                ],
            },
            format="json",
        )
        self.assertEqual(resp2.status_code, 200)
        self.assertEqual(resp2.data["risk_summary"]["low"], 1)
        self.assertEqual(resp2.data["risk_summary"]["no_travel"], 0)

    def test_api_rejects_invalid_load_weights(self) -> None:
        base_cp = [
            {
                "checkpoint_id": "cp-1",
                "distance_from_start_miles": 0,
                "weather_status": "available",
                "weather": {"wind_mph": 10, "precip_in": 0, "snow_cm": 0},
            }
        ]
        for bad_weight in (0, -500, "", None, "abc", True):
            with self.subTest(bad_weight=bad_weight):
                resp = self.client.post(
                    "/api/risk/route/",
                    data={"route_id": "route-bad", "load_weight_lbs": bad_weight, "checkpoints": base_cp},
                    format="json",
                )
                self.assertEqual(resp.status_code, 400)
                self.assertFalse(resp.data["success"])

    def test_api_rejects_missing_load_weight_and_duplicate_checkpoints(self) -> None:
        resp_missing = self.client.post(
            "/api/risk/route/",
            data={
                "route_id": "route-1",
                "checkpoints": [{"checkpoint_id": "cp-1", "distance_from_start_miles": 0}],
            },
            format="json",
        )
        self.assertEqual(resp_missing.status_code, 400)

        resp_dup = self.client.post(
            "/api/risk/route/",
            data={
                "route_id": "route-1",
                "load_weight_lbs": 35000,
                "checkpoints": [
                    {"checkpoint_id": "cp-1", "distance_from_start_miles": 0},
                    {"checkpoint_id": "cp-1", "distance_from_start_miles": 25},
                ],
            },
            format="json",
        )
        self.assertEqual(resp_dup.status_code, 400)
