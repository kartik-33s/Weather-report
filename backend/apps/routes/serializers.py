"""Serializers for route request validation and route response formatting."""

from rest_framework import serializers


class CoordinatesSerializer(serializers.Serializer):
    """Geographic coordinate pair."""

    lat = serializers.FloatField(min_value=-90.0, max_value=90.0)
    lng = serializers.FloatField(min_value=-180.0, max_value=180.0)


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
    origin_location = CoordinatesSerializer(required=False, allow_null=True)
    destination_location = CoordinatesSerializer(required=False, allow_null=True)
    origin_place_id = serializers.CharField(
        required=False, allow_blank=True, allow_null=True, trim_whitespace=True, max_length=256
    )
    destination_place_id = serializers.CharField(
        required=False, allow_blank=True, allow_null=True, trim_whitespace=True, max_length=256
    )

    def validate(self, attrs: dict) -> dict:
        origin = attrs["origin"]
        destination = attrs["destination"]
        origin_place_id = (attrs.get("origin_place_id") or "").strip()
        destination_place_id = (attrs.get("destination_place_id") or "").strip()
        origin_loc = attrs.get("origin_location")
        destination_loc = attrs.get("destination_location")

        if origin_place_id and destination_place_id and origin_place_id == destination_place_id:
            raise serializers.ValidationError(
                {"destination": "Destination must be different from the origin."}
            )

        same_coords = False
        has_distinct_coords = False
        if origin_loc and destination_loc:
            if (
                abs(origin_loc["lat"] - destination_loc["lat"]) < 1e-6
                and abs(origin_loc["lng"] - destination_loc["lng"]) < 1e-6
            ):
                same_coords = True
            else:
                has_distinct_coords = True

        if same_coords:
            raise serializers.ValidationError(
                {"destination": "Destination must be different from the origin."}
            )

        has_distinct_place_ids = bool(
            origin_place_id and destination_place_id and origin_place_id != destination_place_id
        )
        if (
            origin.lower() == destination.lower()
            and not has_distinct_place_ids
            and not has_distinct_coords
        ):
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
