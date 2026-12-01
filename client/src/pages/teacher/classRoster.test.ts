import { describe, expect, it } from 'vitest';
import { AxiosError, AxiosHeaders } from 'axios';
import { EnrollmentStatus, type EnrollmentDto } from '@exam-system/shared';
import {
  calculateRosterMetrics,
  filterRoster,
  formatRosterDate,
  getRosterErrorMessage,
  getRosterStatusBadgeClass,
  getRosterStatusLabel,
} from './classRoster.utils';

describe('classRoster utils', () => {
  const sampleEnrollments: EnrollmentDto[] = [
    {
      id: 'enr-1',
      classId: 'class-1',
      studentId: 'student-1',
      status: EnrollmentStatus.ENROLLED,
      enrolledAt: '2026-10-25T10:00:00.000Z',
      student: {
        id: 'student-1',
        name: 'Abebe Bikila',
        email: 'abikila@ginirpolytechnic.edu.et',
        studentFid: 'FID-2026-000001',
      },
    },
    {
      id: 'enr-2',
      classId: 'class-1',
      studentId: 'student-2',
      status: EnrollmentStatus.WITHDRAWN,
      enrolledAt: '2026-10-20T08:30:00.000Z',
      withdrawnAt: '2026-10-26T14:00:00.000Z',
      student: {
        id: 'student-2',
        name: 'Derartu Tulu',
        email: 'dtulu@ginirpolytechnic.edu.et',
        studentFid: 'FID-2026-000002',
      },
    },
    {
      id: 'enr-3',
      classId: 'class-1',
      studentId: 'student-3',
      status: EnrollmentStatus.COMPLETED,
      enrolledAt: '2026-10-15T09:00:00.000Z',
      completedAt: '2026-10-27T16:00:00.000Z',
      student: {
        id: 'student-3',
        name: 'Kenenisa Bekele',
        email: 'kbekele@ginirpolytechnic.edu.et',
        studentFid: 'FID-2026-000003',
      },
    },
  ];

  describe('calculateRosterMetrics', () => {
    it('accurately aggregates roster metrics', () => {
      const metrics = calculateRosterMetrics(sampleEnrollments);
      expect(metrics.total).toBe(3);
      expect(metrics.enrolled).toBe(1);
      expect(metrics.withdrawn).toBe(1);
      expect(metrics.completed).toBe(1);
    });

    it('returns zeroes for empty roster', () => {
      const metrics = calculateRosterMetrics([]);
      expect(metrics).toEqual({
        total: 0,
        enrolled: 0,
        withdrawn: 0,
        completed: 0,
      });
    });
  });

  describe('filterRoster', () => {
    it('returns all items when search query is empty and status is all', () => {
      expect(filterRoster(sampleEnrollments, '', 'all')).toHaveLength(3);
      expect(filterRoster(sampleEnrollments, '   ')).toHaveLength(3);
    });

    it('filters by student name (case-insensitive substring)', () => {
      const result = filterRoster(sampleEnrollments, 'abebe');
      expect(result).toHaveLength(1);
      expect(result[0]?.student?.name).toBe('Abebe Bikila');
    });

    it('filters by student email', () => {
      const result = filterRoster(sampleEnrollments, 'dtulu@');
      expect(result).toHaveLength(1);
      expect(result[0]?.student?.email).toBe('dtulu@ginirpolytechnic.edu.et');
    });

    it('filters by student Institutional FID', () => {
      const result = filterRoster(sampleEnrollments, 'FID-2026-000003');
      expect(result).toHaveLength(1);
      expect(result[0]?.student?.name).toBe('Kenenisa Bekele');
    });

    it('filters by enrollment status', () => {
      const enrolled = filterRoster(sampleEnrollments, '', EnrollmentStatus.ENROLLED);
      expect(enrolled).toHaveLength(1);
      expect(enrolled[0]?.id).toBe('enr-1');

      const withdrawn = filterRoster(sampleEnrollments, '', EnrollmentStatus.WITHDRAWN);
      expect(withdrawn).toHaveLength(1);
      expect(withdrawn[0]?.id).toBe('enr-2');

      const completed = filterRoster(sampleEnrollments, '', EnrollmentStatus.COMPLETED);
      expect(completed).toHaveLength(1);
      expect(completed[0]?.id).toBe('enr-3');
    });

    it('combines search query and status filter correctly', () => {
      const match = filterRoster(sampleEnrollments, 'bekele', EnrollmentStatus.COMPLETED);
      expect(match).toHaveLength(1);

      const noMatch = filterRoster(sampleEnrollments, 'bekele', EnrollmentStatus.ENROLLED);
      expect(noMatch).toHaveLength(0);
    });
  });

  describe('formatRosterDate', () => {
    it('formats ISO dates accurately', () => {
      const formatted = formatRosterDate('2026-10-25T10:00:00.000Z');
      expect(formatted).toMatch(/Oct(ober)? 25, 2026/);
    });

    it('handles undefined and invalid dates gracefully', () => {
      expect(formatRosterDate(undefined)).toBe('—');
      expect(formatRosterDate('')).toBe('—');
      expect(formatRosterDate('invalid-date-string')).toBe('Date unavailable');
    });
  });

  describe('getRosterStatusBadgeClass and getRosterStatusLabel', () => {
    it('returns appropriate badge classes for each status', () => {
      expect(getRosterStatusBadgeClass(EnrollmentStatus.ENROLLED)).toContain('teacher-status-pill--active');
      expect(getRosterStatusBadgeClass(EnrollmentStatus.WITHDRAWN)).toContain('teacher-status-pill--withdrawn');
      expect(getRosterStatusBadgeClass(EnrollmentStatus.COMPLETED)).toContain('teacher-status-pill--archived');
      expect(getRosterStatusBadgeClass('unknown')).toBe('teacher-status-pill');
    });

    it('returns human-readable labels for each status', () => {
      expect(getRosterStatusLabel(EnrollmentStatus.ENROLLED)).toBe('Enrolled');
      expect(getRosterStatusLabel(EnrollmentStatus.WITHDRAWN)).toBe('Withdrawn');
      expect(getRosterStatusLabel(EnrollmentStatus.COMPLETED)).toBe('Completed');
      expect(getRosterStatusLabel('other')).toBe('other');
    });
  });

  describe('getRosterErrorMessage', () => {
    function createAxiosError(status: number, message: string) {
      return new AxiosError(
        'Request failed',
        'ERR_BAD_REQUEST',
        { headers: new AxiosHeaders() },
        {},
        {
          data: { error: { message } },
          status,
          statusText: status === 403 ? 'Forbidden' : 'Not Found',
          headers: {},
          config: { headers: new AxiosHeaders() },
        },
      );
    }

    it('handles 403 Forbidden errors', () => {
      const error = createAxiosError(
        403,
        'You are not authorized to view the roster for this class section',
      );
      expect(getRosterErrorMessage(error)).toBe(
        'You are not authorized to view the roster for this class section',
      );
    });

    it('handles 404 Not Found errors', () => {
      const error = createAxiosError(404, 'Class section not found');
      expect(getRosterErrorMessage(error)).toBe(
        'Class section not found or no longer available.',
      );
    });

    it('handles standard Error instances and unknown errors', () => {
      expect(getRosterErrorMessage(new Error('Network disconnected'))).toBe('Network disconnected');
      expect(getRosterErrorMessage('string error')).toBe(
        'Failed to load class roster. Please check your connection and try again.',
      );
    });
  });
});
