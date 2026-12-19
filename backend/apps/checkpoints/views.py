"""Thin DRF API views for route checkpoint generation."""

from rest_framework import permissions, status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.checkpoints.serializers import (
    CheckpointGenerationRequestSerializer,
    RouteCheckpointsResultSerializer,
)
from apps.checkpoints.services.checkpoint_generator import (
    CheckpointGenerationError,
    generate_route_checkpoints,
)

APPROXIMATION_NOTICE = (
    "Estimated arrival times use proportional travel-time interpolation and may differ "
    "from actual arrival times due to traffic, stops, and road conditions."
)
MISSING_DEPARTURE_NOTICE = (
    "Departure date and time are required to calculate estimated arrival times."
)


class GenerateCheckpointsView(APIView):
    """Generate evenly spaced geographical checkpoints for one or more routes."""

    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    def post(self, request: Request) -> Response:
        """Validate routes/interval/departure_datetime and return generated checkpoints."""
        raw_data = request.data.copy() if isinstance(request.data, dict) else request.data
        if isinstance(raw_data, dict) and raw_data.get("departure_datetime") == "":
            raw_data["departure_datetime"] = None

        request_serializer = CheckpointGenerationRequestSerializer(data=raw_data)
        if not request_serializer.is_valid():
            return Response(
                {
                    "success": False,
                    "error": "Invalid checkpoint generation request.",
                    "details": request_serializer.errors,
                    "routes": [],
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        routes_input = request_serializer.validated_data["routes"]
        interval_miles = request_serializer.validated_data["interval_miles"]
        departure_datetime = request_serializer.validated_data.get("departure_datetime")

        results = []
        try:
            for route_item in routes_input:
                result = generate_route_checkpoints(
                    route_id=route_item["route_id"],
                    encoded_polyline=route_item["encoded_polyline"],
                    distance_meters=route_item["distance_meters"],
                    duration_seconds=route_item["duration_seconds"],
                    interval_miles=interval_miles,
                    departure_datetime=departure_datetime,
                )
                results.append(result)
        except CheckpointGenerationError as exc:
            return Response(
                {
                    "success": False,
                    "error": exc.message,
                    "code": exc.error_code,
                    "routes": [],
                },
                status=exc.status_code,
            )

        response_serializer = RouteCheckpointsResultSerializer(results, many=True)
        return Response(
            {
                "success": True,
                "interval_miles": interval_miles,
                "departure_time_provided": departure_datetime is not None,
                "eta_notice": APPROXIMATION_NOTICE if departure_datetime is not None else MISSING_DEPARTURE_NOTICE,
                "routes": response_serializer.data,
            },
            status=status.HTTP_200_OK,
        )
