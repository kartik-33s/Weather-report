import axios from 'axios';
import { apiClient } from '@/src/services/apiClient';
import type {
  CheckpointsFetchResult,
  GenerateCheckpointsApiResponse,
  GenerateCheckpointsRequest,
} from '@/src/types/checkpoints';

function extractDetailMessage(details: GenerateCheckpointsApiResponse['details']): string | null {
  if (!details || typeof details !== 'object') {
    return null;
  }
  const messages: string[] = [];
  for (const value of Object.values(details)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === 'string' && item.trim()) {
          messages.push(item.trim());
        } else if (item && typeof item === 'object') {
          for (const nested of Object.values(item)) {
            if (Array.isArray(nested)) {
              messages.push(...nested.filter((s): s is string => typeof s === 'string' && s.trim().length > 0));
            }
          }
        }
      }
    }
  }
  return messages.length > 0 ? messages.join(' ') : null;
}

/**
 * Call backend POST /api/checkpoints/generate/ via Axios for all route alternatives.
 */
export async function generateCheckpoints(
  request: GenerateCheckpointsRequest,
): Promise<CheckpointsFetchResult> {
  try {
    const payload: GenerateCheckpointsRequest = {
      routes: request.routes,
      interval_miles: request.interval_miles,
    };

    if (request.departure_datetime && request.departure_datetime.trim()) {
      payload.departure_datetime = request.departure_datetime.trim();
    }

    const response = await apiClient.post<GenerateCheckpointsApiResponse>(
      '/api/checkpoints/generate/',
      payload,
    );

    const data = response.data;
    return {
      success: Boolean(data?.success),
      routes: Array.isArray(data?.routes) ? data.routes : [],
      departureTimeProvided: Boolean(data?.departure_time_provided),
      etaNotice: data?.eta_notice ?? null,
      errorMessage: data?.success ? null : data?.error ?? 'Unable to generate checkpoints.',
      httpStatus: response.status,
    };
  } catch (error: unknown) {
    if (axios.isAxiosError<GenerateCheckpointsApiResponse>(error)) {
      const body = error.response?.data;
      const detailMessage = extractDetailMessage(body?.details);
      const fallbackMessage =
        error.code === 'ECONNABORTED'
          ? 'Checkpoint generation timed out. Please try again.'
          : 'Unable to reach the checkpoint service. Verify the backend server is running.';

      return {
        success: false,
        routes: [],
        departureTimeProvided: false,
        etaNotice: null,
        errorMessage: detailMessage ?? body?.error ?? fallbackMessage,
        httpStatus: error.response?.status ?? null,
      };
    }

    return {
      success: false,
      routes: [],
      departureTimeProvided: false,
      etaNotice: null,
      errorMessage: 'Unexpected error occurred while generating checkpoints.',
      httpStatus: null,
    };
  }
}
