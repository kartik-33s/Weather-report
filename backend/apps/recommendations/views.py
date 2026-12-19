"""Thin DRF API view for Phase 6 intelligent route recommendations."""

from rest_framework import permissions, status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.recommendations.serializers import RecommendationRequestSerializer
from apps.recommendations.services.recommendation_engine import recommend_route


class RecommendationsView(APIView):
    """Compare route risk summaries and return a deterministic recommendation."""

    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    def post(self, request: Request) -> Response:
        serializer = RecommendationRequestSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(
                {
                    "success": False,
                    "error": "Invalid route recommendation request.",
                    "details": serializer.errors,
                    "routes": [],
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        routes = serializer.validated_data["routes"]
        result = recommend_route(routes)
        return Response({"success": True, **result}, status=status.HTTP_200_OK)
