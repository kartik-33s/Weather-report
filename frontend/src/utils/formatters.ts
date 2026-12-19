/**
 * Format an ISO-8601 timestamp into a concise local date/time string.
 */
export function formatLocalTimestamp(isoString: string | null | undefined): string {
  if (!isoString) {
    return 'Not yet recorded';
  }
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return 'Invalid timestamp';
  }
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

/**
 * Format a millisecond duration for response metadata display.
 */
export function formatResponseTime(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) {
    return '—';
  }
  return `${Math.round(ms)} ms`;
}

/**
 * Build the absolute or relative display URL for the health endpoint.
 */
export function getHealthEndpointUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  return trimmed ? `${trimmed}/api/health/` : '/api/health/';
}
