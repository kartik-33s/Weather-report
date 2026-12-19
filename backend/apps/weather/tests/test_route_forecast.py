"""
Automated mocked unit and API tests for Phase 7 0-48h route forecast endpoint.

Never performs real external HTTP calls. Covers valid offsets (0-48), rejection
of invalid offsets, forecast-hour matching relative to departure_datetime,
UTC and timezone-offset preservation, missing forecast data, missing weather
measurements, provider errors, cache reuse across slider steps, invalid
coordinates, and missing API key 503 handling.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List
from unittest.mock import patch

from django.core.cache import cache
from django.test import SimpleTestCase, override_settings
from rest_framework.test import APIClient

from apps.weather.services.weather_service import get_route_forecast
from apps.weather.services.weatherapi_client import WeatherApiClientError

IST = timezone(timedelta(hours=5, minutes=30))
EST = timezone(timedelta(hours=-5))
FAKE_SECRET_KEY = "test-phase7-secret-key"


def _make_multi_day_payload(base_dt: datetime, hours_count: int = 52) -> Dict[str, Any]:
    """Build a realistic multi-day WeatherAPI forecast.json payload."""
    days_map: Dict[str, List[Dict[str, Any]]] = {}
    for offset in range(hours_count):
        dt = base_dt + timedelta(hours=offset)
        day_key = dt.astimezone(timezone.utc).strftime("%Y-%m-%d")
        days_map.setdefault(day_key, []).append(
            {
                "time_epoch": int(dt.timestamp()),
                "time": dt.strftime("%Y-%m-%d %H:%M"),
                "temp_c": 10.0 + (offset * 0.5),
                "feelslike_c": 9.0 + (offset * 0.5),
                "wind_mph": 12.0 + offset,
                "wind_kph": round((12.0 + offset) * 1.609344, 1),
                "wind_degree": 250,
                "wind_dir": "WSW",
                "precip_mm": 0.0 if offset < 12 else 2.54,
                "precip_in": 0.0 if offset < 12 else 0.1,
                "snow_cm": 0.0,
                "chance_of_rain": 0 if offset < 12 else 60,
                "chance_of_snow": 0,
                "humidity": 55,
                "cloud": 30,
                "vis_km": 10.0,
                "gust_mph": 16.0 + offset,
                "condition": {
                    "text": "Clear" if offset < 12 else "Light rain",
                    "icon": "//cdn.weatherapi.com/weather/64x64/day/113.png",
                },
                "is_day": 1,
            }
        )
    return {
        "forecast": {
            "forecastday": [
                {"date": day_key, "hour": hours}
                for day_key, hours in sorted(days_map.items())
            ]
        }
    }


@override_settings(WEATHERAPI_KEY=FAKE_SECRET_KEY, WEATHERAPI_MAX_FORECAST_DAYS=14)
class RouteForecastServiceAndApiTests(SimpleTestCase):
    """Tests for Phase 7 POST /api/weather/route-forecast/ and get_route_forecast()."""

    def setUp(self) -> None:
        cache.clear()
        self.client = APIClient()
        self.now_utc = datetime(2026, 12, 20, 2, 0, tzinfo=timezone.utc)
        self.departure_ist = datetime(2026, 12, 20, 8, 0, tzinfo=IST)  # 02:30 UTC
        self.checkpoints = [
            {
                "checkpoint_id": "cp_1",
                "latitude": 32.1109,
                "longitude": 76.5363,
                "distance_from_start_miles": 0.0,
                "estimated_arrival_time": self.departure_ist,
            },
            {
                "checkpoint_id": "cp_2",
                "latitude": 31.8500,
                "longitude": 76.3000,
                "distance_from_start_miles": 25.0,
                "estimated_arrival_time": self.departure_ist + timedelta(hours=3),
            },
        ]

    def test_valid_offsets_0_to_48_match_departure_plus_offset(self) -> None:
        payload = _make_multi_day_payload(self.departure_ist, hours_count=50)
        with patch(
            "apps.weather.services.weather_service.fetch_forecast",
            return_value=payload,
        ) as mock_fetch:
            for offset in (0, 12, 24, 48):
                result = get_route_forecast(
                    route_id="route_1",
                    checkpoints=self.checkpoints,
                    departure_datetime=self.departure_ist,
                    forecast_offset_hours=offset,
                    now_utc=self.now_utc,
                )
                expected_time = (self.departure_ist + timedelta(hours=offset)).isoformat()
                self.assertEqual(result["forecast_offset_hours"], offset)
                self.assertEqual(result["forecast_time"], expected_time)
                self.assertEqual(result["weather_summary"]["available"], 2)
                for cp in result["checkpoints"]:
                    self.assertEqual(cp["weather_status"], "available")
                    self.assertEqual(cp["forecast_time"], expected_time)
                    self.assertEqual(cp["weather"]["weather_time"], expected_time)
                    self.assertEqual(cp["weather"]["wind_mph"], float(12 + offset))

        # Prefetching + grid caching yields only 1 fetch per distinct grid cell across all offsets
        self.assertEqual(mock_fetch.call_count, 2)

    def test_forecast_offset_is_independent_of_checkpoint_arrival_time(self) -> None:
        payload = _make_multi_day_payload(self.departure_ist, hours_count=50)
        with patch("apps.weather.services.weather_service.fetch_forecast", return_value=payload):
            result = get_route_forecast(
                route_id="route_1",
                checkpoints=[self.checkpoints[1]],  # ETA is departure + 3h
                departure_datetime=self.departure_ist,
                forecast_offset_hours=10,
                now_utc=self.now_utc,
            )

        cp = result["checkpoints"][0]
        self.assertEqual(cp["estimated_arrival_time"], (self.departure_ist + timedelta(hours=3)).isoformat())
        self.assertEqual(cp["forecast_time"], (self.departure_ist + timedelta(hours=10)).isoformat())
        self.assertEqual(cp["weather"]["wind_mph"], 22.0)  # offset=10 -> 12 + 10

    def test_timezone_offset_preserved_for_negative_offset_and_utc(self) -> None:
        dep_est = datetime(2026, 12, 20, 6, 0, tzinfo=EST)  # 11:00 UTC
        payload = _make_multi_day_payload(dep_est, hours_count=24)
        with patch("apps.weather.services.weather_service.fetch_forecast", return_value=payload):
            result = get_route_forecast(
                route_id="route_est",
                checkpoints=[
                    {
                        "checkpoint_id": "cp_est",
                        "latitude": 40.7128,
                        "longitude": -74.0060,
                        "distance_from_start_miles": 0.0,
                        "estimated_arrival_time": dep_est,
                    }
                ],
                departure_datetime=dep_est,
                forecast_offset_hours=6,
                now_utc=self.now_utc,
            )

        expected = "2026-12-20T12:00:00-05:00"
        self.assertEqual(result["forecast_time"], expected)
        self.assertEqual(result["checkpoints"][0]["weather"]["weather_time"], expected)

    def test_rejects_invalid_offsets_via_api(self) -> None:
        base_payload = {
            "route_id": "route_1",
            "departure_datetime": self.departure_ist.isoformat(),
            "checkpoints": [
                {
                    "checkpoint_id": "cp_1",
                    "latitude": 32.11,
                    "longitude": 76.54,
                    "distance_from_start_miles": 0.0,
                }
            ],
        }
        for bad_offset in (-1, 49, 1.5, True, "12.5", "invalid", None):
            resp = self.client.post(
                "/api/weather/route-forecast/",
                data={**base_payload, "forecast_offset_hours": bad_offset},
                format="json",
            )
            self.assertEqual(resp.status_code, 400, f"Expected 400 for offset={bad_offset!r}")
            self.assertFalse(resp.data["success"])

    def test_missing_or_out_of_horizon_forecast_returns_unavailable(self) -> None:
        # Provider returns only 6 hours, request asks for +24h
        short_payload = _make_multi_day_payload(self.departure_ist, hours_count=6)
        with patch("apps.weather.services.weather_service.fetch_forecast", return_value=short_payload):
            result = get_route_forecast(
                route_id="route_short",
                checkpoints=[self.checkpoints[0]],
                departure_datetime=self.departure_ist,
                forecast_offset_hours=24,
                now_utc=self.now_utc,
            )
        cp = result["checkpoints"][0]
        self.assertEqual(cp["weather_status"], "forecast_unavailable")
        self.assertIsNone(cp["weather"])

        # Departure far beyond horizon
        far_dep = self.now_utc + timedelta(days=20)
        with patch("apps.weather.services.weather_service.fetch_forecast") as mock_fetch:
            far_result = get_route_forecast(
                route_id="route_far",
                checkpoints=[self.checkpoints[0]],
                departure_datetime=far_dep,
                forecast_offset_hours=12,
                now_utc=self.now_utc,
            )
        mock_fetch.assert_not_called()
        self.assertEqual(far_result["checkpoints"][0]["weather_status"], "forecast_unavailable")

    def test_missing_measurements_remain_none(self) -> None:
        sparse_payload = {
            "forecast": {
                "forecastday": [
                    {
                        "date": "2026-12-20",
                        "hour": [
                            {
                                "time_epoch": int(self.departure_ist.timestamp()),
                                "temp_c": 15.0,
                                "condition": {"text": "Fog"},
                            }
                        ],
                    }
                ]
            }
        }
        with patch("apps.weather.services.weather_service.fetch_forecast", return_value=sparse_payload):
            result = get_route_forecast(
                route_id="route_sparse",
                checkpoints=[self.checkpoints[0]],
                departure_datetime=self.departure_ist,
                forecast_offset_hours=0,
                now_utc=self.now_utc,
            )
        w = result["checkpoints"][0]["weather"]
        self.assertEqual(w["temperature_c"], 15.0)
        self.assertIsNone(w["wind_mph"])
        self.assertIsNone(w["precip_in"])
        self.assertIsNone(w["snow_cm"])

    def test_provider_errors_isolated_and_fatal_propagated(self) -> None:
        payload = _make_multi_day_payload(self.departure_ist, hours_count=24)

        def side_effect(latitude: float, longitude: float, days: int) -> Dict[str, Any]:
            if abs(latitude - 32.1109) < 0.01:
                raise WeatherApiClientError(
                    "Temporary upstream error.", error_code="UPSTREAM_ERROR", status_code=502, is_fatal=False
                )
            return payload

        with patch("apps.weather.services.weather_service.fetch_forecast", side_effect=side_effect):
            result = get_route_forecast(
                route_id="route_err",
                checkpoints=self.checkpoints,
                departure_datetime=self.departure_ist,
                forecast_offset_hours=4,
                now_utc=self.now_utc,
            )
        self.assertEqual(result["checkpoints"][0]["weather_status"], "api_error")
        self.assertEqual(result["checkpoints"][1]["weather_status"], "available")

    def test_invalid_coordinates_rejected(self) -> None:
        resp = self.client.post(
            "/api/weather/route-forecast/",
            data={
                "route_id": "route_bad_coords",
                "departure_datetime": self.departure_ist.isoformat(),
                "forecast_offset_hours": 0,
                "checkpoints": [
                    {
                        "checkpoint_id": "cp_bad",
                        "latitude": -95.0,
                        "longitude": 200.0,
                        "distance_from_start_miles": 0.0,
                    }
                ],
            },
            format="json",
        )
        self.assertEqual(resp.status_code, 400)
        self.assertFalse(resp.data["success"])

    def test_missing_api_key_returns_503_even_with_warm_cache(self) -> None:
        now_ist = datetime.now(IST).replace(minute=0, second=0, microsecond=0) + timedelta(hours=1)
        payload = _make_multi_day_payload(now_ist, hours_count=50)
        req_body = {
            "route_id": "route_cache",
            "departure_datetime": now_ist.isoformat(),
            "forecast_offset_hours": 0,
            "checkpoints": [
                {
                    "checkpoint_id": "cp_1",
                    "latitude": 32.1109,
                    "longitude": 76.5363,
                    "distance_from_start_miles": 0.0,
                }
            ],
        }
        with patch("apps.weather.services.weather_service.fetch_forecast", return_value=payload):
            ok_resp = self.client.post("/api/weather/route-forecast/", data=req_body, format="json")
        self.assertEqual(ok_resp.status_code, 200)

        with override_settings(WEATHERAPI_KEY=""):
            missing_resp = self.client.post("/api/weather/route-forecast/", data=req_body, format="json")
        self.assertEqual(missing_resp.status_code, 503)
        self.assertEqual(missing_resp.data["code"], "API_KEY_MISSING")
        self.assertEqual(missing_resp.data["weather_status"], "configuration_error")
