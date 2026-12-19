import axios from 'axios';
import { apiClient } from '@/src/services/apiClient';
import type { RoutesApiResponse, RoutesFetchResult, RoutesRequest } from '@/src/types/routes';

function formatValidationDetails(details?: Record<string, string[]>): string | null {
  if (!details) {
    return null;
  }
  const messages = Object.values(details).flat().filter(Boolean);
  return messages.length > 0 ? messages.join(' ') : null;
}

/**
 * Call backend POST /api/routes/ via Axios.
 * Never calls Google Routes API directly from the browser so server credentials stay hidden.
 * Halts cleanly on 400/403/429 without automatic retries.
 */
export async function fetchRouteAlternatives(request: RoutesRequest): Promise<RoutesFetchResult> {
  try {
    const payload: Record<string, unknown> = {
      origin: request.origin.trim(),
      destination: request.destination.trim(),
    };
    if (request.origin_location) {
      payload.origin_location = request.origin_location;
    }
    if (request.destination_location) {
      payload.destination_location = request.destination_location;
    }
    if (request.origin_place_id) {
      payload.origin_place_id = request.origin_place_id;
    }
    if (request.destination_place_id) {
      payload.destination_place_id = request.destination_place_id;
    }

    const response = await apiClient.post<RoutesApiResponse>('/api/routes/', payload);

    const data = response.data;
    const routes = Array.isArray(data?.routes) ? data.routes : [];

    return {
      success: Boolean(data?.success),
      routes,
      notice: data?.notice ?? null,
      errorMessage: data?.success ? null : data?.error ?? 'Unable to compute routes.',
      errorCode: data?.code ?? null,
      httpStatus: response.status,
    };
  } catch (error: unknown) {
    if (axios.isAxiosError<RoutesApiResponse>(error)) {
      const status = error.response?.status ?? null;
      const body = error.response?.data;

      if (status === 429 || body?.code === 'RESOURCE_EXHAUSTED') {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }

      const detailMessage = formatValidationDetails(body?.details);
      const fallbackMessage =
        error.code === 'ECONNABORTED'
          ? 'Route request timed out. Please try again.'
          : 'Unable to reach the routing backend. Verify the server is running and CORS is configured.';

      return {
        success: false,
        routes: [],
        notice: null,
        errorMessage: detailMessage ?? body?.error ?? fallbackMessage,
        errorCode: body?.code ?? null,
        httpStatus: status,
      };
    }

    return {
      success: false,
      routes: [],
      notice: null,
      errorMessage: 'Unexpected error occurred while requesting routes.',
      errorCode: null,
      httpStatus: null,
    };
  }
}
