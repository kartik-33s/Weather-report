"""Serializers for route request validation and route response formatting."""

from rest_framework import serializers


class CoordinatesSerializer(serializers.Serializer):
    """Geographic coordinate pair."""

    lat = serializers.FloatField()
    lng = serializers.FloatField()


class RouteRequestSerializer(serializers.Serializer):
    """Validate incoming origin and destination inputs for POST /api/routes/."""

    origin = serializers.CharField(
        required=True,
        allow_blank=False,
        trim_whitespace=True,
        min_length=2,
        max_length=256,
        error_messages={
            "required": "Origin is required.",
            "blank": "Origin cannot be empty.",
            "min_length": "Origin must be at least 2 characters.",
        },
    )
    destination = serializers.CharField(
        required=True,
        allow_blank=False,
        trim_whitespace=True,
        min_length=2,
        max_length=256,
        error_messages={
            "required": "Destination is required.",
            "blank": "Destination cannot be empty.",
            "min_length": "Destination must be at least 2 characters.",
        },
    )

    def validate(self, attrs: dict) -> dict:
        origin = attrs["origin"]
        destination = attrs["destination"]
        if origin.lower() == destination.lower():
            raise serializers.ValidationError(
                {"destination": "Destination must be different from the origin."}
            )
        return attrs


class RouteOptionSerializer(serializers.Serializer):
    """Serialized representation of a single route alternative."""

    route_id = serializers.CharField()
    distance_meters = serializers.IntegerField()
    duration_seconds = serializers.IntegerField()
    distance_text = serializers.CharField()
    duration_text = serializers.CharField()
    encoded_polyline = serializers.CharField(allow_blank=True)
    summary = serializers.CharField()
    route_labels = serializers.ListField(child=serializers.CharField(), required=False)
    origin_location = CoordinatesSerializer(allow_null=True, required=False)
    destination_location = CoordinatesSerializer(allow_null=True, required=False)
