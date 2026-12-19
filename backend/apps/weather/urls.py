"""URL configuration for the weather app."""

from django.urls import path

from apps.weather.views import RouteWeatherView

urlpatterns = [
    path("weather/route/", RouteWeatherView.as_view(), name="route-weather"),
]
