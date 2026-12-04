import { describe, it, expect, vi, beforeEach } from 'vitest';
import ReactDOMServer from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { UserRole, type ProfilePhotoDto } from '@exam-system/shared';
import StudentLayout from '../../../layouts/StudentLayout';
import StudentDashboardPage from '../DashboardPage';
import StudentSectionPage from '../StudentSectionPage';
import { studentSections } from '../studentNavigation';
import { useAuthStore } from '../../../store/authStore';

vi.mock('../../../lib/axios', () => ({
  apiClient: {
    get: vi.fn().mockResolvedValue({
      data: {
        data: {
          items: [],
          user: {
            id: 'student-1',
            name: 'Abebe Bikila',
            email: 'abebe@student.poly.edu',
            role: 'student',
            studentFid: 'GP-2026-0042',
          },
        },
      },
    }),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
  setAccessToken: vi.fn(),
}));

vi.mock('../../../store/authStore', async () => {
  const actual = await vi.importActual<typeof import('../../../store/authStore')>(
    '../../../store/authStore',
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

function makeStudentJwt(sub = 'student-1'): string {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = btoa(JSON.stringify({ sub, role: UserRole.STUDENT, tokenVersion: 1 }));
  return `${header}.${payload}.sig`;
}

const samplePhoto: ProfilePhotoDto = {
  url: 'https://res.cloudinary.com/demo/image/upload/v1/student-profile.png',
  publicId: 'exam-system/profile-photos/student-1/p1',
  format: 'png',
  sizeBytes: 18_500,
  width: 512,
  height: 512,
  uploadedAt: '2026-12-01T12:00:00.000Z',
};

describe('Student Layout and Navigation UI', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().clearAuth();
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
      },
    });
  });

  it('renders StudentLayout with vertical navigation sidebar and branding', () => {
    const html = ReactDOMServer.renderToString(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/student']}>
          <StudentLayout />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(html).toContain('EXAMINITY');
    expect(html).toContain('Student Portal');
    expect(html).toContain('Overview');
    studentSections.forEach((section) => {
      const label = section.shortLabel.replace(/&/g, '&amp;');
      expect(html).toContain(label);
      expect(html).toContain(section.path);
    });
    expect(html).toContain('Secure workspace');
    expect(html).toContain('Student access');
  });

  it('renders StudentDashboardPage overview cards, metrics, and navigation feature cards', () => {
    const html = ReactDOMServer.renderToString(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/student']}>
          <StudentDashboardPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(html).toContain('Student Workspace');
    expect(html).toContain('Student Workspace Modules');
    expect(html).toContain('Enrolled Courses');
    expect(html).toContain('Scheduled Exams');
    expect(html).toContain('Published Results');
    expect(html).toContain('Academic Conduct &amp; Examination Integrity');
  });

  it('renders StudentDashboardPage avatar/Manage photo control and /student/profile ProfilePhotoControl with fallback & photo', () => {
    useAuthStore.getState().setAuth(makeStudentJwt('student-1'), {
      name: 'Abebe Bikila',
      email: 'abebe@student.poly.edu',
      role: UserRole.STUDENT,
      studentFid: 'GP-2026-0042',
      status: 'active',
      applicationStatus: 'approved',
      createdAt: '2026-12-01T10:00:00.000Z',
    });

    const dashFallbackHtml = ReactDOMServer.renderToString(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/student']}>
          <StudentDashboardPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(dashFallbackHtml).toContain('>AB<');
    expect(dashFallbackHtml).toContain('Manage photo');
    expect(dashFallbackHtml).toContain('Application Approved');
    expect(dashFallbackHtml).not.toContain('res.cloudinary.com');

    const profileFallbackHtml = ReactDOMServer.renderToString(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/student/profile']}>
          <Routes>
            <Route path="/student/:section" element={<StudentSectionPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(profileFallbackHtml).toContain('Profile Photograph');
    expect(profileFallbackHtml).toContain('Choose Photo');
    expect(profileFallbackHtml).toContain('Application Status');
    expect(profileFallbackHtml).toContain('Approved');
    expect(profileFallbackHtml).toContain('Account Status');
    expect(profileFallbackHtml).toContain('Active');
    expect(profileFallbackHtml).toContain('Registered On');
    expect(profileFallbackHtml).toContain('GP-2026-0042');
    expect(profileFallbackHtml).not.toContain('Remove Photo');

    useAuthStore.getState().updateProfilePhoto(samplePhoto, 'student-1');

    const dashPhotoHtml = ReactDOMServer.renderToString(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/student']}>
          <StudentDashboardPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(dashPhotoHtml).toContain(`src="${samplePhoto.url}"`);

    const profilePhotoHtml = ReactDOMServer.renderToString(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/student/profile']}>
          <Routes>
            <Route path="/student/:section" element={<StudentSectionPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(profilePhotoHtml).toContain(`src="${samplePhoto.url}"`);
    expect(profilePhotoHtml).toContain('Replace Photo');
    expect(profilePhotoHtml).toContain('Remove Photo');
  });
});
