import { describe, it, expect } from 'vitest';
import { AxiosError, AxiosHeaders } from 'axios';
import {
  EnrollmentStatus,
  AcademicStatus,
  type EnrollmentDto,
  type ClassDto,
} from '@exam-system/shared';
import {
  filterEnrollments,
  getEnrollmentStatusBadgeClass,
  getEnrollmentStatusLabel,
  formatEnrollmentDate,
  validateEnrollmentInput,
  getEnrollmentErrorMessage,
} from './enrollmentManagement.utils';

describe('enrollmentManagement.utils', () => {
  const mockEnrollments: EnrollmentDto[] = [
    {
      id: 'enr-1',
      classId: 'class-1',
      studentId: 'user-1',
      status: EnrollmentStatus.ENROLLED,
      enrolledAt: '2026-09-01T10:00:00.000Z',
      student: {
        id: 'user-1',
        name: 'Abebe Bikila',
        email: 'abebe@university.edu',
        studentFid: 'FID-2026-000001',
      },
      class: {
        id: 'class-1',
        sectionCode: 'SEC-A',
        capacity: 40,
        enrolledCount: 25,
        courseCode: 'CS101',
        courseTitle: 'Introduction to Computer Science',
        termCode: 'FALL2026',
        termName: 'Fall Semester 2026',
      },
    },
    {
      id: 'enr-2',
      classId: 'class-1',
      studentId: 'user-2',
      status: EnrollmentStatus.WITHDRAWN,
      enrolledAt: '2026-09-01T10:15:00.000Z',
      withdrawnAt: '2026-09-15T14:30:00.000Z',
      student: {
        id: 'user-2',
        name: 'Chaltu Tadesse',
        email: 'chaltu@university.edu',
        studentFid: 'FID-2026-000002',
      },
      class: {
        id: 'class-1',
        sectionCode: 'SEC-A',
        capacity: 40,
        enrolledCount: 25,
        courseCode: 'CS101',
        courseTitle: 'Introduction to Computer Science',
        termCode: 'FALL2026',
        termName: 'Fall Semester 2026',
      },
    },
    {
      id: 'enr-3',
      classId: 'class-2',
      studentId: 'user-3',
      status: EnrollmentStatus.COMPLETED,
      enrolledAt: '2026-02-01T09:00:00.000Z',
      completedAt: '2026-06-30T17:00:00.000Z',
      student: {
        id: 'user-3',
        name: 'Dawit Mengistu',
        email: 'dawit@university.edu',
        studentFid: 'FID-2026-000003',
      },
      class: {
        id: 'class-2',
        sectionCode: 'SEC-B',
        capacity: 30,
        enrolledCount: 0,
        courseCode: 'MATH201',
        courseTitle: 'Calculus II',
        termCode: 'SPRING2026',
        termName: 'Spring Semester 2026',
      },
    },
  ];

  describe('filterEnrollments', () => {
    it('returns all enrollments when search query and filters are empty', () => {
      const result = filterEnrollments(mockEnrollments, '');
      expect(result).toHaveLength(3);
    });

    it('filters by student FID', () => {
      const result = filterEnrollments(mockEnrollments, 'FID-2026-000002');
      expect(result).toHaveLength(1);
      expect(result[0]?.student?.name).toBe('Chaltu Tadesse');
    });

    it('filters by student name case-insensitively', () => {
      const result = filterEnrollments(mockEnrollments, 'abebe');
      expect(result).toHaveLength(1);
      expect(result[0]?.student?.studentFid).toBe('FID-2026-000001');
    });

    it('filters by student email', () => {
      const result = filterEnrollments(mockEnrollments, 'dawit@university.edu');
      expect(result).toHaveLength(1);
      expect(result[0]?.student?.name).toBe('Dawit Mengistu');
    });

    it('filters by course code and section code', () => {
      const byCourse = filterEnrollments(mockEnrollments, 'MATH201');
      expect(byCourse).toHaveLength(1);
      expect(byCourse[0]?.class?.courseTitle).toBe('Calculus II');

      const bySection = filterEnrollments(mockEnrollments, 'SEC-B');
      expect(bySection).toHaveLength(1);
    });

    it('filters by enrollment status', () => {
      const enrolled = filterEnrollments(mockEnrollments, '', 'all', 'all', 'all', EnrollmentStatus.ENROLLED);
      expect(enrolled).toHaveLength(1);
      expect(enrolled[0]?.student?.name).toBe('Abebe Bikila');

      const withdrawn = filterEnrollments(mockEnrollments, '', 'all', 'all', 'all', EnrollmentStatus.WITHDRAWN);
      expect(withdrawn).toHaveLength(1);
      expect(withdrawn[0]?.student?.name).toBe('Chaltu Tadesse');

      const completed = filterEnrollments(mockEnrollments, '', 'all', 'all', 'all', EnrollmentStatus.COMPLETED);
      expect(completed).toHaveLength(1);
      expect(completed[0]?.student?.name).toBe('Dawit Mengistu');
    });

    it('filters by class section ID', () => {
      const result = filterEnrollments(mockEnrollments, '', 'all', 'all', 'class-2');
      expect(result).toHaveLength(1);
      expect(result[0]?.class?.sectionCode).toBe('SEC-B');
    });
  });

  describe('getEnrollmentStatusBadgeClass & getEnrollmentStatusLabel', () => {
    it('returns correct CSS badge class for all statuses', () => {
      expect(getEnrollmentStatusBadgeClass(EnrollmentStatus.ENROLLED)).toBe(
        'admin-status-pill admin-status-pill--active',
      );
      expect(getEnrollmentStatusBadgeClass(EnrollmentStatus.COMPLETED)).toBe(
        'admin-status-pill admin-status-pill--archived',
      );
      expect(getEnrollmentStatusBadgeClass(EnrollmentStatus.WITHDRAWN)).toBe(
        'admin-status-pill admin-status-pill--deactivated',
      );
      expect(getEnrollmentStatusBadgeClass('unknown')).toBe('admin-status-pill');
    });

    it('returns human-readable labels for all statuses', () => {
      expect(getEnrollmentStatusLabel(EnrollmentStatus.ENROLLED)).toBe('Enrolled');
      expect(getEnrollmentStatusLabel(EnrollmentStatus.COMPLETED)).toBe('Completed');
      expect(getEnrollmentStatusLabel(EnrollmentStatus.WITHDRAWN)).toBe('Withdrawn');
    });
  });

  describe('formatEnrollmentDate', () => {
    it('formats ISO dates correctly', () => {
      const formatted = formatEnrollmentDate('2026-09-01T10:00:00.000Z');
      expect(formatted).not.toBe('—');
      expect(formatted).not.toBe('Date unavailable');
    });

    it('returns dash for undefined or empty string', () => {
      expect(formatEnrollmentDate(undefined)).toBe('—');
      expect(formatEnrollmentDate('')).toBe('—');
    });

    it('handles invalid date strings gracefully', () => {
      expect(formatEnrollmentDate('not-a-valid-date')).toBe('Date unavailable');
    });
  });

  describe('validateEnrollmentInput', () => {
    const mockClass: ClassDto = {
      id: 'class-1',
      courseId: 'course-1',
      termId: 'term-1',
      sectionCode: 'SEC-A',
      teacherId: 'teacher-1',
      capacity: 30,
      enrolledCount: 15,
      status: AcademicStatus.ACTIVE,
      createdAt: '2026-01-01',
    };

    it('rejects empty studentId and classId', () => {
      const res = validateEnrollmentInput('', '');
      expect(res.isValid).toBe(false);
      expect(res.errors.studentId).toBe('Student selection is required.');
      expect(res.errors.classId).toBe('Class section selection is required.');
    });

    it('passes when valid student and section with available capacity are selected', () => {
      const res = validateEnrollmentInput('student-1', 'class-1', mockClass);
      expect(res.isValid).toBe(true);
      expect(res.errors).toEqual({});
    });

    it('flags section when enrolledCount reaches capacity', () => {
      const fullClass: ClassDto = {
        ...mockClass,
        capacity: 30,
        enrolledCount: 30,
      };
      const res = validateEnrollmentInput('student-1', 'class-1', fullClass);
      expect(res.isValid).toBe(false);
      expect(res.errors.classId).toMatch(/full/i);
    });
  });

  describe('getEnrollmentErrorMessage', () => {
    function createAxiosError(status: number, message: string): AxiosError {
      return new AxiosError(
        message,
        'ERR_BAD_REQUEST',
        undefined,
        undefined,
        {
          data: { error: { message } },
          status,
          statusText: 'Error',
          headers: {},
          config: { headers: new AxiosHeaders() },
        },
      );
    }

    it('maps duplicate active enrollment conflict (409)', () => {
      const err = createAxiosError(409, 'Student is already actively enrolled in this class section');
      const msg = getEnrollmentErrorMessage(err);
      expect(msg).toBe('This student is already actively enrolled in this class section.');
    });

    it('maps capacity limit reached conflict (409)', () => {
      const err = createAxiosError(409, 'Class section is full. Capacity limit reached.');
      const msg = getEnrollmentErrorMessage(err);
      expect(msg).toBe('Enrollment failed: this class section has reached maximum capacity.');
    });

    it('maps already completed section conflict (409)', () => {
      const err = createAxiosError(409, 'Student has already completed this class section');
      const msg = getEnrollmentErrorMessage(err);
      expect(msg).toBe('This student has already completed this class section and cannot re-enroll.');
    });

    it('maps validation error for ineligible student (422)', () => {
      const err = createAxiosError(422, 'Student must be approved and active with an assigned institutional FID');
      const msg = getEnrollmentErrorMessage(err);
      expect(msg).toBe('Student must be an approved active account with an assigned institutional FID.');
    });

    it('handles standard Error objects and unexpected error types', () => {
      expect(getEnrollmentErrorMessage(new Error('Network disconnected'))).toBe('Network disconnected');
      expect(getEnrollmentErrorMessage(null)).toBe('An unexpected error occurred. Please try again.');
    });
  });
});
