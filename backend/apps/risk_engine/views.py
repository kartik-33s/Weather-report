"""Thin DRF API views for Phase 5 route weather risk assessment."""

from rest_framework import permissions, status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.risk_engine.serializers import RouteRiskRequestSerializer
from apps.risk_engine.services.route_risk_analyzer import analyze_route_risk


class RouteRiskView(APIView):
    """Evaluate weather and load-weight driving risks for all checkpoints on a route."""

    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    def post(self, request: Request) -> Response:
        """Validate payload and return checkpoint- and route-level risk assessments."""
        serializer = RouteRiskRequestSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(
                {
                    "success": False,
                    "error": "Invalid risk assessment request.",
                    "details": serializer.errors,
                    "checkpoints": [],
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        route_id = serializer.validated_data["route_id"]
        load_weight_lbs = serializer.validated_data["load_weight_lbs"]
        checkpoints = serializer.validated_data["checkpoints"]

        try:
            analysis = analyze_route_risk(
                route_id=route_id,
                load_weight_lbs=load_weight_lbs,
                checkpoints=checkpoints,
            )
        except ValueError as exc:
            return Response(
                {
                    "success": False,
                    "route_id": route_id,
                    "error": str(exc),
                    "checkpoints": [],
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        return Response(
            {
                "success": True,
                **analysis,
            },
            status=status.HTTP_200_OK,
        )
