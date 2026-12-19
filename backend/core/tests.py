"""Unit and integration tests for the core health check endpoint."""

from __future__ import annotations

from datetime import datetime
from unittest.mock import MagicMock, patch

from django.db import OperationalError
from django.test import TestCase
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APIClient


class HealthEndpointTests(TestCase):
    """Verify GET /api/health/ behavior against live and failing database states."""

    def setUp(self) -> None:
        self.client = APIClient()
        self.url = reverse("health-check")

    def test_health_endpoint_returns_200_when_database_is_available(self) -> None:
        """Endpoint returns HTTP 200 and expected JSON schema when DB responds."""
        response = self.client.get(self.url)

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["status"], "healthy")
        self.assertEqual(data["service"], "weather-truck-routing-api")
        self.assertEqual(data["database"], "connected")
        self.assertIn("timestamp", data)
        # Validate ISO-8601 timestamp format
        datetime.fromisoformat(data["timestamp"])

    def test_health_endpoint_executes_actual_database_query(self) -> None:
        """Service must run a real SQL SELECT 1 check on the database cursor."""
        mock_cursor = MagicMock()
        mock_cursor.fetchone.return_value = (1,)
        mock_cm = MagicMock()
        mock_cm.__enter__.return_value = mock_cursor
        mock_cm.__exit__.return_value = False

        with patch("core.services.health_service.connection.cursor", return_value=mock_cm) as cursor_fn:
            response = self.client.get(self.url)

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        cursor_fn.assert_called_once()
        mock_cursor.execute.assert_called_once_with("SELECT 1")
        mock_cursor.fetchone.assert_called_once()

    def test_health_endpoint_returns_503_when_database_connection_fails(self) -> None:
        """Endpoint returns HTTP 503 with disconnected status when DB raises error."""
        with patch(
            "core.services.health_service.connection.cursor",
            side_effect=OperationalError("connection refused"),
        ):
            response = self.client.get(self.url)

        self.assertEqual(response.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)
        data = response.json()
        self.assertEqual(data["status"], "unhealthy")
        self.assertEqual(data["service"], "weather-truck-routing-api")
        self.assertEqual(data["database"], "disconnected")
        self.assertIn("error", data)
        self.assertIn("timestamp", data)
        self.assertNotIn("connection refused", data["error"])
        datetime.fromisoformat(data["timestamp"])
