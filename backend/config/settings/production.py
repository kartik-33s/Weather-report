"""Production Django settings with strict security checks."""

from __future__ import annotations

import os

from django.core.exceptions import ImproperlyConfigured

from .base import *  # noqa: F401, F403

DEBUG = False

if not SECRET_KEY:  # noqa: F405
    raise ImproperlyConfigured("SECRET_KEY environment variable must be set in production.")

if "*" in ALLOWED_HOSTS:  # noqa: F405
    raise ImproperlyConfigured(
        "ALLOWED_HOSTS must not contain wildcard '*' in production; list explicit hostnames."
    )

# Optional reverse-proxy header trust (enable only behind a trusted TLS-terminating proxy)
if parse_bool(os.getenv("USE_X_FORWARDED_PROTO"), default=False):  # type: ignore[name-defined]  # noqa: F405
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")

SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "strict-origin-when-cross-origin"
SECURE_SSL_REDIRECT = parse_bool(os.getenv("SECURE_SSL_REDIRECT"), default=True)  # type: ignore[name-defined]  # noqa: F405
SECURE_HSTS_SECONDS = parse_int(os.getenv("SECURE_HSTS_SECONDS"), default=31536000, min_val=0, max_val=63072000)  # type: ignore[name-defined]  # noqa: F405
SECURE_HSTS_INCLUDE_SUBDOMAINS = parse_bool(os.getenv("SECURE_HSTS_INCLUDE_SUBDOMAINS"), default=True)  # type: ignore[name-defined]  # noqa: F405
SECURE_HSTS_PRELOAD = parse_bool(os.getenv("SECURE_HSTS_PRELOAD"), default=False)  # type: ignore[name-defined]  # noqa: F405
SESSION_COOKIE_SECURE = True
SESSION_COOKIE_HTTPONLY = True
CSRF_COOKIE_SECURE = True
CSRF_TRUSTED_ORIGINS = parse_csv(os.getenv("CSRF_TRUSTED_ORIGINS"), default=[])  # type: ignore[name-defined]  # noqa: F405
X_FRAME_OPTIONS = "DENY"
