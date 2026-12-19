"""Thin DRF API views for checkpoint weather retrieval."""

from rest_framework import permissions, status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.weather.serializers import (
    CheckpointWeatherResultSerializer,
    RouteWeatherRequestSerializer,
    RouteWeatherSummarySerializer,
)
from apps.weather.services.weather_service import get_route_weather
from apps.weather.services.weatherapi_client import WeatherApiClientError


class RouteWeatherView(APIView):
    """Retrieve arrival-time weather conditions for all checkpoints on a route."""

    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    def post(self, request: Request) -> Response:
        """Validate checkpoints and return normalized arrival-time weather data."""
        request_serializer = RouteWeatherRequestSerializer(data=request.data)
        if not request_serializer.is_valid():
            return Response(
                {
                    "success": False,
                    "error": "Invalid weather request.",
                    "details": request_serializer.errors,
                    "checkpoints": [],
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        route_id = request_serializer.validated_data["route_id"]
        checkpoints = request_serializer.validated_data["checkpoints"]

        try:
            weather_data = get_route_weather(route_id=route_id, checkpoints=checkpoints)
        except WeatherApiClientError as exc:
            return Response(
                {
                    "success": False,
                    "route_id": route_id,
                    "error": exc.message,
                    "code": exc.error_code,
                    "weather_status": "configuration_error" if exc.is_config_error else "api_error",
                    "checkpoints": [],
                },
                status=exc.status_code,
            )

        return Response(
            {
                "success": True,
                "route_id": weather_data["route_id"],
                "weather_summary": RouteWeatherSummarySerializer(weather_data["weather_summary"]).data,
                "checkpoints": CheckpointWeatherResultSerializer(
                    weather_data["checkpoints"], many=True
                ).data,
            },
            status=status.HTTP_200_OK,
        )
