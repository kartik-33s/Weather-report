"""URL routes for the Phase 5 risk_engine app."""

from django.urls import path

from apps.risk_engine.views import RouteRiskView

urlpatterns = [
    path("risk/route/", RouteRiskView.as_view(), name="route-risk"),
]
