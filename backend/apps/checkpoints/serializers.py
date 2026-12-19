"""Serializers for Phase 3 route checkpoint generation requests and responses."""

from __future__ import annotations

from rest_framework import serializers

from apps.checkpoints.services.checkpoint_generator import ALLOWED_INTERVAL_MILES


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
    departure_datetime = serializers.DateTimeField(required=False, allow_null=True, default=None)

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
