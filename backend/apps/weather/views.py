"""Thin DRF API views for checkpoint weather retrieval."""

from rest_framework import permissions, status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.weather.serializers import (
    CheckpointWeatherResultSerializer,
    ForecastCheckpointWeatherResultSerializer,
    RouteForecastRequestSerializer,
    RouteWeatherRequestSerializer,
    RouteWeatherSummarySerializer,
)
from apps.weather.services.weather_service import get_route_forecast, get_route_weather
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


class RouteForecastView(APIView):
    """Retrieve normalized weather along a route for departure_datetime + 0-48h offset."""

    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    def post(self, request: Request) -> Response:
        """Validate request and return offset-matched forecast data using cached provider payloads."""
        request_serializer = RouteForecastRequestSerializer(data=request.data)
        if not request_serializer.is_valid():
            return Response(
                {
                    "success": False,
                    "error": "Invalid route forecast request.",
                    "details": request_serializer.errors,
                    "checkpoints": [],
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        validated = request_serializer.validated_data
        route_id = validated["route_id"]

        try:
            forecast_data = get_route_forecast(
                route_id=route_id,
                checkpoints=validated["checkpoints"],
                departure_datetime=validated["departure_datetime"],
                forecast_offset_hours=validated["forecast_offset_hours"],
            )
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
                "route_id": forecast_data["route_id"],
                "departure_datetime": forecast_data["departure_datetime"],
                "forecast_offset_hours": forecast_data["forecast_offset_hours"],
                "forecast_time": forecast_data["forecast_time"],
                "cache_hits": forecast_data["cache_hits"],
                "upstream_calls": forecast_data["upstream_calls"],
                "weather_summary": RouteWeatherSummarySerializer(forecast_data["weather_summary"]).data,
                "checkpoints": ForecastCheckpointWeatherResultSerializer(
                    forecast_data["checkpoints"], many=True
                ).data,
            },
            status=status.HTTP_200_OK,
        )
