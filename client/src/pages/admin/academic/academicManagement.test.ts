import { describe, expect, it } from 'vitest';
import { AcademicStatus, type AcademicTermDto, type CourseDto, type ClassDto } from '@exam-system/shared';
import {
  filterClassSections,
  filterCourses,
  filterTerms,
  formatTermDate,
  formatTermDateRange,
  getAcademicStatusBadgeClass,
  getAcademicStatusLabel,
  validateClassSectionInput,
  validateCourseInput,
  validateTermInput,
} from './academicManagement.utils';

describe('academicManagement utils', () => {
  describe('validateTermInput', () => {
    it('validates a correct academic term', () => {
      const result = validateTermInput({
        code: '2026-FALL',
        name: 'Fall Semester 2026',
        startDate: '2026-09-01',
        endDate: '2027-01-15',
      });
      expect(result.isValid).toBe(true);
      expect(result.errors).toEqual({});
    });

    it('rejects an empty code or name', () => {
      const result = validateTermInput({
        code: '   ',
        name: '',
        startDate: '2026-09-01',
        endDate: '2027-01-15',
      });
      expect(result.isValid).toBe(false);
      expect(result.errors.code).toBe('Term code is required.');
      expect(result.errors.name).toBe('Term name is required.');
    });

    it('rejects code exceeding 30 characters or name exceeding 120 characters', () => {
      const result = validateTermInput({
        code: 'A'.repeat(31),
        name: 'B'.repeat(121),
        startDate: '2026-09-01',
        endDate: '2027-01-15',
      });
      expect(result.isValid).toBe(false);
      expect(result.errors.code).toBe('Term code must not exceed 30 characters.');
      expect(result.errors.name).toBe('Term name must not exceed 120 characters.');
    });

    it('rejects missing start and end dates', () => {
      const result = validateTermInput({
        code: '2026-FALL',
        name: 'Fall Semester 2026',
        startDate: '',
        endDate: '',
      });
      expect(result.isValid).toBe(false);
      expect(result.errors.startDate).toBe('Start date is required.');
      expect(result.errors.endDate).toBe('End date is required.');
    });

    it('rejects when end date is before or equal to start date', () => {
      const result = validateTermInput({
        code: '2026-FALL',
        name: 'Fall Semester 2026',
        startDate: '2026-12-01',
        endDate: '2026-11-01',
      });
      expect(result.isValid).toBe(false);
      expect(result.errors.endDate).toBe('End date must be after start date.');
    });

    it('rejects invalid date string inputs', () => {
      const result = validateTermInput({
        code: '2026-FALL',
        name: 'Fall Semester 2026',
        startDate: 'invalid-date',
        endDate: 'not-a-date',
      });
      expect(result.isValid).toBe(false);
      expect(result.errors.startDate).toBe('Invalid start date format.');
      expect(result.errors.endDate).toBe('Invalid end date format.');
    });
  });

  describe('validateCourseInput', () => {
    it('validates a correct course input', () => {
      const result = validateCourseInput({
        code: 'CS101',
        title: 'Introduction to Computer Science',
        department: 'Computer Science',
        creditHours: 3,
      });
      expect(result.isValid).toBe(true);
      expect(result.errors).toEqual({});
    });

    it('rejects missing code, title, and department', () => {
      const result = validateCourseInput({
        code: '  ',
        title: '',
        department: '   ',
        creditHours: 3,
      });
      expect(result.isValid).toBe(false);
      expect(result.errors.code).toBe('Course code is required.');
      expect(result.errors.title).toBe('Course title is required.');
      expect(result.errors.department).toBe('Department is required.');
    });

    it('rejects fields exceeding maximum lengths', () => {
      const result = validateCourseInput({
        code: 'A'.repeat(31),
        title: 'B'.repeat(151),
        department: 'C'.repeat(101),
        creditHours: 3,
      });
      expect(result.isValid).toBe(false);
      expect(result.errors.code).toBe('Course code must not exceed 30 characters.');
      expect(result.errors.title).toBe('Course title must not exceed 150 characters.');
      expect(result.errors.department).toBe('Department must not exceed 100 characters.');
    });

    it('validates credit hours bounds and integer requirements', () => {
      expect(
        validateCourseInput({
          code: 'CS101',
          title: 'Intro',
          department: 'CS',
          creditHours: 0,
        }).errors.creditHours,
      ).toBe('Credit hours must be an integer between 1 and 12.');

      expect(
        validateCourseInput({
          code: 'CS101',
          title: 'Intro',
          department: 'CS',
          creditHours: 13,
        }).errors.creditHours,
      ).toBe('Credit hours must be an integer between 1 and 12.');

      expect(
        validateCourseInput({
          code: 'CS101',
          title: 'Intro',
          department: 'CS',
          creditHours: 3.5,
        }).errors.creditHours,
      ).toBe('Credit hours must be an integer between 1 and 12.');

      expect(
        validateCourseInput({
          code: 'CS101',
          title: 'Intro',
          department: 'CS',
          creditHours: '',
        }).errors.creditHours,
      ).toBe('Credit hours is required.');
    });
  });

  describe('filterCourses', () => {
    const sampleCourses: CourseDto[] = [
      {
        id: 'c1',
        code: 'CS101',
        title: 'Intro to CS',
        department: 'Computer Science',
        creditHours: 3,
        status: 'active',
        createdAt: '2026-10-01T00:00:00.000Z',
      },
      {
        id: 'c2',
        code: 'ENG201',
        title: 'Technical Writing',
        department: 'Humanities',
        creditHours: 2,
        status: 'active',
        createdAt: '2026-10-02T00:00:00.000Z',
      },
      {
        id: 'c3',
        code: 'MATH101',
        title: 'Calculus I',
        department: 'Mathematics',
        creditHours: 4,
        status: 'archived',
        createdAt: '2026-10-03T00:00:00.000Z',
      },
    ];

    it('returns all items when filters are empty or all', () => {
      const result = filterCourses(sampleCourses, '', 'all', 'all');
      expect(result).toHaveLength(3);
    });

    it('filters by query matching code or title case-insensitively', () => {
      const byCode = filterCourses(sampleCourses, 'cs101', 'all', 'all');
      expect(byCode).toHaveLength(1);
      expect(byCode[0]?.id).toBe('c1');

      const byTitle = filterCourses(sampleCourses, 'technical', 'all', 'all');
      expect(byTitle).toHaveLength(1);
      expect(byTitle[0]?.id).toBe('c2');
    });

    it('filters by department', () => {
      const byDept = filterCourses(sampleCourses, '', 'all', 'Mathematics');
      expect(byDept).toHaveLength(1);
      expect(byDept[0]?.id).toBe('c3');
    });

    it('filters by status', () => {
      const active = filterCourses(sampleCourses, '', 'active', 'all');
      expect(active).toHaveLength(2);

      const archived = filterCourses(sampleCourses, '', 'archived', 'all');
      expect(archived).toHaveLength(1);
      expect(archived[0]?.id).toBe('c3');
    });
  });

  describe('filterTerms', () => {
    const sampleTerms: AcademicTermDto[] = [
      {
        id: 't1',
        code: '2026-FALL',
        name: 'Fall 2026',
        startDate: '2026-09-01T00:00:00.000Z',
        endDate: '2027-01-15T00:00:00.000Z',
        isCurrent: true,
        status: 'active',
        createdAt: '2026-10-01T00:00:00.000Z',
      },
      {
        id: 't2',
        code: '2027-SPRING',
        name: 'Spring 2027',
        startDate: '2027-02-01T00:00:00.000Z',
        endDate: '2027-06-30T00:00:00.000Z',
        isCurrent: false,
        status: 'active',
        createdAt: '2026-10-02T00:00:00.000Z',
      },
      {
        id: 't3',
        code: '2025-FALL',
        name: 'Fall 2025',
        startDate: '2025-09-01T00:00:00.000Z',
        endDate: '2026-01-15T00:00:00.000Z',
        isCurrent: false,
        status: 'archived',
        createdAt: '2025-10-01T00:00:00.000Z',
      },
    ];

    it('filters terms by query matching code or name', () => {
      const byCode = filterTerms(sampleTerms, '2027', 'all');
      expect(byCode).toHaveLength(1);
      expect(byCode[0]?.id).toBe('t2');

      const byName = filterTerms(sampleTerms, 'spring', 'all');
      expect(byName).toHaveLength(1);
      expect(byName[0]?.id).toBe('t2');
    });

    it('filters terms by status', () => {
      const active = filterTerms(sampleTerms, '', 'active');
      expect(active).toHaveLength(2);

      const archived = filterTerms(sampleTerms, '', 'archived');
      expect(archived).toHaveLength(1);
      expect(archived[0]?.id).toBe('t3');
    });
  });

  describe('date and status formatting', () => {
    it('formats single dates cleanly in UTC and handles invalid date', () => {
      const formatted = formatTermDate('2026-09-01T00:00:00.000Z');
      expect(formatted).toBe('Sep 1, 2026');
      expect(formatTermDate('invalid')).toBe('Date unavailable');
    });

    it('formats a date range cleanly in UTC', () => {
      const range = formatTermDateRange('2026-09-01T00:00:00.000Z', '2027-01-15T00:00:00.000Z');
      expect(range).toBe('Sep 1, 2026 – Jan 15, 2027');
    });

    it('handles invalid dates in date range', () => {
      expect(formatTermDateRange('invalid', '2027-01-15')).toBe('Dates unavailable');
    });

    it('returns appropriate badge classes and labels for academic status', () => {
      expect(getAcademicStatusBadgeClass('active')).toContain('admin-status-pill--active');
      expect(getAcademicStatusBadgeClass('archived')).toContain('admin-status-pill--archived');
      expect(getAcademicStatusLabel('active')).toBe('Active');
      expect(getAcademicStatusLabel('archived')).toBe('Archived');
    });
  });

  describe('validateClassSectionInput', () => {
    it('validates a valid class section input', () => {
      const res = validateClassSectionInput({
        courseId: 'c1',
        termId: 't1',
        sectionCode: 'SEC-A',
        teacherId: 'u1',
        capacity: 45,
      });
      expect(res.isValid).toBe(true);
      expect(res.errors).toEqual({});
    });

    it('rejects missing course, term, sectionCode, and teacherId', () => {
      const res = validateClassSectionInput({
        courseId: '',
        termId: '',
        sectionCode: '   ',
        teacherId: '',
        capacity: '',
      });
      expect(res.isValid).toBe(false);
      expect(res.errors.courseId).toBe('Course selection is required.');
      expect(res.errors.termId).toBe('Academic term selection is required.');
      expect(res.errors.sectionCode).toBe('Section code is required.');
      expect(res.errors.teacherId).toBe('Instructor assignment is required.');
      expect(res.errors.capacity).toBe('Capacity is required.');
    });

    it('rejects capacity that is non-integer, zero, negative, or lower than enrolledCount', () => {
      const zeroCap = validateClassSectionInput({
        courseId: 'c1',
        termId: 't1',
        sectionCode: 'SEC-A',
        teacherId: 'u1',
        capacity: 0,
      });
      expect(zeroCap.isValid).toBe(false);
      expect(zeroCap.errors.capacity).toBe('Capacity must be a positive integer.');

      const floatCap = validateClassSectionInput({
        courseId: 'c1',
        termId: 't1',
        sectionCode: 'SEC-A',
        teacherId: 'u1',
        capacity: 12.5,
      });
      expect(floatCap.isValid).toBe(false);
      expect(floatCap.errors.capacity).toBe('Capacity must be a positive integer.');

      const belowEnrolled = validateClassSectionInput(
        {
          courseId: 'c1',
          termId: 't1',
          sectionCode: 'SEC-A',
          teacherId: 'u1',
          capacity: 15,
        },
        20,
      );
      expect(belowEnrolled.isValid).toBe(false);
      expect(belowEnrolled.errors.capacity).toBe(
        'Capacity cannot be lower than currently enrolled students (20).',
      );
    });

    it('allows unbounded positive capacity above 500', () => {
      const res = validateClassSectionInput({
        courseId: 'c1',
        termId: 't1',
        sectionCode: 'AUD-1',
        teacherId: 'u1',
        capacity: 850,
      });
      expect(res.isValid).toBe(true);
      expect(res.errors).toEqual({});
    });
  });

  describe('filterClassSections', () => {
    const sampleClasses: ClassDto[] = [
      {
        id: 'cls1',
        courseId: 'c1',
        termId: 't1',
        sectionCode: 'SEC-A',
        teacherId: 'u1',
        capacity: 40,
        status: AcademicStatus.ACTIVE,
        createdAt: '2026-01-01',
        course: { id: 'c1', code: 'CS101', title: 'Intro to CS', department: 'CS' },
        term: { id: 't1', code: '2026-F', name: 'Fall 2026' },
        teacher: { id: 'u1', name: 'Dr. Abebe', email: 'abebe@uni.edu' },
      },
      {
        id: 'cls2',
        courseId: 'c2',
        termId: 't2',
        sectionCode: 'SEC-B',
        teacherId: 'u2',
        capacity: 60,
        status: AcademicStatus.ARCHIVED,
        createdAt: '2026-01-02',
        course: { id: 'c2', code: 'MATH201', title: 'Calculus II', department: 'Math' },
        term: { id: 't2', code: '2027-S', name: 'Spring 2027' },
        teacher: { id: 'u2', name: 'Prof. Chala', email: 'chala@uni.edu' },
      },
    ];

    it('filters class sections by search query across course code, title, section, teacher, and term', () => {
      expect(filterClassSections(sampleClasses, 'cs101')).toHaveLength(1);
      expect(filterClassSections(sampleClasses, 'calculus')).toHaveLength(1);
      expect(filterClassSections(sampleClasses, 'sec-b')).toHaveLength(1);
      expect(filterClassSections(sampleClasses, 'abebe')).toHaveLength(1);
      expect(filterClassSections(sampleClasses, 'spring')).toHaveLength(1);
      expect(filterClassSections(sampleClasses, 'nonexistent')).toHaveLength(0);
    });

    it('filters class sections by term, course, and status filters', () => {
      expect(filterClassSections(sampleClasses, '', 't1', 'all', 'all')).toHaveLength(1);
      expect(filterClassSections(sampleClasses, '', 'all', 'c2', 'all')).toHaveLength(1);
      expect(filterClassSections(sampleClasses, '', 'all', 'all', 'active')).toHaveLength(1);
      expect(filterClassSections(sampleClasses, '', 'all', 'all', 'archived')).toHaveLength(1);
    });
  });
});
