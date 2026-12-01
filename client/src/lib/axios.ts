/**
 * Configured Axios instance.
 *
 * - Attaches the Authorization header automatically from the auth store.
 * - On 401 responses, attempts one token refresh then retries the original request.
 * - On refresh failure, clears auth state and redirects to /login.
 */
import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';

const BASE_URL = '/api'; // Proxied to http://localhost:3000/api in development

export const apiClient = axios.create({
  baseURL: BASE_URL,
  withCredentials: true, // Send the httpOnly refresh token cookie
  headers: { 'Content-Type': 'application/json' },
});

// ── Request interceptor ──────────────────────────────────────────────────────
// Reads the access token from module-level storage (set by the auth store).
let _accessToken: string | null = null;

export function setAccessToken(token: string | null): void {
  _accessToken = token;
}

apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  if (_accessToken) {
    config.headers.Authorization = `Bearer ${_accessToken}`;
  }
  return config;
});

// ── Response interceptor ─────────────────────────────────────────────────────
let _isRefreshing = false;
let _failedQueue: Array<{
  resolve: (token: string) => void;
  reject: (err: unknown) => void;
}> = [];

function processQueue(error: unknown, token: string | null): void {
  _failedQueue.forEach((prom) => {
    if (error) prom.reject(error);
    else if (token) prom.resolve(token);
  });
  _failedQueue = [];
}

apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as InternalAxiosRequestConfig & {
      _retry?: boolean;
    };

    const isAuthEndpoint = [
      '/auth/login',
      '/auth/refresh',
      '/auth/logout',
      '/auth/register',
      '/auth/change-password',
    ].includes(originalRequest?.url ?? '');
    if (error.response?.status === 401 && originalRequest && !isAuthEndpoint && !originalRequest._retry) {
      if (_isRefreshing) {
        // Queue the request until the refresh completes
        return new Promise((resolve, reject) => {
          _failedQueue.push({
            resolve: (token) => {
              originalRequest.headers.Authorization = `Bearer ${token}`;
              resolve(apiClient(originalRequest));
            },
            reject,
          });
        });
      }

      originalRequest._retry = true;
      _isRefreshing = true;

      try {
        const { data } = await axios.post<{ data: { accessToken: string } }>(
          `${BASE_URL}/auth/refresh`,
          {},
          { withCredentials: true },
        );
        const newToken = data.data.accessToken;
        setAccessToken(newToken);
        processQueue(null, newToken);
        originalRequest.headers.Authorization = `Bearer ${newToken}`;
        return apiClient(originalRequest);
      } catch (refreshError) {
        processQueue(refreshError, null);
        setAccessToken(null);
        // Signal the auth store to clear state (store will subscribe to this event)
        window.dispatchEvent(new CustomEvent('auth:logout'));
        return Promise.reject(refreshError);
      } finally {
        _isRefreshing = false;
      }
    }

    return Promise.reject(error);
  },
);
