"""
Automated unit and API tests for Phase 3 route checkpoint generation.

Covers polyline decoding, Haversine distance, 10/25/50 mile intervals,
START/DESTINATION endpoints, deduplication, sequence numbering, proportional
ETA calculation, missing departure datetime handling, and multi-route requests.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import List, Tuple

from django.test import SimpleTestCase
from rest_framework.test import APIClient

from apps.checkpoints.services.checkpoint_generator import (
    MILES_TO_KM,
    CheckpointGenerationError,
    decode_encoded_polyline,
    generate_route_checkpoints,
    haversine_distance_km,
)


def _encode_value(value: int) -> str:
    """Encode a signed coordinate delta using Google Encoded Polyline Algorithm."""
    signed = ~(value << 1) if value < 0 else (value << 1)
    chunks: List[str] = []
    while signed >= 0x20:
        chunks.append(chr((0x20 | (signed & 0x1F)) + 63))
        signed >>= 5
    chunks.append(chr(signed + 63))
    return "".join(chunks)


def _encode_polyline(points: List[Tuple[float, float]]) -> str:
    """Encode (lat, lng) coordinate pairs for test fixtures."""
    encoded: List[str] = []
    prev_lat = 0
    prev_lng = 0
    for lat, lng in points:
        lat_e5 = int(round(lat * 1e5))
        lng_e5 = int(round(lng * 1e5))
        encoded.append(_encode_value(lat_e5 - prev_lat))
        encoded.append(_encode_value(lng_e5 - prev_lng))
        prev_lat = lat_e5
        prev_lng = lng_e5
    return "".join(encoded)


# Straight north-south polyline spanning ~1 degree of latitude (~69.09 miles / ~111.19 km)
NORTH_SOUTH_POINTS: List[Tuple[float, float]] = [
    (30.0, 76.0),
    (30.25, 76.0),
    (30.5, 76.0),
    (30.75, 76.0),
    (31.0, 76.0),
]
NORTH_SOUTH_POLYLINE = _encode_polyline(NORTH_SOUTH_POINTS)


class CheckpointGeneratorServiceTests(SimpleTestCase):
    """Unit tests for polyline decoding, Haversine distance, and checkpoint generation."""

    def test_valid_encoded_polyline_decoding(self) -> None:
        # Official Google sample polyline
        sample = "_p~iF~ps|U_ulLnnqC_mqNvxq`@"
        decoded = decode_encoded_polyline(sample)
        self.assertEqual(len(decoded), 3)
        self.assertAlmostEqual(decoded[0][0], 38.5, places=4)
        self.assertAlmostEqual(decoded[0][1], -120.2, places=4)
        self.assertAlmostEqual(decoded[1][0], 40.7, places=4)
        self.assertAlmostEqual(decoded[1][1], -120.95, places=4)
        self.assertAlmostEqual(decoded[2][0], 43.252, places=4)
        self.assertAlmostEqual(decoded[2][1], -126.453, places=4)

    def test_invalid_encoded_polyline_handling(self) -> None:
        for bad_polyline in ["", "   ", "_p~i", "\x10\x11\x12", _encode_polyline([(30.0, 76.0)])]:
            with self.assertRaises(CheckpointGenerationError) as ctx:
                decode_encoded_polyline(bad_polyline)
            self.assertEqual(ctx.exception.error_code, "INVALID_POLYLINE")

    def test_haversine_distance_calculation(self) -> None:
        # 1 degree of latitude on a sphere is ~111.195 km
        distance_km = haversine_distance_km(30.0, 76.0, 31.0, 76.0)
        self.assertAlmostEqual(distance_km, 111.195, delta=0.1)
        self.assertAlmostEqual(haversine_distance_km(30.0, 76.0, 30.0, 76.0), 0.0, places=6)

    def test_checkpoint_generation_10_mile_interval(self) -> None:
        result = generate_route_checkpoints(
            route_id="route_1",
            encoded_polyline=NORTH_SOUTH_POLYLINE,
            distance_meters=111195,
            duration_seconds=7200,
            interval_miles=10,
        )
        checkpoints = result["checkpoints"]
        # ~69.09 miles -> START + 10,20,30,40,50,60 + DESTINATION = 8 checkpoints
        self.assertEqual(len(checkpoints), 8)
        self.assertEqual(checkpoints[1]["distance_from_origin_miles"], 10.0)
        self.assertAlmostEqual(checkpoints[1]["distance_from_origin_km"], round(10 * MILES_TO_KM, 2), places=2)
        self.assertEqual(checkpoints[-2]["distance_from_origin_miles"], 60.0)

    def test_checkpoint_generation_25_mile_interval(self) -> None:
        result = generate_route_checkpoints(
            route_id="route_1",
            encoded_polyline=NORTH_SOUTH_POLYLINE,
            distance_meters=111195,
            duration_seconds=7200,
            interval_miles=25,
        )
        checkpoints = result["checkpoints"]
        # ~69.09 miles -> START + 25 + 50 + DESTINATION = 4 checkpoints
        self.assertEqual(len(checkpoints), 4)
        self.assertEqual(checkpoints[1]["distance_from_origin_miles"], 25.0)
        self.assertEqual(checkpoints[2]["distance_from_origin_miles"], 50.0)

    def test_checkpoint_generation_50_mile_interval(self) -> None:
        result = generate_route_checkpoints(
            route_id="route_1",
            encoded_polyline=NORTH_SOUTH_POLYLINE,
            distance_meters=111195,
            duration_seconds=7200,
            interval_miles=50,
        )
        checkpoints = result["checkpoints"]
        # ~69.09 miles -> START + 50 + DESTINATION = 3 checkpoints
        self.assertEqual(len(checkpoints), 3)
        self.assertEqual(checkpoints[1]["distance_from_origin_miles"], 50.0)

    def test_start_and_destination_checkpoints_and_sequence(self) -> None:
        departure = datetime(2026, 12, 20, 8, 0, 0, tzinfo=timezone(timedelta(hours=5, minutes=30)))
        result = generate_route_checkpoints(
            route_id="route_alpha",
            encoded_polyline=NORTH_SOUTH_POLYLINE,
            distance_meters=111195,
            duration_seconds=3600,
            interval_miles=25,
            departure_datetime=departure,
        )
        checkpoints = result["checkpoints"]

        # START checkpoint
        start_cp = checkpoints[0]
        self.assertEqual(start_cp["checkpoint_id"], "route_alpha_cp_001")
        self.assertEqual(start_cp["sequence_number"], 1)
        self.assertEqual(start_cp["checkpoint_type"], "START")
        self.assertEqual(start_cp["distance_from_origin_miles"], 0.0)
        self.assertEqual(start_cp["estimated_arrival_time"], departure.isoformat())

        # DESTINATION checkpoint
        end_cp = checkpoints[-1]
        expected_eta = (departure + timedelta(seconds=3600)).isoformat()
        self.assertEqual(end_cp["checkpoint_type"], "DESTINATION")
        self.assertEqual(end_cp["estimated_arrival_time"], expected_eta)
        self.assertAlmostEqual(end_cp["latitude"], 31.0, places=5)
        self.assertAlmostEqual(end_cp["longitude"], 76.0, places=5)

        # Sequential numbering with no gaps or duplicates
        sequences = [cp["sequence_number"] for cp in checkpoints]
        self.assertEqual(sequences, list(range(1, len(checkpoints) + 1)))
        ids = [cp["checkpoint_id"] for cp in checkpoints]
        self.assertEqual(len(ids), len(set(ids)))

    def test_no_duplicate_checkpoints_near_exact_interval_multiple(self) -> None:
        # Compute a latitude delta that is almost exactly 25.0 miles
        exact_25_mi_lat = 30.0 + (25.0 * MILES_TO_KM) / 111.195
        exact_polyline = _encode_polyline([(30.0, 76.0), (exact_25_mi_lat, 76.0)])
        result = generate_route_checkpoints(
            route_id="route_exact",
            encoded_polyline=exact_polyline,
            distance_meters=int(round(25 * MILES_TO_KM * 1000)),
            duration_seconds=1800,
            interval_miles=25,
        )
        checkpoints = result["checkpoints"]
        self.assertEqual(len(checkpoints), 2)
        self.assertEqual(checkpoints[0]["checkpoint_type"], "START")
        self.assertEqual(checkpoints[1]["checkpoint_type"], "DESTINATION")

    def test_arrival_time_proportional_calculation(self) -> None:
        departure = datetime(2026, 12, 20, 8, 0, 0, tzinfo=timezone.utc)
        total_duration = 10000
        result = generate_route_checkpoints(
            route_id="route_eta",
            encoded_polyline=NORTH_SOUTH_POLYLINE,
            distance_meters=111195,
            duration_seconds=total_duration,
            interval_miles=25,
            departure_datetime=departure,
        )
        cp_25 = result["checkpoints"][1]
        ratio = cp_25["distance_from_origin_km"] / result["total_distance_km"]
        expected_dt = departure + timedelta(seconds=round(total_duration * ratio))
        actual_dt = datetime.fromisoformat(cp_25["estimated_arrival_time"])
        self.assertLessEqual(abs((actual_dt - expected_dt).total_seconds()), 2.0)

    def test_missing_departure_datetime_returns_null_etas(self) -> None:
        result = generate_route_checkpoints(
            route_id="route_no_eta",
            encoded_polyline=NORTH_SOUTH_POLYLINE,
            distance_meters=111195,
            duration_seconds=7200,
            interval_miles=25,
            departure_datetime=None,
        )
        for cp in result["checkpoints"]:
            self.assertIsNone(cp["estimated_arrival_time"])


class CheckpointApiViewTests(SimpleTestCase):
    """API tests for POST /api/checkpoints/generate/."""

    def setUp(self) -> None:
        self.client = APIClient()

    def test_invalid_interval_rejected(self) -> None:
        response = self.client.post(
            "/api/checkpoints/generate/",
            data={
                "routes": [
                    {
                        "route_id": "route_1",
                        "encoded_polyline": NORTH_SOUTH_POLYLINE,
                        "distance_meters": 111195,
                        "duration_seconds": 7200,
                    }
                ],
                "interval_miles": 15,
            },
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertFalse(response.data["success"])
        self.assertIn("interval_miles", response.data["details"])

    def test_invalid_route_data_rejected(self) -> None:
        # Empty routes list
        empty_resp = self.client.post(
            "/api/checkpoints/generate/",
            data={"routes": [], "interval_miles": 25},
            format="json",
        )
        self.assertEqual(empty_resp.status_code, 400)

        # Negative distance / duration
        neg_resp = self.client.post(
            "/api/checkpoints/generate/",
            data={
                "routes": [
                    {
                        "route_id": "route_bad",
                        "encoded_polyline": NORTH_SOUTH_POLYLINE,
                        "distance_meters": -100,
                        "duration_seconds": 0,
                    }
                ],
                "interval_miles": 25,
            },
            format="json",
        )
        self.assertEqual(neg_resp.status_code, 400)

        # Invalid departure datetime
        bad_dt_resp = self.client.post(
            "/api/checkpoints/generate/",
            data={
                "routes": [
                    {
                        "route_id": "route_1",
                        "encoded_polyline": NORTH_SOUTH_POLYLINE,
                        "distance_meters": 111195,
                        "duration_seconds": 7200,
                    }
                ],
                "interval_miles": 25,
                "departure_datetime": "not-a-valid-date",
            },
            format="json",
        )
        self.assertEqual(bad_dt_resp.status_code, 400)

    def test_multiple_routes_in_single_request(self) -> None:
        alt_polyline = _encode_polyline([(30.0, 76.0), (30.5, 76.3), (31.0, 76.0)])
        third_polyline = _encode_polyline([(30.0, 76.0), (30.5, 75.6), (31.0, 76.0)])

        response = self.client.post(
            "/api/checkpoints/generate/",
            data={
                "routes": [
                    {
                        "route_id": "route_1",
                        "encoded_polyline": NORTH_SOUTH_POLYLINE,
                        "distance_meters": 111195,
                        "duration_seconds": 7200,
                    },
                    {
                        "route_id": "route_2",
                        "encoded_polyline": alt_polyline,
                        "distance_meters": 124000,
                        "duration_seconds": 8100,
                    },
                    {
                        "route_id": "route_3",
                        "encoded_polyline": third_polyline,
                        "distance_meters": 135000,
                        "duration_seconds": 8600,
                    },
                ],
                "interval_miles": 25,
                "departure_datetime": "2026-12-20T08:00:00+05:30",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data["success"])
        self.assertTrue(response.data["departure_time_provided"])
        self.assertEqual(len(response.data["routes"]), 3)
        route_ids = [item["route_id"] for item in response.data["routes"]]
        self.assertEqual(route_ids, ["route_1", "route_2", "route_3"])
        for item in response.data["routes"]:
            self.assertEqual(item["interval_miles"], 25)
            self.assertEqual(item["checkpoints"][0]["checkpoint_type"], "START")
            self.assertEqual(item["checkpoints"][-1]["checkpoint_type"], "DESTINATION")
            self.assertEqual(item["checkpoints"][0]["estimated_arrival_time"], "2026-12-20T08:00:00+05:30")

    def test_departure_timezone_offsets_preserved_across_checkpoints(self) -> None:
        cases = [
            ("2026-12-20T08:00:00+05:30", "+05:30", "2026-12-20T10:00:00+05:30"),
            ("2026-12-20T08:00:00+00:00", "+00:00", "2026-12-20T10:00:00+00:00"),
            ("2026-12-20T08:00:00-04:00", "-04:00", "2026-12-20T10:00:00-04:00"),
        ]
        duration_seconds = 7200  # 2 hours

        for departure_input, expected_offset, expected_destination_eta in cases:
            with self.subTest(departure_input=departure_input):
                response = self.client.post(
                    "/api/checkpoints/generate/",
                    data={
                        "routes": [
                            {
                                "route_id": "route_tz",
                                "encoded_polyline": NORTH_SOUTH_POLYLINE,
                                "distance_meters": 111195,
                                "duration_seconds": duration_seconds,
                            }
                        ],
                        "interval_miles": 25,
                        "departure_datetime": departure_input,
                    },
                    format="json",
                )
                self.assertEqual(response.status_code, 200)
                route_result = response.data["routes"][0]
                checkpoints = route_result["checkpoints"]

                # START matches supplied departure_datetime exactly including offset
                self.assertEqual(checkpoints[0]["estimated_arrival_time"], departure_input)
                # DESTINATION matches departure + duration with the same offset
                self.assertEqual(checkpoints[-1]["estimated_arrival_time"], expected_destination_eta)

                # Every checkpoint retains the original offset and intermediate ETA is proportional
                departure_dt = datetime.fromisoformat(departure_input)
                for cp in checkpoints:
                    self.assertTrue(cp["estimated_arrival_time"].endswith(expected_offset))
                    if cp["checkpoint_type"] == "INTERMEDIATE":
                        ratio = cp["distance_from_origin_km"] / route_result["total_distance_km"]
                        expected_mid = departure_dt + timedelta(seconds=round(duration_seconds * ratio))
                        actual_mid = datetime.fromisoformat(cp["estimated_arrival_time"])
                        self.assertLessEqual(abs((actual_mid - expected_mid).total_seconds()), 2.0)

    def test_z_suffix_normalized_to_utc_offset(self) -> None:
        response = self.client.post(
            "/api/checkpoints/generate/",
            data={
                "routes": [
                    {
                        "route_id": "route_z",
                        "encoded_polyline": NORTH_SOUTH_POLYLINE,
                        "distance_meters": 111195,
                        "duration_seconds": 3600,
                    }
                ],
                "interval_miles": 25,
                "departure_datetime": "2026-12-20T08:00:00Z",
            },
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        checkpoints = response.data["routes"][0]["checkpoints"]
        self.assertEqual(checkpoints[0]["estimated_arrival_time"], "2026-12-20T08:00:00+00:00")
        self.assertEqual(checkpoints[-1]["estimated_arrival_time"], "2026-12-20T09:00:00+00:00")

    def test_timezone_naive_departure_datetime_rejected(self) -> None:
        for naive_value in ["2026-12-20T08:00:00", "2026-12-20"]:
            with self.subTest(naive_value=naive_value):
                response = self.client.post(
                    "/api/checkpoints/generate/",
                    data={
                        "routes": [
                            {
                                "route_id": "route_naive",
                                "encoded_polyline": NORTH_SOUTH_POLYLINE,
                                "distance_meters": 111195,
                                "duration_seconds": 3600,
                            }
                        ],
                        "interval_miles": 25,
                        "departure_datetime": naive_value,
                    },
                    format="json",
                )
                self.assertEqual(response.status_code, 400)
                self.assertFalse(response.data["success"])
                self.assertIn("departure_datetime", response.data["details"])

    def test_api_missing_departure_datetime_returns_null_etas(self) -> None:
        response = self.client.post(
            "/api/checkpoints/generate/",
            data={
                "routes": [
                    {
                        "route_id": "route_null",
                        "encoded_polyline": NORTH_SOUTH_POLYLINE,
                        "distance_meters": 111195,
                        "duration_seconds": 3600,
                    }
                ],
                "interval_miles": 25,
            },
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.data["departure_time_provided"])
        for cp in response.data["routes"][0]["checkpoints"]:
            self.assertIsNone(cp["estimated_arrival_time"])

