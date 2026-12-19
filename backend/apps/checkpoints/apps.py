"""Django app configuration for route checkpoint generation."""

from django.apps import AppConfig


class CheckpointsConfig(AppConfig):
    """Configuration for the checkpoints domain application."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.checkpoints"
    verbose_name = "Route Checkpoints"
