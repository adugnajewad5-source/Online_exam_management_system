import { describe, it, expect, vi, beforeEach } from 'vitest';
import ReactDOMServer from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  AcademicStatus,
  ExamStatus,
  ExamType,
  ShowCorrectAnswers,
  type AcademicTermDto,
  type AdminExamOversightResponseDto,
  type AdminExamSummaryDto,
  type CourseDto,
} from '@exam-system/shared';
import { AdminResultsSection } from '../AdminResultsSection';

vi.mock('../../../../lib/axios', () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

function cleanHtml(html: string): string {
  return html.replace(/<!--.*?-->/g, '');
}

describe('AdminResultsSection Component Rendering', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    vi.clearAllMocks();
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
      },
    });
  });

  const sampleTerms: AcademicTermDto[] = [
    {
      id: 'term-1',
      code: 'FALL2026',
      name: 'Fall 2026',
      startDate: '2026-09-01T00:00:00.000Z',
      endDate: '2026-12-20T00:00:00.000Z',
      isCurrent: true,
      status: AcademicStatus.ACTIVE,
      createdAt: '2026-08-01T00:00:00.000Z',
    },
  ];

  const sampleCourses: CourseDto[] = [
    {
      id: 'course-1',
      code: 'CS101',
      title: 'Introduction to Computer Science',
      department: 'Computer Science',
      creditHours: 3,
      status: 'active' as any,
      createdAt: '2026-08-01T00:00:00.000Z',
    },
  ];

  const sampleExams: AdminExamSummaryDto[] = [
    {
      id: 'exam-1',
      classId: 'class-1',
      courseId: 'course-1',
      termId: 'term-1',
      teacherId: 'teacher-1',
      title: 'CS101 Midterm Examination',
      description: 'Comprehensive midterm assessment',
      type: ExamType.MIDTERM,
      durationMinutes: 90,
      totalMarks: 100,
      passingMarks: 50,
      availableFrom: '2026-10-15T09:00:00.000Z',
      availableTo: '2026-10-15T12:00:00.000Z',
      status: ExamStatus.GRADING_COMPLETE,
      showCorrectAnswers: ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED,
      shuffleQuestions: false,
      questionCount: 25,
      class: {
        id: 'class-1',
        sectionCode: 'SEC-A',
        capacity: 40,
        enrolledCount: 35,
      },
      course: {
        id: 'course-1',
        code: 'CS101',
        title: 'Introduction to Computer Science',
        department: 'Computer Science',
      },
      term: {
        id: 'term-1',
        code: 'FALL2026',
        name: 'Fall 2026',
        isCurrent: true,
      },
      teacher: {
        id: 'teacher-1',
        name: 'Prof. Alan Turing',
        email: 'turing@university.edu',
      },
      sessionStats: {
        totalSessions: 35,
        activeSessions: 0,
        submittedSessions: 35,
        expiredSessions: 0,
        gradedSessions: 35,
      },
      createdAt: '2026-10-01T00:00:00.000Z',
      updatedAt: '2026-10-16T15:00:00.000Z',
    },
  ];

  it('renders search and filter controls by default', () => {
    queryClient.setQueryData(['admin', 'terms'], sampleTerms);
    queryClient.setQueryData(['admin', 'courses'], sampleCourses);
    queryClient.setQueryData(
      [
        'admin',
        'results-queue',
        { page: 1, limit: 15, search: '', termId: 'all', courseId: 'all' },
      ],
      {
        items: [],
        total: 0,
        page: 1,
        limit: 15,
        totalPages: 1,
      } as AdminExamOversightResponseDto,
    );

    const html = cleanHtml(
      ReactDOMServer.renderToString(
        <QueryClientProvider client={queryClient}>
          <AdminResultsSection />
        </QueryClientProvider>,
      ),
    );

    expect(html).toContain('Search examination');
    expect(html).toContain('Academic Term');
    expect(html).toContain('All terms');
    expect(html).toContain('Fall 2026 (FALL2026)');
    expect(html).toContain('Course');
    expect(html).toContain('All courses');
    expect(html).toContain('CS101 — Introduction to Computer Science');
    expect(html).toContain('Awaiting Approval');
  });

  it('renders empty queue state when no exams are in grading-complete status', () => {
    queryClient.setQueryData(
      [
        'admin',
        'results-queue',
        { page: 1, limit: 15, search: '', termId: 'all', courseId: 'all' },
      ],
      {
        items: [],
        total: 0,
        page: 1,
        limit: 15,
        totalPages: 1,
      } as AdminExamOversightResponseDto,
    );

    const html = cleanHtml(
      ReactDOMServer.renderToString(
        <QueryClientProvider client={queryClient}>
          <AdminResultsSection />
        </QueryClientProvider>,
      ),
    );

    expect(html).toContain('No results awaiting approval');
    expect(html).toContain(
      'There are currently no examinations in grading-complete status.',
    );
  });

  it('renders table of pending results when exams are awaiting approval', () => {
    queryClient.setQueryData(
      [
        'admin',
        'results-queue',
        { page: 1, limit: 15, search: '', termId: 'all', courseId: 'all' },
      ],
      {
        items: sampleExams,
        total: 1,
        page: 1,
        limit: 15,
        totalPages: 1,
      } as AdminExamOversightResponseDto,
    );

    const html = cleanHtml(
      ReactDOMServer.renderToString(
        <QueryClientProvider client={queryClient}>
          <AdminResultsSection />
        </QueryClientProvider>,
      ),
    );

    // Exam Title and Type
    expect(html).toContain('CS101 Midterm Examination');
    expect(html).toContain('Midterm');
    expect(html).toContain('Grading Complete');

    // Course and Term
    expect(html).toContain('CS101 — Introduction to Computer Science');
    expect(html).toContain('Fall 2026 (FALL2026)');

    // Class and Teacher
    expect(html).toContain('SEC-A');
    expect(html).toContain('Prof. Alan Turing');

    // Stats
    expect(html).toContain('35 / 35 graded');
    expect(html).toContain('100% Faculty Graded');
    expect(html).toContain('100 pts');
    expect(html).toContain('pass: 50');

    // Actions
    expect(html).toContain('Review');
    expect(html).toContain('Export CSV');
    expect(html).toContain('Approve &amp; Publish');
    expect(html).toContain('aria-label="Review CS101 Midterm Examination"');
    expect(html).toContain('aria-label="Export grades for CS101 Midterm Examination as CSV"');
    expect(html).toContain(
      'aria-label="Approve and publish results for CS101 Midterm Examination"',
    );
  });

  it('renders loading state when results query is pending', () => {
    // Unpopulated query client renders pending state
    const html = cleanHtml(
      ReactDOMServer.renderToString(
        <QueryClientProvider client={queryClient}>
          <AdminResultsSection />
        </QueryClientProvider>,
      ),
    );

    expect(html).toContain('Loading results queue');
    expect(html).toContain(
      'Fetching completed examinations awaiting results publication',
    );
  });
});
