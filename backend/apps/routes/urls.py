"""URL routes for the routing API application."""

from django.urls import path

from apps.routes.views import RoutesView

urlpatterns = [
    path("routes/", RoutesView.as_view(), name="compute-routes"),
]
