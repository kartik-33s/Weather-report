import type { WeatherAvailabilityStatus } from '@/src/types/weather';

export type RiskLevelSlug = 'low' | 'moderate' | 'high' | 'severe' | 'no_travel';
export type RiskDisplayLevel = RiskLevelSlug | 'unavailable';
export type RiskStatus = 'assessed' | 'partial' | 'unavailable';

export interface RiskMeasurements {
  wind_mph: number | null;
  precip_in: number | null;
  snowfall_in_per_hour: number | null;
}

export interface CheckpointRiskResult {
  checkpoint_id: string;
  distance_from_start_miles: number | null;
  estimated_arrival_time: string | null;
  risk_status: RiskStatus;
  wind_risk: RiskLevelSlug | null;
  rain_risk: RiskLevelSlug | null;
  snow_risk: RiskLevelSlug | null;
  load_adjustment: RiskLevelSlug | null;
  final_risk: RiskLevelSlug | null;
  measurements: RiskMeasurements;
  reasons: string[];
  missing_measurements: string[];
  estimated_risk_exposure_miles: number;
}

export interface RiskDistanceExposure {
  low: number;
  moderate: number;
  high: number;
  severe: number;
  no_travel: number;
  unavailable: number;
}

export interface RouteRiskSummaryData {
  total_checkpoints: number;
  assessed_checkpoints: number;
  partial_checkpoints: number;
  unavailable_checkpoints: number;
  low: number;
  moderate: number;
  high: number;
  severe: number;
  no_travel: number;
  highest_risk: RiskLevelSlug | null;
  distance_exposure_miles: RiskDistanceExposure;
  total_distance_miles: number;
  distance_note: string;
}

export interface RouteRiskCheckpointInput {
  checkpoint_id: string;
  latitude?: number | null;
  longitude?: number | null;
  distance_from_start_miles: number;
  estimated_arrival_time: string | null;
  weather_status: WeatherAvailabilityStatus;
  weather: {
    wind_mph: number | null;
    wind_kph?: number | null;
    precip_in: number | null;
    precip_mm?: number | null;
    snow_cm?: number | null;
    snowfall_in_per_hour?: number | null;
    condition_text?: string | null;
    weather_time?: string | null;
  } | null;
  message?: string | null;
}

export interface RouteRiskRequest {
  route_id: string;
  load_weight_lbs: number;
  checkpoints: RouteRiskCheckpointInput[];
}

export interface RouteRiskApiResponse {
  success: boolean;
  route_id: string;
  load_weight_lbs: number;
  risk_summary?: RouteRiskSummaryData;
  checkpoints: CheckpointRiskResult[];
  error?: string;
  details?: Record<string, unknown>;
}

export interface RouteRiskFetchResult {
  success: boolean;
  routeId: string;
  loadWeightLbs: number;
  summary: RouteRiskSummaryData | null;
  checkpoints: CheckpointRiskResult[];
  errorMessage: string | null;
  httpStatus: number | null;
}
