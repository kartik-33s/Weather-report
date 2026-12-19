from django.apps import AppConfig


class RiskEngineConfig(AppConfig):
    """App configuration for the Weather Risk Assessment Engine."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.risk_engine"
    verbose_name = "Weather Risk Engine"
