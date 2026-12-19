"""Serializers for Phase 3 route checkpoint generation requests and responses."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from rest_framework import serializers

from apps.checkpoints.services.checkpoint_generator import ALLOWED_INTERVAL_MILES


class OffsetPreservingDateTimeField(serializers.Field):
    """
    ISO-8601 datetime field that preserves the supplied timezone offset.

    DRF's built-in DateTimeField calls enforce_timezone(), which converts
    timezone-aware inputs to Django's configured TIME_ZONE (UTC). This field
    validates timezone-aware ISO-8601 timestamps directly via datetime.fromisoformat
    so the original offset is retained throughout ETA calculations and output.
    """

    def to_internal_value(self, value: Any) -> datetime:
        if isinstance(value, datetime):
            if value.tzinfo is None or value.utcoffset() is None:
                raise serializers.ValidationError(
                    "Departure date/time must include a timezone offset (e.g. +05:30, -04:00, or Z)."
                )
            return value

        if not isinstance(value, str):
            raise serializers.ValidationError(
                "Invalid departure date/time. Expected an ISO-8601 string with timezone offset."
            )

        raw = value.strip()
        if not raw:
            raise serializers.ValidationError("Departure date/time cannot be blank.")

        # Support trailing 'Z'/'z' consistently across Python 3.10+.
        normalized = f"{raw[:-1]}+00:00" if raw.endswith(("Z", "z")) else raw
        try:
            parsed = datetime.fromisoformat(normalized)
        except ValueError as exc:
            raise serializers.ValidationError(
                "Invalid departure date/time. Use ISO-8601 format with timezone offset."
            ) from exc

        if parsed.tzinfo is None or parsed.utcoffset() is None:
            raise serializers.ValidationError(
                "Departure date/time must include a timezone offset (e.g. +05:30, -04:00, or Z)."
            )

        return parsed

    def to_representation(self, value: Any) -> str | None:
        if value is None:
            return None
        return value.isoformat() if isinstance(value, datetime) else str(value)


class RouteCheckpointInputSerializer(serializers.Serializer):
    """Validates a single route item submitted for checkpoint generation."""

    route_id = serializers.CharField(min_length=1, max_length=64, trim_whitespace=True)
    encoded_polyline = serializers.CharField(min_length=1, trim_whitespace=True)
    distance_meters = serializers.IntegerField(min_value=1)
    duration_seconds = serializers.IntegerField(min_value=1)


class CheckpointGenerationRequestSerializer(serializers.Serializer):
    """Validates POST /api/checkpoints/generate/ payloads."""

    routes = RouteCheckpointInputSerializer(many=True, allow_empty=False)
    interval_miles = serializers.IntegerField(default=25)
    departure_datetime = OffsetPreservingDateTimeField(
        required=False, allow_null=True, default=None
    )

    def validate_interval_miles(self, value: int) -> int:
        if value not in ALLOWED_INTERVAL_MILES:
            raise serializers.ValidationError("Interval must be one of 10, 25, or 50 miles.")
        return value

    def validate_routes(self, routes: list[dict]) -> list[dict]:
        seen_ids: set[str] = set()
        for item in routes:
            route_id = item["route_id"]
            if route_id in seen_ids:
                raise serializers.ValidationError(
                    f"Duplicate route_id '{route_id}' is not allowed in the same request."
                )
            seen_ids.add(route_id)
        return routes


class CheckpointSerializer(serializers.Serializer):
    """Serializes a single geographical checkpoint along a route."""

    checkpoint_id = serializers.CharField()
    route_id = serializers.CharField()
    sequence_number = serializers.IntegerField()
    latitude = serializers.FloatField()
    longitude = serializers.FloatField()
    distance_from_origin_miles = serializers.FloatField()
    distance_from_origin_km = serializers.FloatField()
    checkpoint_type = serializers.ChoiceField(choices=["START", "INTERMEDIATE", "DESTINATION"])
    estimated_arrival_time = serializers.CharField(allow_null=True)


class RouteCheckpointsResultSerializer(serializers.Serializer):
    """Serializes generated checkpoints for a single route."""

    route_id = serializers.CharField()
    interval_miles = serializers.IntegerField()
    total_distance_miles = serializers.FloatField()
    total_distance_km = serializers.FloatField()
    route_distance_meters = serializers.IntegerField()
    duration_seconds = serializers.IntegerField()
    checkpoint_count = serializers.IntegerField()
    checkpoints = CheckpointSerializer(many=True)
