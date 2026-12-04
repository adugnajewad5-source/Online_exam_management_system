import { beforeEach, describe, expect, it, vi } from 'vitest';
import ReactDOMServer from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AxiosError, AxiosHeaders, type AxiosResponse } from 'axios';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { UserRole } from '@exam-system/shared';

const authStoreMock = vi.hoisted(() => ({
  user: null as null | { id: string; role: UserRole; tokenVersion: number; name?: string; email?: string },
  accessToken: null as string | null,
  isAuthenticated: false,
  setAuth: vi.fn(() => true),
  clearAuth: vi.fn(),
}));

vi.mock('../../store/authStore', () => ({
  useAuthStore: (selector: (state: typeof authStoreMock) => unknown) => selector(authStoreMock),
}));

import LoginPage from '../LoginPage';
import {
  ROLE_PORTAL_OPTIONS,
  extractAuthErrorMessage,
  getDashboardPathForRole,
  getRoleDisplayName,
  getRolePortalMeta,
  validateApplicationFields,
  validateSignInFields,
} from '../login.utils';

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });
}

function makeAxiosError(status?: number, data?: unknown): AxiosError {
  const config = { headers: new AxiosHeaders() };
  if (status === undefined) {
    return new AxiosError('Network Error', 'ERR_NETWORK', config);
  }
  const response = {
    data,
    status,
    statusText: 'Error',
    headers: {},
    config,
  } as AxiosResponse;
  return new AxiosError('Request failed', 'ERR_BAD_REQUEST', config, undefined, response);
}

describe('LoginPage and login utilities', () => {
  beforeEach(() => {
    authStoreMock.user = null;
    authStoreMock.accessToken = null;
    authStoreMock.isAuthenticated = false;
    vi.clearAllMocks();
  });

  it('maps each role to its dedicated dashboard path and display label', () => {
    expect(getDashboardPathForRole(UserRole.STUDENT)).toBe('/student');
    expect(getDashboardPathForRole(UserRole.TEACHER)).toBe('/teacher');
    expect(getDashboardPathForRole(UserRole.ADMIN)).toBe('/admin');

    expect(getRoleDisplayName(UserRole.STUDENT)).toBe('Student');
    expect(getRoleDisplayName(UserRole.TEACHER)).toBe('Teacher');
    expect(getRoleDisplayName(UserRole.ADMIN)).toBe('Admin');
  });

  it('provides portal metadata for Auto, Student, Teacher, and Admin selections', () => {
    expect(ROLE_PORTAL_OPTIONS.map((item) => item.value)).toEqual([
      'auto',
      UserRole.STUDENT,
      UserRole.TEACHER,
      UserRole.ADMIN,
    ]);
    expect(getRolePortalMeta(UserRole.TEACHER).label).toBe('Teacher');
    expect(getRolePortalMeta('auto').label).toBe('Auto');
  });

  it('validates sign-in fields with trimmed email and 72-byte password boundary', () => {
    expect(
      validateSignInFields({
        email: '  student@ginirpolytechnic.edu.et  ',
        password: 'ValidPassword123',
      }),
    ).toEqual({});

    expect(validateSignInFields({ email: '   ', password: '' })).toEqual({
      email: 'Enter your email address.',
      password: 'Enter your password.',
    });

    expect(
      validateSignInFields({
        email: 'not-an-email',
        password: 'ValidPassword123',
      }).email,
    ).toContain('valid email address');

    expect(
      validateSignInFields({
        email: 'admin@ginirpolytechnic.edu.et',
        password: 'a'.repeat(73),
      }).password,
    ).toContain('72 bytes');
  });

  it('validates student application fields consistently with backend policy', () => {
    expect(
      validateApplicationFields({
        name: '  Abebe Kebede ',
        email: 'abebe@ginirpolytechnic.edu.et',
        password: 'StrongPassword123',
        confirmationPassword: 'StrongPassword123',
      }),
    ).toEqual({});

    const invalid = validateApplicationFields({
      name: '',
      email: 'bad-email',
      password: 'short',
      confirmationPassword: 'different',
    });
    expect(invalid.name).toBeTruthy();
    expect(invalid.email).toBeTruthy();
    expect(invalid.password).toContain('12 characters');
    expect(invalid.confirmationPassword).toContain('do not match');
  });

  it('extracts clear user-facing error messages across HTTP and network failures', () => {
    expect(
      extractAuthErrorMessage(
        makeAxiosError(401, { error: { message: 'Email or password is incorrect' } }),
        false,
      ),
    ).toBe('Email or password is incorrect');

    expect(
      extractAuthErrorMessage(
        makeAxiosError(422, {
          error: {
            message: 'Request validation failed',
            details: { email: ['Invalid email'] },
          },
        }),
        false,
      ),
    ).toBe('Invalid email');

    expect(extractAuthErrorMessage(makeAxiosError(429, {}), false)).toContain('Too many');
    expect(extractAuthErrorMessage(makeAxiosError(503, {}), false)).toContain('unavailable');
    expect(extractAuthErrorMessage(makeAxiosError(undefined), false)).toContain('Unable to reach');
  });

  it('renders role selector, email/password fields, and show/hide password control', () => {
    const qc = createTestQueryClient();
    const html = ReactDOMServer.renderToString(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/login']}>
          <LoginPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(html).toContain('Ginir Polytechnic College');
    expect(html).toContain('Portal role');
    expect(html).toContain('Auto');
    expect(html).toContain('Student');
    expect(html).toContain('Teacher');
    expect(html).toContain('Admin');
    expect(html).toContain('College Email');
    expect(html).toContain('Show password');
    expect(html).toContain('Apply for an account');
  });

  it('hides student application form and shows professional closed notice when portal is CLOSED', () => {
    const qc = createTestQueryClient();
    qc.setQueryData(['registration-portal-status'], {
      isOpen: false,
      status: 'CLOSED',
    });

    const html = ReactDOMServer.renderToString(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/login']}>
          <LoginPage initialMode="apply" />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(html).toContain('CLOSED — New student registration is disabled.');
    expect(html).toContain('Student Registration Portal Is Closed');
    expect(html).not.toContain('Submit application');
  });

  it('renders student application form with OPEN badge when portal is OPEN', () => {
    const qc = createTestQueryClient();
    qc.setQueryData(['registration-portal-status'], {
      isOpen: true,
      status: 'OPEN',
    });

    const html = ReactDOMServer.renderToString(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/login']}>
          <LoginPage initialMode="apply" />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(html).toContain('OPEN — Students can register.');
    expect(html).toContain('applicant-name');
    expect(html).toContain('confirm-password');
    expect(html).toContain('Submit application');
  });

  it('redirects already authenticated users away from /login to their role dashboard', () => {
    authStoreMock.isAuthenticated = true;
    authStoreMock.accessToken = 'jwt-token';
    authStoreMock.user = {
      id: 'teacher-1',
      name: 'Teacher One',
      email: 'teacher@ginirpolytechnic.edu.et',
      role: UserRole.TEACHER,
      tokenVersion: 1,
    };

    const qc = createTestQueryClient();
    const html = ReactDOMServer.renderToString(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/login']}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/teacher" element={<div>Teacher Workspace</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(html).not.toContain('Welcome back');
    expect(html).not.toContain('Sign in');
  });
});
