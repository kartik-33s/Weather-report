"""
Low-level HTTP client for WeatherAPI.com v1.

Keeps provider-specific URL construction, timeout handling, and error translation
separate from business logic. Never logs or leaks WEATHERAPI_KEY.
"""

from __future__ import annotations

import json
import logging
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict

from django.conf import settings

logger = logging.getLogger(__name__)

DEFAULT_WEATHERAPI_BASE_URL = "https://api.weatherapi.com/v1"
DEFAULT_WEATHERAPI_TIMEOUT_SECONDS = 10
DEFAULT_WEATHERAPI_MAX_RETRIES = 1
TRANSIENT_HTTP_STATUS_CODES = {502, 503, 504}


class WeatherApiClientError(Exception):
    """Raised when a WeatherAPI call fails or is misconfigured."""

    def __init__(
        self,
        message: str,
        error_code: str = "WEATHERAPI_ERROR",
        status_code: int = 502,
        is_config_error: bool = False,
        is_fatal: bool = False,
        is_transient: bool = False,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.error_code = error_code
        self.status_code = status_code
        self.is_config_error = is_config_error
        self.is_fatal = is_fatal
        self.is_transient = is_transient


def _get_api_key() -> str:
    """Read WEATHERAPI_KEY from Django settings without exposing it in errors/logs."""
    return str(getattr(settings, "WEATHERAPI_KEY", "") or "").strip()


def ensure_api_key() -> str:
    """Return configured WEATHERAPI_KEY or raise a 503 configuration error."""
    api_key = _get_api_key()
    if not api_key:
        raise WeatherApiClientError(
            "Weather integration is not configured. Set WEATHERAPI_KEY in backend/.env.",
            error_code="API_KEY_MISSING",
            status_code=503,
            is_config_error=True,
            is_fatal=True,
        )
    return api_key


def _parse_provider_error(http_status: int, raw_body: bytes) -> WeatherApiClientError:
    """Map WeatherAPI HTTP and JSON error codes to safe client-facing exceptions."""
    provider_code: int | None = None
    try:
        parsed = json.loads(raw_body.decode("utf-8"))
        error_obj = parsed.get("error") if isinstance(parsed, dict) else None
        if isinstance(error_obj, dict):
            code_val = error_obj.get("code")
            if isinstance(code_val, int):
                provider_code = code_val
    except (UnicodeDecodeError, ValueError):
        provider_code = None

    # Log status metadata only — never log request URLs or API keys.
    logger.warning(
        "WeatherAPI returned HTTP %s (provider_code=%s)",
        http_status,
        provider_code if provider_code is not None else "UNKNOWN",
    )

    if provider_code in {1002, 2006} or http_status == 401:
        return WeatherApiClientError(
            "WeatherAPI key is invalid or unauthorized. Verify WEATHERAPI_KEY in backend/.env.",
            error_code="INVALID_API_KEY",
            status_code=502,
            is_config_error=True,
            is_fatal=True,
        )
    if provider_code == 2007 or http_status == 429:
        return WeatherApiClientError(
            "WeatherAPI rate limit or monthly quota exceeded. Please try again later.",
            error_code="RATE_LIMITED",
            status_code=429,
            is_config_error=False,
            is_fatal=True,
        )
    if provider_code in {2008, 2009} or http_status == 403:
        return WeatherApiClientError(
            "WeatherAPI access denied for this key or subscription plan.",
            error_code="ACCESS_DENIED",
            status_code=502,
            is_config_error=True,
            is_fatal=True,
        )
    if provider_code == 1006 or http_status == 400:
        return WeatherApiClientError(
            "WeatherAPI could not find weather data for the requested coordinates.",
            error_code="LOCATION_NOT_FOUND",
            status_code=400,
            is_config_error=False,
            is_fatal=False,
        )

    return WeatherApiClientError(
        "WeatherAPI is temporarily unavailable. Please try again shortly.",
        error_code="UPSTREAM_ERROR",
        status_code=502,
        is_config_error=False,
        is_fatal=False,
        is_transient=http_status in TRANSIENT_HTTP_STATUS_CODES,
    )


def fetch_forecast(latitude: float, longitude: float, days: int = 3) -> Dict[str, Any]:
    """
    Fetch hourly forecast JSON from WeatherAPI forecast.json for (latitude, longitude).

    Clamps `days` to WeatherAPI's documented [1, 14] range, retries transient
    timeouts/5xx responses up to WEATHERAPI_MAX_RETRIES times, and never logs the key.
    """
    api_key = ensure_api_key()

    base_url = str(getattr(settings, "WEATHERAPI_BASE_URL", DEFAULT_WEATHERAPI_BASE_URL)).rstrip("/")
    timeout_seconds = float(
        getattr(settings, "WEATHERAPI_TIMEOUT_SECONDS", DEFAULT_WEATHERAPI_TIMEOUT_SECONDS)
    )
    max_retries = max(
        0,
        min(2, int(getattr(settings, "WEATHERAPI_MAX_RETRIES", DEFAULT_WEATHERAPI_MAX_RETRIES))),
    )
    clamped_days = max(1, min(14, int(days)))

    query_params = urllib.parse.urlencode(
        {
            "key": api_key,
            "q": f"{latitude:.4f},{longitude:.4f}",
            "days": clamped_days,
            "aqi": "no",
            "alerts": "no",
        }
    )
    url = f"{base_url}/forecast.json?{query_params}"

    raw_data = ""
    last_error: WeatherApiClientError | None = None
    for attempt in range(max_retries + 1):
        request = urllib.request.Request(url, method="GET", headers={"Accept": "application/json"})
        started = time.monotonic()
        try:
            with urllib.request.urlopen(request, timeout=timeout_seconds) as response:
                raw_data = response.read().decode("utf-8")
            last_error = None
            break
        except urllib.error.HTTPError as exc:
            parsed_error = _parse_provider_error(exc.code, exc.read())
            if parsed_error.is_transient and attempt < max_retries:
                last_error = parsed_error
                time.sleep(0.25 * (attempt + 1))
                continue
            raise parsed_error from exc
        except TimeoutError as exc:
            elapsed_ms = int((time.monotonic() - started) * 1000)
            logger.warning(
                "WeatherAPI forecast request timed out (attempt=%s/%s, elapsed_ms=%s).",
                attempt + 1,
                max_retries + 1,
                elapsed_ms,
            )
            timeout_error = WeatherApiClientError(
                "WeatherAPI request timed out. Please try again shortly.",
                error_code="TIMEOUT",
                status_code=504,
                is_transient=True,
            )
            if attempt < max_retries:
                last_error = timeout_error
                time.sleep(0.25 * (attempt + 1))
                continue
            raise timeout_error from exc
        except urllib.error.URLError as exc:
            elapsed_ms = int((time.monotonic() - started) * 1000)
            if isinstance(exc.reason, TimeoutError):
                logger.warning(
                    "WeatherAPI forecast request timed out (attempt=%s/%s, elapsed_ms=%s).",
                    attempt + 1,
                    max_retries + 1,
                    elapsed_ms,
                )
                timeout_error = WeatherApiClientError(
                    "WeatherAPI request timed out. Please try again shortly.",
                    error_code="TIMEOUT",
                    status_code=504,
                    is_transient=True,
                )
                if attempt < max_retries:
                    last_error = timeout_error
                    time.sleep(0.25 * (attempt + 1))
                    continue
                raise timeout_error from exc
            logger.warning(
                "WeatherAPI network error occurred (attempt=%s/%s, elapsed_ms=%s).",
                attempt + 1,
                max_retries + 1,
                elapsed_ms,
            )
            network_error = WeatherApiClientError(
                "Unable to reach WeatherAPI. Check server network connectivity.",
                error_code="NETWORK_ERROR",
                status_code=503,
                is_transient=True,
            )
            if attempt < max_retries:
                last_error = network_error
                time.sleep(0.25 * (attempt + 1))
                continue
            raise network_error from exc

    if last_error is not None:
        raise last_error

    try:
        parsed = json.loads(raw_data)
    except ValueError as exc:
        logger.warning("WeatherAPI returned invalid JSON.")
        raise WeatherApiClientError(
            "Received an invalid response from WeatherAPI.",
            error_code="INVALID_RESPONSE",
            status_code=502,
        ) from exc

    if not isinstance(parsed, dict):
        raise WeatherApiClientError(
            "Received an unexpected payload format from WeatherAPI.",
            error_code="INVALID_RESPONSE",
            status_code=502,
        )

    return parsed
