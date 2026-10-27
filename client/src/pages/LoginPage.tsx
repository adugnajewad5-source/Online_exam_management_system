import { FormEvent, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ApiSuccess } from '@exam-system/shared';
import { UserRole } from '@exam-system/shared';
import { apiClient } from '../lib/axios';
import { useAuthStore } from '../store/authStore';

export default function LoginPage() {
  const navigate = useNavigate();
  const setAuth = useAuthStore((state) => state.setAuth);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmationPassword, setConfirmationPassword] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [applicationSubmitted, setApplicationSubmitted] = useState(false);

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
        return;
      }

      const { data } = await apiClient.post<
        ApiSuccess<{ accessToken: string; user: { role: UserRole } }>
      >('/auth/login', { email, password });
      if (!setAuth(data.data.accessToken)) {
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
      <style>{`
        :root {
          font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
          color: #172554;
          background: #f3f6fc;
          font-synthesis: none;
          text-rendering: optimizeLegibility;
          -webkit-font-smoothing: antialiased;
          -moz-osx-font-smoothing: grayscale;
        }

        * { box-sizing: border-box; }

        body { margin: 0; min-width: 320px; min-height: 100vh; }

        .login-page {
          min-height: 100vh;
          display: grid;
          place-items: center;
          padding: 48px 24px;
          overflow-x: hidden;
          overflow-y: auto;
          background:
            radial-gradient(ellipse at 12% 8%, rgba(99, 102, 241, .13), transparent 34%),
            radial-gradient(ellipse at 92% 92%, rgba(14, 116, 144, .08), transparent 32%),
            #f3f6fc;
        }

        .login-shell {
          width: min(100%, 1080px);
          min-height: 640px;
          display: grid;
          grid-template-columns: 1fr 1fr;
          overflow: hidden;
          border: 1px solid rgba(148, 163, 184, .24);
          border-radius: 28px;
          background: #fff;
          box-shadow: 0 32px 90px rgba(30, 41, 90, .14), 0 5px 16px rgba(30, 41, 90, .05);
        }

        .login-brand-panel {
          position: relative;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          overflow: hidden;
          padding: 48px;
          color: #fff;
          background: linear-gradient(145deg, #101b46 0%, #202d70 54%, #4338a8 100%);
        }

        .login-brand-panel::before,
        .login-brand-panel::after {
          position: absolute;
          z-index: 0;
          content: "";
          border: 1px solid rgba(255, 255, 255, .11);
          border-radius: 50%;
          pointer-events: none;
        }

        .login-brand-panel::before {
          width: 440px;
          height: 440px;
          right: -210px;
          top: 110px;
        }

        .login-brand-panel::after {
          width: 340px;
          height: 340px;
          right: -160px;
          top: 160px;
        }

        .login-brand-top,
        .login-brand-copy,
        .login-brand-footer { position: relative; z-index: 1; }

        .login-brand-top { display: flex; align-items: center; gap: 14px; }

        .login-logo {
          width: 48px;
          height: 48px;
          display: grid;
          place-items: center;
          flex: 0 0 auto;
          border: 1px solid rgba(255, 255, 255, .24);
          border-radius: 15px;
          background: rgba(255, 255, 255, .12);
          box-shadow: inset 0 1px 0 rgba(255, 255, 255, .16);
        }

        .login-brand-name { margin: 0; font-size: 15px; font-weight: 750; letter-spacing: .02em; }
        .login-brand-caption { margin: 3px 0 0; color: #c7d2fe; font-size: 11px; letter-spacing: .13em; text-transform: uppercase; }
        .login-brand-copy { max-width: 430px; margin: 72px 0 62px; }
        .login-eyebrow { margin: 0 0 18px; color: #c7d2fe; font-size: 12px; font-weight: 700; letter-spacing: .16em; text-transform: uppercase; }
        .login-brand-copy h1 { max-width: 420px; margin: 0; font-size: clamp(36px, 4vw, 52px); line-height: 1.08; letter-spacing: -.045em; }
        .login-brand-copy > p:last-child { max-width: 360px; margin: 20px 0 0; color: #d7ddf8; font-size: 15px; line-height: 1.75; }
        .login-brand-footer { display: flex; align-items: center; gap: 10px; color: #c7d2fe; font-size: 12px; }

        .login-content {
          display: flex;
          flex-direction: column;
          justify-content: center;
          padding: 64px clamp(32px, 6vw, 76px);
        }

        .login-content-header { margin-bottom: 32px; }
        .login-content-header h2 { margin: 0; color: #172554; font-size: 30px; letter-spacing: -.035em; }
        .login-content-header p { margin: 10px 0 0; color: #64748b; font-size: 14px; line-height: 1.65; }

        .login-notice {
          display: flex;
          align-items: flex-start;
          gap: 12px;
          margin-bottom: 26px;
          padding: 15px 16px;
          border: 1px solid #c7d2fe;
          border-radius: 13px;
          background: #eef2ff;
          color: #3730a3;
          font-size: 13px;
          line-height: 1.55;
        }

        .login-notice svg { flex: 0 0 auto; margin-top: 1px; }
        .login-notice strong { display: block; margin-bottom: 2px; color: #312e81; font-size: 13px; }
        .login-form { display: grid; gap: 19px; }
        .login-field { display: grid; gap: 8px; }
        .login-field label { color: #334155; font-size: 13px; font-weight: 650; }

        .login-input {
          width: 100%;
          height: 48px;
          padding: 0 14px;
          border: 1px solid #cbd5e1;
          border-radius: 11px;
          outline: none;
          background: #fff;
          color: #172554;
          font: inherit;
          font-size: 14px;
          transition: border-color .16s ease, box-shadow .16s ease;
        }

        .login-input::placeholder { color: #94a3b8; }
        .login-input:hover { border-color: #94a3b8; }
        .login-input:focus-visible { border-color: #4f46e5; box-shadow: 0 0 0 4px rgba(79, 70, 229, .15); }

        .login-password-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
        .login-coming-soon { color: #64748b; font-size: 11px; }

        .login-submit {
          height: 49px;
          margin-top: 3px;
          border: 0;
          border-radius: 11px;
          background: linear-gradient(100deg, #3730a3, #4f46e5);
          box-shadow: 0 7px 16px rgba(67, 56, 202, .2);
          color: #fff;
          font: inherit;
          font-size: 14px;
          font-weight: 700;
          cursor: pointer;
          opacity: 1;
        }

        .login-submit:disabled { cursor: not-allowed; opacity: .58; }
        .login-submit:focus-visible { outline: 3px solid #818cf8; outline-offset: 3px; }
        .login-separator { height: 1px; margin: 25px 0 19px; background: #e2e8f0; }
        .login-help { margin: 0; color: #64748b; text-align: center; font-size: 12px; line-height: 1.65; }
        .login-help strong { color: #334155; font-weight: 650; }
        .login-help button { padding: 0; border: 0; background: none; color: #4338ca; font: inherit; font-weight: 650; cursor: pointer; }
        .login-help button:hover { text-decoration: underline; }
        .login-help button:focus-visible { outline: 2px solid #818cf8; outline-offset: 3px; }
        .login-privacy { margin: 27px 0 0; color: #94a3b8; text-align: center; font-size: 11px; }

        @media (max-width: 760px) {
          .login-page { padding: 24px 16px; }
          .login-shell { width: min(100%, 520px); min-height: 0; grid-template-columns: 1fr; border-radius: 22px; }
          .login-brand-panel { min-height: 240px; padding: 28px 30px; }
          .login-brand-copy { margin: 38px 0 30px; }
          .login-brand-copy h1 { max-width: 460px; font-size: clamp(32px, 8vw, 42px); }
          .login-brand-copy > p:last-child { margin-top: 12px; font-size: 14px; }
          .login-brand-footer { display: none; }
          .login-content { padding: 36px 30px 32px; }
          .login-content-header { margin-bottom: 24px; }
        }

        @media (max-width: 400px) {
          .login-page { padding: 12px; }
          .login-brand-panel { min-height: 220px; padding: 24px 22px; }
          .login-content { padding: 30px 22px 26px; }
          .login-brand-copy h1 { font-size: 32px; }
          .login-content-header h2 { font-size: 27px; }
        }

        @media (prefers-reduced-motion: reduce) {
          *, *::before, *::after { scroll-behavior: auto !important; transition-duration: .01ms !important; }
        }
      `}</style>

      <section className="login-shell" aria-label="University examination system sign in">
        <aside className="login-brand-panel">
          <div className="login-brand-top">
            <div className="login-logo" aria-hidden="true">
              <svg width="27" height="27" viewBox="0 0 28 28" fill="none">
                <path d="M14 3.5 24 8.25 14 13 4 8.25 14 3.5Z" stroke="white" strokeWidth="1.7" strokeLinejoin="round" />
                <path d="M7.5 10.1v6.2c3.9 3.2 9.1 3.2 13 0v-6.2M24 8.5v7" stroke="white" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                <circle cx="24" cy="17.5" r="1.5" fill="#A5B4FC" />
              </svg>
            </div>
            <div>
              <p className="login-brand-name">EXAMINITY</p>
              <p className="login-brand-caption">University assessment</p>
            </div>
          </div>

          <div className="login-brand-copy">
            <p className="login-eyebrow">A better way to assess</p>
            <h1>Focused on learning. Built for integrity.</h1>
            <p>A considered digital examination experience for students, educators, and university teams.</p>
          </div>

          <div className="login-brand-footer">
            <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="M10 2.5 16 5v4.3c0 3.7-2.5 6.7-6 8.2-3.5-1.5-6-4.5-6-8.2V5l6-2.5Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
              <path d="m7.5 9.8 1.7 1.7 3.5-3.7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>Designed for a secure academic environment</span>
          </div>
        </aside>

        <div className="login-content">
          <header className="login-content-header">
            <h2>{applicationSubmitted ? 'Application received' : isApplying ? 'Student application' : 'Welcome back'}</h2>
            <p>
              {applicationSubmitted
                ? 'Your account is pending administrator approval.'
                : isApplying
                  ? 'Apply with your university email address.'
                  : 'Sign in to access your examination workspace.'}
            </p>
          </header>

          {error && <div className="login-notice" role="alert">{error}</div>}

          {applicationSubmitted ? (
            <div className="login-notice" role="status">
              Your application is pending. You cannot sign in until an administrator approves it.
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
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    required
                  />
                </div>
              )}

              <div className="login-field">
                <label htmlFor="university-email">University email</label>
                <input
                  className="login-input"
                  id="university-email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  placeholder="name@university.edu"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                />
              </div>

              <div className="login-field">
                <div className="login-password-row">
                  <label htmlFor="account-password">Password</label>
                  <span className="login-coming-soon">
                    {isApplying ? 'At least 12 characters' : 'Use your university account'}
                  </span>
                </div>
                <input
                  className="login-input"
                  id="account-password"
                  name="password"
                  type="password"
                  autoComplete={isApplying ? 'new-password' : 'current-password'}
                  placeholder={isApplying ? 'Create a password' : 'Enter your password'}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  minLength={isApplying ? 12 : undefined}
                  required
                />
              </div>

              {isApplying && (
                <div className="login-field">
                  <label htmlFor="confirm-password">Confirm password</label>
                  <input
                    className="login-input"
                    id="confirm-password"
                    name="confirmPassword"
                    type="password"
                    autoComplete="new-password"
                    value={confirmationPassword}
                    onChange={(event) => setConfirmationPassword(event.target.value)}
                    minLength={12}
                    required
                  />
                </div>
              )}

              <button className="login-submit" type="submit" disabled={isSubmitting}>
                {isSubmitting
                  ? isApplying ? 'Submitting…' : 'Signing in…'
                  : isApplying ? 'Submit application' : 'Sign in'}
              </button>
            </form>
          )}

          <div className="login-separator" />
          {applicationSubmitted ? (
            <p className="login-help">
              <button
                type="button"
                onClick={() => {
                  setApplicationSubmitted(false);
                  setIsApplying(false);
                  setError('');
                }}
              >
                Return to sign in
              </button>
            </p>
          ) : isApplying ? (
            <p className="login-help">
              Already have an account?{' '}
              <button type="button" onClick={() => { setIsApplying(false); setError(''); }}>
                Sign in
              </button>
            </p>
          ) : (
            <>
              <p className="login-help">
                Need access? <strong>Contact your university administrator.</strong>
              </p>
              <p className="login-help">
                Student?{' '}
                <button type="button" onClick={() => { setIsApplying(true); setError(''); }}>
                  Apply for an account
                </button>
              </p>
            </>
          )}
          <p className="login-privacy">University Examination Management System</p>
        </div>
      </section>
    </main>
  );
}
