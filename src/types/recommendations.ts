import type { RiskLevelSlug, RouteRiskSummaryData } from '@/src/types/risk';

export type RecommendationStatus =
  | 'recommended'
  | 'no_safe_route'
  | 'insufficient_weather_data'
  | 'invalid_route_data';

export type RouteEligibilityStatus =
  | 'eligible'
  | 'ineligible'
  | 'insufficient_weather_data'
  | 'invalid_route_data';

export interface RouteRecommendationEvaluation {
  route_id: string;
  route_order: number;
  distance_miles: number | null;
  duration_seconds: number | null;
  eligibility: RouteEligibilityStatus;
  eligibility_reasons: string[];
  comparison_note: string | null;
  total_checkpoints: number;
  assessed_checkpoints: number;
  partial_checkpoints: number;
  unavailable_checkpoints: number;
  coverage_percentage: number;
  low_count: number;
  moderate_count: number;
  high_count: number;
  severe_count: number;
  no_travel_count: number;
  low_miles: number;
  moderate_miles: number;
  high_miles: number;
  severe_miles: number;
  no_travel_miles: number;
  unavailable_miles: number;
  average_assessed_risk: number | null;
  highest_risk: RiskLevelSlug | null;
  summary_label: string;
  distance_text: string;
  duration_text: string;
}

export interface RecommendationRouteInput {
  route_id: string;
  route_order: number;
  distance_miles: number;
  duration_seconds: number;
  summary_label: string;
  distance_text: string;
  duration_text: string;
  risk_summary: RouteRiskSummaryData | null;
}

export interface RecommendationApiResponse {
  success: boolean;
  recommendation_status?: RecommendationStatus;
  recommended_route_id?: string | null;
  informational_alternative_route_id?: string | null;
  deciding_criterion?: string | null;
  min_coverage_threshold_percent?: number;
  comparison_criteria?: string[];
  routes: RouteRecommendationEvaluation[];
  explanation?: string;
  disclaimer?: string;
  error?: string;
  details?: Record<string, unknown>;
}

export interface RecommendationData {
  recommendation_status: RecommendationStatus;
  recommended_route_id: string | null;
  informational_alternative_route_id: string | null;
  deciding_criterion: string | null;
  min_coverage_threshold_percent: number;
  comparison_criteria: string[];
  routes: RouteRecommendationEvaluation[];
  explanation: string;
  disclaimer: string;
}

export interface RecommendationFetchResult {
  success: boolean;
  data: RecommendationData | null;
  errorMessage: string | null;
  httpStatus: number | null;
}
