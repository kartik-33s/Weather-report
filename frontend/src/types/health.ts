export type ServiceConnectionStatus = 'checking' | 'connected' | 'disconnected' | 'unreachable';

export interface HealthApiResponse {
  status: 'healthy' | 'unhealthy';
  service: string;
  database: 'connected' | 'disconnected';
  timestamp: string;
  error?: string;
}

export interface HealthCheckResult {
  backendStatus: 'connected' | 'unreachable';
  databaseStatus: 'connected' | 'disconnected' | 'unreachable';
  httpStatus: number | null;
  responseTimeMs: number;
  payload: HealthApiResponse | null;
  errorMessage: string | null;
  checkedAt: string;
  requestUrl: string;
}

export interface EnvironmentVariableItem {
  name: string;
  scope: 'backend' | 'frontend';
  required: boolean;
  visibility: 'Server only' | 'Browser safe';
  purpose: string;
  exampleValue: string;
}

export interface ScopeBoundaryItem {
  capability: string;
  status: 'Implemented' | 'Configuration only' | 'Deferred';
  phase: string;
  notes: string;
}

export interface DirectoryNode {
  name: string;
  path: string;
  kind: 'folder' | 'file';
  description: string;
  children?: DirectoryNode[];
}
