"""Thin REST API views for the core application."""

from rest_framework import permissions
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from core.services.health_service import get_system_health


class HealthCheckView(APIView):
    """Return API and PostgreSQL connectivity status."""

    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    def get(self, request: Request) -> Response:
        """Execute a live database check and return HTTP 200 or HTTP 503."""
        payload, http_status = get_system_health()
        return Response(payload, status=http_status)
