"""URL routes for the core API application."""

from django.urls import path

from core.views import HealthCheckView

urlpatterns = [
    path("health/", HealthCheckView.as_view(), name="health-check"),
]
