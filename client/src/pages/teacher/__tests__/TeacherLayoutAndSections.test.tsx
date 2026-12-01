import { describe, it, expect, vi, beforeEach } from 'vitest';
import ReactDOMServer from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ExamStatus, UserRole, type ExamDto, type ProfilePhotoDto } from '@exam-system/shared';
import TeacherLayout from '../../../layouts/TeacherLayout';
import TeacherDashboardPage from '../DashboardPage';
import TeacherSectionPage from '../TeacherSectionPage';
import { teacherSections } from '../teacherNavigation';
import { useAuthStore } from '../../../store/authStore';

vi.mock('../../../lib/axios', () => ({
  apiClient: {
    get: vi.fn().mockResolvedValue({ data: { data: { items: [], user: { id: 'teacher-1', name: 'Dr. Test Faculty', email: 'teacher@test.edu', role: 'teacher' } } } }),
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

function makeTeacherJwt(sub = 'teacher-1'): string {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = btoa(JSON.stringify({ sub, role: UserRole.TEACHER, tokenVersion: 1 }));
  return `${header}.${payload}.sig`;
}

const samplePhoto: ProfilePhotoDto = {
  url: 'https://res.cloudinary.com/demo/image/upload/v1/teacher-profile.webp',
  publicId: 'exam-system/profile-photos/teacher-1/p1',
  format: 'webp',
  sizeBytes: 22_000,
  width: 512,
  height: 512,
  uploadedAt: '2026-12-01T12:00:00.000Z',
};

describe('Teacher Layout and Navigation UI', () => {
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

  it('renders TeacherLayout with vertical navigation sidebar and branding', () => {
    const html = ReactDOMServer.renderToString(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/teacher']}>
          <TeacherLayout />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(html).toContain('EXAMINITY');
    expect(html).toContain('Faculty Portal');
    expect(html).toContain('Overview');
    teacherSections.forEach((section) => {
      const label = section.shortLabel.replace(/&/g, '&amp;');
      expect(html).toContain(label);
      expect(html).toContain(section.path);
    });
    expect(html).toContain('Secure workspace');
    expect(html).toContain('Faculty access');
  });

  it('renders TeacherDashboardPage overview cards and feature navigation links', () => {
    const html = ReactDOMServer.renderToString(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/teacher']}>
          <TeacherDashboardPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(html).toContain('Faculty Workspace');
    expect(html).toContain('Faculty Management Areas');
    expect(html).toContain('Assigned Classes');
    expect(html).toContain('Active Exams');
    expect(html).toContain('Grading Pipeline');
    expect(html).toContain('Academic Guidelines &amp; Assessment Standards');
  });

  it('renders TeacherDashboardPage avatar/Manage photo control and /teacher/profile ProfilePhotoControl with fallback & photo', () => {
    useAuthStore.getState().setAuth(makeTeacherJwt('teacher-1'), {
      name: 'Grace Hopper',
      email: 'grace@univ.edu',
      role: UserRole.TEACHER,
    });

    const dashFallbackHtml = ReactDOMServer.renderToString(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/teacher']}>
          <TeacherDashboardPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(dashFallbackHtml).toContain('>GH<');
    expect(dashFallbackHtml).toContain('Manage photo');
    expect(dashFallbackHtml).not.toContain('res.cloudinary.com');

    const profileFallbackHtml = ReactDOMServer.renderToString(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/teacher/profile']}>
          <Routes>
            <Route path="/teacher/:section" element={<TeacherSectionPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(profileFallbackHtml).toContain('Profile Photograph');
    expect(profileFallbackHtml).toContain('Choose Photo');
    expect(profileFallbackHtml).not.toContain('Remove Photo');

    useAuthStore.getState().updateProfilePhoto(samplePhoto, 'teacher-1');

    const dashPhotoHtml = ReactDOMServer.renderToString(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/teacher']}>
          <TeacherDashboardPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(dashPhotoHtml).toContain(`src="${samplePhoto.url}"`);

    const profilePhotoHtml = ReactDOMServer.renderToString(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/teacher/profile']}>
          <Routes>
            <Route path="/teacher/:section" element={<TeacherSectionPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(profilePhotoHtml).toContain(`src="${samplePhoto.url}"`);
    expect(profilePhotoHtml).toContain('Replace Photo');
    expect(profilePhotoHtml).toContain('Remove Photo');
  });

  it('counts only CLOSED exams in Grading Pipeline and ACTIVE exams in Active Exams', () => {
    useAuthStore.getState().setAuth(makeTeacherJwt('teacher-1'), {
      name: 'Grace Hopper',
      email: 'grace@univ.edu',
      role: UserRole.TEACHER,
    });

    const baseExam = {
      classId: 'class-1',
      courseId: 'course-1',
      termId: 'term-1',
      teacherId: 'teacher-1',
      type: 'midterm',
      durationMinutes: 60,
      totalMarks: 50,
      availableFrom: '2026-11-01T08:00:00.000Z',
      availableTo: '2026-11-01T10:00:00.000Z',
      showCorrectAnswers: 'after_results_published',
      shuffleQuestions: false,
      createdAt: '2026-10-01T00:00:00.000Z',
      updatedAt: '2026-10-01T00:00:00.000Z',
    };

    const exams = [
      { ...baseExam, id: 'e-draft', title: 'Draft', status: ExamStatus.DRAFT },
      { ...baseExam, id: 'e-sched', title: 'Scheduled', status: ExamStatus.SCHEDULED },
      { ...baseExam, id: 'e-active', title: 'Active', status: ExamStatus.ACTIVE },
      { ...baseExam, id: 'e-closed', title: 'Closed', status: ExamStatus.CLOSED },
      { ...baseExam, id: 'e-complete', title: 'Complete', status: ExamStatus.GRADING_COMPLETE },
      { ...baseExam, id: 'e-pub', title: 'Published', status: ExamStatus.PUBLISHED },
    ] as ExamDto[];

    queryClient.setQueryData(['teacher', 'exams', 'teacher-1'], exams);
    queryClient.setQueryData(['teacher', 'my-classes', 'teacher-1'], []);

    const html = ReactDOMServer.renderToString(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/teacher']}>
          <TeacherDashboardPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(html).toContain('1 active assessment');
    expect(html).toContain('1 awaiting review');
  });
});
