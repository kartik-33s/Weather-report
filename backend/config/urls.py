"""Root URL configuration for Weather-Aware Truck Routing API."""

from django.contrib import admin
from django.urls import include, path

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/", include("core.urls")),
    path("api/", include("apps.routes.urls")),
    path("api/", include("apps.checkpoints.urls")),
    path("api/", include("apps.weather.urls")),
    path("api/", include("apps.risk_engine.urls")),
    path("api/", include("apps.recommendations.urls")),
]
