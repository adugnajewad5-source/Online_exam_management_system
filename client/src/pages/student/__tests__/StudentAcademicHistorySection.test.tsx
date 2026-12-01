import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import ReactDOMServer from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  type StudentCumulativeAcademicHistoryDto,
  EnrollmentStatus,
} from '@exam-system/shared';
import { StudentAcademicHistorySection } from '../StudentAcademicHistorySection';
import { apiClient } from '../../../lib/axios';

vi.mock('../../../lib/axios', () => ({
  apiClient: {
    get: vi.fn(),
  },
}));

function cleanHtml(html: string): string {
  return html.replace(/<!--.*?-->/g, '');
}

describe('StudentAcademicHistorySection Component', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    vi.clearAllMocks();
    queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
          gcTime: 0,
        },
      },
    });
  });

  const sampleHistoryData: StudentCumulativeAcademicHistoryDto = {
    studentId: 'student-123',
    studentName: 'Abebe Bikila',
    studentEmail: 'abebe@ginir.edu.et',
    studentFid: 'GP-2026-0042',
    totalAcademicYears: 2,
    totalTerms: 3,
    totalCoursesEnrolled: 4,
    totalPublishedExams: 2,
    totalPassedExams: 2,
    cumulativeAveragePercentage: 88.5,
    gpa: {
      status: 'UNAVAILABLE',
      value: null,
      notice: 'Official institutional GPA calculation is unavailable pending registry policy configuration.',
    },
    years: [
      {
        academicYear: '2026/2027',
        terms: [
          {
            termId: 'term-26-1',
            termCode: 'F26',
            termName: 'Fall 2026 Semester',
            isCurrent: true,
            termExamsCount: 1,
            courses: [
              {
                courseId: 'course-201',
                courseCode: 'CS-201',
                courseTitle: 'Data Structures & Algorithms',
                department: 'Computer Science',
                creditHours: 4,
                sectionCode: 'A',
                enrollmentStatus: EnrollmentStatus.ENROLLED,
                publishedExams: [
                  {
                    examId: 'exam-201-1',
                    examTitle: 'Midterm Examination',
                    examType: 'midterm',
                    totalScore: 45,
                    totalPossibleMarks: 50,
                    percentage: 90,
                    letterGrade: 'A',
                    passed: true,
                    passingMarks: 25,
                    publishedAt: '2026-10-15T12:00:00Z',
                  },
                ],
                examsCount: 1,
                totalEarnedScore: 45,
                totalPossibleScore: 50,
                overallPercentage: 90,
                overallLetterGrade: 'A',
              },
            ],
          },
        ],
      },
      {
        academicYear: '2025/2026',
        terms: [
          {
            termId: 'term-25-1',
            termCode: 'F25',
            termName: 'Fall 2025 Semester',
            isCurrent: false,
            termExamsCount: 1,
            courses: [
              {
                courseId: 'course-101',
                courseCode: 'CS-101',
                courseTitle: 'Introduction to Programming',
                department: 'Computer Science',
                creditHours: 3,
                sectionCode: 'B',
                enrollmentStatus: EnrollmentStatus.COMPLETED,
                publishedExams: [
                  {
                    examId: 'exam-101-final',
                    examTitle: 'Comprehensive Final',
                    examType: 'final',
                    totalScore: 87,
                    totalPossibleMarks: 100,
                    percentage: 87,
                    letterGrade: 'B',
                    passed: true,
                    passingMarks: 50,
                    publishedAt: '2026-01-20T10:00:00Z',
                  },
                ],
                examsCount: 1,
                totalEarnedScore: 87,
                totalPossibleScore: 100,
                overallPercentage: 87,
                overallLetterGrade: 'B',
              },
            ],
          },
        ],
      },
    ],
  };

  it('renders loading state when academic history query is in flight', () => {
    vi.mocked(apiClient.get).mockReturnValue(new Promise(() => {}));

    const html = cleanHtml(
      ReactDOMServer.renderToString(
        <QueryClientProvider client={queryClient}>
          <StudentAcademicHistorySection />
        </QueryClientProvider>,
      ),
    );

    expect(html).toContain('Loading cumulative academic history...');
    expect(html).toContain('Aggregating published results and records across your academic years and terms.');
  });

  it('renders empty state when student has no registered history records', () => {
    const emptyHistory: StudentCumulativeAcademicHistoryDto = {
      ...sampleHistoryData,
      totalAcademicYears: 0,
      totalTerms: 0,
      totalCoursesEnrolled: 0,
      totalPublishedExams: 0,
      totalPassedExams: 0,
      cumulativeAveragePercentage: null,
      years: [],
    };

    queryClient.setQueryData(['student', 'academic-history'], emptyHistory);

    const html = cleanHtml(
      ReactDOMServer.renderToString(
        <QueryClientProvider client={queryClient}>
          <StudentAcademicHistorySection />
        </QueryClientProvider>,
      ),
    );

    expect(html).toContain('No academic history records found');
    expect(html).toContain('You have no registered academic years, course enrollments, or published examination results on record.');
  });

  it('renders populated cumulative history with academic years, terms, courses, and published exam scorecards', () => {
    queryClient.setQueryData(['student', 'academic-history'], sampleHistoryData);

    const html = cleanHtml(
      ReactDOMServer.renderToString(
        <QueryClientProvider client={queryClient}>
          <StudentAcademicHistorySection />
        </QueryClientProvider>,
      ),
    );

    // Section header & metrics
    expect(html).toContain('Cumulative Academic History');
    expect(html).toContain('2 Years');
    expect(html).toContain('3 Terms • 4 Courses');
    expect(html).toContain('2 Exams');
    expect(html).toContain('88.5%'); // Cumulative average

    // GPA policy requirement: MUST display as Unavailable
    expect(html).toContain('Unavailable');
    expect(html).toContain('Awaiting institutional GPA policy');

    // Academic Year grouping
    expect(html).toContain('Academic Year: 2026/2027');
    expect(html).toContain('Academic Year: 2025/2026');

    // Terms
    expect(html).toContain('Fall 2026 Semester');
    expect(html).toContain('(F26)');
    expect(html).toContain('Current Term');

    // Courses
    expect(html).toContain('CS-201');
    expect(html).toContain('Data Structures &amp; Algorithms');
    expect(html).toContain('CS-101');
    expect(html).toContain('Introduction to Programming');

    // Published Exams
    expect(html).toContain('Midterm Examination');
    expect(html).toContain('45'); // score
    expect(html).toContain('(90%)');
    expect(html).toContain('Comprehensive Final');
    expect(html).toContain('87');
    expect(html).toContain('(87%)');

    // Course Subtotals
    expect(html).toContain('Course Subtotal:');
  });
});
