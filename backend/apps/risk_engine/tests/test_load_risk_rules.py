"""Unit tests for load-weight-based wind risk escalation rules."""

from __future__ import annotations

from django.test import SimpleTestCase

from apps.risk_engine.services.load_risk_rules import apply_load_risk_rules
from apps.risk_engine.services.risk_calculator import RiskLevel


class LoadRiskRulesTests(SimpleTestCase):
    """Exact verification of Phase 5 truck load-weight wind rules."""

    def test_55_mph_wind_is_no_travel_even_with_light_load(self) -> None:
        result = apply_load_risk_rules(wind_mph=55.0, load_weight_lbs=5000.0)
        self.assertEqual(result.adjusted_risk, RiskLevel.NO_TRAVEL)
        self.assertTrue(any("55 mph" in r for r in result.reasons))

    def test_50_mph_wind_boundary_at_30000_lb(self) -> None:
        at_limit = apply_load_risk_rules(wind_mph=50.0, load_weight_lbs=30000.0)
        self.assertIsNone(at_limit.adjusted_risk)

        above_limit = apply_load_risk_rules(wind_mph=50.0, load_weight_lbs=30001.0)
        self.assertEqual(above_limit.adjusted_risk, RiskLevel.NO_TRAVEL)
        self.assertTrue(any("30,000 lb" in r for r in above_limit.reasons))

    def test_40_mph_wind_boundary_at_40000_lb(self) -> None:
        at_limit = apply_load_risk_rules(wind_mph=40.0, load_weight_lbs=40000.0)
        self.assertIsNone(at_limit.adjusted_risk)

        above_limit = apply_load_risk_rules(wind_mph=40.0, load_weight_lbs=40001.0)
        self.assertEqual(above_limit.adjusted_risk, RiskLevel.SEVERE)
        self.assertTrue(any("40,000 lb" in r for r in above_limit.reasons))

    def test_low_and_moderate_wind_never_escalated(self) -> None:
        self.assertIsNone(apply_load_risk_rules(wind_mph=20.0, load_weight_lbs=80000.0).adjusted_risk)
        self.assertIsNone(apply_load_risk_rules(wind_mph=34.9, load_weight_lbs=80000.0).adjusted_risk)

    def test_null_wind_does_not_apply_load_adjustment(self) -> None:
        result = apply_load_risk_rules(wind_mph=None, load_weight_lbs=45000.0)
        self.assertIsNone(result.adjusted_risk)
        self.assertEqual(result.reasons, [])

    def test_non_positive_load_weight_rejected(self) -> None:
        with self.assertRaises(ValueError):
            apply_load_risk_rules(wind_mph=40.0, load_weight_lbs=0.0)
        with self.assertRaises(ValueError):
            apply_load_risk_rules(wind_mph=40.0, load_weight_lbs=-1000.0)
