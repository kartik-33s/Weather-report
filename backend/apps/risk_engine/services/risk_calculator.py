"""
Centralized weather risk thresholds, severity ordering, and hazard classifiers.

All measurements are evaluated without rounding before threshold comparison.
Missing/null inputs always return None rather than being treated as zero or Low risk.
"""

from __future__ import annotations

from enum import IntEnum
from typing import Optional

# Exact unit conversion constants (used only when the source unit is known)
CM_PER_INCH = 2.54
MM_PER_INCH = 25.4
KM_PER_MILE = 1.609344


class RiskLevel(IntEnum):
    """Ordered weather risk severity scale (Low < Moderate < High < Severe < No Travel)."""

    LOW = 1
    MODERATE = 2
    HIGH = 3
    SEVERE = 4
    NO_TRAVEL = 5

    @property
    def slug(self) -> str:
        """API string identifier for this severity level."""
        return _RISK_SLUGS[self]

    @property
    def label(self) -> str:
        """Human-readable label for explanations."""
        return _RISK_LABELS[self]


_RISK_SLUGS = {
    RiskLevel.LOW: "low",
    RiskLevel.MODERATE: "moderate",
    RiskLevel.HIGH: "high",
    RiskLevel.SEVERE: "severe",
    RiskLevel.NO_TRAVEL: "no_travel",
}

_RISK_LABELS = {
    RiskLevel.LOW: "Low",
    RiskLevel.MODERATE: "Moderate",
    RiskLevel.HIGH: "High",
    RiskLevel.SEVERE: "Severe",
    RiskLevel.NO_TRAVEL: "No Travel",
}

# Centralized threshold tables
WIND_MODERATE_MPH = 25.0
WIND_HIGH_MPH = 35.0
WIND_SEVERE_MPH = 45.0
WIND_NO_TRAVEL_MPH = 55.0

RAIN_MODERATE_IN_HR = 0.10
RAIN_HIGH_UPPER_IN_HR = 0.50
RAIN_MODERATE_UPPER_IN_HR = 0.25
RAIN_SEVERE_UPPER_IN_HR = 1.00

SNOW_MODERATE_IN_HR = 0.5
SNOW_MODERATE_UPPER_IN_HR = 1.0
SNOW_HIGH_UPPER_IN_HR = 2.0
SNOW_SEVERE_UPPER_IN_HR = 3.0


def convert_cm_to_inches(value_cm: Optional[float]) -> Optional[float]:
    """Convert centimeters to inches without pre-rounding."""
    if value_cm is None:
        return None
    return value_cm / CM_PER_INCH


def convert_mm_to_inches(value_mm: Optional[float]) -> Optional[float]:
    """Convert millimeters to inches without pre-rounding."""
    if value_mm is None:
        return None
    return value_mm / MM_PER_INCH


def convert_kph_to_mph(value_kph: Optional[float]) -> Optional[float]:
    """Convert km/h to mph without pre-rounding."""
    if value_kph is None:
        return None
    return value_kph / KM_PER_MILE


def calculate_wind_risk(wind_mph: Optional[float]) -> Optional[RiskLevel]:
    """
    Classify wind speed (mph) without rounding:
      - Below 25 mph: Low
      - 25 to <35 mph: Moderate
      - 35 to <45 mph: High
      - 45 to <55 mph: Severe
      - >=55 mph: No Travel
    """
    if wind_mph is None:
        return None
    if wind_mph < 0:
        raise ValueError("Wind speed cannot be negative.")
    if wind_mph >= WIND_NO_TRAVEL_MPH:
        return RiskLevel.NO_TRAVEL
    if wind_mph >= WIND_SEVERE_MPH:
        return RiskLevel.SEVERE
    if wind_mph >= WIND_HIGH_MPH:
        return RiskLevel.HIGH
    if wind_mph >= WIND_MODERATE_MPH:
        return RiskLevel.MODERATE
    return RiskLevel.LOW


def calculate_rain_risk(precip_in_per_hour: Optional[float]) -> Optional[RiskLevel]:
    """
    Classify rainfall intensity (in/hr) without rounding:
      - Below 0.10 in/hr: Low
      - 0.10 to 0.25 in/hr: Moderate
      - Above 0.25 to 0.50 in/hr: High
      - Above 0.50 to 1.00 in/hr: Severe
      - Above 1.00 in/hr: No Travel
    """
    if precip_in_per_hour is None:
        return None
    if precip_in_per_hour < 0:
        raise ValueError("Rainfall intensity cannot be negative.")
    if precip_in_per_hour > RAIN_SEVERE_UPPER_IN_HR:
        return RiskLevel.NO_TRAVEL
    if precip_in_per_hour > RAIN_HIGH_UPPER_IN_HR:
        return RiskLevel.SEVERE
    if precip_in_per_hour > RAIN_MODERATE_UPPER_IN_HR:
        return RiskLevel.HIGH
    if precip_in_per_hour >= RAIN_MODERATE_IN_HR:
        return RiskLevel.MODERATE
    return RiskLevel.LOW


def calculate_snow_risk(snowfall_in_per_hour: Optional[float]) -> Optional[RiskLevel]:
    """
    Classify snowfall intensity (in/hr) without rounding:
      - Below 0.5 in/hr: Low
      - 0.5 to 1.0 in/hr: Moderate
      - Above 1.0 to 2.0 in/hr: High
      - Above 2.0 to 3.0 in/hr: Severe
      - Above 3.0 in/hr: No Travel
    """
    if snowfall_in_per_hour is None:
        return None
    if snowfall_in_per_hour < 0:
        raise ValueError("Snowfall intensity cannot be negative.")
    if snowfall_in_per_hour > SNOW_SEVERE_UPPER_IN_HR:
        return RiskLevel.NO_TRAVEL
    if snowfall_in_per_hour > SNOW_HIGH_UPPER_IN_HR:
        return RiskLevel.SEVERE
    if snowfall_in_per_hour > SNOW_MODERATE_UPPER_IN_HR:
        return RiskLevel.HIGH
    if snowfall_in_per_hour >= SNOW_MODERATE_IN_HR:
        return RiskLevel.MODERATE
    return RiskLevel.LOW
