"""Production Django settings with strict security checks."""

from __future__ import annotations

import os

from django.core.exceptions import ImproperlyConfigured

from .base import *  # noqa: F401, F403

DEBUG = False

if not SECRET_KEY:  # noqa: F405
    raise ImproperlyConfigured("SECRET_KEY environment variable must be set in production.")

if not DATABASES["default"]["PASSWORD"]:  # noqa: F405
    raise ImproperlyConfigured("DB_PASSWORD environment variable must be set in production.")

SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_SSL_REDIRECT = parse_bool(os.getenv("SECURE_SSL_REDIRECT"), default=True)  # type: ignore[name-defined]  # noqa: F405
SESSION_COOKIE_SECURE = True
CSRF_COOKIE_SECURE = True
X_FRAME_OPTIONS = "DENY"
