import { describe, it, expect, vi, beforeEach } from 'vitest';
import ReactDOMServer from 'react-dom/server';
import { AxiosError, AxiosHeaders, type AxiosResponse } from 'axios';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { UserRole } from '@exam-system/shared';
import {
  AppRouter,
  RequireAuth,
  RequireRole,
  SessionRecoveryView,
  classifySessionStartupError,
  runStartupSessionCheck,
} from '../index';
import { useAuthStore } from '../../store/authStore';

function makeJwt(sub = 'user-1', role: UserRole = UserRole.ADMIN, tokenVersion = 1): string {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = btoa(JSON.stringify({ sub, role, tokenVersion }));
  return `${header}.${payload}.sig`;
}

function makeOkRefreshResponse<T>(data: T): AxiosResponse<T> {
  return {
    data,
    status: 200,
    statusText: 'OK',
    headers: {},
    config: { headers: new AxiosHeaders() },
  };
}

function makeAxiosStatusError(status?: number, data?: unknown): AxiosError {
  const config = { headers: new AxiosHeaders() };
  if (status === undefined) {
    return new AxiosError('Network Error', 'ERR_NETWORK', config);
  }
  const response = {
    data: data ?? { error: { message: 'secret_internal_token_leak' } },
    status,
    statusText: 'Error',
    headers: {},
    config,
  } as AxiosResponse;
  return new AxiosError(`Request failed with status code ${status}`, 'ERR_BAD_RESPONSE', config, undefined, response);
}

describe('AppRouter session check & recovery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().clearAuth();
  });

  it('renders accessible loading state initially before session check completes', () => {
    const html = ReactDOMServer.renderToString(<AppRouter />);
    expect(html).toContain('role="status"');
    expect(html).toContain('Checking your session');
  });

  it('restores authentication on 200 valid session response', async () => {
    const token = makeJwt('admin-1', UserRole.ADMIN, 2);
    const result = await runStartupSessionCheck({
      refresh: async () =>
        makeOkRefreshResponse({
          success: true,
          data: {
            accessToken: token,
            user: {
              id: 'admin-1',
              name: 'Admin User',
              email: 'admin@univ.edu',
              role: UserRole.ADMIN,
            },
          },
        }),
      setAuth: useAuthStore.getState().setAuth,
      clearAuth: useAuthStore.getState().clearAuth,
    });

    expect(result).toEqual({ authenticated: true, startupError: '' });
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(useAuthStore.getState().user?.id).toBe('admin-1');
  });

  it('clears auth and allows public/login routes to render without error on 401', async () => {
    const clearSpy = vi.spyOn(useAuthStore.getState(), 'clearAuth');

    const result = await runStartupSessionCheck({
      refresh: async () => {
        throw makeAxiosStatusError(401);
      },
      setAuth: useAuthStore.getState().setAuth,
      clearAuth: useAuthStore.getState().clearAuth,
    });

    expect(result).toEqual({ authenticated: false, startupError: '' });
    expect(clearSpy).toHaveBeenCalledTimes(1);
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().accessToken).toBeNull();
  });

  it('fails closed and produces sanitized recovery message on invalid session payload', async () => {
    const result = await runStartupSessionCheck({
      refresh: async () =>
        makeOkRefreshResponse({
          success: true,
          data: { accessToken: 'not-a-valid-jwt' },
        }),
      setAuth: useAuthStore.getState().setAuth,
      clearAuth: useAuthStore.getState().clearAuth,
    });

    expect(result.authenticated).toBe(false);
    expect(result.startupError).toContain('invalid session');
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
  });

  it('fails closed on non-401 (500/network) errors without leaking internal payloads or tokens', async () => {
    const proxy500 = makeAxiosStatusError(500, {
      secret: 'jwt_refresh_cookie_value',
      stack: 'ECONNREFUSED 127.0.0.1:3000',
    });

    const result500 = await runStartupSessionCheck({
      refresh: async () => {
        throw proxy500;
      },
      setAuth: useAuthStore.getState().setAuth,
      clearAuth: useAuthStore.getState().clearAuth,
    });

    expect(result500.authenticated).toBe(false);
    expect(result500.startupError).toContain('HTTP 500');
    expect(result500.startupError).not.toContain('jwt_refresh_cookie_value');
    expect(result500.startupError).not.toContain('ECONNREFUSED');
    expect(useAuthStore.getState().isAuthenticated).toBe(false);

    const networkMsg = classifySessionStartupError(makeAxiosStatusError(undefined));
    expect(networkMsg).toContain('Unable to reach the authentication server');

    const throttledMsg = classifySessionStartupError(makeAxiosStatusError(429));
    expect(throttledMsg).toContain('Too many session verification attempts');
  });

  it('supports retry recovery transitioning from failed check to restored session', async () => {
    const token = makeJwt('student-1', UserRole.STUDENT, 1);
    const refreshMock = vi
      .fn()
      .mockRejectedValueOnce(makeAxiosStatusError(503))
      .mockResolvedValueOnce({
        data: {
          success: true,
          data: {
            accessToken: token,
            user: {
              id: 'student-1',
              name: 'Student User',
              email: 'student@univ.edu',
              role: UserRole.STUDENT,
            },
          },
        },
      });

    const firstAttempt = await runStartupSessionCheck({
      refresh: refreshMock,
      setAuth: useAuthStore.getState().setAuth,
      clearAuth: useAuthStore.getState().clearAuth,
    });
    expect(firstAttempt.authenticated).toBe(false);
    expect(firstAttempt.startupError).toContain('HTTP 503');
    expect(useAuthStore.getState().isAuthenticated).toBe(false);

    const retryAttempt = await runStartupSessionCheck({
      refresh: refreshMock,
      setAuth: useAuthStore.getState().setAuth,
      clearAuth: useAuthStore.getState().clearAuth,
    });
    expect(retryAttempt).toEqual({ authenticated: true, startupError: '' });
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
  });

  it('renders accessible SessionRecoveryView with Retry and Continue to Sign In buttons', () => {
    const idleHtml = ReactDOMServer.renderToString(
      <SessionRecoveryView
        startupError="The authentication service is temporarily unavailable (HTTP 500)."
        isRetrying={false}
        onRetry={vi.fn()}
        onContinueToSignIn={vi.fn()}
      />,
    );

    expect(idleHtml).toContain('Unable to Check Existing Session');
    expect(idleHtml).toContain('role="alert"');
    expect(idleHtml).toContain('HTTP 500');
    expect(idleHtml).toContain('Retry');
    expect(idleHtml).toContain('Continue to Sign In');
    expect(idleHtml).not.toContain('disabled=""');

    const retryingHtml = ReactDOMServer.renderToString(
      <SessionRecoveryView
        startupError="The authentication service is temporarily unavailable (HTTP 500)."
        isRetrying={true}
        onRetry={vi.fn()}
        onContinueToSignIn={vi.fn()}
      />,
    );
    expect(retryingHtml).toContain('Checking session…');
    expect(retryingHtml).toContain('disabled=""');
  });

  it('keeps protected routes guarded after failed session check when continuing to sign in', () => {
    useAuthStore.getState().clearAuth();

    const protectedHtml = ReactDOMServer.renderToString(
      <MemoryRouter initialEntries={['/admin']}>
        <Routes>
          <Route path="/login" element={<div>Login Screen</div>} />
          <Route
            path="/admin"
            element={
              <RequireAuth>
                <RequireRole role={UserRole.ADMIN}>
                  <div>Protected Admin Dashboard</div>
                </RequireRole>
              </RequireAuth>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    expect(protectedHtml).not.toContain('Protected Admin Dashboard');
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
  });
});
