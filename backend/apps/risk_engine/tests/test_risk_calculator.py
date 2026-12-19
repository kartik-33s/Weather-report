"""Boundary and unit tests for wind, rain, and snow risk classification."""

from __future__ import annotations

from django.test import SimpleTestCase

from apps.risk_engine.services.risk_calculator import (
    RiskLevel,
    calculate_rain_risk,
    calculate_snow_risk,
    calculate_wind_risk,
    convert_cm_to_inches,
    convert_kph_to_mph,
    convert_mm_to_inches,
)


class RiskCalculatorTests(SimpleTestCase):
    """Exact threshold boundary verification without pre-rounding."""

    def test_wind_risk_boundaries(self) -> None:
        cases = [
            (0.0, RiskLevel.LOW),
            (24.9, RiskLevel.LOW),
            (24.99, RiskLevel.LOW),
            (25.0, RiskLevel.MODERATE),
            (34.0, RiskLevel.MODERATE),
            (34.99, RiskLevel.MODERATE),
            (35.0, RiskLevel.HIGH),
            (44.0, RiskLevel.HIGH),
            (44.99, RiskLevel.HIGH),
            (45.0, RiskLevel.SEVERE),
            (54.0, RiskLevel.SEVERE),
            (54.99, RiskLevel.SEVERE),
            (55.0, RiskLevel.NO_TRAVEL),
            (72.0, RiskLevel.NO_TRAVEL),
        ]
        for wind_mph, expected in cases:
            with self.subTest(wind_mph=wind_mph):
                self.assertEqual(calculate_wind_risk(wind_mph), expected)

    def test_rain_risk_boundaries(self) -> None:
        cases = [
            (0.0, RiskLevel.LOW),
            (0.09, RiskLevel.LOW),
            (0.099, RiskLevel.LOW),
            (0.10, RiskLevel.MODERATE),
            (0.25, RiskLevel.MODERATE),
            (0.2501, RiskLevel.HIGH),
            (0.26, RiskLevel.HIGH),
            (0.50, RiskLevel.HIGH),
            (0.5001, RiskLevel.SEVERE),
            (0.51, RiskLevel.SEVERE),
            (1.00, RiskLevel.SEVERE),
            (1.001, RiskLevel.NO_TRAVEL),
            (1.50, RiskLevel.NO_TRAVEL),
        ]
        for precip_in, expected in cases:
            with self.subTest(precip_in=precip_in):
                self.assertEqual(calculate_rain_risk(precip_in), expected)

    def test_snow_risk_boundaries(self) -> None:
        cases = [
            (0.0, RiskLevel.LOW),
            (0.49, RiskLevel.LOW),
            (0.499, RiskLevel.LOW),
            (0.50, RiskLevel.MODERATE),
            (1.00, RiskLevel.MODERATE),
            (1.01, RiskLevel.HIGH),
            (2.00, RiskLevel.HIGH),
            (2.01, RiskLevel.SEVERE),
            (3.00, RiskLevel.SEVERE),
            (3.01, RiskLevel.NO_TRAVEL),
            (4.50, RiskLevel.NO_TRAVEL),
        ]
        for snowfall_in, expected in cases:
            with self.subTest(snowfall_in=snowfall_in):
                self.assertEqual(calculate_snow_risk(snowfall_in), expected)

    def test_null_measurements_return_none(self) -> None:
        self.assertIsNone(calculate_wind_risk(None))
        self.assertIsNone(calculate_rain_risk(None))
        self.assertIsNone(calculate_snow_risk(None))

    def test_negative_measurements_rejected(self) -> None:
        with self.assertRaises(ValueError):
            calculate_wind_risk(-1.0)
        with self.assertRaises(ValueError):
            calculate_rain_risk(-0.1)
        with self.assertRaises(ValueError):
            calculate_snow_risk(-0.2)

    def test_severity_ordering(self) -> None:
        self.assertLess(RiskLevel.LOW, RiskLevel.MODERATE)
        self.assertLess(RiskLevel.MODERATE, RiskLevel.HIGH)
        self.assertLess(RiskLevel.HIGH, RiskLevel.SEVERE)
        self.assertLess(RiskLevel.SEVERE, RiskLevel.NO_TRAVEL)

    def test_exact_unit_conversions(self) -> None:
        self.assertAlmostEqual(convert_cm_to_inches(2.54) or 0.0, 1.0, places=6)
        self.assertAlmostEqual(convert_mm_to_inches(25.4) or 0.0, 1.0, places=6)
        self.assertAlmostEqual(convert_kph_to_mph(16.09344) or 0.0, 10.0, places=6)
        self.assertIsNone(convert_cm_to_inches(None))
        self.assertIsNone(convert_mm_to_inches(None))
        self.assertIsNone(convert_kph_to_mph(None))
