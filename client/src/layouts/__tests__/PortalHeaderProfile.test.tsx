import { describe, it, expect, vi, beforeEach } from 'vitest';
import ReactDOMServer from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { UserRole, type ProfilePhotoDto, type UserProfileDto } from '@exam-system/shared';
import AdminLayout from '../AdminLayout';
import TeacherLayout from '../TeacherLayout';
import StudentLayout from '../StudentLayout';
import { useAuthStore } from '../../store/authStore';
import { queryClient } from '../../lib/queryClient';
import { syncAuthUserProfilePhoto } from '../../lib/profilePhotoApi';

vi.mock('../../lib/axios', () => ({
  apiClient: {
    get: vi.fn().mockResolvedValue({ data: { data: { items: [], unreadCount: 0 } } }),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
  setAccessToken: vi.fn(),
}));

vi.mock('../../store/authStore', async () => {
  const actual = await vi.importActual<typeof import('../../store/authStore')>(
    '../../store/authStore',
  );
  const hookedStore = Object.assign(
    ((selector?: (state: ReturnType<typeof actual.useAuthStore.getState>) => unknown) => {
      const state = actual.useAuthStore.getState();
      return selector ? selector(state) : state;
    }) as typeof actual.useAuthStore,
    actual.useAuthStore,
  );
  return {
    ...actual,
    useAuthStore: hookedStore,
  };
});

function makeMockJwt(sub: string, role: UserRole, tokenVersion = 1): string {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = btoa(JSON.stringify({ sub, role, tokenVersion }));
  return `${header}.${payload}.sig`;
}

function renderWithProviders(element: React.JSX.Element, initialPath: string): string {
  return ReactDOMServer.renderToString(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialPath]}>{element}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const adminPhoto: ProfilePhotoDto = {
  url: 'https://res.cloudinary.com/demo/image/upload/v1/admin-avatar.webp',
  publicId: 'exam-system/profile-photos/admin-1/a1',
  format: 'webp',
  sizeBytes: 18_000,
  width: 512,
  height: 512,
  uploadedAt: '2026-12-01T12:00:00.000Z',
};

describe('Portal headers & Admin profile photo integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().clearAuth();
    queryClient.clear();
  });

  it('renders initials fallback in Admin, Teacher, and Student headers when no photo exists and includes Admin modal trigger', () => {
    const adminOk = useAuthStore.getState().setAuth(makeMockJwt('admin-1', UserRole.ADMIN), {
      name: 'Ada Admin',
      email: 'ada@univ.edu',
      role: UserRole.ADMIN,
    });
    expect(adminOk).toBe(true);
    expect(useAuthStore.getState().user?.name).toBe('Ada Admin');
    const adminHtml = renderWithProviders(<AdminLayout />, '/admin');
    expect(adminHtml).toContain('Ada Admin');
    expect(adminHtml).toContain('Profile photo');
    expect(adminHtml).toContain('Change password');
    expect(adminHtml).toContain('Sign out');
    expect(adminHtml).toContain('>AA<');
    expect(adminHtml).not.toContain('res.cloudinary.com');
    expect(adminHtml).not.toContain('role="dialog"');

    useAuthStore.getState().setAuth(makeMockJwt('teacher-1', UserRole.TEACHER), {
      name: 'Grace Hopper',
      email: 'grace@univ.edu',
      role: UserRole.TEACHER,
    });
    const teacherHtml = renderWithProviders(<TeacherLayout />, '/teacher');
    expect(teacherHtml).toContain('Grace Hopper');
    expect(teacherHtml).toContain('>GH<');
    expect(teacherHtml).not.toContain('res.cloudinary.com');

    useAuthStore.getState().setAuth(makeMockJwt('student-1', UserRole.STUDENT), {
      name: 'Abebe Bikila',
      email: 'abebe@univ.edu',
      role: UserRole.STUDENT,
      studentFid: 'FID-2026-0001',
    });
    const studentHtml = renderWithProviders(<StudentLayout />, '/student');
    expect(studentHtml).toContain('Abebe Bikila');
    expect(studentHtml).toContain('>AB<');
    expect(studentHtml).not.toContain('res.cloudinary.com');
  });

  it('renders UserAvatar images across Admin, Teacher, and Student headers when profilePhoto is present', () => {
    const teacherPhotoUrl = 'https://res.cloudinary.com/demo/image/upload/v1/teacher.png';
    const studentPhotoUrl = 'https://res.cloudinary.com/demo/image/upload/v1/student.jpg';

    useAuthStore.getState().setAuth(makeMockJwt('admin-1', UserRole.ADMIN), {
      name: 'Ada Admin',
      email: 'ada@univ.edu',
      role: UserRole.ADMIN,
      profilePhoto: adminPhoto,
    });
    const adminHtml = renderWithProviders(<AdminLayout />, '/admin');
    expect(adminHtml).toContain(`src="${adminPhoto.url}"`);
    expect(adminHtml).toContain('alt=""');

    useAuthStore.getState().setAuth(makeMockJwt('teacher-1', UserRole.TEACHER), {
      name: 'Grace Hopper',
      email: 'grace@univ.edu',
      role: UserRole.TEACHER,
      profilePhoto: { ...adminPhoto, url: teacherPhotoUrl },
    });
    const teacherHtml = renderWithProviders(<TeacherLayout />, '/teacher');
    expect(teacherHtml).toContain(`src="${teacherPhotoUrl}"`);

    useAuthStore.getState().setAuth(makeMockJwt('student-1', UserRole.STUDENT), {
      name: 'Abebe Bikila',
      email: 'abebe@univ.edu',
      role: UserRole.STUDENT,
      profilePhoto: { ...adminPhoto, url: studentPhotoUrl },
    });
    const studentHtml = renderWithProviders(<StudentLayout />, '/student');
    expect(studentHtml).toContain(`src="${studentPhotoUrl}"`);
  });

  it('synchronizes Admin header avatar immediately via syncAuthUserProfilePhoto upload and removal', () => {
    useAuthStore.getState().setAuth(makeMockJwt('admin-1', UserRole.ADMIN), {
      name: 'Administrator',
      email: 'admin@univ.edu',
      role: UserRole.ADMIN,
    });
    queryClient.setQueryData<UserProfileDto>(['auth', 'me', 'admin-1'], {
      id: 'admin-1',
      name: 'Administrator',
      email: 'admin@univ.edu',
      role: UserRole.ADMIN,
    });

    // Initially renders single initial
    expect(renderWithProviders(<AdminLayout />, '/admin')).toContain('>A<');

    // Upload updates store + cache -> header switches to Cloudinary image
    syncAuthUserProfilePhoto('admin-1', adminPhoto);
    const updatedHtml = renderWithProviders(<AdminLayout />, '/admin');
    expect(updatedHtml).toContain(`src="${adminPhoto.url}"`);
    expect(queryClient.getQueryData<UserProfileDto>(['auth', 'me', 'admin-1'])?.profilePhoto).toEqual(
      adminPhoto,
    );

    // Removal clears store + cache -> header reverts to initial
    syncAuthUserProfilePhoto('admin-1', undefined);
    const clearedHtml = renderWithProviders(<AdminLayout />, '/admin');
    expect(clearedHtml).toContain('>A<');
    expect(clearedHtml).not.toContain(adminPhoto.url);
    expect(
      queryClient.getQueryData<UserProfileDto>(['auth', 'me', 'admin-1'])?.profilePhoto,
    ).toBeUndefined();
  });
});
