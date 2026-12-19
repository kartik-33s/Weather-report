"""Development Django settings for local engineering."""

from __future__ import annotations

import os
import secrets
import warnings

from .base import *  # noqa: F401, F403

DEBUG = parse_bool(os.getenv("DEBUG"), default=True)  # type: ignore[name-defined]  # noqa: F405

if not SECRET_KEY:  # noqa: F405
    # Generate an ephemeral runtime key so no secret literal is ever committed.
    SECRET_KEY = secrets.token_urlsafe(50)
    warnings.warn(
        "SECRET_KEY is not set in backend/.env; using an ephemeral key for this session.",
        RuntimeWarning,
        stacklevel=1,
    )

# Allow browsable DRF API in local development for developer ergonomics
REST_FRAMEWORK = {
    **REST_FRAMEWORK,  # noqa: F405
    "DEFAULT_RENDERER_CLASSES": [
        "rest_framework.renderers.JSONRenderer",
        "rest_framework.renderers.BrowsableAPIRenderer",
    ],
}
