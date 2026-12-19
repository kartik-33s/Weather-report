export type CheckpointIntervalMiles = 10 | 25 | 50;

export const CHECKPOINT_INTERVAL_OPTIONS: readonly CheckpointIntervalMiles[] = [10, 25, 50];
export const DEFAULT_CHECKPOINT_INTERVAL_MILES: CheckpointIntervalMiles = 25;

export type CheckpointType = 'START' | 'INTERMEDIATE' | 'DESTINATION';

export interface CheckpointItem {
  checkpoint_id: string;
  route_id: string;
  sequence_number: number;
  latitude: number;
  longitude: number;
  distance_from_origin_miles: number;
  distance_from_origin_km: number;
  checkpoint_type: CheckpointType;
  estimated_arrival_time: string | null;
}

export interface RouteCheckpoints {
  route_id: string;
  interval_miles: CheckpointIntervalMiles;
  total_distance_miles: number;
  total_distance_km: number;
  route_distance_meters: number;
  duration_seconds: number;
  checkpoint_count: number;
  checkpoints: CheckpointItem[];
}

export interface CheckpointRouteInput {
  route_id: string;
  encoded_polyline: string;
  distance_meters: number;
  duration_seconds: number;
}

export interface GenerateCheckpointsRequest {
  routes: CheckpointRouteInput[];
  interval_miles: CheckpointIntervalMiles;
  departure_datetime?: string | null;
}

export interface GenerateCheckpointsApiResponse {
  success: boolean;
  interval_miles?: CheckpointIntervalMiles;
  departure_time_provided?: boolean;
  eta_notice?: string;
  routes: RouteCheckpoints[];
  error?: string;
  code?: string;
  details?: Record<string, string[] | Record<string, string[]>[]>;
}

export interface CheckpointsFetchResult {
  success: boolean;
  routes: RouteCheckpoints[];
  departureTimeProvided: boolean;
  etaNotice: string | null;
  errorMessage: string | null;
  httpStatus: number | null;
}
