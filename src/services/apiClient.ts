import axios, { type AxiosInstance } from 'axios';

const rawBaseUrl = import.meta.env.VITE_API_BASE_URL ?? '';
export const API_BASE_URL = rawBaseUrl.trim().replace(/\/+$/, '');

/**
 * Shared Axios client configured for the Weather-Aware Truck Routing API.
 * Uses VITE_API_BASE_URL when targeting a separate Django server (e.g. http://localhost:8000),
 * or falls back to same-origin requests in the preview environment.
 */
export const apiClient: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  timeout: 8000,
  headers: {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  },
});
