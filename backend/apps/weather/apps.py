"""Django app configuration for WeatherAPI integration."""

from django.apps import AppConfig


class WeatherConfig(AppConfig):
    """Configuration for the weather domain application."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.weather"
    verbose_name = "Route Weather"
