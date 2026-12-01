import { describe, expect, it } from 'vitest';
import {
  QuestionBankItemStatus,
  QuestionDifficulty,
  QuestionType,
  type QuestionBankItemDto,
} from '@exam-system/shared';
import {
  buildAdminQuestionBankQueryParams,
  calculateAdminQuestionBankMetrics,
  computeQuestionBankPaginationRange,
  formatAdminQuestionActionFeedback,
  formatQuestionAuditInfo,
  getAdminQuestionStatusBadgeClass,
  getAdminQuestionStatusLabel,
} from '../adminQuestionBank.utils';

describe('adminQuestionBank.utils', () => {
  const sampleItems: QuestionBankItemDto[] = [
    {
      id: 'qb-101',
      courseId: 'course-alpha',
      courseCode: 'CS101',
      courseTitle: 'Intro CS',
      authorTeacherId: 'teacher-alpha',
      authorName: 'Dr. Turing',
      lastModifiedBy: 'admin-1',
      lastModifiedByName: 'Admin Sarah',
      type: QuestionType.MCQ_SINGLE,
      prompt: 'What is a boolean?',
      options: [
        { id: 'opt-1', text: 'True or False' },
        { id: 'opt-2', text: 'Number' },
      ],
      correctAnswer: 'opt-1',
      defaultPoints: 1,
      difficulty: QuestionDifficulty.EASY,
      tags: ['intro', 'types'],
      status: QuestionBankItemStatus.ACTIVE,
      version: 2,
      usageCount: 4,
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-03T00:00:00.000Z',
    },
    {
      id: 'qb-102',
      courseId: 'course-alpha',
      courseCode: 'CS101',
      courseTitle: 'Intro CS',
      authorTeacherId: 'teacher-alpha',
      authorName: 'Dr. Turing',
      type: QuestionType.TRUE_FALSE,
      prompt: 'Is 0 == false in JS loose equality?',
      correctAnswer: true,
      defaultPoints: 1,
      difficulty: QuestionDifficulty.MEDIUM,
      tags: ['javascript'],
      status: QuestionBankItemStatus.ACTIVE,
      version: 1,
      usageCount: 1,
      createdAt: '2026-11-02T00:00:00.000Z',
      updatedAt: '2026-11-02T00:00:00.000Z',
    },
    {
      id: 'qb-103',
      courseId: 'course-beta',
      courseCode: 'CS301',
      courseTitle: 'Operating Systems',
      authorTeacherId: 'teacher-beta',
      authorName: 'Dr. Dijkstra',
      type: QuestionType.ESSAY,
      prompt: 'Describe Peterson algorithm for mutual exclusion.',
      correctAnswer: 'Rubric: flags and turn variable analysis.',
      defaultPoints: 8,
      difficulty: QuestionDifficulty.HARD,
      tags: ['concurrency', 'os'],
      status: QuestionBankItemStatus.ARCHIVED,
      version: 3,
      usageCount: 0,
      createdAt: '2026-10-20T00:00:00.000Z',
      updatedAt: '2026-11-04T00:00:00.000Z',
    },
  ];

  describe('buildAdminQuestionBankQueryParams', () => {
    it('sets default bounded pagination (page 1, limit 20)', () => {
      const params = buildAdminQuestionBankQueryParams({});
      expect(params.page).toBe('1');
      expect(params.limit).toBe('20');
      expect(Object.keys(params)).toEqual(['page', 'limit']);
    });

    it('bounds invalid page numbers to at least 1', () => {
      const params = buildAdminQuestionBankQueryParams({ page: -5 });
      expect(params.page).toBe('1');

      const zeroPage = buildAdminQuestionBankQueryParams({ page: 0 });
      expect(zeroPage.page).toBe('1');
    });

    it('bounds limit between 1 and 100', () => {
      const highLimit = buildAdminQuestionBankQueryParams({ limit: 500 });
      expect(highLimit.limit).toBe('100');

      const lowLimit = buildAdminQuestionBankQueryParams({ limit: 0 });
      expect(lowLimit.limit).toBe('1');
    });

    it('ignores "all" or empty string filter values', () => {
      const params = buildAdminQuestionBankQueryParams({
        courseId: 'all',
        statusFilter: 'all',
        typeFilter: 'all',
        difficultyFilter: 'all',
        tag: 'all',
        searchQuery: '   ',
      });
      expect(params.courseId).toBeUndefined();
      expect(params.status).toBeUndefined();
      expect(params.type).toBeUndefined();
      expect(params.difficulty).toBeUndefined();
      expect(params.tag).toBeUndefined();
      expect(params.search).toBeUndefined();
    });

    it('serializes valid filters and trims text', () => {
      const params = buildAdminQuestionBankQueryParams({
        courseId: 'course-123',
        statusFilter: QuestionBankItemStatus.ACTIVE,
        typeFilter: QuestionType.MCQ_SINGLE,
        difficultyFilter: QuestionDifficulty.HARD,
        tag: '  Algorithms  ',
        searchQuery: '  Deadlock detection  ',
        page: 2,
        limit: 25,
      });

      expect(params.courseId).toBe('course-123');
      expect(params.status).toBe('ACTIVE');
      expect(params.type).toBe('MCQ_SINGLE');
      expect(params.difficulty).toBe(QuestionDifficulty.HARD);
      expect(params.tag).toBe('algorithms');
      expect(params.search).toBe('Deadlock detection');
      expect(params.page).toBe('2');
      expect(params.limit).toBe('25');
    });

    it('truncates search query exceeding 100 characters', () => {
      const longQuery = 'x'.repeat(150);
      const params = buildAdminQuestionBankQueryParams({ searchQuery: longQuery });
      expect(params.search).toBe('x'.repeat(100));
      expect(params.search?.length).toBe(100);
    });
  });

  describe('computeQuestionBankPaginationRange', () => {
    it('returns 0 for both start and end when total is 0', () => {
      expect(computeQuestionBankPaginationRange(1, 20, 0)).toEqual({ start: 0, end: 0 });
    });

    it('computes correct boundaries for first page with full page', () => {
      expect(computeQuestionBankPaginationRange(1, 20, 50)).toEqual({ start: 1, end: 20 });
    });

    it('computes correct boundaries for partial final page', () => {
      expect(computeQuestionBankPaginationRange(3, 20, 45)).toEqual({ start: 41, end: 45 });
    });

    it('handles total items smaller than page size', () => {
      expect(computeQuestionBankPaginationRange(1, 20, 7)).toEqual({ start: 1, end: 7 });
    });
  });

  describe('calculateAdminQuestionBankMetrics', () => {
    it('aggregates counts, unique courses, authors, and total usage accurately', () => {
      const metrics = calculateAdminQuestionBankMetrics(sampleItems);
      expect(metrics.pageCount).toBe(3);
      expect(metrics.activeCount).toBe(2);
      expect(metrics.archivedCount).toBe(1);
      expect(metrics.uniqueCourses).toBe(2); // course-alpha and course-beta
      expect(metrics.uniqueAuthors).toBe(2); // teacher-alpha and teacher-beta
      expect(metrics.totalUsage).toBe(5); // 4 + 1 + 0
    });

    it('handles empty collection gracefully', () => {
      const metrics = calculateAdminQuestionBankMetrics([]);
      expect(metrics.pageCount).toBe(0);
      expect(metrics.activeCount).toBe(0);
      expect(metrics.archivedCount).toBe(0);
      expect(metrics.uniqueCourses).toBe(0);
      expect(metrics.uniqueAuthors).toBe(0);
      expect(metrics.totalUsage).toBe(0);
    });
  });

  describe('formatQuestionAuditInfo', () => {
    it('formats audit info with modifier and plural usage', () => {
      const info = formatQuestionAuditInfo(sampleItems[0]!);
      expect(info.authorDisplay).toBe('Dr. Turing');
      expect(info.modifierDisplay).toBe('Modified by Admin Sarah');
      expect(info.versionDisplay).toBe('v2');
      expect(info.usageDisplay).toBe('Used in 4 examinations');
    });

    it('formats unmodified item and singular usage', () => {
      const info = formatQuestionAuditInfo(sampleItems[1]!);
      expect(info.authorDisplay).toBe('Dr. Turing');
      expect(info.modifierDisplay).toBe('Original version');
      expect(info.versionDisplay).toBe('v1');
      expect(info.usageDisplay).toBe('Used in 1 examination');
    });

    it('formats unused item and fallback author', () => {
      const modifiedItem = { ...sampleItems[2]!, authorName: undefined };
      const info = formatQuestionAuditInfo(modifiedItem);
      expect(info.authorDisplay).toBe('Faculty Member');
      expect(info.usageDisplay).toBe('Unused in examinations');
    });
  });

  describe('Admin status badges and labels', () => {
    it('returns admin-specific status pill classes', () => {
      expect(getAdminQuestionStatusBadgeClass(QuestionBankItemStatus.ACTIVE)).toBe(
        'admin-status-pill admin-status-pill--active',
      );
      expect(getAdminQuestionStatusBadgeClass(QuestionBankItemStatus.ARCHIVED)).toBe(
        'admin-status-pill admin-status-pill--archived',
      );
      expect(getAdminQuestionStatusBadgeClass('OTHER')).toBe('admin-status-pill');
    });

    it('returns human-readable labels', () => {
      expect(getAdminQuestionStatusLabel(QuestionBankItemStatus.ACTIVE)).toBe('Active');
      expect(getAdminQuestionStatusLabel(QuestionBankItemStatus.ARCHIVED)).toBe('Archived');
      expect(getAdminQuestionStatusLabel('DRAFT')).toBe('DRAFT');
    });
  });

  describe('formatAdminQuestionActionFeedback', () => {
    it('formats deletion feedback distinguishing permanent removal from archival', () => {
      const permanentDelete = formatAdminQuestionActionFeedback({ action: 'delete' });
      expect(permanentDelete).toBe('Question permanently deleted from the institution question bank.');

      const archivedDelete = formatAdminQuestionActionFeedback({
        action: 'delete',
        isArchived: true,
      });
      expect(archivedDelete).toContain('historical examination references and was archived');
    });

    it('formats archive and update feedbacks with custom message fallbacks', () => {
      const customMsg = 'Custom archive confirmation';
      expect(
        formatAdminQuestionActionFeedback({ action: 'archive', message: customMsg }),
      ).toBe(customMsg);

      expect(formatAdminQuestionActionFeedback({ action: 'archive' })).toBe(
        'Question successfully archived.',
      );

      expect(formatAdminQuestionActionFeedback({ action: 'update' })).toBe(
        'Question updated successfully.',
      );
    });
  });
});
