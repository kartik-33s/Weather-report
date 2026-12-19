"""Unit tests for POST /api/routes/ using mocked Google Routes API calls."""

from __future__ import annotations

import io
import json
import urllib.error
from unittest.mock import MagicMock, patch

from django.test import TestCase, override_settings
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APIClient


def _build_mock_google_response(payload: dict) -> MagicMock:
    mock_resp = MagicMock()
    mock_resp.read.return_value = json.dumps(payload).encode("utf-8")
    mock_cm = MagicMock()
    mock_cm.__enter__.return_value = mock_resp
    mock_cm.__exit__.return_value = False
    return mock_cm


SAMPLE_GOOGLE_ROUTES_PAYLOAD = {
    "routes": [
        {
            "description": "NH154 and NH205",
            "distanceMeters": 230400,
            "duration": "18720s",
            "routeLabels": ["DEFAULT_ROUTE"],
            "polyline": {"encodedPolyline": "abc123poly"},
            "legs": [
                {
                    "distanceMeters": 230400,
                    "duration": "18720s",
                    "startLocation": {"latLng": {"latitude": 32.1109, "longitude": 76.5363}},
                    "endLocation": {"latLng": {"latitude": 30.7333, "longitude": 76.7794}},
                }
            ],
        },
        {
            "description": "NH303",
            "distanceMeters": 248000,
            "duration": "19800s",
            "routeLabels": ["DEFAULT_ROUTE_ALTERNATE"],
            "polyline": {"encodedPolyline": "def456poly"},
            "legs": [
                {
                    "distanceMeters": 248000,
                    "duration": "19800s",
                    "startLocation": {"latLng": {"latitude": 32.1109, "longitude": 76.5363}},
                    "endLocation": {"latLng": {"latitude": 30.7333, "longitude": 76.7794}},
                }
            ],
        },
        {
            "description": "SH15",
            "distanceMeters": 261000,
            "duration": "21600s",
            "routeLabels": ["DEFAULT_ROUTE_ALTERNATE"],
            "polyline": {"encodedPolyline": "ghi789poly"},
            "legs": [
                {
                    "distanceMeters": 261000,
                    "duration": "21600s",
                    "startLocation": {"latLng": {"latitude": 32.1109, "longitude": 76.5363}},
                    "endLocation": {"latLng": {"latitude": 30.7333, "longitude": 76.7794}},
                }
            ],
        },
        {
            "description": "Extra route beyond max 3",
            "distanceMeters": 299000,
            "duration": "25200s",
            "polyline": {"encodedPolyline": "extra"},
            "legs": [],
        },
    ]
}


@override_settings(GOOGLE_MAPS_API_KEY="test-server-key-never-expose")
class RoutesEndpointTests(TestCase):
    """Verify request validation, Google API error handling, and route serialization."""

    def setUp(self) -> None:
        self.client = APIClient()
        self.url = reverse("compute-routes")

    def test_valid_route_request_returns_up_to_three_routes(self) -> None:
        """Valid request serializes up to 3 routes and never exposes server API key."""
        mock_cm = _build_mock_google_response(SAMPLE_GOOGLE_ROUTES_PAYLOAD)
        with patch("apps.routes.services.google_routes_service.urllib.request.urlopen", return_value=mock_cm) as mock_open:
            response = self.client.post(
                self.url,
                {
                    "origin": "Palampur, Himachal Pradesh, India",
                    "destination": "Chandigarh, India",
                },
                format="json",
            )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        body = response.json()
        self.assertTrue(body["success"])
        self.assertEqual(len(body["routes"]), 3)
        self.assertNotIn("test-server-key-never-expose", response.content.decode("utf-8"))

        first = body["routes"][0]
        self.assertEqual(first["route_id"], "route_1")
        self.assertEqual(first["distance_meters"], 230400)
        self.assertEqual(first["duration_seconds"], 18720)
        self.assertEqual(first["distance_text"], "230 km")
        self.assertEqual(first["duration_text"], "5 hrs 12 min")
        self.assertEqual(first["encoded_polyline"], "abc123poly")
        self.assertEqual(first["summary"], "NH154 and NH205")
        self.assertEqual(first["origin_location"], {"lat": 32.1109, "lng": 76.5363})
        self.assertEqual(first["destination_location"], {"lat": 30.7333, "lng": 76.7794})

        sent_request = mock_open.call_args.args[0]
        self.assertEqual(sent_request.get_header("X-goog-api-key"), "test-server-key-never-expose")
        self.assertIn("routes.polyline.encodedPolyline", sent_request.get_header("X-goog-fieldmask"))
        sent_payload = json.loads(sent_request.data.decode("utf-8"))
        self.assertTrue(sent_payload["computeAlternativeRoutes"])
        self.assertEqual(sent_payload["travelMode"], "DRIVE")

    def test_missing_origin_returns_400(self) -> None:
        response = self.client.post(self.url, {"destination": "Chandigarh, India"}, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(response.json()["success"])
        self.assertIn("origin", response.json()["details"])

    def test_missing_destination_returns_400(self) -> None:
        response = self.client.post(self.url, {"origin": "Palampur, India"}, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(response.json()["success"])
        self.assertIn("destination", response.json()["details"])

    def test_google_api_error_returns_safe_error_response(self) -> None:
        err_body = json.dumps(
            {"error": {"status": "PERMISSION_DENIED", "message": "key test-server-key-never-expose denied"}}
        ).encode("utf-8")
        http_err = urllib.error.HTTPError(
            url="https://routes.googleapis.com/directions/v2:computeRoutes",
            code=403,
            msg="Forbidden",
            hdrs={},
            fp=io.BytesIO(err_body),
        )
        with patch("apps.routes.services.google_routes_service.urllib.request.urlopen", side_effect=http_err):
            response = self.client.post(
                self.url,
                {"origin": "Palampur, India", "destination": "Chandigarh, India"},
                format="json",
            )

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertFalse(response.json()["success"])
        self.assertEqual(response.json()["code"], "PERMISSION_DENIED")
        self.assertNotIn("test-server-key-never-expose", response.content.decode("utf-8"))

    def test_google_api_timeout_returns_504(self) -> None:
        with patch(
            "apps.routes.services.google_routes_service.urllib.request.urlopen",
            side_effect=TimeoutError("timed out"),
        ):
            response = self.client.post(
                self.url,
                {"origin": "Palampur, India", "destination": "Chandigarh, India"},
                format="json",
            )

        self.assertEqual(response.status_code, status.HTTP_504_GATEWAY_TIMEOUT)
        self.assertFalse(response.json()["success"])
        self.assertEqual(response.json()["code"], "TIMEOUT")

    def test_empty_routes_response_returns_empty_list(self) -> None:
        mock_cm = _build_mock_google_response({"routes": []})
        with patch("apps.routes.services.google_routes_service.urllib.request.urlopen", return_value=mock_cm):
            response = self.client.post(
                self.url,
                {"origin": "Palampur, India", "destination": "Chandigarh, India"},
                format="json",
            )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.json()["success"])
        self.assertEqual(response.json()["routes"], [])

    @override_settings(GOOGLE_MAPS_API_KEY="")
    def test_missing_server_api_key_returns_503(self) -> None:
        response = self.client.post(
            self.url,
            {"origin": "Palampur, India", "destination": "Chandigarh, India"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)
        self.assertEqual(response.json()["code"], "API_KEY_MISSING")

    def test_coordinate_route_request_sends_latlng_waypoints(self) -> None:
        """Selected autocomplete coordinates should be sent as exact Routes API v2 latLng waypoints."""
        mock_cm = _build_mock_google_response(SAMPLE_GOOGLE_ROUTES_PAYLOAD)
        with patch(
            "apps.routes.services.google_routes_service.urllib.request.urlopen",
            return_value=mock_cm,
        ) as mock_open:
            response = self.client.post(
                self.url,
                {
                    "origin": "New Delhi Railway Station, New Delhi, Delhi, India",
                    "destination": "Chandigarh, India",
                    "origin_place_id": "ChIJ-origin-1",
                    "destination_place_id": "ChIJ-dest-2",
                    "origin_location": {"lat": 28.6429, "lng": 77.2191},
                    "destination_location": {"lat": 30.7333, "lng": 76.7794},
                },
                format="json",
            )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.json()["success"])
        sent_request = mock_open.call_args.args[0]
        sent_payload = json.loads(sent_request.data.decode("utf-8"))
        self.assertEqual(
            sent_payload["origin"],
            {"location": {"latLng": {"latitude": 28.6429, "longitude": 77.2191}}},
        )
        self.assertEqual(
            sent_payload["destination"],
            {"location": {"latLng": {"latitude": 30.7333, "longitude": 76.7794}}},
        )

    def test_invalid_coordinates_return_400(self) -> None:
        response = self.client.post(
            self.url,
            {
                "origin": "Delhi, India",
                "destination": "Chandigarh, India",
                "origin_location": {"lat": 95.0, "lng": 77.209},
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(response.json()["success"])
        self.assertIn("origin_location", response.json()["details"])

    def test_same_place_id_returns_400(self) -> None:
        response = self.client.post(
            self.url,
            {
                "origin": "Delhi",
                "destination": "New Delhi, Delhi, India",
                "origin_place_id": "ChIJL_P_CXMEDTkRw0ZdG-0GVvw",
                "destination_place_id": "ChIJL_P_CXMEDTkRw0ZdG-0GVvw",
                "origin_location": {"lat": 28.7041, "lng": 77.1025},
                "destination_location": {"lat": 28.7042, "lng": 77.1026},
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(response.json()["success"])
        self.assertIn("destination", response.json()["details"])

    def test_same_coordinates_return_400(self) -> None:
        response = self.client.post(
            self.url,
            {
                "origin": "Terminal A",
                "destination": "Terminal B",
                "origin_location": {"lat": 28.5562, "lng": 77.1000},
                "destination_location": {"lat": 28.5562, "lng": 77.1000},
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(response.json()["success"])
        self.assertIn("destination", response.json()["details"])

