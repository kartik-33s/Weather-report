"""Serializers for Phase 5 weather risk assessment API."""

from __future__ import annotations

import math
from typing import Any

from rest_framework import serializers


class CheckpointWeatherMeasurementsInputSerializer(serializers.Serializer):
    """Accepts normalized Phase 4 weather fields (nullable when absent)."""

    wind_mph = serializers.FloatField(required=False, allow_null=True, min_value=0.0)
    wind_kph = serializers.FloatField(required=False, allow_null=True, min_value=0.0)
    precip_in = serializers.FloatField(required=False, allow_null=True, min_value=0.0)
    precip_mm = serializers.FloatField(required=False, allow_null=True, min_value=0.0)
    snowfall_in_per_hour = serializers.FloatField(required=False, allow_null=True, min_value=0.0)
    snow_cm = serializers.FloatField(required=False, allow_null=True, min_value=0.0)
    condition_text = serializers.CharField(required=False, allow_null=True, allow_blank=True)
    weather_time = serializers.CharField(required=False, allow_null=True, allow_blank=True)

    def to_internal_value(self, data: Any) -> Any:
        if isinstance(data, dict):
            cleaned = data.copy()
            for field in (
                "wind_mph",
                "wind_kph",
                "precip_in",
                "precip_mm",
                "snowfall_in_per_hour",
                "snow_cm",
            ):
                if isinstance(cleaned.get(field), bool):
                    raise serializers.ValidationError({field: "Must be a valid number or null."})
            data = cleaned
        return super().to_internal_value(data)


class RiskCheckpointInputSerializer(serializers.Serializer):
    """Validates a single checkpoint submitted to POST /api/risk/route/."""

    checkpoint_id = serializers.CharField(min_length=1, max_length=96, trim_whitespace=True)
    latitude = serializers.FloatField(required=False, allow_null=True, min_value=-90.0, max_value=90.0)
    longitude = serializers.FloatField(required=False, allow_null=True, min_value=-180.0, max_value=180.0)
    distance_from_start_miles = serializers.FloatField(min_value=0.0)
    estimated_arrival_time = serializers.CharField(required=False, allow_null=True, allow_blank=True)
    weather_status = serializers.CharField(required=False, default="available")
    weather = CheckpointWeatherMeasurementsInputSerializer(required=False, allow_null=True, default=None)
    message = serializers.CharField(required=False, allow_null=True, allow_blank=True)

    def to_internal_value(self, data: Any) -> Any:
        if isinstance(data, dict):
            normalized = data.copy()
            if (
                "distance_from_start_miles" not in normalized
                and "distance_from_origin_miles" in normalized
            ):
                normalized["distance_from_start_miles"] = normalized["distance_from_origin_miles"]
            data = normalized
        return super().to_internal_value(data)


class RouteRiskRequestSerializer(serializers.Serializer):
    """Validates POST /api/risk/route/ payloads."""

    route_id = serializers.CharField(min_length=1, max_length=64, trim_whitespace=True)
    load_weight_lbs = serializers.FloatField()
    checkpoints = RiskCheckpointInputSerializer(
        many=True, allow_empty=False, max_length=200
    )

    def to_internal_value(self, data: Any) -> Any:
        if isinstance(data, dict) and isinstance(data.get("load_weight_lbs"), bool):
            raise serializers.ValidationError(
                {"load_weight_lbs": ["Truck load weight must be a positive number in pounds."]}
            )
        return super().to_internal_value(data)

    def validate_load_weight_lbs(self, value: float) -> float:
        if not math.isfinite(value) or value <= 0:
            raise serializers.ValidationError(
                "Truck load weight must be a positive number greater than 0 lb."
            )
        return value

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
