import { describe, expect, it } from 'vitest';
import type { TeacherSummaryDto } from '@exam-system/shared';
import {
  UNIVERSITY_EMAIL_DOMAIN,
  filterTeachers,
  formatTeacherDate,
  getStatusBadgeClass,
  getStatusLabel,
  validateTeacherInput,
} from './teacherManagement.utils';

describe('teacherManagement utils', () => {
  describe('validateTeacherInput', () => {
    it('validates a correct teacher payload', () => {
      const result = validateTeacherInput({
        name: 'Dr. Chala Tadesse',
        email: `chala.t@${UNIVERSITY_EMAIL_DOMAIN}`,
        password: 'SecurePassword123!',
      });
      expect(result.isValid).toBe(true);
      expect(result.errors).toEqual({});
    });

    it('rejects an empty or whitespace name', () => {
      const result = validateTeacherInput({
        name: '   ',
        email: `valid@${UNIVERSITY_EMAIL_DOMAIN}`,
        password: 'ValidPassword123!',
      });
      expect(result.isValid).toBe(false);
      expect(result.errors.name).toBe('Full name is required.');
    });

    it('rejects a name that exceeds 120 characters', () => {
      const result = validateTeacherInput({
        name: 'A'.repeat(121),
        email: `valid@${UNIVERSITY_EMAIL_DOMAIN}`,
        password: 'ValidPassword123!',
      });
      expect(result.isValid).toBe(false);
      expect(result.errors.name).toBe('Full name must not exceed 120 characters.');
    });

    it('rejects non-university email domain', () => {
      const result = validateTeacherInput({
        name: 'Teacher Name',
        email: 'teacher@gmail.com',
        password: 'ValidPassword123!',
      });
      expect(result.isValid).toBe(false);
      expect(result.errors.email).toBe(
        `Use a university email address ending in @${UNIVERSITY_EMAIL_DOMAIN}`,
      );
    });

    it('rejects malformed email addresses', () => {
      const result = validateTeacherInput({
        name: 'Teacher Name',
        email: 'not-an-email',
        password: 'ValidPassword123!',
      });
      expect(result.isValid).toBe(false);
      expect(result.errors.email).toBe('Enter a valid email address.');
    });

    it('rejects passwords shorter than 12 characters', () => {
      const result = validateTeacherInput({
        name: 'Teacher Name',
        email: `teacher@${UNIVERSITY_EMAIL_DOMAIN}`,
        password: 'short',
      });
      expect(result.isValid).toBe(false);
      expect(result.errors.password).toBe('Password must be at least 12 characters long.');
    });

    it('rejects passwords exceeding 72 bytes', () => {
      const result = validateTeacherInput({
        name: 'Teacher Name',
        email: `teacher@${UNIVERSITY_EMAIL_DOMAIN}`,
        password: 'A'.repeat(73),
      });
      expect(result.isValid).toBe(false);
      expect(result.errors.password).toBe('Password is too long (maximum 72 bytes).');
    });
  });

  describe('filterTeachers', () => {
    const sampleTeachers: TeacherSummaryDto[] = [
      {
        id: 't1',
        name: 'Dr. Chala Tadesse',
        email: 'chala@ginirpolytechnic.edu.et',
        status: 'active',
        createdAt: '2026-10-01T10:00:00.000Z',
        assignedClassCount: 2,
      },
      {
        id: 't2',
        name: 'Amina Mohammed',
        email: 'amina@ginirpolytechnic.edu.et',
        status: 'locked',
        createdAt: '2026-10-02T10:00:00.000Z',
        assignedClassCount: 0,
      },
      {
        id: 't3',
        name: 'Kebede Worku',
        email: 'kebede@ginirpolytechnic.edu.et',
        status: 'deactivated',
        createdAt: '2026-10-03T10:00:00.000Z',
        assignedClassCount: 1,
      },
    ];

    it('returns all items when query is empty and status is all', () => {
      const filtered = filterTeachers(sampleTeachers, '', 'all');
      expect(filtered).toHaveLength(3);
    });

    it('filters by query matching name case-insensitively', () => {
      const filtered = filterTeachers(sampleTeachers, 'amina', 'all');
      expect(filtered).toHaveLength(1);
      expect(filtered[0]?.id).toBe('t2');
    });

    it('filters by query matching email', () => {
      const filtered = filterTeachers(sampleTeachers, 'kebede@', 'all');
      expect(filtered).toHaveLength(1);
      expect(filtered[0]?.id).toBe('t3');
    });

    it('filters by status', () => {
      const active = filterTeachers(sampleTeachers, '', 'active');
      expect(active).toHaveLength(1);
      expect(active[0]?.id).toBe('t1');

      const locked = filterTeachers(sampleTeachers, '', 'locked');
      expect(locked).toHaveLength(1);
      expect(locked[0]?.id).toBe('t2');
    });
  });

  describe('formatTeacherDate', () => {
    it('formats a valid ISO timestamp', () => {
      const formatted = formatTeacherDate('2026-10-15T12:00:00.000Z');
      expect(formatted).not.toBe('Date unavailable');
      expect(formatted).toContain('2026');
    });

    it('handles invalid date values gracefully', () => {
      expect(formatTeacherDate('invalid-date')).toBe('Date unavailable');
    });
  });

  describe('status styling and label helpers', () => {
    it('returns appropriate badge class names', () => {
      expect(getStatusBadgeClass('active')).toContain('admin-status-pill--active');
      expect(getStatusBadgeClass('locked')).toContain('admin-status-pill--locked');
      expect(getStatusBadgeClass('deactivated')).toContain('admin-status-pill--deactivated');
      expect(getStatusBadgeClass('unknown')).toBe('admin-status-pill');
    });

    it('returns clean status labels', () => {
      expect(getStatusLabel('active')).toBe('Active');
      expect(getStatusLabel('locked')).toBe('Locked');
      expect(getStatusLabel('deactivated')).toBe('Deactivated');
    });
  });
});
