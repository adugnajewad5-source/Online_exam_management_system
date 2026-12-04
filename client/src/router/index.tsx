/**
 * Application route tree.
 * Role-based guards redirect unauthenticated or wrong-role users.
 * Guards are display-only — all real access control is server-side.
 */
import { createBrowserRouter, RouterProvider, Navigate } from 'react-router-dom';
import { useCallback, useEffect, useRef, useState, lazy, Suspense } from 'react';
import type { ComponentType } from 'react';
import axios from 'axios';
import type { AxiosResponse } from 'axios';
import type { ApiSuccess, ProfilePhotoDto } from '@exam-system/shared';
import { useAuthStore } from '../store/authStore';
import { apiClient } from '../lib/axios';
import { UserRole } from '@exam-system/shared';

// Lazy-loaded route components for route-level code splitting
const LoginPage = lazy(() => import('../pages/LoginPage'));
const ForgotPasswordPage = lazy(() => import('../pages/ForgotPasswordPage'));
const ResetPasswordPage = lazy(() => import('../pages/ResetPasswordPage'));
const NotFoundPage = lazy(() => import('../pages/NotFoundPage'));
const AdminDashboardPage = lazy(() => import('../pages/admin/DashboardPage'));
const TeacherDashboardPage = lazy(() => import('../pages/teacher/DashboardPage'));
const TeacherLayout = lazy(() => import('../layouts/TeacherLayout'));
const TeacherSectionPage = lazy(() => import('../pages/teacher/TeacherSectionPage'));
const StudentDashboardPage = lazy(() => import('../pages/student/DashboardPage'));
const StudentLayout = lazy(() => import('../layouts/StudentLayout'));
const StudentSectionPage = lazy(() => import('../pages/student/StudentSectionPage'));
const ExamSittingPage = lazy(() => import('../pages/student/ExamSittingPage'));
const AdminLayout = lazy(() => import('../layouts/AdminLayout'));
const AdminSectionPage = lazy(() => import('../pages/admin/AdminSectionPage'));
const AuditLogsPage = lazy(() => import('../pages/admin/AuditLogsPage'));

// ── Accessible loading fallback ──────────────────────────────────────────────

function PageLoadingFallback() {
  return (
    <div
      role="status"
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '200px',
        padding: '2rem',
        color: '#6b7280',
        fontSize: '0.875rem',
      }}
    >
      <span>Loading view…</span>
    </div>
  );
}

function withSuspense(Component: ComponentType) {
  return (
    <Suspense fallback={<PageLoadingFallback />}>
      <Component />
    </Suspense>
  );
}

function StudentApplicationRoute() {
  return (
    <Suspense fallback={<PageLoadingFallback />}>
      <LoginPage initialMode="apply" />
    </Suspense>
  );
}

// ── Route guards ─────────────────────────────────────────────────────────────

export function RequireAuth({ children }: { children: React.ReactNode }) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

export function RequireRole({
  role,
  children,
}: {
  role: UserRole;
  children: React.ReactNode;
}) {
  const user = useAuthStore((s) => s.user);
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== role) return <Navigate to="/403" replace />;
  return <>{children}</>;
}

// ── Route definitions ─────────────────────────────────────────────────────────

let browserRouterInstance: ReturnType<typeof createBrowserRouter> | null = null;

function getBrowserRouter(): ReturnType<typeof createBrowserRouter> {
  if (!browserRouterInstance) {
    browserRouterInstance = createBrowserRouter([
      { path: '/login', element: withSuspense(LoginPage) },
      { path: '/apply', element: <StudentApplicationRoute /> },
      { path: '/forgot-password', element: withSuspense(ForgotPasswordPage) },
      { path: '/reset-password', element: withSuspense(ResetPasswordPage) },
      {
        path: '/admin',
        element: (
          <RequireAuth>
            <RequireRole role={UserRole.ADMIN}>
              {withSuspense(AdminLayout)}
            </RequireRole>
          </RequireAuth>
        ),
        children: [
          { index: true, element: withSuspense(AdminDashboardPage) },
          { path: 'audit-logs', element: withSuspense(AuditLogsPage) },
          { path: ':section', element: withSuspense(AdminSectionPage) },
        ],
      },
      {
        path: '/teacher',
        element: (
          <RequireAuth>
            <RequireRole role={UserRole.TEACHER}>
              {withSuspense(TeacherLayout)}
            </RequireRole>
          </RequireAuth>
        ),
        children: [
          { index: true, element: withSuspense(TeacherDashboardPage) },
          { path: ':section', element: withSuspense(TeacherSectionPage) },
        ],
      },
      {
        path: '/student',
        element: (
          <RequireAuth>
            <RequireRole role={UserRole.STUDENT}>
              {withSuspense(StudentLayout)}
            </RequireRole>
          </RequireAuth>
        ),
        children: [
          { index: true, element: withSuspense(StudentDashboardPage) },
          { path: 'dashboard', element: <Navigate to="/student" replace /> },
          { path: ':section', element: withSuspense(StudentSectionPage) },
        ],
      },
      {
        path: '/student/exams/:examId',
        element: (
          <RequireAuth>
            <RequireRole role={UserRole.STUDENT}>
              {withSuspense(ExamSittingPage)}
            </RequireRole>
          </RequireAuth>
        ),
      },
      { path: '/403', element: <div>403 — Access Denied</div> },
      { path: '/', element: <Navigate to="/login" replace /> },
      { path: '*', element: withSuspense(NotFoundPage) },
    ]);
  }
  return browserRouterInstance;
}

interface AuthSessionUserPayload {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  studentFid?: string;
  profilePhoto?: ProfilePhotoDto;
}

interface RefreshSessionPayload {
  accessToken: string;
  user?: AuthSessionUserPayload;
}

export interface StartupSessionCheckResult {
  authenticated: boolean;
  startupError: string;
}

export interface StartupSessionCheckDeps {
  refresh: () => Promise<AxiosResponse<ApiSuccess<RefreshSessionPayload>>>;
  setAuth: (token: string, user?: AuthSessionUserPayload) => boolean;
  clearAuth: () => void;
}

/**
 * Maps a failed startup `/auth/refresh` error into a safe, user-facing recovery message
 * without exposing cookies, tokens, secrets, headers, or internal server payloads.
 */
export function classifySessionStartupError(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    if (status === undefined) {
      return 'Unable to reach the authentication server. Verify that the backend service is running, retry the check, or continue to sign in.';
    }
    if (status >= 500) {
      return `The authentication service is temporarily unavailable (HTTP ${status}). You can retry checking your session or continue to sign in.`;
    }
    if (status === 429) {
      return 'Too many session verification attempts. Wait a moment and retry, or continue to sign in.';
    }
    return `Could not verify your session (HTTP ${status}). Please retry or continue to sign in.`;
  }

  return 'Could not check your session. Please retry or continue to sign in.';
}

/**
 * Executes a single startup session verification attempt and enforces fail-closed auth state.
 */
export async function runStartupSessionCheck({
  refresh,
  setAuth,
  clearAuth,
}: StartupSessionCheckDeps): Promise<StartupSessionCheckResult> {
  try {
    const { data } = await refresh();
    if (!setAuth(data.data.accessToken, data.data.user)) {
      clearAuth();
      return {
        authenticated: false,
        startupError: 'The server returned an invalid session. Please retry or continue to sign in.',
      };
    }
    return {
      authenticated: true,
      startupError: '',
    };
  } catch (error: unknown) {
    clearAuth();
    if (axios.isAxiosError(error) && error.response?.status === 401) {
      return {
        authenticated: false,
        startupError: '',
      };
    }
    return {
      authenticated: false,
      startupError: classifySessionStartupError(error),
    };
  }
}

let refreshSessionRequest:
  | Promise<AxiosResponse<ApiSuccess<RefreshSessionPayload>>>
  | null = null;

function refreshSession() {
  if (!refreshSessionRequest) {
    refreshSessionRequest = apiClient
      .post<ApiSuccess<RefreshSessionPayload>>('/auth/refresh')
      .finally(() => {
        refreshSessionRequest = null;
      });
  }
  return refreshSessionRequest;
}

export interface SessionRecoveryViewProps {
  startupError: string;
  isRetrying: boolean;
  onRetry: () => void;
  onContinueToSignIn: () => void;
}

export function SessionRecoveryView({
  startupError,
  isRetrying,
  onRetry,
  onContinueToSignIn,
}: SessionRecoveryViewProps) {
  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1.5rem',
        backgroundColor: '#f8fafc',
        fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        color: '#0f172a',
      }}
    >
      <section
        aria-labelledby="session-recovery-title"
        style={{
          width: '100%',
          maxWidth: '460px',
          backgroundColor: '#ffffff',
          border: '1px solid #e2e8f0',
          borderRadius: '12px',
          padding: '1.75rem',
          boxShadow: '0 10px 25px rgba(15, 23, 42, 0.08)',
        }}
      >
        <p
          style={{
            margin: '0 0 0.5rem',
            fontSize: '0.75rem',
            fontWeight: 700,
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
            color: '#b45309',
          }}
        >
          Session Verification
        </p>
        <h1
          id="session-recovery-title"
          style={{
            margin: '0 0 0.75rem',
            fontSize: '1.25rem',
            fontWeight: 700,
            color: '#0f172a',
          }}
        >
          Unable to Check Existing Session
        </h1>
        <div
          role="alert"
          style={{
            margin: '0 0 1.25rem',
            padding: '0.875rem 1rem',
            borderRadius: '8px',
            backgroundColor: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#991b1b',
            fontSize: '0.9rem',
            lineHeight: 1.5,
          }}
        >
          {startupError}
        </div>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '0.75rem',
          }}
        >
          <button
            type="button"
            disabled={isRetrying}
            onClick={onRetry}
            style={{
              flex: '1 1 160px',
              padding: '0.625rem 1rem',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: isRetrying ? '#93c5fd' : '#2563eb',
              color: '#ffffff',
              fontSize: '0.875rem',
              fontWeight: 600,
              cursor: isRetrying ? 'not-allowed' : 'pointer',
            }}
          >
            {isRetrying ? 'Checking session…' : 'Retry'}
          </button>
          <button
            type="button"
            onClick={onContinueToSignIn}
            style={{
              flex: '1 1 160px',
              padding: '0.625rem 1rem',
              borderRadius: '8px',
              border: '1px solid #cbd5e1',
              backgroundColor: '#ffffff',
              color: '#1e293b',
              fontSize: '0.875rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Continue to Sign In
          </button>
        </div>
      </section>
    </main>
  );
}

export function AppRouter() {
  const setAuth = useAuthStore((state) => state.setAuth);
  const clearAuth = useAuthStore((state) => state.clearAuth);
  const [ready, setReady] = useState(false);
  const [startupError, setStartupError] = useState('');
  const [isRetrying, setIsRetrying] = useState(false);

  const isMountedRef = useRef(true);
  const isCheckingRef = useRef(false);
  const attemptSeqRef = useRef(0);

  const performCheck = useCallback(async (isManualRetry: boolean) => {
    if (isCheckingRef.current) return;
    isCheckingRef.current = true;
    const attemptId = ++attemptSeqRef.current;

    if (isManualRetry && isMountedRef.current) {
      setIsRetrying(true);
    }

    let result: StartupSessionCheckResult;
    try {
      result = await runStartupSessionCheck({
        refresh: refreshSession,
        setAuth,
        clearAuth,
      });
    } finally {
      isCheckingRef.current = false;
    }

    if (!isMountedRef.current || attemptId !== attemptSeqRef.current) {
      return;
    }

    setStartupError(result.startupError);
    setIsRetrying(false);
    setReady(true);
  }, [setAuth, clearAuth]);

  useEffect(() => {
    isMountedRef.current = true;
    void performCheck(false);

    return () => {
      isMountedRef.current = false;
    };
  }, [performCheck]);

  const handleRetry = useCallback(() => {
    void performCheck(true);
  }, [performCheck]);

  const handleContinueToSignIn = useCallback(() => {
    attemptSeqRef.current += 1;
    isCheckingRef.current = false;
    clearAuth();
    setStartupError('');
    setIsRetrying(false);
    setReady(true);
    if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
      void getBrowserRouter().navigate('/login', { replace: true });
    }
  }, [clearAuth]);

  if (!ready) {
    return (
      <main
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '1.5rem',
          backgroundColor: '#f8fafc',
          fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
          color: '#334155',
        }}
      >
        <div role="status" aria-live="polite" style={{ fontSize: '0.95rem', fontWeight: 500 }}>
          Checking your session…
        </div>
      </main>
    );
  }

  if (startupError) {
    return (
      <SessionRecoveryView
        startupError={startupError}
        isRetrying={isRetrying}
        onRetry={handleRetry}
        onContinueToSignIn={handleContinueToSignIn}
      />
    );
  }

  return <RouterProvider router={getBrowserRouter()} />;
}
