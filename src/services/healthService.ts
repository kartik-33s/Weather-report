import axios from 'axios';
import { API_BASE_URL, apiClient } from '@/src/services/apiClient';
import type { HealthApiResponse, HealthCheckResult } from '@/src/types/health';
import { getHealthEndpointUrl } from '@/src/utils/formatters';

function isHealthApiResponse(value: unknown): value is HealthApiResponse {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    (candidate.status === 'healthy' || candidate.status === 'unhealthy') &&
    typeof candidate.service === 'string' &&
    (candidate.database === 'connected' || candidate.database === 'disconnected') &&
    typeof candidate.timestamp === 'string'
  );
}

/**
 * Query GET /api/health/ and return normalized connectivity status without
 * masking HTTP 503 database failures or unreachable network errors.
 */
export async function fetchSystemHealth(): Promise<HealthCheckResult> {
  const requestUrl = getHealthEndpointUrl(API_BASE_URL);
  const startedAt = performance.now();
  const checkedAt = new Date().toISOString();

  try {
    const response = await apiClient.get<HealthApiResponse>('/api/health/', {
      // Allow structured HTTP 503 health payloads to be read directly alongside HTTP 200
      validateStatus: (status) => status >= 200 && status < 600,
    });
    const responseTimeMs = performance.now() - startedAt;
    const body: unknown = response.data;

    if (!isHealthApiResponse(body)) {
      return {
        backendStatus: 'connected',
        databaseStatus: 'unreachable',
        httpStatus: response.status,
        responseTimeMs,
        payload: null,
        errorMessage: `Unexpected response format received from ${requestUrl} (HTTP ${response.status}).`,
        checkedAt,
        requestUrl,
      };
    }

    const isHealthy = response.status === 200 && body.database === 'connected';

    return {
      backendStatus: 'connected',
      databaseStatus: body.database,
      httpStatus: response.status,
      responseTimeMs,
      payload: body,
      errorMessage: isHealthy
        ? null
        : body.error ?? 'PostgreSQL database connection is unavailable.',
      checkedAt,
      requestUrl,
    };
  } catch (error: unknown) {
    const responseTimeMs = performance.now() - startedAt;
    let message = 'Unable to reach the backend API server. Verify it is running and CORS is configured.';

    if (axios.isAxiosError(error)) {
      if (error.code === 'ECONNABORTED') {
        message = 'Health check request timed out after 8 seconds.';
      } else if (error.message) {
        message = `Unable to reach the backend API server (${error.message}).`;
      }
    }

    return {
      backendStatus: 'unreachable',
      databaseStatus: 'unreachable',
      httpStatus: null,
      responseTimeMs,
      payload: null,
      errorMessage: message,
      checkedAt,
      requestUrl,
    };
  }
}
