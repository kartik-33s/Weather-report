"""Serializers for Phase 4 route weather requests and responses."""

from __future__ import annotations

from typing import Any

from rest_framework import serializers

from apps.checkpoints.serializers import OffsetPreservingDateTimeField


class WeatherCheckpointInputSerializer(serializers.Serializer):
    """Validates a single checkpoint submitted to POST /api/weather/route/."""

    checkpoint_id = serializers.CharField(min_length=1, max_length=96, trim_whitespace=True)
    latitude = serializers.FloatField(min_value=-90.0, max_value=90.0)
    longitude = serializers.FloatField(min_value=-180.0, max_value=180.0)
    distance_from_start_miles = serializers.FloatField(min_value=0.0)
    estimated_arrival_time = OffsetPreservingDateTimeField(
        required=False, allow_null=True, default=None
    )

    def to_internal_value(self, data: Any) -> Any:
        # Accept Phase 3's distance_from_origin_miles seamlessly if provided.
        if isinstance(data, dict):
            normalized = data.copy()
            if (
                "distance_from_start_miles" not in normalized
                and "distance_from_origin_miles" in normalized
            ):
                normalized["distance_from_start_miles"] = normalized["distance_from_origin_miles"]
            if normalized.get("estimated_arrival_time") == "":
                normalized["estimated_arrival_time"] = None
            data = normalized
        return super().to_internal_value(data)


class RouteWeatherRequestSerializer(serializers.Serializer):
    """Validates POST /api/weather/route/ request payloads."""

    route_id = serializers.CharField(min_length=1, max_length=64, trim_whitespace=True)
    checkpoints = WeatherCheckpointInputSerializer(
        many=True, allow_empty=False, max_length=200
    )

    def validate_checkpoints(self, checkpoints: list[dict]) -> list[dict]:
        seen_ids: set[str] = set()
        for cp in checkpoints:
            cp_id = cp["checkpoint_id"]
            if cp_id in seen_ids:
                raise serializers.ValidationError(
                    f"Duplicate checkpoint_id '{cp_id}' is not allowed in the same request."
                )
            seen_ids.add(cp_id)
        return checkpoints


class NormalizedWeatherSerializer(serializers.Serializer):
    """Serializes normalized hourly weather fields (nullable when absent)."""

    temperature_c = serializers.FloatField(allow_null=True)
    feelslike_c = serializers.FloatField(allow_null=True)
    wind_mph = serializers.FloatField(allow_null=True)
    wind_kph = serializers.FloatField(allow_null=True)
    wind_degree = serializers.IntegerField(allow_null=True)
    wind_dir = serializers.CharField(allow_null=True)
    precip_mm = serializers.FloatField(allow_null=True)
    precip_in = serializers.FloatField(allow_null=True)
    snow_cm = serializers.FloatField(allow_null=True)
    chance_of_rain = serializers.IntegerField(allow_null=True)
    chance_of_snow = serializers.IntegerField(allow_null=True)
    humidity = serializers.IntegerField(allow_null=True)
    cloud = serializers.IntegerField(allow_null=True)
    vis_km = serializers.FloatField(allow_null=True)
    gust_mph = serializers.FloatField(allow_null=True)
    condition_text = serializers.CharField(allow_null=True)
    condition_icon = serializers.CharField(allow_null=True)
    is_day = serializers.BooleanField(allow_null=True)
    weather_time = serializers.CharField(allow_null=True)


class CheckpointWeatherResultSerializer(serializers.Serializer):
    """Serializes weather status and data for a single route checkpoint."""

    checkpoint_id = serializers.CharField()
    latitude = serializers.FloatField()
    longitude = serializers.FloatField()
    distance_from_start_miles = serializers.FloatField()
    estimated_arrival_time = serializers.CharField(allow_null=True)
    weather_status = serializers.ChoiceField(
        choices=[
            "available",
            "forecast_unavailable",
            "arrival_time_missing",
            "api_error",
            "configuration_error",
        ]
    )
    weather = NormalizedWeatherSerializer(allow_null=True)
    message = serializers.CharField(allow_null=True)


class RouteWeatherSummarySerializer(serializers.Serializer):
    """Serializes a non-risk weather summary across a route's checkpoints."""

    total_checkpoints = serializers.IntegerField()
    available = serializers.IntegerField()
    unavailable = serializers.IntegerField()
    max_wind_mph = serializers.FloatField(allow_null=True)
    max_wind_kph = serializers.FloatField(allow_null=True)
    max_precip_mm = serializers.FloatField(allow_null=True)
    max_snow_cm = serializers.FloatField(allow_null=True)
    overview = serializers.CharField()


class StrictForecastOffsetField(serializers.IntegerField):
    """Integer field rejecting booleans, floats, and numeric strings with decimals."""

    def to_internal_value(self, data: Any) -> int:
        if isinstance(data, bool):
            raise serializers.ValidationError("forecast_offset_hours must be an integer between 0 and 48.")
        if isinstance(data, float):
            raise serializers.ValidationError("forecast_offset_hours must be a whole integer between 0 and 48.")
        if isinstance(data, str) and "." in data:
            raise serializers.ValidationError("forecast_offset_hours must be a whole integer between 0 and 48.")
        return super().to_internal_value(data)


class RouteForecastRequestSerializer(serializers.Serializer):
    """Validates POST /api/weather/route-forecast/ request payloads for Phase 7."""

    route_id = serializers.CharField(min_length=1, max_length=64, trim_whitespace=True)
    departure_datetime = OffsetPreservingDateTimeField(required=True, allow_null=False)
    forecast_offset_hours = StrictForecastOffsetField(min_value=0, max_value=48, required=True)
    checkpoints = WeatherCheckpointInputSerializer(
        many=True, allow_empty=False, max_length=200
    )

    def validate_checkpoints(self, checkpoints: list[dict]) -> list[dict]:
        seen_ids: set[str] = set()
        for cp in checkpoints:
            cp_id = cp["checkpoint_id"]
            if cp_id in seen_ids:
                raise serializers.ValidationError(
                    f"Duplicate checkpoint_id '{cp_id}' is not allowed in the same request."
                )
            seen_ids.add(cp_id)
        return checkpoints


class ForecastCheckpointWeatherResultSerializer(CheckpointWeatherResultSerializer):
    """Extends checkpoint weather result with the selected Phase 7 forecast timestamp."""

    forecast_time = serializers.CharField()
