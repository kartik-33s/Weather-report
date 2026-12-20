"""
Automated mocked unit and API tests for Phase 4 WeatherAPI integration.

Never performs real external HTTP calls. Covers valid parsing, timeouts,
HTTP errors, invalid/missing API key, invalid coordinates, missing arrival times,
forecast horizon boundaries, exact hour matching, +05:30 timezone preservation,
null weather fields, caching, multi-checkpoint batching, partial failure isolation,
and independence from route generation.
"""

from __future__ import annotations

import json
import urllib.error
from datetime import datetime, timedelta, timezone
from io import BytesIO
from typing import Any, Dict
from unittest.mock import MagicMock, patch

from django.core.cache import cache
from django.test import SimpleTestCase, override_settings
from rest_framework.test import APIClient

from apps.weather.services.weather_service import get_route_weather
from apps.weather.services.weatherapi_client import WeatherApiClientError, fetch_forecast

IST = timezone(timedelta(hours=5, minutes=30))
FAKE_SECRET_KEY = "test-weatherapi-secret-do-not-leak"


def _make_mock_response(payload: Dict[str, Any]) -> MagicMock:
    """Create a mock context-manager response matching urllib.request.urlopen."""
    mock_resp = MagicMock()
    mock_resp.read.return_value = json.dumps(payload).encode("utf-8")
    mock_resp.__enter__.return_value = mock_resp
    mock_resp.__exit__.return_value = False
    return mock_resp


def _make_forecast_payload(base_dt: datetime, hours_count: int = 6) -> Dict[str, Any]:
    """Build a realistic WeatherAPI forecast.json payload anchored at base_dt."""
    hours = []
    for offset in range(hours_count):
        dt = base_dt + timedelta(hours=offset)
        hours.append(
            {
                "time_epoch": int(dt.timestamp()),
                "time": dt.strftime("%Y-%m-%d %H:%M"),
                "temp_c": 18.0 + offset,
                "feelslike_c": 17.0 + offset,
                "wind_mph": 10.0 + offset,
                "wind_kph": round((10.0 + offset) * 1.60934, 1),
                "wind_degree": 270,
                "wind_dir": "W",
                "precip_mm": 0.5 * offset,
                "precip_in": round(0.02 * offset, 2),
                "snow_cm": 0.0,
                "chance_of_rain": 20,
                "chance_of_snow": 0,
                "humidity": 60,
                "cloud": 40,
                "vis_km": 10.0,
                "gust_mph": 15.0 + offset,
                "condition": {
                    "text": "Partly cloudy" if offset % 2 == 0 else "Light rain",
                    "icon": "//cdn.weatherapi.com/weather/64x64/day/116.png",
                    "code": 1003,
                },
                "is_day": 1,
            }
        )
    return {
        "forecast": {
            "forecastday": [
                {
                    "date": base_dt.strftime("%Y-%m-%d"),
                    "hour": hours,
                }
            ]
        }
    }


@override_settings(WEATHERAPI_KEY=FAKE_SECRET_KEY)
class WeatherApiClientTests(SimpleTestCase):
    """Unit tests for WeatherAPI HTTP client behavior and safe error handling."""

    def test_valid_response_parsing(self) -> None:
        base_dt = datetime(2026, 12, 20, 8, 0, tzinfo=IST)
        sample_payload = _make_forecast_payload(base_dt, hours_count=3)

        with patch("apps.weather.services.weatherapi_client.urllib.request.urlopen") as mock_open:
            mock_open.return_value = _make_mock_response(sample_payload)
            result = fetch_forecast(32.1109, 76.5363, days=2)

        self.assertIn("forecast", result)
        self.assertEqual(len(result["forecast"]["forecastday"][0]["hour"]), 3)
        called_url = mock_open.call_args[0][0].full_url
        self.assertIn("/forecast.json?", called_url)
        self.assertIn("days=2", called_url)

    def test_timeout_handling(self) -> None:
        with patch(
            "apps.weather.services.weatherapi_client.urllib.request.urlopen",
            side_effect=TimeoutError("timed out"),
        ):
            with self.assertRaises(WeatherApiClientError) as ctx:
                fetch_forecast(32.1109, 76.5363, days=1)

        self.assertEqual(ctx.exception.error_code, "TIMEOUT")
        self.assertEqual(ctx.exception.status_code, 504)
        self.assertNotIn(FAKE_SECRET_KEY, ctx.exception.message)

    def test_http_error_handling_location_not_found(self) -> None:
        err_body = BytesIO(json.dumps({"error": {"code": 1006, "message": "No matching location"}}).encode())
        http_err = urllib.error.HTTPError("https://api.weatherapi.com", 400, "Bad Request", {}, err_body)
        with patch(
            "apps.weather.services.weatherapi_client.urllib.request.urlopen",
            side_effect=http_err,
        ):
            with self.assertRaises(WeatherApiClientError) as ctx:
                fetch_forecast(0.0, 0.0, days=1)

        self.assertEqual(ctx.exception.error_code, "LOCATION_NOT_FOUND")
        self.assertFalse(ctx.exception.is_fatal)
        self.assertNotIn(FAKE_SECRET_KEY, ctx.exception.message)

    def test_invalid_api_key_handling(self) -> None:
        err_body = BytesIO(json.dumps({"error": {"code": 2006, "message": "API key is invalid"}}).encode())
        http_err = urllib.error.HTTPError("https://api.weatherapi.com", 401, "Unauthorized", {}, err_body)
        with patch(
            "apps.weather.services.weatherapi_client.urllib.request.urlopen",
            side_effect=http_err,
        ):
            with self.assertRaises(WeatherApiClientError) as ctx:
                fetch_forecast(32.1109, 76.5363, days=1)

        self.assertEqual(ctx.exception.error_code, "INVALID_API_KEY")
        self.assertTrue(ctx.exception.is_config_error)
        self.assertTrue(ctx.exception.is_fatal)
        self.assertNotIn(FAKE_SECRET_KEY, ctx.exception.message)

    @override_settings(WEATHERAPI_KEY="")
    def test_missing_api_key_handling(self) -> None:
        with self.assertRaises(WeatherApiClientError) as ctx:
            fetch_forecast(32.1109, 76.5363, days=1)

        self.assertEqual(ctx.exception.error_code, "API_KEY_MISSING")
        self.assertEqual(ctx.exception.status_code, 503)
        self.assertTrue(ctx.exception.is_config_error)

    @override_settings(WEATHERAPI_MAX_RETRIES=1)
    def test_transient_timeout_retries_once_and_succeeds(self) -> None:
        base_dt = datetime(2026, 12, 20, 8, 0, tzinfo=IST)
        sample_payload = _make_forecast_payload(base_dt, hours_count=2)

        with patch("apps.weather.services.weatherapi_client.time.sleep") as mock_sleep:
            with patch(
                "apps.weather.services.weatherapi_client.urllib.request.urlopen",
                side_effect=[TimeoutError("transient timeout"), _make_mock_response(sample_payload)],
            ) as mock_open:
                result = fetch_forecast(32.1109, 76.5363, days=1)

        self.assertEqual(mock_open.call_count, 2)
        mock_sleep.assert_called_once()
        self.assertIn("forecast", result)

    @override_settings(WEATHERAPI_MAX_RETRIES=2)
    def test_rate_limit_429_does_not_retry(self) -> None:
        err_body = BytesIO(json.dumps({"error": {"code": 2007, "message": "Quota exceeded"}}).encode())
        http_err = urllib.error.HTTPError("https://api.weatherapi.com", 429, "Too Many Requests", {}, err_body)

        with patch(
            "apps.weather.services.weatherapi_client.urllib.request.urlopen",
            side_effect=http_err,
        ) as mock_open:
            with self.assertRaises(WeatherApiClientError) as ctx:
                fetch_forecast(32.1109, 76.5363, days=1)

        self.assertEqual(mock_open.call_count, 1)
        self.assertEqual(ctx.exception.error_code, "RATE_LIMITED")
        self.assertEqual(ctx.exception.status_code, 429)
        self.assertTrue(ctx.exception.is_fatal)
        self.assertNotIn(FAKE_SECRET_KEY, ctx.exception.message)


@override_settings(WEATHERAPI_KEY=FAKE_SECRET_KEY, WEATHERAPI_MAX_FORECAST_DAYS=14)
class WeatherServiceAndApiTests(SimpleTestCase):
    """Unit and API tests for forecast matching, timezone offsets, caching, and resilience."""

    def setUp(self) -> None:
        cache.clear()
        self.client = APIClient()
        self.now_utc = datetime(2026, 12, 20, 2, 0, tzinfo=timezone.utc)
        self.ist_morning = datetime(2026, 12, 20, 8, 0, tzinfo=IST)  # 02:30 UTC

    def test_invalid_coordinates_rejected(self) -> None:
        response = self.client.post(
            "/api/weather/route/",
            data={
                "route_id": "route_1",
                "checkpoints": [
                    {
                        "checkpoint_id": "cp_1",
                        "latitude": 120.0,
                        "longitude": 76.5,
                        "distance_from_start_miles": 0,
                        "estimated_arrival_time": "2026-12-20T08:00:00+05:30",
                    }
                ],
            },
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertFalse(response.data["success"])

    def test_missing_checkpoint_arrival_time_returns_status(self) -> None:
        response = self.client.post(
            "/api/weather/route/",
            data={
                "route_id": "route_1",
                "checkpoints": [
                    {
                        "checkpoint_id": "cp_1",
                        "latitude": 32.1109,
                        "longitude": 76.5363,
                        "distance_from_start_miles": 0,
                        "estimated_arrival_time": None,
                    }
                ],
            },
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        cp = response.data["checkpoints"][0]
        self.assertEqual(cp["weather_status"], "arrival_time_missing")
        self.assertIsNone(cp["weather"])

    def test_future_forecast_within_horizon_matches_hour_and_preserves_ist_offset(self) -> None:
        payload = _make_forecast_payload(self.ist_morning, hours_count=5)
        target_cp = self.ist_morning + timedelta(hours=2)  # 10:00+05:30

        with patch(
            "apps.weather.services.weather_service.fetch_forecast",
            return_value=payload,
        ) as mock_fetch:
            result = get_route_weather(
                route_id="route_1",
                checkpoints=[
                    {
                        "checkpoint_id": "cp_2",
                        "latitude": 31.95,
                        "longitude": 76.40,
                        "distance_from_start_miles": 25.0,
                        "estimated_arrival_time": target_cp,
                    }
                ],
                now_utc=self.now_utc,
            )

        mock_fetch.assert_called_once()
        cp = result["checkpoints"][0]
        self.assertEqual(cp["weather_status"], "available")
        self.assertEqual(cp["weather"]["temperature_c"], 20.0)  # offset=2 -> 18 + 2
        self.assertEqual(cp["weather"]["weather_time"], "2026-12-20T10:00:00+05:30")
        self.assertTrue(cp["weather"]["condition_icon"].startswith("https://"))

    def test_requested_time_outside_forecast_horizon_returns_unavailable(self) -> None:
        far_future = self.now_utc + timedelta(days=25)
        with patch("apps.weather.services.weather_service.fetch_forecast") as mock_fetch:
            result = get_route_weather(
                route_id="route_1",
                checkpoints=[
                    {
                        "checkpoint_id": "cp_far",
                        "latitude": 32.11,
                        "longitude": 76.54,
                        "distance_from_start_miles": 0.0,
                        "estimated_arrival_time": far_future,
                    }
                ],
                now_utc=self.now_utc,
            )

        mock_fetch.assert_not_called()
        cp = result["checkpoints"][0]
        self.assertEqual(cp["weather_status"], "forecast_unavailable")
        self.assertIsNone(cp["weather"])
        self.assertIn("forecast horizon", cp["message"].lower())

    def test_unmatched_hour_in_provider_payload_returns_forecast_unavailable(self) -> None:
        # Provider only returns hours for today, checkpoint arrives 3 days later
        payload = _make_forecast_payload(self.ist_morning, hours_count=2)
        target_later = self.ist_morning + timedelta(days=3)

        with patch("apps.weather.services.weather_service.fetch_forecast", return_value=payload):
            result = get_route_weather(
                route_id="route_1",
                checkpoints=[
                    {
                        "checkpoint_id": "cp_later",
                        "latitude": 32.11,
                        "longitude": 76.54,
                        "distance_from_start_miles": 50.0,
                        "estimated_arrival_time": target_later,
                    }
                ],
                now_utc=self.now_utc,
            )

        self.assertEqual(result["checkpoints"][0]["weather_status"], "forecast_unavailable")
        self.assertIsNone(result["checkpoints"][0]["weather"])

    def test_missing_or_null_weather_fields_preserved_as_none(self) -> None:
        sparse_payload = {
            "forecast": {
                "forecastday": [
                    {
                        "date": "2026-12-20",
                        "hour": [
                            {
                                "time_epoch": int(self.ist_morning.timestamp()),
                                "temp_c": 14.2,
                                "condition": {"text": "Clear"},
                            }
                        ],
                    }
                ]
            }
        }
        with patch("apps.weather.services.weather_service.fetch_forecast", return_value=sparse_payload):
            result = get_route_weather(
                route_id="route_sparse",
                checkpoints=[
                    {
                        "checkpoint_id": "cp_sparse",
                        "latitude": 32.11,
                        "longitude": 76.54,
                        "distance_from_start_miles": 0.0,
                        "estimated_arrival_time": self.ist_morning,
                    }
                ],
                now_utc=self.now_utc,
            )

        weather = result["checkpoints"][0]["weather"]
        self.assertEqual(weather["temperature_c"], 14.2)
        self.assertIsNone(weather["snow_cm"])
        self.assertIsNone(weather["precip_mm"])
        self.assertIsNone(weather["gust_mph"])
        self.assertIsNone(weather["condition_icon"])

    def test_caching_avoids_duplicate_requests_for_same_grid_cell(self) -> None:
        payload = _make_forecast_payload(self.ist_morning, hours_count=4)
        checkpoints = [
            {
                "checkpoint_id": "cp_1",
                "latitude": 32.1109,
                "longitude": 76.5363,
                "distance_from_start_miles": 0.0,
                "estimated_arrival_time": self.ist_morning,
            },
            {
                "checkpoint_id": "cp_2",
                "latitude": 32.1112,
                "longitude": 76.5369,
                "distance_from_start_miles": 0.1,
                "estimated_arrival_time": self.ist_morning + timedelta(hours=1),
            },
        ]

        with patch(
            "apps.weather.services.weather_service.fetch_forecast",
            return_value=payload,
        ) as mock_fetch:
            first_result = get_route_weather("route_1", checkpoints, now_utc=self.now_utc)
            second_result = get_route_weather("route_1", checkpoints, now_utc=self.now_utc)

        # Both checkpoints share rounded cell (32.11, 76.54) and second call hits Django cache
        self.assertEqual(mock_fetch.call_count, 1)
        self.assertEqual(first_result["weather_summary"]["available"], 2)
        self.assertEqual(second_result["weather_summary"]["available"], 2)

    def test_partial_failure_isolates_single_checkpoint(self) -> None:
        payload = _make_forecast_payload(self.ist_morning, hours_count=4)

        def side_effect(latitude: float, longitude: float, days: int) -> Dict[str, Any]:
            if abs(latitude - 30.0) < 0.05:
                raise WeatherApiClientError(
                    "Temporary upstream failure.",
                    error_code="UPSTREAM_ERROR",
                    status_code=502,
                    is_fatal=False,
                )
            return payload

        with patch("apps.weather.services.weather_service.fetch_forecast", side_effect=side_effect):
            result = get_route_weather(
                route_id="route_partial",
                checkpoints=[
                    {
                        "checkpoint_id": "cp_bad",
                        "latitude": 30.0,
                        "longitude": 76.0,
                        "distance_from_start_miles": 0.0,
                        "estimated_arrival_time": self.ist_morning,
                    },
                    {
                        "checkpoint_id": "cp_good",
                        "latitude": 32.11,
                        "longitude": 76.54,
                        "distance_from_start_miles": 25.0,
                        "estimated_arrival_time": self.ist_morning + timedelta(hours=1),
                    },
                ],
                now_utc=self.now_utc,
            )

        summary = result["weather_summary"]
        self.assertEqual(summary["total_checkpoints"], 2)
        self.assertEqual(summary["available"], 1)
        self.assertEqual(summary["unavailable"], 1)
        self.assertEqual(result["checkpoints"][0]["weather_status"], "api_error")
        self.assertEqual(result["checkpoints"][1]["weather_status"], "available")

    def test_multiple_checkpoints_api_and_missing_key_response(self) -> None:
        now_ist = datetime.now(IST).replace(minute=0, second=0, microsecond=0) + timedelta(hours=1)
        payload = _make_forecast_payload(now_ist, hours_count=5)

        with patch("apps.weather.services.weather_service.fetch_forecast", return_value=payload):
            ok_resp = self.client.post(
                "/api/weather/route/",
                data={
                    "route_id": "route_1",
                    "checkpoints": [
                        {
                            "checkpoint_id": "route_1_cp_001",
                            "latitude": 32.1109,
                            "longitude": 76.5363,
                            "distance_from_start_miles": 0,
                            "estimated_arrival_time": now_ist.isoformat(),
                        },
                        {
                            "checkpoint_id": "route_1_cp_002",
                            "latitude": 31.95,
                            "longitude": 76.40,
                            "distance_from_start_miles": 25,
                            "estimated_arrival_time": (now_ist + timedelta(hours=2)).isoformat(),
                        },
                    ],
                },
                format="json",
            )

        self.assertEqual(ok_resp.status_code, 200)
        self.assertTrue(ok_resp.data["success"])
        self.assertEqual(ok_resp.data["weather_summary"]["available"], 2)
        self.assertTrue(ok_resp.data["checkpoints"][0]["estimated_arrival_time"].endswith("+05:30"))
        self.assertTrue(ok_resp.data["checkpoints"][1]["weather"]["weather_time"].endswith("+05:30"))

        # Missing API key returns 503 cleanly even when cache is warm and multiple checkpoints are sent
        with override_settings(WEATHERAPI_KEY=""):
            missing_resp = self.client.post(
                "/api/weather/route/",
                data={
                    "route_id": "route_1",
                    "checkpoints": [
                        {
                            "checkpoint_id": "route_1_cp_001",
                            "latitude": 32.1109,
                            "longitude": 76.5363,
                            "distance_from_start_miles": 0,
                            "estimated_arrival_time": now_ist.isoformat(),
                        },
                        {
                            "checkpoint_id": "route_1_cp_002",
                            "latitude": 31.95,
                            "longitude": 76.40,
                            "distance_from_start_miles": 25,
                            "estimated_arrival_time": (now_ist + timedelta(hours=2)).isoformat(),
                        },
                    ],
                },
                format="json",
            )
        self.assertEqual(missing_resp.status_code, 503)
        self.assertFalse(missing_resp.data["success"])
        self.assertEqual(missing_resp.data["code"], "API_KEY_MISSING")
        self.assertEqual(missing_resp.data["weather_status"], "configuration_error")
        self.assertEqual(missing_resp.data["checkpoints"], [])

    @override_settings(WEATHERAPI_KEY="   ")
    def test_missing_or_blank_api_key_returns_503_for_multiple_checkpoints(self) -> None:
        now_ist = datetime.now(IST).replace(minute=0, second=0, microsecond=0) + timedelta(hours=1)
        response = self.client.post(
            "/api/weather/route/",
            data={
                "route_id": "route_blank_key",
                "checkpoints": [
                    {
                        "checkpoint_id": "route_blank_key_cp_001",
                        "latitude": 32.1109,
                        "longitude": 76.5363,
                        "distance_from_start_miles": 0,
                        "estimated_arrival_time": now_ist.isoformat(),
                    },
                    {
                        "checkpoint_id": "route_blank_key_cp_002",
                        "latitude": 31.95,
                        "longitude": 76.40,
                        "distance_from_start_miles": 25,
                        "estimated_arrival_time": (now_ist + timedelta(hours=2)).isoformat(),
                    },
                ],
            },
            format="json",
        )
        self.assertEqual(response.status_code, 503)
        self.assertFalse(response.data["success"])
        self.assertEqual(response.data["code"], "API_KEY_MISSING")
        self.assertEqual(response.data["weather_status"], "configuration_error")
        self.assertEqual(response.data["checkpoints"], [])
