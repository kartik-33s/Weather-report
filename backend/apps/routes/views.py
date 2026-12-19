"""Thin REST API views for route calculation."""

from rest_framework import permissions, status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.routes.serializers import RouteOptionSerializer, RouteRequestSerializer
from apps.routes.services.google_routes_service import (
    GoogleRoutesServiceError,
    compute_routes,
)


class RoutesView(APIView):
    """Compute up to three driving route alternatives via Google Routes API."""

    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    def post(self, request: Request) -> Response:
        """Validate origin/destination and return normalized route alternatives."""
        request_serializer = RouteRequestSerializer(data=request.data)
        if not request_serializer.is_valid():
            return Response(
                {
                    "success": False,
                    "error": "Invalid route request.",
                    "details": request_serializer.errors,
                    "routes": [],
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        origin = request_serializer.validated_data["origin"]
        destination = request_serializer.validated_data["destination"]
        origin_location = request_serializer.validated_data.get("origin_location")
        destination_location = request_serializer.validated_data.get("destination_location")

        try:
            routes = compute_routes(
                origin=origin,
                destination=destination,
                origin_location=origin_location,
                destination_location=destination_location,
            )
        except GoogleRoutesServiceError as exc:
            return Response(
                {
                    "success": False,
                    "error": exc.message,
                    "code": exc.error_code,
                    "routes": [],
                },
                status=exc.status_code,
            )

        response_serializer = RouteOptionSerializer(routes, many=True)
        return Response(
            {
                "success": True,
                "routes": response_serializer.data,
                "notice": (
                    "Routes use Google Routes API standard DRIVE mode and are not "
                    "validated for commercial truck height, width, weight, axle, or "
                    "restricted-road limits."
                ),
            },
            status=status.HTTP_200_OK,
        )
