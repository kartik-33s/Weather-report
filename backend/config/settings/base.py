"""
Base Django settings for Weather-Aware Truck Routing.

Shared configuration across all environments. Environment-specific overrides
live in development.py and production.py.
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import List

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent.parent

# Load backend/.env when present (never overrides already-set process env vars)
load_dotenv(BASE_DIR / ".env")


def parse_bool(value: str | None, default: bool = False) -> bool:
    """Safely parse boolean environment variables."""
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def parse_csv(value: str | None, default: List[str] | None = None) -> List[str]:
    """Parse a comma-separated environment variable into a stripped list."""
    if value is None or not value.strip():
        return list(default) if default else []
    return [item.strip() for item in value.split(",") if item.strip()]


def parse_int(value: str | None, default: int, min_val: int, max_val: int) -> int:
    """Safely parse and clamp an integer environment variable."""
    if value is None or not value.strip():
        return default
    try:
        parsed = int(value.strip())
    except ValueError:
        return default
    return max(min_val, min(max_val, parsed))


SECRET_KEY = os.getenv("SECRET_KEY", "")
DEBUG = parse_bool(os.getenv("DEBUG"), default=False)
ALLOWED_HOSTS = parse_csv(os.getenv("ALLOWED_HOSTS"), default=["localhost", "127.0.0.1"])

# Application definition
DJANGO_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
]

THIRD_PARTY_APPS = [
    "corsheaders",
    "rest_framework",
]

LOCAL_APPS = [
    "core.apps.CoreConfig",
    "apps.routes.apps.RoutesConfig",
    "apps.checkpoints.apps.CheckpointsConfig",
    "apps.weather.apps.WeatherConfig",
    "apps.risk_engine.apps.RiskEngineConfig",
    "apps.recommendations.apps.RecommendationsConfig",
]

INSTALLED_APPS = DJANGO_APPS + THIRD_PARTY_APPS + LOCAL_APPS

MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.debug",
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

# SQLite database configuration
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": BASE_DIR / "db.sqlite3",
    }
}

# Password validation
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

# Internationalization
LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True

# Static files
STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# CORS configuration (explicit origins only — never wildcard)
CORS_ALLOWED_ORIGINS = parse_csv(
    os.getenv("CORS_ALLOWED_ORIGINS"),
    default=["http://localhost:5173"],
)
CORS_ALLOW_CREDENTIALS = False

# Django REST Framework
REST_FRAMEWORK = {
    "DEFAULT_RENDERER_CLASSES": [
        "rest_framework.renderers.JSONRenderer",
    ],
    "DEFAULT_PARSER_CLASSES": [
        "rest_framework.parsers.JSONParser",
    ],
}

# In-process cache backend (no Redis required for local SQLite development)
CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
        "LOCATION": "weather-truck-routing-cache",
    }
}

# External API keys & service configuration (server-side only; never expose to frontend)
GOOGLE_MAPS_API_KEY = os.getenv("GOOGLE_MAPS_API_KEY", "")
GOOGLE_ROUTES_TIMEOUT_SECONDS = parse_int(
    os.getenv("GOOGLE_ROUTES_TIMEOUT_SECONDS"), default=12, min_val=3, max_val=30
)
WEATHERAPI_KEY = os.getenv("WEATHERAPI_KEY", "")
WEATHERAPI_BASE_URL = os.getenv("WEATHERAPI_BASE_URL", "https://api.weatherapi.com/v1")
WEATHERAPI_TIMEOUT_SECONDS = parse_int(
    os.getenv("WEATHERAPI_TIMEOUT_SECONDS"), default=10, min_val=3, max_val=30
)
WEATHERAPI_CACHE_TTL_SECONDS = parse_int(
    os.getenv("WEATHERAPI_CACHE_TTL_SECONDS"), default=1800, min_val=0, max_val=86400
)
WEATHERAPI_MAX_FORECAST_DAYS = parse_int(
    os.getenv("WEATHERAPI_MAX_FORECAST_DAYS"), default=14, min_val=1, max_val=14
)
WEATHERAPI_GRID_PRECISION = parse_int(
    os.getenv("WEATHERAPI_GRID_PRECISION"), default=1, min_val=0, max_val=3
)
WEATHERAPI_MAX_WORKERS = parse_int(
    os.getenv("WEATHERAPI_MAX_WORKERS"), default=6, min_val=1, max_val=10
)
WEATHERAPI_MAX_RETRIES = parse_int(
    os.getenv("WEATHERAPI_MAX_RETRIES"), default=1, min_val=0, max_val=2
)

# Structured logging
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {
        "standard": {
            "format": "%(asctime)s [%(levelname)s] %(name)s: %(message)s",
        },
    },
    "handlers": {
        "console": {
            "class": "logging.StreamHandler",
            "formatter": "standard",
        },
    },
    "root": {
        "handlers": ["console"],
        "level": os.getenv("LOG_LEVEL", "INFO"),
    },
}
