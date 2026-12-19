"""
System health service.

Executes a real PostgreSQL query (SELECT 1) to verify database connectivity
and formats a consistent payload for the /api/health/ endpoint.
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any, Dict, Tuple

from django.db import DatabaseError, connection

logger = logging.getLogger(__name__)

SERVICE_NAME = "weather-truck-routing-api"


def check_database_connection() -> bool:
    """Execute a lightweight query against the configured PostgreSQL database."""
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
            row = cursor.fetchone()
        return row is not None and row[0] == 1
    except DatabaseError as exc:
        logger.warning("Database health check failed: %s", exc)
        return False


def get_system_health() -> Tuple[Dict[str, Any], int]:
    """Return the health payload and matching HTTP status code."""
    timestamp = datetime.now(timezone.utc).isoformat()
    is_connected = check_database_connection()

    if is_connected:
        return (
            {
                "status": "healthy",
                "service": SERVICE_NAME,
                "database": "connected",
                "timestamp": timestamp,
            },
            200,
        )

    return (
        {
            "status": "unhealthy",
            "service": SERVICE_NAME,
            "database": "disconnected",
            "error": (
                "Database connection unavailable. Verify PostgreSQL 17 is running "
                "and check DB_NAME, DB_USER, DB_PASSWORD, DB_HOST, and DB_PORT in backend/.env."
            ),
            "timestamp": timestamp,
        },
        503,
    )
