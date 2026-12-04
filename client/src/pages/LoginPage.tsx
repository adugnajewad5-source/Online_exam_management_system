import { FormEvent, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import type { ApiSuccess, ProfilePhotoDto } from '@exam-system/shared';
import { UserRole } from '@exam-system/shared';
import { apiClient } from '../lib/axios';
import { queryClient } from '../lib/queryClient';
import { fetchPublicRegistrationPortalStatus } from '../lib/registrationPortalApi';
import { useAuthStore } from '../store/authStore';
import {
  extractAuthErrorMessage,
  getDashboardPathForRole,
  validateApplicationFields,
  validateSignInFields,
  type ApplicationFieldErrors,
  type LoginFieldErrors,
} from './login.utils';
import './LoginPage.css';

interface LoginResponseData {
  accessToken: string;
  user: {
    id: string;
    name: string;
    email: string;
    role: UserRole;
    studentFid?: string;
    profilePhoto?: ProfilePhotoDto;
  };
}

export interface LoginPageProps {
  initialMode?: 'signin' | 'apply';
}

export default function LoginPage({ initialMode = 'signin' }: LoginPageProps = {}) {
  const navigate = useNavigate();
  const setAuth = useAuthStore((state) => state.setAuth);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const currentUser = useAuthStore((state) => state.user);

  const isApplying = initialMode === 'apply';
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmationPassword, setConfirmationPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<LoginFieldErrors & ApplicationFieldErrors>({});
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [applicationSubmitted, setApplicationSubmitted] = useState(false);

  const submitLockRef = useRef(false);

  useEffect(() => {
    setError('');
    setFieldErrors({});
    setShowPassword(false);
    setShowConfirmPassword(false);
    setApplicationSubmitted(false);
  }, [initialMode]);

  const portalStatusQuery = useQuery({
    queryKey: ['registration-portal-status'],
    queryFn: fetchPublicRegistrationPortalStatus,
    enabled: isApplying,
    staleTime: 15_000,
    refetchOnWindowFocus: true,
  });

  if (isAuthenticated && currentUser) {
    return <Navigate to={getDashboardPathForRole(currentUser.role)} replace />;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitLockRef.current) return;

    setError('');
    setFieldErrors({});

    const trimmedEmail = email.trim();
    const trimmedName = name.trim();

    if (isApplying) {
      if (portalStatusQuery.isPending) {
        setError('Checking student registration portal status. Please wait a moment.');
        return;
      }
      if (portalStatusQuery.isError) {
        setError('Unable to verify registration portal status. Please retry before submitting.');
        return;
      }
      if (portalStatusQuery.data && !portalStatusQuery.data.isOpen) {
        setError('Student registration is currently closed.');
        return;
      }
      const validationErrors = validateApplicationFields({
        name: trimmedName,
        email: trimmedEmail,
        password,
        confirmationPassword,
      });
      if (Object.keys(validationErrors).length > 0) {
        setFieldErrors(validationErrors);
        setError('Please correct the highlighted fields below.');
        return;
      }
    } else {
      const validationErrors = validateSignInFields({
        email: trimmedEmail,
        password,
      });
      if (Object.keys(validationErrors).length > 0) {
        setFieldErrors(validationErrors);
        setError('Please enter a valid email and password.');
        return;
      }
    }

    submitLockRef.current = true;
    setIsSubmitting(true);

    try {
      if (isApplying) {
        await apiClient.post<ApiSuccess<{ id: string; applicationStatus: string }>>(
          '/auth/register',
          { name: trimmedName, email: trimmedEmail, password },
        );
        setApplicationSubmitted(true);
        setPassword('');
        setConfirmationPassword('');
        setShowPassword(false);
        setShowConfirmPassword(false);
        return;
      }

      const { data } = await apiClient.post<ApiSuccess<LoginResponseData>>('/auth/login', {
        email: trimmedEmail,
        password,
      });

      queryClient.clear();
      if (!setAuth(data.data.accessToken, data.data.user)) {
        throw new Error('The server returned an invalid session. Please try again.');
      }

      navigate(getDashboardPathForRole(data.data.user.role), { replace: true });
    } catch (requestError: unknown) {
      if (
        isApplying &&
        axios.isAxiosError(requestError) &&
        requestError.response?.status === 403 &&
        (requestError.response.data as { error?: { code?: string } } | undefined)?.error?.code ===
          'REGISTRATION_CLOSED'
      ) {
        queryClient.setQueryData(['registration-portal-status'], {
          isOpen: false,
          status: 'CLOSED',
        });
        void queryClient.invalidateQueries({ queryKey: ['registration-portal-status'] });
        setError('');
        return;
      }
      setError(extractAuthErrorMessage(requestError, isApplying));
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <main className="login-page">
      <section
        className="login-shell"
        aria-label="Ginir Polytechnic College examination system sign in"
      >
        <aside className="login-brand-panel">
          <div className="login-brand-top">
            <div className="login-monogram" aria-hidden="true">
              <span className="login-monogram__gp">GP</span>
            </div>
            <div className="login-brand-identity">
              <p className="login-brand-name">Ginir Polytechnic College</p>
              <p className="login-brand-caption">Online Exam Management System</p>
            </div>
          </div>

          <div className="login-brand-copy">
            <p className="login-eyebrow">
              <span className="login-eyebrow__dot" aria-hidden="true" />
              Online Exam Management System
            </p>
            <h1 className="login-brand-heading">A better way to assess.</h1>
            <p className="login-brand-tagline">Focused on learning. Built for integrity.</p>
            <p className="login-brand-description">
              A modern digital examination experience designed for students, educators, and college
              administrators.
            </p>
            <ul className="login-brand-pillars" aria-label="Platform capabilities">
              <li>Student Portal</li>
              <li>Online Examination</li>
              <li>Teacher Dashboard</li>
              <li>Admin Management</li>
              <li>Examination Results</li>
            </ul>
          </div>

          <div className="login-brand-footer">
            <span className="login-brand-footer__item">
              <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path
                  d="M10 2.5 16 5v4.3c0 3.7-2.5 6.7-6 8.2-3.5-1.5-6-4.5-6-8.2V5l6-2.5Z"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                />
                <path
                  d="m7.5 9.8 1.7 1.7 3.5-3.7"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span>Secure academic examination portal</span>
            </span>
            <span className="login-brand-footer__code">OEMS</span>
          </div>
        </aside>

        <div className="login-content">
          <header className="login-content-header">
            <h2>
              {applicationSubmitted
                ? 'Application received'
                : isApplying
                  ? 'Apply for Account'
                  : 'Sign In'}
            </h2>
            <p>
              {applicationSubmitted
                ? 'Your account is pending administrator approval.'
                : isApplying
                  ? 'Submit your details to request student portal access.'
                  : 'Enter your institutional email and password to access your dashboard.'}
            </p>
          </header>

          {error && (
            <div className="login-alert login-alert--error" role="alert">
              <svg
                className="login-alert__icon"
                width="16"
                height="16"
                viewBox="0 0 20 20"
                fill="none"
                aria-hidden="true"
              >
                <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.6" />
                <path d="M10 6v5M10 13.7v.3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
              <span>{error}</span>
            </div>
          )}

          {applicationSubmitted ? (
            <div className="login-alert login-alert--success" role="status">
              <svg
                className="login-alert__icon"
                width="16"
                height="16"
                viewBox="0 0 20 20"
                fill="none"
                aria-hidden="true"
              >
                <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.6" />
                <path
                  d="m7 10.2 2 2 4-4.2"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span>
                Your application is pending. You cannot sign in until an administrator approves it.
              </span>
            </div>
          ) : isApplying && portalStatusQuery.isPending ? (
            <div className="login-portal-notice" role="status">
              <span className="login-portal-badge login-portal-badge--checking">
                Checking portal status…
              </span>
              <p>Verifying whether the student registration portal is currently open.</p>
            </div>
          ) : isApplying && portalStatusQuery.isError ? (
            <div className="login-portal-notice login-portal-notice--error" role="alert">
              <p>
                Could not verify the registration portal status right now. Check your connection and
                try again.
              </p>
              <button
                type="button"
                className="login-portal-action"
                onClick={() => void portalStatusQuery.refetch()}
              >
                Retry status check
              </button>
            </div>
          ) : isApplying && portalStatusQuery.isSuccess && !portalStatusQuery.data.isOpen ? (
            <div className="login-portal-notice login-portal-notice--closed" role="status">
              <span className="login-portal-badge login-portal-badge--closed">
                CLOSED — New student registration is disabled.
              </span>
              <h3>Student Registration Portal Is Closed</h3>
              <p>
                New student registration applications are not currently open. Please contact your
                college administrator or check back later. Existing approved students can continue
                signing in.
              </p>
            </div>
          ) : (
            <form className="login-form" noValidate aria-busy={isSubmitting} onSubmit={handleSubmit}>
              {isApplying && portalStatusQuery.data?.isOpen && (
                <div className="login-portal-open-banner" role="status">
                  <span className="login-portal-badge login-portal-badge--open">
                    OPEN — Students can register.
                  </span>
                </div>
              )}

              {isApplying && (
                <div className="login-field">
                  <label htmlFor="applicant-name">Full name</label>
                  <input
                    className={`login-input${fieldErrors.name ? ' is-invalid' : ''}`}
                    id="applicant-name"
                    name="name"
                    type="text"
                    autoComplete="name"
                    placeholder="Enter your full name"
                    value={name}
                    disabled={isSubmitting}
                    aria-invalid={Boolean(fieldErrors.name)}
                    aria-describedby={fieldErrors.name ? 'applicant-name-error' : undefined}
                    onChange={(event) => {
                      setName(event.target.value);
                      if (fieldErrors.name) {
                        setFieldErrors((prev) => ({ ...prev, name: undefined }));
                      }
                    }}
                    required
                  />
                  {fieldErrors.name && (
                    <p id="applicant-name-error" className="login-field-error">
                      {fieldErrors.name}
                    </p>
                  )}
                </div>
              )}

              <div className="login-field">
                <label htmlFor="university-email">Email</label>
                <input
                  className={`login-input${fieldErrors.email ? ' is-invalid' : ''}`}
                  id="university-email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  placeholder="name@ginirpolytechnic.edu.et"
                  value={email}
                  disabled={isSubmitting}
                  aria-invalid={Boolean(fieldErrors.email)}
                  aria-describedby={fieldErrors.email ? 'university-email-error' : undefined}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    if (fieldErrors.email) {
                      setFieldErrors((prev) => ({ ...prev, email: undefined }));
                    }
                  }}
                  required
                />
                {fieldErrors.email && (
                  <p id="university-email-error" className="login-field-error">
                    {fieldErrors.email}
                  </p>
                )}
              </div>

              <div className="login-field">
                <div className="login-password-row">
                  <label htmlFor="account-password">Password</label>
                  {isApplying && <span className="login-field-hint">At least 12 characters</span>}
                </div>
                <div className="login-input-wrap">
                  <input
                    className={`login-input login-input--with-toggle${fieldErrors.password ? ' is-invalid' : ''}`}
                    id="account-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={isApplying ? 'new-password' : 'current-password'}
                    placeholder={isApplying ? 'Create a password' : 'Enter your password'}
                    value={password}
                    disabled={isSubmitting}
                    minLength={isApplying ? 12 : undefined}
                    aria-invalid={Boolean(fieldErrors.password)}
                    aria-describedby={fieldErrors.password ? 'account-password-error' : undefined}
                    onChange={(event) => {
                      setPassword(event.target.value);
                      if (fieldErrors.password) {
                        setFieldErrors((prev) => ({ ...prev, password: undefined }));
                      }
                    }}
                    required
                  />
                  <button
                    type="button"
                    className="login-password-toggle"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    disabled={isSubmitting}
                    onClick={() => setShowPassword((prev) => !prev)}
                  >
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
                {fieldErrors.password && (
                  <p id="account-password-error" className="login-field-error">
                    {fieldErrors.password}
                  </p>
                )}
              </div>

              {isApplying && (
                <div className="login-field">
                  <label htmlFor="confirm-password">Confirm password</label>
                  <div className="login-input-wrap">
                    <input
                      className={`login-input login-input--with-toggle${fieldErrors.confirmationPassword ? ' is-invalid' : ''}`}
                      id="confirm-password"
                      name="confirmPassword"
                      type={showConfirmPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="Re-enter your password"
                      value={confirmationPassword}
                      disabled={isSubmitting}
                      minLength={12}
                      aria-invalid={Boolean(fieldErrors.confirmationPassword)}
                      aria-describedby={
                        fieldErrors.confirmationPassword ? 'confirm-password-error' : undefined
                      }
                      onChange={(event) => {
                        setConfirmationPassword(event.target.value);
                        if (fieldErrors.confirmationPassword) {
                          setFieldErrors((prev) => ({ ...prev, confirmationPassword: undefined }));
                        }
                      }}
                      required
                    />
                    <button
                      type="button"
                      className="login-password-toggle"
                      aria-label={
                        showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                      }
                      aria-pressed={showConfirmPassword}
                      disabled={isSubmitting}
                      onClick={() => setShowConfirmPassword((prev) => !prev)}
                    >
                      {showConfirmPassword ? 'Hide' : 'Show'}
                    </button>
                  </div>
                  {fieldErrors.confirmationPassword && (
                    <p id="confirm-password-error" className="login-field-error">
                      {fieldErrors.confirmationPassword}
                    </p>
                  )}
                </div>
              )}

              <button className="login-submit" type="submit" disabled={isSubmitting}>
                {isSubmitting && <span className="login-spinner" aria-hidden="true" />}
                <span>
                  {isSubmitting
                    ? isApplying
                      ? 'Submitting application…'
                      : 'Signing in…'
                    : isApplying
                      ? 'Submit application'
                      : 'Sign In'}
                </span>
              </button>
            </form>
          )}

          <div className="login-separator" />
          <div className="login-footer-links">
            {isApplying ? (
              <p className="login-help">
                <Link className="login-link" to="/login">
                  Back to Sign In
                </Link>
              </p>
            ) : (
              <>
                <p className="login-help">
                  New student?{' '}
                  <Link className="login-link" to="/apply">
                    Apply for Account
                  </Link>
                </p>
                <p className="login-help">
                  <Link className="login-link" to="/forgot-password">
                    Forgot password?
                  </Link>
                </p>
              </>
            )}
          </div>
          <p className="login-privacy">
            Ginir Polytechnic College · Online Exam Management System
          </p>
        </div>
      </section>
    </main>
  );
}
