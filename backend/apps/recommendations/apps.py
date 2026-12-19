from django.apps import AppConfig


class RecommendationsConfig(AppConfig):
    """App configuration for the Intelligent Route Recommendation Engine."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.recommendations"
    verbose_name = "Route Recommendation Engine"
