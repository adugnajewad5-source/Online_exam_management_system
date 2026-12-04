import { FormEvent, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  extractApiErrorMessage,
  submitNewPasswordWithToken,
  validatePasswordResetToken,
} from '../lib/passwordResetApi';
import {
  validateResetPasswordFields,
  type ResetPasswordFieldErrors,
} from './login.utils';
import './LoginPage.css';

function getRoleTitle(role?: string): string {
  if (role === 'student') return 'Student Account';
  if (role === 'teacher') return 'Teacher Account';
  if (role === 'admin') return 'Administrator Account';
  return 'Institutional Account';
}

export default function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const token = (searchParams.get('token') ?? '').trim();

  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<ResetPasswordFieldErrors>({});
  const [submitError, setSubmitError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const validationQuery = useQuery({
    queryKey: ['auth', 'reset-password-validate', token],
    queryFn: () => validatePasswordResetToken(token),
    enabled: token.length >= 20,
    retry: false,
    staleTime: 0,
  });

  useEffect(() => {
    if (!successMessage) return undefined;
    const timer = window.setTimeout(() => {
      navigate('/login', { replace: true });
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [successMessage, navigate]);

  const resetMutation = useMutation({
    mutationFn: () =>
      submitNewPasswordWithToken({
        token,
        newPassword,
      }),
    onSuccess: (data) => {
      setSubmitError('');
      setNewPassword('');
      setConfirmNewPassword('');
      setShowNewPassword(false);
      setShowConfirmPassword(false);
      setSuccessMessage(
        data.message ||
          'Your password has been reset successfully. Redirecting to Sign In…',
      );
    },
    onError: (err) => {
      const { message } = extractApiErrorMessage(
        err,
        'Unable to reset your password. This link may have expired or already been used.',
      );
      setSubmitError(message);
    },
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError('');
    setFieldErrors({});

    const errors = validateResetPasswordFields({
      newPassword,
      confirmNewPassword,
    });
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setSubmitError('Please correct the highlighted password fields below.');
      return;
    }

    resetMutation.mutate();
  }

  const isMissingToken = token.length < 20;
  const validationErrorMessage = validationQuery.isError
    ? extractApiErrorMessage(
        validationQuery.error,
        'This password reset link is invalid, expired, or has already been used.',
      ).message
    : '';

  return (
    <main className="login-page">
      <section
        className="login-shell"
        aria-label="Ginir Polytechnic College password reset"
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
              Account Security Recovery
            </p>
            <h1 className="login-brand-heading">Choose a new password.</h1>
            <p className="login-brand-tagline">Single-use verification. Immediate session protection.</p>
            <p className="login-brand-description">
              Set a strong institutional password of at least 12 characters. All existing signed-in
              sessions will be revoked automatically once your password is updated.
            </p>
          </div>

          <div className="login-brand-footer">
            <span className="login-brand-footer__item">
              <span>Single-use encrypted reset token</span>
            </span>
            <span className="login-brand-footer__code">OEMS</span>
          </div>
        </aside>

        <div className="login-content">
          <header className="login-content-header">
            <h2>
              {successMessage ? 'Password updated' : 'Reset Password'}
            </h2>
            <p>
              {successMessage
                ? 'Your account credentials have been updated.'
                : validationQuery.isSuccess
                  ? `${getRoleTitle(validationQuery.data.role)} (${validationQuery.data.maskedEmail})`
                  : 'Verify your reset link and enter a new password.'}
            </p>
          </header>

          {successMessage ? (
            <div className="login-form">
              <div className="login-alert login-alert--success" role="status">
                <span>{successMessage}</span>
              </div>
              <p style={{ margin: '0 0 8px', fontSize: '13px', color: '#475569' }}>
                You will be redirected to the sign-in page shortly, or continue immediately below.
              </p>
              <Link
                to="/login"
                className="login-submit"
                style={{ textDecoration: 'none' }}
              >
                Continue to Sign In
              </Link>
            </div>
          ) : isMissingToken ? (
            <div className="login-portal-notice login-portal-notice--error" role="alert">
              <span className="login-portal-badge login-portal-badge--closed">
                INVALID RESET LINK
              </span>
              <h3>Reset Token Missing or Invalid</h3>
              <p>
                This password reset link is incomplete or invalid. Students and teachers should
                contact a college administrator to issue a new reset link. Administrators can
                request a new link from self-service recovery.
              </p>
            </div>
          ) : validationQuery.isPending ? (
            <div className="login-portal-notice" role="status">
              <span className="login-portal-badge login-portal-badge--checking">
                Verifying reset link…
              </span>
              <p>Validating your single-use password reset token.</p>
            </div>
          ) : validationQuery.isError ? (
            <div className="login-portal-notice login-portal-notice--error" role="alert">
              <span className="login-portal-badge login-portal-badge--closed">
                LINK EXPIRED OR UNAVAILABLE
              </span>
              <h3>Unable to Use This Reset Link</h3>
              <p>{validationErrorMessage}</p>
              <p style={{ marginTop: '8px', fontSize: '13px', color: '#475569' }}>
                Students and teachers: contact an administrator to send a fresh reset link.
                Administrators: request a new self-service link on the recovery page.
              </p>
            </div>
          ) : (
            <>
              {submitError && (
                <div className="login-alert login-alert--error" role="alert">
                  <span>{submitError}</span>
                </div>
              )}

              <form
                className="login-form"
                noValidate
                aria-busy={resetMutation.isPending}
                onSubmit={handleSubmit}
              >
                <div className="login-field">
                  <div className="login-password-row">
                    <label htmlFor="reset-new-password">New Password</label>
                    <span className="login-field-hint">At least 12 characters</span>
                  </div>
                  <div className="login-input-wrap">
                    <input
                      id="reset-new-password"
                      name="newPassword"
                      type={showNewPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="Enter new password"
                      className={`login-input login-input--with-toggle${
                        fieldErrors.newPassword ? ' is-invalid' : ''
                      }`}
                      value={newPassword}
                      disabled={resetMutation.isPending}
                      minLength={12}
                      aria-invalid={Boolean(fieldErrors.newPassword)}
                      aria-describedby={
                        fieldErrors.newPassword ? 'reset-new-password-error' : undefined
                      }
                      onChange={(e) => {
                        setNewPassword(e.target.value);
                        if (fieldErrors.newPassword) {
                          setFieldErrors((prev) => ({ ...prev, newPassword: undefined }));
                        }
                      }}
                      required
                    />
                    <button
                      type="button"
                      className="login-password-toggle"
                      aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                      aria-pressed={showNewPassword}
                      disabled={resetMutation.isPending}
                      onClick={() => setShowNewPassword((prev) => !prev)}
                    >
                      {showNewPassword ? 'Hide' : 'Show'}
                    </button>
                  </div>
                  {fieldErrors.newPassword && (
                    <p id="reset-new-password-error" className="login-field-error">
                      {fieldErrors.newPassword}
                    </p>
                  )}
                </div>

                <div className="login-field">
                  <label htmlFor="reset-confirm-password">Confirm New Password</label>
                  <div className="login-input-wrap">
                    <input
                      id="reset-confirm-password"
                      name="confirmNewPassword"
                      type={showConfirmPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="Re-enter new password"
                      className={`login-input login-input--with-toggle${
                        fieldErrors.confirmNewPassword ? ' is-invalid' : ''
                      }`}
                      value={confirmNewPassword}
                      disabled={resetMutation.isPending}
                      minLength={12}
                      aria-invalid={Boolean(fieldErrors.confirmNewPassword)}
                      aria-describedby={
                        fieldErrors.confirmNewPassword
                          ? 'reset-confirm-password-error'
                          : undefined
                      }
                      onChange={(e) => {
                        setConfirmNewPassword(e.target.value);
                        if (fieldErrors.confirmNewPassword) {
                          setFieldErrors((prev) => ({
                            ...prev,
                            confirmNewPassword: undefined,
                          }));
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
                      disabled={resetMutation.isPending}
                      onClick={() => setShowConfirmPassword((prev) => !prev)}
                    >
                      {showConfirmPassword ? 'Hide' : 'Show'}
                    </button>
                  </div>
                  {fieldErrors.confirmNewPassword && (
                    <p id="reset-confirm-password-error" className="login-field-error">
                      {fieldErrors.confirmNewPassword}
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  className="login-submit"
                  disabled={resetMutation.isPending}
                >
                  {resetMutation.isPending && (
                    <span className="login-spinner" aria-hidden="true" />
                  )}
                  <span>
                    {resetMutation.isPending ? 'Updating Password…' : 'Submit New Password'}
                  </span>
                </button>
              </form>
            </>
          )}

          <div className="login-separator" />
          <div className="login-footer-links">
            <p className="login-help">
              <Link className="login-link" to="/login">
                Back to Sign In
              </Link>
            </p>
          </div>
          <p className="login-privacy">
            Ginir Polytechnic College · Online Exam Management System
          </p>
        </div>
      </section>
    </main>
  );
}
