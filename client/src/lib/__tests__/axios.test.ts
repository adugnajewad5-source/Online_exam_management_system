import { describe, expect, it } from 'vitest';
import { apiClient, resolveApiBaseUrl } from '../axios';

describe('axios API base URL configuration', () => {
  it('defaults to /api when VITE_API_URL is unset or blank', () => {
    expect(resolveApiBaseUrl(undefined)).toBe('/api');
    expect(resolveApiBaseUrl('')).toBe('/api');
    expect(resolveApiBaseUrl('   ')).toBe('/api');
  });

  it('appends /api to a deployed backend origin and strips trailing slashes', () => {
    expect(resolveApiBaseUrl('https://oems-api.onrender.com')).toBe(
      'https://oems-api.onrender.com/api',
    );
    expect(resolveApiBaseUrl('https://oems-api.onrender.com///')).toBe(
      'https://oems-api.onrender.com/api',
    );
  });

  it('does not duplicate /api when VITE_API_URL already includes it', () => {
    expect(resolveApiBaseUrl('https://oems-api.onrender.com/api')).toBe(
      'https://oems-api.onrender.com/api',
    );
    expect(resolveApiBaseUrl('https://oems-api.onrender.com/api/')).toBe(
      'https://oems-api.onrender.com/api',
    );
    expect(resolveApiBaseUrl('/api/')).toBe('/api');
  });

  it('configures apiClient with /api by default in test/dev environments', () => {
    expect(apiClient.defaults.baseURL).toBe('/api');
    expect(apiClient.defaults.withCredentials).toBe(true);
  });
});
