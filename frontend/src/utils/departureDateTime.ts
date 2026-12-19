export type DepartureValidationStatus = 'empty' | 'incomplete' | 'invalid' | 'valid';

export interface DepartureDateTimeResult {
  status: DepartureValidationStatus;
  isoString: string | null;
  errorMessage: string | null;
  offsetLabel: string | null;
}

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_PATTERN = /^(\d{2}):(\d{2})(?::(\d{2}))?$/;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * Format a UTC offset in minutes (positive east of UTC, e.g. +330 for IST)
 * into ISO-8601 ±HH:MM form (e.g. "+05:30").
 */
export function formatUtcOffset(offsetMinutes: number): string {
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const absMinutes = Math.abs(offsetMinutes);
  const hours = Math.floor(absMinutes / 60);
  const minutes = absMinutes % 60;
  return `${sign}${pad2(hours)}:${pad2(minutes)}`;
}

/**
 * Return a human-readable label for the browser's current local UTC offset
 * (for example, "UTC+05:30" in India Standard Time).
 */
export function getLocalTimezoneOffsetLabel(referenceDate: Date = new Date()): string {
  const offsetMinutes = -referenceDate.getTimezoneOffset();
  return `UTC${formatUtcOffset(offsetMinutes)}`;
}

/**
 * Combine separate local date (YYYY-MM-DD) and time (HH:mm or HH:mm:ss) inputs
 * into a single ISO-8601 datetime string preserving the user's local UTC offset.
 *
 * Uses numeric local Date construction rather than Date.parse("YYYY-MM-DD") so
 * calendar dates are never misread as UTC, and rejects incomplete pairs so callers
 * never silently send null arrival times when only one field is populated.
 */
export function buildDepartureDateTime(
  dateValue: string,
  timeValue: string,
): DepartureDateTimeResult {
  const trimmedDate = dateValue.trim();
  const trimmedTime = timeValue.trim();

  if (!trimmedDate && !trimmedTime) {
    return {
      status: 'empty',
      isoString: null,
      errorMessage: null,
      offsetLabel: null,
    };
  }

  if (trimmedDate && !trimmedTime) {
    return {
      status: 'incomplete',
      isoString: null,
      errorMessage: 'Please select a departure time along with the departure date.',
      offsetLabel: null,
    };
  }

  if (!trimmedDate && trimmedTime) {
    return {
      status: 'incomplete',
      isoString: null,
      errorMessage: 'Please select a departure date along with the departure time.',
      offsetLabel: null,
    };
  }

  const dateMatch = DATE_PATTERN.exec(trimmedDate);
  const timeMatch = TIME_PATTERN.exec(trimmedTime);
  if (!dateMatch || !timeMatch) {
    return {
      status: 'invalid',
      isoString: null,
      errorMessage: 'Please enter a valid departure date (YYYY-MM-DD) and time (HH:MM).',
      offsetLabel: null,
    };
  }

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  const second = timeMatch[3] !== undefined ? Number(timeMatch[3]) : 0;

  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59 ||
    second < 0 ||
    second > 59
  ) {
    return {
      status: 'invalid',
      isoString: null,
      errorMessage: 'Please enter a valid departure date and time.',
      offsetLabel: null,
    };
  }

  const localDate = new Date(year, month - 1, day, hour, minute, second, 0);
  if (
    Number.isNaN(localDate.getTime()) ||
    localDate.getFullYear() !== year ||
    localDate.getMonth() !== month - 1 ||
    localDate.getDate() !== day ||
    localDate.getHours() !== hour ||
    localDate.getMinutes() !== minute ||
    localDate.getSeconds() !== second
  ) {
    return {
      status: 'invalid',
      isoString: null,
      errorMessage: 'The selected departure date or time is not valid in your local timezone.',
      offsetLabel: null,
    };
  }

  const offsetMinutes = -localDate.getTimezoneOffset();
  const offsetStr = formatUtcOffset(offsetMinutes);
  const isoString = `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}:${pad2(second)}${offsetStr}`;

  return {
    status: 'valid',
    isoString,
    errorMessage: null,
    offsetLabel: `UTC${offsetStr}`,
  };
}
