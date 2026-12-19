import axios from 'axios';
import { apiClient } from '@/src/services/apiClient';
import type {
  RouteRiskApiResponse,
  RouteRiskFetchResult,
  RouteRiskRequest,
} from '@/src/types/risk';

/**
 * Call backend POST /api/risk/route/ for a single route using normalized Phase 4 weather
 * data and the user's actual truck load weight (lbs).
 */
export async function fetchRouteRisk(request: RouteRiskRequest): Promise<RouteRiskFetchResult> {
  try {
    const response = await apiClient.post<RouteRiskApiResponse>('/api/risk/route/', request, {
      timeout: 15000,
    });
    const data = response.data;
    return {
      success: Boolean(data?.success),
      routeId: data?.route_id ?? request.route_id,
      loadWeightLbs: data?.load_weight_lbs ?? request.load_weight_lbs,
      summary: data?.risk_summary ?? null,
      checkpoints: Array.isArray(data?.checkpoints) ? data.checkpoints : [],
      errorMessage: data?.success ? null : data?.error ?? 'Unable to assess route risk.',
      httpStatus: response.status,
    };
  } catch (error: unknown) {
    if (axios.isAxiosError<RouteRiskApiResponse>(error)) {
      const body = error.response?.data;
      let detailError: string | null = null;
      if (body?.details && typeof body.details === 'object') {
        const values = Object.values(body.details).flat();
        const firstStr = values.find((item): item is string => typeof item === 'string' && item.trim().length > 0);
        if (firstStr) {
          detailError = firstStr;
        }
      }
      return {
        success: false,
        routeId: request.route_id,
        loadWeightLbs: request.load_weight_lbs,
        summary: null,
        checkpoints: [],
        errorMessage: detailError ?? body?.error ?? 'Unable to calculate weather risk for this route.',
        httpStatus: error.response?.status ?? null,
      };
    }

    return {
      success: false,
      routeId: request.route_id,
      loadWeightLbs: request.load_weight_lbs,
      summary: null,
      checkpoints: [],
      errorMessage: 'Unexpected error occurred while calculating route risk.',
      httpStatus: null,
    };
  }
}
