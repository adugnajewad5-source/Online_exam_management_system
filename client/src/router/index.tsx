/**
 * Application route tree.
 * Role-based guards redirect unauthenticated or wrong-role users.
 * Guards are display-only — all real access control is server-side.
 */
import { createBrowserRouter, RouterProvider, Navigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import axios from 'axios';
import type { AxiosResponse } from 'axios';
import type { ApiSuccess } from '@exam-system/shared';
import { useAuthStore } from '../store/authStore';
import { apiClient } from '../lib/axios';
import { UserRole } from '@exam-system/shared';

// Pages
import LoginPage from '../pages/LoginPage';
import NotFoundPage from '../pages/NotFoundPage';
import AdminDashboardPage from '../pages/admin/DashboardPage';
import TeacherDashboardPage from '../pages/teacher/DashboardPage';
import StudentDashboardPage from '../pages/student/DashboardPage';
import AdminLayout from '../layouts/AdminLayout';
import AdminSectionPage from '../pages/admin/AdminSectionPage';

// ── Route guards ─────────────────────────────────────────────────────────────

function RequireAuth({ children }: { children: React.ReactNode }) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function RequireRole({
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

const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    path: '/admin',
    element: (
      <RequireAuth>
        <RequireRole role={UserRole.ADMIN}>
          <AdminLayout />
        </RequireRole>
      </RequireAuth>
    ),
    children: [
      { index: true, element: <AdminDashboardPage /> },
      { path: ':section', element: <AdminSectionPage /> },
    ],
  },
  {
    path: '/teacher',
    element: (
      <RequireAuth>
        <RequireRole role={UserRole.TEACHER}>
          <TeacherDashboardPage />
        </RequireRole>
      </RequireAuth>
    ),
  },
  {
    path: '/student',
    element: (
      <RequireAuth>
        <RequireRole role={UserRole.STUDENT}>
          <StudentDashboardPage />
        </RequireRole>
      </RequireAuth>
    ),
  },
  { path: '/403', element: <div>403 — Access Denied</div> },
  { path: '/', element: <Navigate to="/login" replace /> },
  { path: '*', element: <NotFoundPage /> },
]);

let refreshSessionRequest:
  | Promise<AxiosResponse<ApiSuccess<{ accessToken: string }>>>
  | null = null;

function refreshSession() {
  if (!refreshSessionRequest) {
    refreshSessionRequest = apiClient
      .post<ApiSuccess<{ accessToken: string }>>('/auth/refresh')
      .finally(() => {
        refreshSessionRequest = null;
      });
  }
  return refreshSessionRequest;
}

export function AppRouter() {
  const setAuth = useAuthStore((state) => state.setAuth);
  const [ready, setReady] = useState(false);
  const [startupError, setStartupError] = useState('');

  useEffect(() => {
    let active = true;
    refreshSession()
      .then(({ data }) => {
        if (active && !setAuth(data.data.accessToken)) {
          setStartupError('The server returned an invalid session. Please sign in again.');
        }
      })
      .catch((error: unknown) => {
        if (axios.isAxiosError(error) && error.response?.status === 401) return;
        if (active) setStartupError('Could not check your session. Please refresh the page to try again.');
      })
      .finally(() => {
        if (active) setReady(true);
      });

    return () => {
      active = false;
    };
  }, [setAuth]);

  if (!ready) return <div role="status">Checking your session…</div>;
  if (startupError) return <div role="alert">{startupError}</div>;
  return <RouterProvider router={router} />;
}
