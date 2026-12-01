import { describe, it, expect, vi, beforeEach } from 'vitest';
import ReactDOMServer from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  AcademicStatus,
  EnrollmentStatus,
  type ClassDto,
  type EnrollmentDto,
} from '@exam-system/shared';
import { ClassRosterModal } from '../ClassRosterModal';

const sampleClass: ClassDto = {
  id: 'class-1',
  courseId: 'course-1',
  termId: 'term-1',
  sectionCode: 'SEC-A',
  teacherId: 'teacher-1',
  capacity: 40,
  enrolledCount: 2,
  status: AcademicStatus.ACTIVE,
  createdAt: '2026-10-01T08:00:00.000Z',
  course: {
    id: 'course-1',
    code: 'CS101',
    title: 'Intro to Computer Science',
    department: 'Computing',
  },
  term: {
    id: 'term-1',
    code: '2026-S1',
    name: 'Semester 1',
    isCurrent: true,
  },
};

describe('ClassRosterModal student avatars', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
      },
    });
  });

  it('renders student profile photos when available and initials fallback when absent', () => {
    const roster: EnrollmentDto[] = [
      {
        id: 'enr-1',
        classId: 'class-1',
        studentId: 's1',
        status: EnrollmentStatus.ENROLLED,
        enrolledAt: '2026-10-25T10:00:00.000Z',
        student: {
          id: 's1',
          name: 'Abebe Bikila',
          email: 'abebe@ginirpolytechnic.edu.et',
          studentFid: 'FID-2026-000001',
          profilePhoto: {
            url: 'https://res.cloudinary.com/demo/image/upload/v1/student-abebe.png',
          },
        },
      },
      {
        id: 'enr-2',
        classId: 'class-1',
        studentId: 's2',
        status: EnrollmentStatus.ENROLLED,
        enrolledAt: '2026-10-26T10:00:00.000Z',
        student: {
          id: 's2',
          name: 'Derartu Tulu',
          email: 'dtulu@ginirpolytechnic.edu.et',
          studentFid: 'FID-2026-000002',
        },
      },
    ];

    queryClient.setQueryData(['teacher', 'classes', 'class-1', 'roster'], roster);

    const html = ReactDOMServer.renderToString(
      <QueryClientProvider client={queryClient}>
        <ClassRosterModal isOpen classSection={sampleClass} onClose={vi.fn()} />
      </QueryClientProvider>,
    );

    expect(html).toContain('Abebe Bikila');
    expect(html).toContain('src="https://res.cloudinary.com/demo/image/upload/v1/student-abebe.png"');
    expect(html).toContain('Derartu Tulu');
    expect(html).toContain('>DT<');
    expect(html).toContain('FID-2026-000001');
    expect(html).toContain('FID-2026-000002');
  });
});
