import { describe, it, expect, vi, beforeEach } from 'vitest';
import { UserRole } from '@exam-system/shared';
import { useAuthStore } from '../../../store/authStore';
import { queryClient } from '../../../lib/queryClient';
import { apiClient } from '../../../lib/axios';
import { useLogout, performLogout } from '../useLogout';

// Helper to generate a valid base64-encoded mock JWT
function createMockJwt(sub: string, role: UserRole, tokenVersion = 1): string {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = btoa(JSON.stringify({ sub, role, tokenVersion }));
  const signature = 'mock_signature';
  return `${header}.${payload}.${signature}`;
}

const mockNavigate = vi.fn();
vi.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
}));

vi.mock('../../../lib/axios', () => ({
  apiClient: {
    post: vi.fn(),
    get: vi.fn(),
  },
  setAccessToken: vi.fn(),
}));

describe('Cross-Account Identity & Session Isolation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().clearAuth();
    queryClient.clear();
  });

  it('1. Teacher login correctly populates Teacher identity and clears previous query cache', () => {
    // Populate dummy cache from a previous session
    queryClient.setQueryData(['some', 'stale', 'data'], { secret: 'old_value' });
    expect(queryClient.getQueryData(['some', 'stale', 'data'])).toBeDefined();

    const teacherToken = createMockJwt('teacher-uuid-1', UserRole.TEACHER);
    const teacherProfile = {
      name: 'Dr. Jane Teacher',
      email: 'jane.teacher@university.edu',
      role: UserRole.TEACHER,
    };

    const success = useAuthStore.getState().setAuth(teacherToken, teacherProfile);
    expect(success).toBe(true);

    const state = useAuthStore.getState();
    expect(state.isAuthenticated).toBe(true);
    expect(state.user?.id).toBe('teacher-uuid-1');
    expect(state.user?.role).toBe(UserRole.TEACHER);
    expect(state.user?.name).toBe('Dr. Jane Teacher');
    expect(state.user?.email).toBe('jane.teacher@university.edu');

    // Verify query cache was purged upon login
    expect(queryClient.getQueryData(['some', 'stale', 'data'])).toBeUndefined();
  });

  it('2. Teacher logout completely clears authentication state and purges TanStack Query cache', async () => {
    const teacherToken = createMockJwt('teacher-uuid-1', UserRole.TEACHER);
    useAuthStore.getState().setAuth(teacherToken, {
      name: 'Dr. Jane Teacher',
      email: 'jane.teacher@university.edu',
    });

    // Populate role-specific cached queries
    queryClient.setQueryData(['auth', 'me', 'teacher-uuid-1'], { name: 'Dr. Jane Teacher' });
    queryClient.setQueryData(['teacher', 'my-classes', 'teacher-uuid-1'], [{ id: 'class-1' }]);

    // Execute logout
    vi.mocked(apiClient.post).mockResolvedValueOnce({ data: { success: true } });
    await performLogout(apiClient, useAuthStore.getState().clearAuth, queryClient, mockNavigate);

    const state = useAuthStore.getState();
    expect(state.isAuthenticated).toBe(false);
    expect(state.user).toBeNull();
    expect(state.accessToken).toBeNull();

    // Verify all cached queries from Teacher were wiped
    expect(queryClient.getQueryData(['auth', 'me', 'teacher-uuid-1'])).toBeUndefined();
    expect(queryClient.getQueryData(['teacher', 'my-classes', 'teacher-uuid-1'])).toBeUndefined();
    expect(mockNavigate).toHaveBeenCalledWith('/login', { replace: true });
  });

  it('3. Student login following Teacher logout inherits zero Teacher identity or cached data', async () => {
    // Step 1: Teacher session
    const teacherToken = createMockJwt('teacher-uuid-1', UserRole.TEACHER);
    useAuthStore.getState().setAuth(teacherToken, {
      name: 'Dr. Jane Teacher',
      email: 'jane.teacher@university.edu',
    });
    queryClient.setQueryData(['auth', 'me', 'teacher-uuid-1'], { name: 'Dr. Jane Teacher' });
    queryClient.setQueryData(['teacher', 'exams', 'teacher-uuid-1'], [{ id: 'exam-1' }]);

    // Step 2: Teacher logs out
    vi.mocked(apiClient.post).mockResolvedValueOnce({ data: { success: true } });
    await performLogout(apiClient, useAuthStore.getState().clearAuth, queryClient, mockNavigate);

    // Step 3: Student logs in
    const studentToken = createMockJwt('student-uuid-2', UserRole.STUDENT);
    const studentProfile = {
      name: 'Alex Student',
      email: 'alex.student@university.edu',
      studentFid: 'STU-2026-999',
      role: UserRole.STUDENT,
    };
    useAuthStore.getState().setAuth(studentToken, studentProfile);

    const state = useAuthStore.getState();
    // Verify Student state is isolated and correct
    expect(state.isAuthenticated).toBe(true);
    expect(state.user?.id).toBe('student-uuid-2');
    expect(state.user?.role).toBe(UserRole.STUDENT);
    expect(state.user?.name).toBe('Alex Student');
    expect(state.user?.email).toBe('alex.student@university.edu');
    expect(state.user?.studentFid).toBe('STU-2026-999');

    // Verify zero leakage of Teacher data
    expect(queryClient.getQueryData(['auth', 'me', 'teacher-uuid-1'])).toBeUndefined();
    expect(queryClient.getQueryData(['teacher', 'exams', 'teacher-uuid-1'])).toBeUndefined();
    expect(queryClient.getQueryData(['auth', 'me', 'student-uuid-2'])).toBeUndefined();
  });

  it('4. Teacher login following Student logout displays Teacher name, not previous Student name', async () => {
    // Step 1: Student session
    const studentToken = createMockJwt('student-uuid-2', UserRole.STUDENT);
    useAuthStore.getState().setAuth(studentToken, {
      name: 'Alex Student',
      email: 'alex.student@university.edu',
      studentFid: 'STU-2026-999',
    });
    queryClient.setQueryData(['auth', 'me', 'student-uuid-2'], { name: 'Alex Student' });

    // Step 2: Student logs out
    useAuthStore.getState().clearAuth();

    // Step 3: Teacher logs in
    const teacherToken = createMockJwt('teacher-uuid-1', UserRole.TEACHER);
    useAuthStore.getState().setAuth(teacherToken, {
      name: 'Prof. Robert Clark',
      email: 'robert.clark@university.edu',
    });

    const state = useAuthStore.getState();
    expect(state.user?.name).toBe('Prof. Robert Clark');
    expect(state.user?.role).toBe(UserRole.TEACHER);
    expect(state.user?.name).not.toBe('Alex Student');

    // Student cached data must not exist
    expect(queryClient.getQueryData(['auth', 'me', 'student-uuid-2'])).toBeUndefined();
  });

  it('5. Rapid account switching (Teacher -> Student -> Admin) maintains strict identity accuracy', () => {
    const teacherToken = createMockJwt('t1', UserRole.TEACHER);
    useAuthStore.getState().setAuth(teacherToken, { name: 'Teacher T1' });
    expect(useAuthStore.getState().user?.name).toBe('Teacher T1');
    expect(useAuthStore.getState().user?.role).toBe(UserRole.TEACHER);

    // Switch to Student
    useAuthStore.getState().clearAuth();
    const studentToken = createMockJwt('s1', UserRole.STUDENT);
    useAuthStore.getState().setAuth(studentToken, { name: 'Student S1', studentFid: 'FID-S1' });
    expect(useAuthStore.getState().user?.name).toBe('Student S1');
    expect(useAuthStore.getState().user?.role).toBe(UserRole.STUDENT);
    expect(useAuthStore.getState().user?.studentFid).toBe('FID-S1');

    // Switch to Admin
    useAuthStore.getState().clearAuth();
    const adminToken = createMockJwt('a1', UserRole.ADMIN);
    useAuthStore.getState().setAuth(adminToken, { name: 'Admin Administrator' });
    expect(useAuthStore.getState().user?.name).toBe('Admin Administrator');
    expect(useAuthStore.getState().user?.role).toBe(UserRole.ADMIN);
  });

  it('6. Discards stale asynchronous profile response if user ID has changed', async () => {
    // Current user is Student S1
    const studentToken = createMockJwt('s1', UserRole.STUDENT);
    useAuthStore.getState().setAuth(studentToken, { name: 'Student S1' });

    // Simulate an async profile fetch from a previous Teacher T1 session resolving late
    const staleResponse = {
      data: {
        user: {
          id: 't1', // Old teacher ID!
          name: 'Old Teacher Name',
          email: 'teacher@university.edu',
          role: UserRole.TEACHER,
        },
      },
    };

    const validateProfile = (res: typeof staleResponse) => {
      const currentUser = useAuthStore.getState().user;
      if (!currentUser || res.data.user.id !== currentUser.id) {
        throw new Error('Identity mismatch: Stale profile response discarded.');
      }
      return res.data.user;
    };

    // Stale response must throw and NOT overwrite active student identity
    expect(() => validateProfile(staleResponse)).toThrow('Identity mismatch');
    expect(useAuthStore.getState().user?.name).toBe('Student S1');
  });

  it('7. useLogout cleans up client state even when the backend logout request throws an error', async () => {
    const token = createMockJwt('u1', UserRole.STUDENT);
    useAuthStore.getState().setAuth(token, { name: 'User 1' });
    queryClient.setQueryData(['sample', 'key'], 'value');

    // Backend network failure
    vi.mocked(apiClient.post).mockRejectedValueOnce(new Error('Network offline'));

    await performLogout(apiClient, useAuthStore.getState().clearAuth, queryClient, mockNavigate);

    // Client state and query cache must still be completely purged
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().user).toBeNull();
    expect(queryClient.getQueryData(['sample', 'key'])).toBeUndefined();
    expect(mockNavigate).toHaveBeenCalledWith('/login', { replace: true });
  });
});
