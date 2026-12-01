import { FormEvent, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ApiSuccess, ProfilePhotoDto } from '@exam-system/shared';
import { UserRole } from '@exam-system/shared';
import { apiClient } from '../lib/axios';
import { queryClient } from '../lib/queryClient';
import { useAuthStore } from '../store/authStore';
import './LoginPage.css';

export default function LoginPage() {
  const navigate = useNavigate();
  const setAuth = useAuthStore((state) => state.setAuth);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmationPassword, setConfirmationPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [applicationSubmitted, setApplicationSubmitted] = useState(false);

  function switchMode(applyMode: boolean) {
    setIsApplying(applyMode);
    setError('');
    setShowPassword(false);
    setShowConfirmPassword(false);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setIsSubmitting(true);
    try {
      if (isApplying) {
        if (password !== confirmationPassword) {
          throw new Error('The passwords do not match.');
        }
        await apiClient.post<ApiSuccess<{ id: string; applicationStatus: string }>>(
          '/auth/register',
          { name, email, password },
        );
        setApplicationSubmitted(true);
        setPassword('');
        setConfirmationPassword('');
        setShowPassword(false);
        setShowConfirmPassword(false);
        return;
      }

      const { data } = await apiClient.post<
        ApiSuccess<{
          accessToken: string;
          user: {
            id: string;
            name: string;
            email: string;
            role: UserRole;
            studentFid?: string;
            profilePhoto?: ProfilePhotoDto;
          };
        }>
      >('/auth/login', { email, password });
      queryClient.clear();
      if (!setAuth(data.data.accessToken, data.data.user)) {
        throw new Error('The server returned an invalid session. Please try again.');
      }
      const destination = {
        [UserRole.ADMIN]: '/admin',
        [UserRole.TEACHER]: '/teacher',
        [UserRole.STUDENT]: '/student',
      }[data.data.user.role];
      navigate(destination, { replace: true });
    } catch (requestError: unknown) {
      if (typeof requestError === 'object' && requestError !== null && 'response' in requestError) {
        const response = requestError.response;
        if (typeof response === 'object' && response !== null && 'data' in response) {
          const responseData = response.data;
          if (
            typeof responseData === 'object' &&
            responseData !== null &&
            'error' in responseData &&
            typeof responseData.error === 'object' &&
            responseData.error !== null &&
            'message' in responseData.error &&
            typeof responseData.error.message === 'string'
          ) {
            setError(responseData.error.message);
          } else {
            setError(isApplying ? 'Application failed. Please try again.' : 'Sign-in failed. Please try again.');
          }
        } else {
          setError('Could not reach the server. Check your connection and try again.');
        }
      } else if (requestError instanceof Error) {
        setError(requestError.message);
      } else {
        setError(isApplying ? 'Application failed. Please try again.' : 'Sign-in failed. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-shell" aria-label="Ginir Polytechnic College examination system sign in">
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
          {!applicationSubmitted && (
            <div className="login-mode-tabs" role="tablist" aria-label="Account access mode">
              <button
                type="button"
                role="tab"
                aria-selected={!isApplying}
                className={`login-mode-tab${!isApplying ? ' is-active' : ''}`}
                onClick={() => switchMode(false)}
              >
                Sign in
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={isApplying}
                className={`login-mode-tab${isApplying ? ' is-active' : ''}`}
                onClick={() => switchMode(true)}
              >
                Student application
              </button>
            </div>
          )}

          <header className="login-content-header">
            <h2>
              {applicationSubmitted
                ? 'Application received'
                : isApplying
                  ? 'Student application'
                  : 'Welcome back'}
            </h2>
            <p>
              {applicationSubmitted
                ? 'Your account is pending administrator approval.'
                : isApplying
                  ? 'Submit your details to request student portal access.'
                  : 'Sign in with your institutional credentials to open your workspace.'}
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
                <path d="m7 10.2 2 2 4-4.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>
                Your application is pending. You cannot sign in until an administrator approves it.
              </span>
            </div>
          ) : (
            <form className="login-form" onSubmit={handleSubmit}>
              {isApplying && (
                <div className="login-field">
                  <label htmlFor="applicant-name">Full name</label>
                  <input
                    className="login-input"
                    id="applicant-name"
                    name="name"
                    type="text"
                    autoComplete="name"
                    placeholder="Enter your full name"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    required
                  />
                </div>
              )}

              <div className="login-field">
                <label htmlFor="university-email">College Email</label>
                <input
                  className="login-input"
                  id="university-email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  placeholder="Enter your college email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                />
              </div>

              <div className="login-field">
                <div className="login-password-row">
                  <label htmlFor="account-password">Password</label>
                  <span className="login-field-hint">
                    {isApplying ? 'At least 12 characters' : 'Authorized college account'}
                  </span>
                </div>
                <div className="login-input-wrap">
                  <input
                    className="login-input login-input--with-toggle"
                    id="account-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={isApplying ? 'new-password' : 'current-password'}
                    placeholder={isApplying ? 'Create a password' : 'Enter your password'}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    minLength={isApplying ? 12 : undefined}
                    required
                  />
                  <button
                    type="button"
                    className="login-password-toggle"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((prev) => !prev)}
                  >
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
              </div>

              {isApplying && (
                <div className="login-field">
                  <label htmlFor="confirm-password">Confirm password</label>
                  <div className="login-input-wrap">
                    <input
                      className="login-input login-input--with-toggle"
                      id="confirm-password"
                      name="confirmPassword"
                      type={showConfirmPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="Re-enter your password"
                      value={confirmationPassword}
                      onChange={(event) => setConfirmationPassword(event.target.value)}
                      minLength={12}
                      required
                    />
                    <button
                      type="button"
                      className="login-password-toggle"
                      aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                      aria-pressed={showConfirmPassword}
                      onClick={() => setShowConfirmPassword((prev) => !prev)}
                    >
                      {showConfirmPassword ? 'Hide' : 'Show'}
                    </button>
                  </div>
                </div>
              )}

              <button className="login-submit" type="submit" disabled={isSubmitting}>
                {isSubmitting
                  ? isApplying
                    ? 'Submitting…'
                    : 'Signing in…'
                  : isApplying
                    ? 'Submit application'
                    : 'Sign in'}
              </button>
            </form>
          )}

          <div className="login-separator" />
          <div className="login-footer-links">
            {applicationSubmitted ? (
              <p className="login-help">
                <button
                  type="button"
                  onClick={() => {
                    setApplicationSubmitted(false);
                    switchMode(false);
                  }}
                >
                  Return to sign in
                </button>
              </p>
            ) : isApplying ? (
              <p className="login-help">
                Already have an account?{' '}
                <button type="button" onClick={() => switchMode(false)}>
                  Sign in
                </button>
              </p>
            ) : (
              <>
                <p className="login-help">
                  Need access? <strong>Contact your college administrator.</strong>
                </p>
                <p className="login-help">
                  New student?{' '}
                  <button type="button" onClick={() => switchMode(true)}>
                    Apply for an account
                  </button>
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
