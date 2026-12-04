import { beforeEach, describe, expect, it, vi } from 'vitest';
import ReactDOMServer from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { UserRole } from '@exam-system/shared';

const authState = vi.hoisted(() => ({
  user: null as null | { id: string; role: UserRole; tokenVersion: number },
  accessToken: null as string | null,
  isAuthenticated: false,
}));

vi.mock('../../store/authStore', () => ({
  useAuthStore: (selector: (state: typeof authState & { setAuth: () => boolean; clearAuth: () => void }) => unknown) =>
    selector({
      ...authState,
      setAuth: () => true,
      clearAuth: () => {
        authState.user = null;
        authState.accessToken = null;
        authState.isAuthenticated = false;
      },
    }),
}));

import { RequireAuth, RequireRole } from '../index';

describe('RequireAuth and RequireRole route guards', () => {
  beforeEach(() => {
    authState.user = null;
    authState.accessToken = null;
    authState.isAuthenticated = false;
  });

  it('allows Student, Teacher, and Admin to view only their authorized dashboard routes', () => {
    authState.isAuthenticated = true;
    authState.accessToken = 'token';
    authState.user = { id: 'student-1', role: UserRole.STUDENT, tokenVersion: 1 };

    const studentOnStudent = ReactDOMServer.renderToString(
      <MemoryRouter initialEntries={['/student']}>
        <Routes>
          <Route
            path="/student"
            element={
              <RequireAuth>
                <RequireRole role={UserRole.STUDENT}>
                  <div>Student Dashboard Content</div>
                </RequireRole>
              </RequireAuth>
            }
          />
        </Routes>
      </MemoryRouter>,
    );
    expect(studentOnStudent).toContain('Student Dashboard Content');

    const studentOnAdmin = ReactDOMServer.renderToString(
      <MemoryRouter initialEntries={['/admin']}>
        <Routes>
          <Route
            path="/admin"
            element={
              <RequireAuth>
                <RequireRole role={UserRole.ADMIN}>
                  <div>Admin Dashboard Content</div>
                </RequireRole>
              </RequireAuth>
            }
          />
        </Routes>
      </MemoryRouter>,
    );
    expect(studentOnAdmin).not.toContain('Admin Dashboard Content');

    authState.user = { id: 'teacher-1', role: UserRole.TEACHER, tokenVersion: 1 };
    const teacherOnTeacher = ReactDOMServer.renderToString(
      <MemoryRouter initialEntries={['/teacher']}>
        <Routes>
          <Route
            path="/teacher"
            element={
              <RequireAuth>
                <RequireRole role={UserRole.TEACHER}>
                  <div>Teacher Dashboard Content</div>
                </RequireRole>
              </RequireAuth>
            }
          />
        </Routes>
      </MemoryRouter>,
    );
    expect(teacherOnTeacher).toContain('Teacher Dashboard Content');

    const teacherOnAdmin = ReactDOMServer.renderToString(
      <MemoryRouter initialEntries={['/admin']}>
        <Routes>
          <Route
            path="/admin"
            element={
              <RequireAuth>
                <RequireRole role={UserRole.ADMIN}>
                  <div>Admin Dashboard Content</div>
                </RequireRole>
              </RequireAuth>
            }
          />
        </Routes>
      </MemoryRouter>,
    );
    expect(teacherOnAdmin).not.toContain('Admin Dashboard Content');

    authState.user = { id: 'admin-1', role: UserRole.ADMIN, tokenVersion: 1 };
    const adminOnAdmin = ReactDOMServer.renderToString(
      <MemoryRouter initialEntries={['/admin']}>
        <Routes>
          <Route
            path="/admin"
            element={
              <RequireAuth>
                <RequireRole role={UserRole.ADMIN}>
                  <div>Admin Dashboard Content</div>
                </RequireRole>
              </RequireAuth>
            }
          />
        </Routes>
      </MemoryRouter>,
    );
    expect(adminOnAdmin).toContain('Admin Dashboard Content');
  });
});
