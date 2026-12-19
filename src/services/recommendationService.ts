import axios from 'axios';
import { apiClient } from '@/src/services/apiClient';
import type {
  RecommendationApiResponse,
  RecommendationFetchResult,
  RecommendationRouteInput,
} from '@/src/types/recommendations';

/**
 * Call backend POST /api/recommendations/ using Phase 5 risk summaries.
 * Deterministic and independent of external APIs.
 */
export async function fetchRouteRecommendation(
  routes: RecommendationRouteInput[],
): Promise<RecommendationFetchResult> {
  try {
    const response = await apiClient.post<RecommendationApiResponse>(
      '/api/recommendations/',
      { routes },
      { timeout: 15000 },
    );
    const data = response.data;
    if (!data?.success || !data.recommendation_status) {
      return {
        success: false,
        data: null,
        errorMessage: data?.error ?? 'Unable to generate route recommendation.',
        httpStatus: response.status,
      };
    }

    return {
      success: true,
      data: {
        recommendation_status: data.recommendation_status,
        recommended_route_id: data.recommended_route_id ?? null,
        informational_alternative_route_id: data.informational_alternative_route_id ?? null,
        deciding_criterion: data.deciding_criterion ?? null,
        min_coverage_threshold_percent: data.min_coverage_threshold_percent ?? 80,
        comparison_criteria: Array.isArray(data.comparison_criteria) ? data.comparison_criteria : [],
        routes: Array.isArray(data.routes) ? data.routes : [],
        explanation: data.explanation ?? '',
        disclaimer:
          data.disclaimer ??
          'Recommendations are deterministic decision support and not a guarantee of road safety.',
      },
      errorMessage: null,
      httpStatus: response.status,
    };
  } catch (error: unknown) {
    if (axios.isAxiosError<RecommendationApiResponse>(error)) {
      const body = error.response?.data;
      let detailError: string | null = null;
      if (body?.details && typeof body.details === 'object') {
        const flatValues = Object.values(body.details).flat();
        const firstStr = flatValues.find(
          (item): item is string => typeof item === 'string' && item.trim().length > 0,
        );
        if (firstStr) {
          detailError = firstStr;
        }
      }
      return {
        success: false,
        data: null,
        errorMessage: detailError ?? body?.error ?? 'Unable to evaluate route recommendations.',
        httpStatus: error.response?.status ?? null,
      };
    }
    return {
      success: false,
      data: null,
      errorMessage: 'Unexpected error occurred while evaluating route recommendations.',
      httpStatus: null,
    };
  }
}
