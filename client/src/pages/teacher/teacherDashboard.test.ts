import { describe, expect, it } from 'vitest';
import { AcademicStatus, type ClassDto } from '@exam-system/shared';
import {
  filterTeacherClasses,
  formatCreditHours,
  formatOccupancy,
  formatSectionCapacity,
  formatTeacherRole,
  getTeacherInitials,
  getTeacherStatusLabel,
} from './teacherDashboard.utils';

describe('teacherDashboard utils', () => {
  describe('getTeacherInitials', () => {
    it('returns T for empty or missing names', () => {
      expect(getTeacherInitials()).toBe('T');
      expect(getTeacherInitials('')).toBe('T');
      expect(getTeacherInitials('   ')).toBe('T');
    });

    it('returns single letter for single-word names', () => {
      expect(getTeacherInitials('Alemayehu')).toBe('A');
      expect(getTeacherInitials('john')).toBe('J');
    });

    it('returns first and last initials for multi-word names', () => {
      expect(getTeacherInitials('Alemayehu Tadesse')).toBe('AT');
      expect(getTeacherInitials('Dr. John Smith')).toBe('DS');
      expect(getTeacherInitials('  Sara   Kebede  ')).toBe('SK');
    });
  });

  describe('formatTeacherRole', () => {
    it('formats teacher role as Faculty Member', () => {
      expect(formatTeacherRole('teacher')).toBe('Faculty Member');
      expect(formatTeacherRole('TEACHER')).toBe('Faculty Member');
    });

    it('formats admin and student roles appropriately', () => {
      expect(formatTeacherRole('admin')).toBe('Administrator');
      expect(formatTeacherRole('student')).toBe('Student');
    });

    it('falls back gracefully when missing or unexpected', () => {
      expect(formatTeacherRole()).toBe('Faculty Member');
      expect(formatTeacherRole('instructor')).toBe('Instructor');
    });
  });

  describe('getTeacherStatusLabel', () => {
    it('returns verified faculty status string', () => {
      expect(getTeacherStatusLabel('teacher')).toBe('Verified Faculty Member');
      expect(getTeacherStatusLabel()).toBe('Active Faculty');
    });
  });

  describe('filterTeacherClasses', () => {
    const sampleClasses: ClassDto[] = [
      {
        id: 'c1',
        courseId: 'course-1',
        termId: 'term-1',
        sectionCode: 'SEC-A',
        teacherId: 'teacher-1',
        capacity: 45,
        status: AcademicStatus.ACTIVE,
        createdAt: '2026-10-28T00:00:00.000Z',
        course: {
          id: 'course-1',
          code: 'CS101',
          title: 'Introduction to Programming',
          department: 'Computer Science',
          creditHours: 3,
        },
        term: {
          id: 'term-1',
          code: '2026-FALL',
          name: 'Fall 2026',
          isCurrent: true,
        },
      },
      {
        id: 'c2',
        courseId: 'course-2',
        termId: 'term-1',
        sectionCode: 'SEC-B',
        teacherId: 'teacher-1',
        capacity: 50,
        status: AcademicStatus.ACTIVE,
        createdAt: '2026-10-28T00:00:00.000Z',
        course: {
          id: 'course-2',
          code: 'MATH201',
          title: 'Calculus II',
          department: 'Mathematics',
          creditHours: 4,
        },
        term: {
          id: 'term-1',
          code: '2026-FALL',
          name: 'Fall 2026',
          isCurrent: true,
        },
      },
    ];

    it('returns all items when query is empty', () => {
      expect(filterTeacherClasses(sampleClasses, '')).toHaveLength(2);
      expect(filterTeacherClasses(sampleClasses, '   ')).toHaveLength(2);
    });

    it('filters classes by course code or title', () => {
      const byCode = filterTeacherClasses(sampleClasses, 'CS101');
      expect(byCode).toHaveLength(1);
      expect(byCode[0]?.sectionCode).toBe('SEC-A');

      const byTitle = filterTeacherClasses(sampleClasses, 'calculus');
      expect(byTitle).toHaveLength(1);
      expect(byTitle[0]?.course?.code).toBe('MATH201');
    });

    it('filters classes by section code, department, or term name', () => {
      expect(filterTeacherClasses(sampleClasses, 'SEC-B')).toHaveLength(1);
      expect(filterTeacherClasses(sampleClasses, 'Mathematics')).toHaveLength(1);
      expect(filterTeacherClasses(sampleClasses, 'Fall 2026')).toHaveLength(2);
    });
  });

  describe('formatCreditHours and formatSectionCapacity', () => {
    it('formats credit hours correctly', () => {
      expect(formatCreditHours(3)).toBe('3 cr');
      expect(formatCreditHours()).toBe('—');
      expect(formatCreditHours(NaN)).toBe('—');
    });

    it('formats section capacity correctly', () => {
      expect(formatSectionCapacity(45)).toBe('45 students');
      expect(formatSectionCapacity()).toBe('—');
      expect(formatSectionCapacity(NaN)).toBe('—');
    });

    it('formats occupancy correctly with enrolled and capacity', () => {
      expect(formatOccupancy(18, 30)).toBe('18 / 30 enrolled');
      expect(formatOccupancy(0, 45)).toBe('0 / 45 enrolled');
      expect(formatOccupancy(undefined, 30)).toBe('0 / 30 enrolled');
      expect(formatOccupancy(12, undefined)).toBe('12 enrolled');
      expect(formatOccupancy(NaN, NaN)).toBe('0 enrolled');
    });
  });
});
