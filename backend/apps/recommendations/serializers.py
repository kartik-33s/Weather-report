"""DRF serializers and strict input validation for Phase 6 recommendations."""

from __future__ import annotations

import math
from typing import Any

from rest_framework import serializers

from apps.recommendations.services.route_comparator import EXPOSURE_SUM_TOLERANCE_MILES


def _reject_bool_or_non_finite(data: dict, fields: tuple[str, ...]) -> None:
    errors: dict[str, list[str]] = {}
    for field in fields:
        if field not in data or data[field] is None:
            continue
        val = data[field]
        if isinstance(val, bool):
            errors[field] = ["Must be a valid finite number, not a boolean."]
            continue
        try:
            num = float(val)
        except (TypeError, ValueError):
            errors[field] = ["Must be a valid finite number."]
            continue
        if not math.isfinite(num):
            errors[field] = ["Must be a finite number (NaN/Infinity not allowed)."]
    if errors:
        raise serializers.ValidationError(errors)


class DistanceExposureSerializer(serializers.Serializer):
    """Validates Phase 5 nested distance_exposure_miles dictionary."""

    low = serializers.FloatField(min_value=0.0)
    moderate = serializers.FloatField(min_value=0.0)
    high = serializers.FloatField(min_value=0.0)
    severe = serializers.FloatField(min_value=0.0)
    no_travel = serializers.FloatField(min_value=0.0)
    unavailable = serializers.FloatField(min_value=0.0)

    def to_internal_value(self, data: Any) -> Any:
        if isinstance(data, dict):
            _reject_bool_or_non_finite(
                data, ("low", "moderate", "high", "severe", "no_travel", "unavailable")
            )
        return super().to_internal_value(data)


class RecommendationRiskSummarySerializer(serializers.Serializer):
    """Accepts Phase 5 risk_summary (nested distance_exposure_miles or flat *_miles aliases)."""

    total_checkpoints = serializers.IntegerField(min_value=0)
    assessed_checkpoints = serializers.IntegerField(min_value=0)
    partial_checkpoints = serializers.IntegerField(min_value=0, required=False, default=0)
    unavailable_checkpoints = serializers.IntegerField(min_value=0)
    low = serializers.IntegerField(min_value=0, required=False, default=0)
    moderate = serializers.IntegerField(min_value=0, required=False, default=0)
    high = serializers.IntegerField(min_value=0, required=False, default=0)
    severe = serializers.IntegerField(min_value=0, required=False, default=0)
    no_travel = serializers.IntegerField(min_value=0, required=False, default=0)
    highest_risk = serializers.CharField(required=False, allow_null=True, allow_blank=True)
    distance_exposure_miles = DistanceExposureSerializer()
    total_distance_miles = serializers.FloatField(required=False, min_value=0.0)

    def to_internal_value(self, data: Any) -> Any:
        if isinstance(data, dict):
            normalized = data.copy()
            # Normalize flat illustrative *_miles keys into nested distance_exposure_miles
            if "distance_exposure_miles" not in normalized and any(
                k in normalized
                for k in (
                    "low_miles",
                    "moderate_miles",
                    "high_miles",
                    "severe_miles",
                    "no_travel_miles",
                    "unavailable_miles",
                )
            ):
                normalized["distance_exposure_miles"] = {
                    "low": normalized.get("low_miles", 0.0),
                    "moderate": normalized.get("moderate_miles", 0.0),
                    "high": normalized.get("high_miles", 0.0),
                    "severe": normalized.get("severe_miles", 0.0),
                    "no_travel": normalized.get("no_travel_miles", 0.0),
                    "unavailable": normalized.get("unavailable_miles", 0.0),
                }
            _reject_bool_or_non_finite(
                normalized,
                (
                    "total_checkpoints",
                    "assessed_checkpoints",
                    "partial_checkpoints",
                    "unavailable_checkpoints",
                    "low",
                    "moderate",
                    "high",
                    "severe",
                    "no_travel",
                    "total_distance_miles",
                ),
            )
            data = normalized
        return super().to_internal_value(data)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        total = attrs["total_checkpoints"]
        assessed = attrs["assessed_checkpoints"]
        partial = attrs.get("partial_checkpoints", 0)
        unavailable = attrs["unavailable_checkpoints"]
        if assessed + unavailable != total:
            raise serializers.ValidationError(
                "assessed_checkpoints + unavailable_checkpoints must equal total_checkpoints."
            )
        if partial > assessed:
            raise serializers.ValidationError(
                "partial_checkpoints cannot exceed assessed_checkpoints."
            )
        risk_count_sum = (
            attrs.get("low", 0)
            + attrs.get("moderate", 0)
            + attrs.get("high", 0)
            + attrs.get("severe", 0)
            + attrs.get("no_travel", 0)
        )
        if risk_count_sum != assessed:
            raise serializers.ValidationError(
                "Sum of risk checkpoint counts (low..no_travel) must equal assessed_checkpoints."
            )
        return attrs


class RecommendationRouteInputSerializer(serializers.Serializer):
    """Validates a single route alternative submitted to POST /api/recommendations/."""

    route_id = serializers.CharField(min_length=1, max_length=64, trim_whitespace=True)
    route_order = serializers.IntegerField(min_value=1, required=False)
    distance_miles = serializers.FloatField(min_value=0.0001)
    duration_seconds = serializers.FloatField(min_value=0.0001)
    summary_label = serializers.CharField(required=False, allow_blank=True, default="")
    distance_text = serializers.CharField(required=False, allow_blank=True, default="")
    duration_text = serializers.CharField(required=False, allow_blank=True, default="")
    risk_summary = RecommendationRiskSummarySerializer(required=False, allow_null=True, default=None)

    def to_internal_value(self, data: Any) -> Any:
        if isinstance(data, dict):
            _reject_bool_or_non_finite(data, ("distance_miles", "duration_seconds", "route_order"))
        return super().to_internal_value(data)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        risk_summary = attrs.get("risk_summary")
        if risk_summary is not None:
            exposure = risk_summary["distance_exposure_miles"]
            exposure_sum = sum(exposure.values())
            distance_miles = attrs["distance_miles"]
            if abs(exposure_sum - distance_miles) > EXPOSURE_SUM_TOLERANCE_MILES:
                raise serializers.ValidationError(
                    {
                        "risk_summary": (
                            f"Risk exposure distance sum ({exposure_sum:.2f} mi) does not match "
                            f"route distance ({distance_miles:.2f} mi) within "
                            f"{EXPOSURE_SUM_TOLERANCE_MILES} mi tolerance."
                        )
                    }
                )
        return attrs


class RecommendationRequestSerializer(serializers.Serializer):
    """Validates POST /api/recommendations/ payloads."""

    routes = RecommendationRouteInputSerializer(many=True, allow_empty=False, max_length=10)

    def validate_routes(self, routes: list[dict[str, Any]]) -> list[dict[str, Any]]:
        seen_ids: set[str] = set()
        valid_summary_count = 0
        for item in routes:
            route_id = item["route_id"]
            if route_id in seen_ids:
                raise serializers.ValidationError(
                    f"Duplicate route_id '{route_id}' is not allowed in the same request."
                )
            seen_ids.add(route_id)
            if item.get("risk_summary") is not None:
                valid_summary_count += 1
        if valid_summary_count == 0:
            raise serializers.ValidationError(
                "All route risk assessments failed or are missing. Cannot generate a recommendation."
            )
        return routes
