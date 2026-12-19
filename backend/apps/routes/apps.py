"""App configuration for the routes Django application."""

from django.apps import AppConfig


class RoutesConfig(AppConfig):
    """Configuration class for the routes app."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.routes"
    verbose_name = "Route Planning"
