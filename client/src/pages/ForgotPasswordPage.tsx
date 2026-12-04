import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import {
  extractApiErrorMessage,
  requestSelfServicePasswordReset,
} from '../lib/passwordResetApi';
import './LoginPage.css';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const requestMutation = useMutation({
    mutationFn: (normalizedEmail: string) =>
      requestSelfServicePasswordReset(normalizedEmail),
    onSuccess: (data) => {
      setSubmitError('');
      setSuccessMessage(
        data.message ||
          'If an eligible administrator account exists for that email address, a password reset link has been sent.',
      );
    },
    onError: (err) => {
      const { message } = extractApiErrorMessage(
        err,
        'Unable to process your recovery request right now. Please try again later.',
      );
      setSubmitError(message);
    },
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setEmailError('');
    setSubmitError('');

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !EMAIL_PATTERN.test(trimmedEmail)) {
      setEmailError('Enter a valid email address.');
      return;
    }

    requestMutation.mutate(trimmedEmail.toLowerCase());
  }

  return (
    <main className="login-page">
      <section
        className="login-shell"
        aria-label="Ginir Polytechnic College account password recovery"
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
              Account Recovery Policy
            </p>
            <h1 className="login-brand-heading">Need help signing in?</h1>
            <p className="login-brand-tagline">Role-protected account recovery.</p>
            <p className="login-brand-description">
              Administrators can request a self-service reset link below. Students and teachers
              must contact a college administrator to verify their identity and receive a reset
              link.
            </p>
          </div>

          <div className="login-brand-footer">
            <span className="login-brand-footer__item">
              <span>Protected institutional recovery</span>
            </span>
            <span className="login-brand-footer__code">OEMS</span>
          </div>
        </aside>

        <div className="login-content">
          <header className="login-content-header">
            <h2>Account Recovery</h2>
            <p>
              Administrators: enter your registered admin email to receive a reset link.
            </p>
          </header>

          <div className="login-portal-notice" role="note" style={{ marginBottom: '16px' }}>
            <p style={{ margin: 0, fontSize: '13px', color: '#334155' }}>
              <strong>Students &amp; Teachers:</strong> Please contact your college administrator so
              they can verify your identity and send a reset link from{' '}
              <strong>Admin Dashboard → User Management</strong>.
            </p>
          </div>

          {submitError && (
            <div className="login-alert login-alert--error" role="alert">
              <span>{submitError}</span>
            </div>
          )}

          {successMessage ? (
            <div className="login-alert login-alert--success" role="status">
              <span>{successMessage}</span>
            </div>
          ) : (
            <form
              className="login-form"
              noValidate
              aria-busy={requestMutation.isPending}
              onSubmit={handleSubmit}
            >
              <div className="login-field">
                <label htmlFor="recovery-email">Administrator Email</label>
                <input
                  id="recovery-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder="admin@ginirpolytechnic.edu.et"
                  className={`login-input${emailError ? ' is-invalid' : ''}`}
                  value={email}
                  disabled={requestMutation.isPending}
                  aria-invalid={Boolean(emailError)}
                  aria-describedby={emailError ? 'recovery-email-error' : undefined}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (emailError) setEmailError('');
                  }}
                  required
                />
                {emailError && (
                  <p id="recovery-email-error" className="login-field-error">
                    {emailError}
                  </p>
                )}
              </div>

              <button
                type="submit"
                className="login-submit"
                disabled={requestMutation.isPending}
              >
                {requestMutation.isPending && (
                  <span className="login-spinner" aria-hidden="true" />
                )}
                <span>
                  {requestMutation.isPending ? 'Sending Request…' : 'Send Admin Reset Link'}
                </span>
              </button>
            </form>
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
