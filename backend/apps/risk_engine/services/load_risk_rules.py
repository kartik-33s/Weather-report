"""
Load-weight-based risk escalation rules for Phase 5.

Isolated in its own module so commercial freight rules can be extended cleanly
without modifying base weather threshold classification.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import List, Optional

from apps.risk_engine.services.risk_calculator import (
    WIND_HIGH_MPH,
    WIND_NO_TRAVEL_MPH,
    WIND_SEVERE_MPH,
    RiskLevel,
)

# Centralized load-weight wind rule thresholds (pounds)
SEVERE_WIND_LOAD_THRESHOLD_LBS = 30000.0
HIGH_WIND_LOAD_THRESHOLD_LBS = 40000.0


@dataclass(frozen=True)
class LoadAdjustmentResult:
    """Output of applying load-weight rules to available checkpoint weather."""

    adjusted_risk: Optional[RiskLevel]
    reasons: List[str]


def apply_load_risk_rules(
    wind_mph: Optional[float],
    load_weight_lbs: float,
) -> LoadAdjustmentResult:
    """
    Apply Phase 5 load-weight wind rules without modifying rain/snow risks.

    Rules:
      - Wind >= 55 mph: No Travel for every load.
      - 45 <= Wind < 55 mph AND load > 30,000 lb: No Travel.
      - 35 <= Wind < 45 mph AND load > 40,000 lb: Severe.
    """
    if load_weight_lbs <= 0:
        raise ValueError("Truck load weight must be a positive number in pounds.")

    if wind_mph is None:
        return LoadAdjustmentResult(adjusted_risk=None, reasons=[])

    if wind_mph >= WIND_NO_TRAVEL_MPH:
        return LoadAdjustmentResult(
            adjusted_risk=RiskLevel.NO_TRAVEL,
            reasons=[
                f"Wind speed is {wind_mph:g} mph (>= 55 mph), which is No Travel for every load weight."
            ],
        )

    if (
        WIND_SEVERE_MPH <= wind_mph < WIND_NO_TRAVEL_MPH
        and load_weight_lbs > SEVERE_WIND_LOAD_THRESHOLD_LBS
    ):
        return LoadAdjustmentResult(
            adjusted_risk=RiskLevel.NO_TRAVEL,
            reasons=[
                f"Wind is between 45 and 54 mph ({wind_mph:g} mph) and load "
                f"({load_weight_lbs:,.0f} lb) exceeds 30,000 lb, escalating risk to No Travel."
            ],
        )

    if (
        WIND_HIGH_MPH <= wind_mph < WIND_SEVERE_MPH
        and load_weight_lbs > HIGH_WIND_LOAD_THRESHOLD_LBS
    ):
        return LoadAdjustmentResult(
            adjusted_risk=RiskLevel.SEVERE,
            reasons=[
                f"Wind is between 35 and 44 mph ({wind_mph:g} mph) and load "
                f"({load_weight_lbs:,.0f} lb) exceeds 40,000 lb, escalating risk to Severe."
            ],
        )

    return LoadAdjustmentResult(adjusted_risk=None, reasons=[])
