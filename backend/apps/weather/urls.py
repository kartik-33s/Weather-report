"""URL configuration for the weather app."""

from django.urls import path

from apps.weather.views import RouteForecastView, RouteWeatherView

urlpatterns = [
    path("weather/route/", RouteWeatherView.as_view(), name="route-weather"),
    path("weather/route-forecast/", RouteForecastView.as_view(), name="route-forecast"),
]
