import { beforeEach, describe, expect, it, vi } from 'vitest';
import ReactDOMServer from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import ForgotPasswordPage from '../ForgotPasswordPage';
import LoginPage from '../LoginPage';
import ResetPasswordPage from '../ResetPasswordPage';
import { validateResetPasswordFields } from '../login.utils';

vi.mock('../../lib/axios', () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
  setAccessToken: vi.fn(),
}));

describe('ResetPasswordPage, ForgotPasswordPage & Validation', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    vi.clearAllMocks();
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
      },
    });
  });

  it('validates new password requirements and confirmation matching', () => {
    expect(
      validateResetPasswordFields({ newPassword: '', confirmNewPassword: '' }),
    ).toEqual({
      newPassword: 'Enter a new password.',
      confirmNewPassword: 'Confirm your new password.',
    });

    expect(
      validateResetPasswordFields({
        newPassword: 'short',
        confirmNewPassword: 'short',
      }).newPassword,
    ).toContain('at least 12 characters');

    expect(
      validateResetPasswordFields({
        newPassword: 'ValidPassword1234!',
        confirmNewPassword: 'DifferentPassword1234!',
      }).confirmNewPassword,
    ).toBe('The passwords do not match.');

    expect(
      validateResetPasswordFields({
        newPassword: 'ValidPassword1234!',
        confirmNewPassword: 'ValidPassword1234!',
      }),
    ).toEqual({});
  });

  it('handles missing or malformed reset token safely with Back to Sign In link', () => {
    const html = ReactDOMServer.renderToString(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/reset-password']}>
          <ResetPasswordPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(html).toContain('Reset Token Missing or Invalid');
    expect(html).toContain('Back to Sign In');
    expect(html).toContain('href="/login"');
    expect(html).not.toContain('Submit New Password');
  });

  it('renders password reset form with show/hide controls when reset token is validated', () => {
    const token = 'valid_single_use_reset_token_example_123456';
    queryClient.setQueryData(['auth', 'reset-password-validate', token], {
      valid: true,
      expiresAt: '2026-12-04T18:00:00.000Z',
      role: 'student',
      maskedEmail: 'd***t@ginirpolytechnic.edu.et',
    });

    const html = ReactDOMServer.renderToString(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[`/reset-password?token=${token}`]}>
          <ResetPasswordPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(html).toContain('Reset Password');
    expect(html).toContain('Student Account (d***t@ginirpolytechnic.edu.et)');
    expect(html).toContain('New Password');
    expect(html).toContain('Confirm New Password');
    expect(html).toContain('Show new password');
    expect(html).toContain('Show confirm password');
    expect(html).toContain('Submit New Password');
    expect(html).toContain('Back to Sign In');
  });

  it('renders ForgotPasswordPage for admin self-service recovery and guidance for students/teachers', () => {
    const html = ReactDOMServer.renderToString(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/forgot-password']}>
          <ForgotPasswordPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(html).toContain('Account Recovery');
    expect(html).toContain('Administrator Email');
    expect(html).toContain('Admin Dashboard');
    expect(html).toContain('Send Admin Reset Link');
    expect(html).toContain('Back to Sign In');
  });

  it('renders Forgot password link on LoginPage while keeping Apply for Account singular', () => {
    const html = ReactDOMServer.renderToString(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/login']}>
          <LoginPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(html).toContain('href="/forgot-password"');
    expect(html).toContain('Forgot password?');
    expect(html.match(/Apply for Account/g)).toHaveLength(1);
  });
});
