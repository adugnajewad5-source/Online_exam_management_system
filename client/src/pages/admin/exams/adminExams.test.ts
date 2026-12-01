import { describe, expect, it } from 'vitest';
import {
  ExamStatus,
  ExamType,
  ShowCorrectAnswers,
  type AdminExamSummaryDto,
} from '@exam-system/shared';
import {
  buildOversightQueryParams,
  calculatePageMetrics,
  computePaginationRange,
  formatExamDate,
  formatExamDuration,
  getAllowedStatusTransitions,
  getExamStatusBadgeClass,
  getExamStatusLabel,
  getExamTypeLabel,
  validateStatusOverrideReason,
} from './adminExams.utils';

describe('adminExams.utils', () => {
  describe('getExamStatusBadgeClass', () => {
    it('returns expected CSS classes for all exam statuses', () => {
      expect(getExamStatusBadgeClass(ExamStatus.DRAFT)).toBe('admin-status-pill');
      expect(getExamStatusBadgeClass(ExamStatus.SCHEDULED)).toBe(
        'admin-status-pill admin-status-pill--locked',
      );
      expect(getExamStatusBadgeClass(ExamStatus.ACTIVE)).toBe(
        'admin-status-pill admin-status-pill--active',
      );
      expect(getExamStatusBadgeClass(ExamStatus.CLOSED)).toBe(
        'admin-status-pill admin-status-pill--archived',
      );
      expect(getExamStatusBadgeClass(ExamStatus.GRADING_COMPLETE)).toBe(
        'admin-status-pill admin-status-pill--active',
      );
      expect(getExamStatusBadgeClass(ExamStatus.PUBLISHED)).toBe(
        'admin-status-pill admin-status-pill--active',
      );
    });

    it('falls back gracefully on unknown status', () => {
      expect(getExamStatusBadgeClass('UNKNOWN_STATUS')).toBe('admin-status-pill');
    });
  });

  describe('getExamStatusLabel', () => {
    it('returns human-readable labels for all exam statuses', () => {
      expect(getExamStatusLabel(ExamStatus.DRAFT)).toBe('Draft');
      expect(getExamStatusLabel(ExamStatus.SCHEDULED)).toBe('Scheduled');
      expect(getExamStatusLabel(ExamStatus.ACTIVE)).toBe('In Progress');
      expect(getExamStatusLabel(ExamStatus.CLOSED)).toBe('Closed');
      expect(getExamStatusLabel(ExamStatus.GRADING_COMPLETE)).toBe('Grading Complete');
      expect(getExamStatusLabel(ExamStatus.PUBLISHED)).toBe('Published');
      expect(getExamStatusLabel('CUSTOM')).toBe('CUSTOM');
    });
  });

  describe('getExamTypeLabel', () => {
    it('returns appropriate labels for each exam type', () => {
      expect(getExamTypeLabel(ExamType.QUIZ)).toBe('Quiz');
      expect(getExamTypeLabel(ExamType.MIDTERM)).toBe('Midterm');
      expect(getExamTypeLabel(ExamType.FINAL)).toBe('Final');
      expect(getExamTypeLabel(ExamType.PRACTICE)).toBe('Practice');
      expect(getExamTypeLabel('CUSTOM_TYPE')).toBe('CUSTOM_TYPE');
    });
  });

  describe('formatExamDate', () => {
    it('returns placeholder for missing date', () => {
      expect(formatExamDate()).toBe('—');
      expect(formatExamDate('')).toBe('—');
    });

    it('handles invalid date strings cleanly', () => {
      expect(formatExamDate('not-a-date')).toBe('Invalid date');
    });

    it('formats valid ISO date strings', () => {
      const formatted = formatExamDate('2026-11-15T14:30:00.000Z');
      expect(formatted).toMatch(/Nov 15, 2026/);
    });
  });

  describe('formatExamDuration', () => {
    it('returns placeholder for missing, non-positive or NaN values', () => {
      expect(formatExamDuration()).toBe('—');
      expect(formatExamDuration(0)).toBe('—');
      expect(formatExamDuration(-10)).toBe('—');
      expect(formatExamDuration(NaN)).toBe('—');
    });

    it('formats durations under one hour', () => {
      expect(formatExamDuration(1)).toBe('1 min');
      expect(formatExamDuration(45)).toBe('45 mins');
    });

    it('formats exact hour durations', () => {
      expect(formatExamDuration(60)).toBe('1 hr');
      expect(formatExamDuration(120)).toBe('2 hrs');
    });

    it('formats mixed hour and minute durations', () => {
      expect(formatExamDuration(90)).toBe('1h 30m');
      expect(formatExamDuration(155)).toBe('2h 35m');
    });
  });

  describe('calculatePageMetrics', () => {
    it('returns zeroed metrics for empty list', () => {
      const metrics = calculatePageMetrics([]);
      expect(metrics).toEqual({
        pageCount: 0,
        pageActiveExams: 0,
        pageScheduledExams: 0,
        pageClosedExams: 0,
        pageDraftExams: 0,
        pageGradingCompleteExams: 0,
        pageActiveSessions: 0,
        pageSubmittedSessions: 0,
      });
    });

    it('accurately calculates page metrics and keeps active exams separate from active sessions', () => {
      const sampleItems: AdminExamSummaryDto[] = [
        {
          id: 'exam-1',
          classId: 'c1',
          courseId: 'course1',
          termId: 't1',
          teacherId: 'u1',
          title: 'Exam 1',
          type: ExamType.QUIZ,
          durationMinutes: 30,
          totalMarks: 20,
          availableFrom: '2026-11-01T08:00:00.000Z',
          availableTo: '2026-11-01T10:00:00.000Z',
          status: ExamStatus.ACTIVE,
          showCorrectAnswers: ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED,
          shuffleQuestions: false,
          questionCount: 5,
          sessionStats: {
            totalSessions: 15,
            activeSessions: 12,
            submittedSessions: 3,
            expiredSessions: 0,
          },
          createdAt: '2026-10-31T00:00:00.000Z',
          updatedAt: '2026-10-31T00:00:00.000Z',
        },
        {
          id: 'exam-2',
          classId: 'c2',
          courseId: 'course2',
          termId: 't1',
          teacherId: 'u2',
          title: 'Exam 2',
          type: ExamType.FINAL,
          durationMinutes: 120,
          totalMarks: 100,
          availableFrom: '2026-11-05T08:00:00.000Z',
          availableTo: '2026-11-05T12:00:00.000Z',
          status: ExamStatus.SCHEDULED,
          showCorrectAnswers: ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED,
          shuffleQuestions: true,
          questionCount: 25,
          sessionStats: {
            totalSessions: 0,
            activeSessions: 0,
            submittedSessions: 0,
            expiredSessions: 0,
          },
          createdAt: '2026-10-31T00:00:00.000Z',
          updatedAt: '2026-10-31T00:00:00.000Z',
        },
        {
          id: 'exam-3',
          classId: 'c1',
          courseId: 'course1',
          termId: 't1',
          teacherId: 'u1',
          title: 'Exam 3',
          type: ExamType.MIDTERM,
          durationMinutes: 60,
          totalMarks: 50,
          availableFrom: '2026-10-25T08:00:00.000Z',
          availableTo: '2026-10-25T10:00:00.000Z',
          status: ExamStatus.CLOSED,
          showCorrectAnswers: ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED,
          shuffleQuestions: false,
          questionCount: 10,
          sessionStats: {
            totalSessions: 20,
            activeSessions: 0,
            submittedSessions: 18,
            expiredSessions: 2,
          },
          createdAt: '2026-10-20T00:00:00.000Z',
          updatedAt: '2026-10-20T00:00:00.000Z',
        },
        {
          id: 'exam-4',
          classId: 'c1',
          courseId: 'course1',
          termId: 't1',
          teacherId: 'u1',
          title: 'Exam 4',
          type: ExamType.QUIZ,
          durationMinutes: 45,
          totalMarks: 30,
          availableFrom: '2026-10-10T08:00:00.000Z',
          availableTo: '2026-10-10T10:00:00.000Z',
          status: ExamStatus.GRADING_COMPLETE,
          showCorrectAnswers: ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED,
          shuffleQuestions: false,
          questionCount: 8,
          sessionStats: {
            totalSessions: 5,
            activeSessions: 0,
            submittedSessions: 5,
            expiredSessions: 0,
          },
          createdAt: '2026-10-09T00:00:00.000Z',
          updatedAt: '2026-10-10T12:00:00.000Z',
        },
      ];

      const metrics = calculatePageMetrics(sampleItems);

      expect(metrics.pageCount).toBe(4);
      // Active examinations = 1 (exam-1)
      expect(metrics.pageActiveExams).toBe(1);
      // Scheduled examinations = 1 (exam-2)
      expect(metrics.pageScheduledExams).toBe(1);
      // Closed examinations = 1 (exam-3)
      expect(metrics.pageClosedExams).toBe(1);
      expect(metrics.pageDraftExams).toBe(0);
      expect(metrics.pageGradingCompleteExams).toBe(1);
      // Active student sessions = 12 (from exam-1) - separated from active exam count!
      expect(metrics.pageActiveSessions).toBe(12);
      // Submitted student sessions = 3 + 18 + 5 = 26
      expect(metrics.pageSubmittedSessions).toBe(26);
    });
  });

  describe('computePaginationRange', () => {
    it('handles total 0', () => {
      expect(computePaginationRange(1, 10, 0)).toEqual({ start: 0, end: 0 });
    });

    it('computes range for first page', () => {
      expect(computePaginationRange(1, 15, 45)).toEqual({ start: 1, end: 15 });
    });

    it('computes range for middle page', () => {
      expect(computePaginationRange(2, 15, 45)).toEqual({ start: 16, end: 30 });
    });

    it('clamps range to total on final partial page', () => {
      expect(computePaginationRange(3, 15, 38)).toEqual({ start: 31, end: 38 });
    });
  });

  describe('buildOversightQueryParams', () => {
    it('builds minimal query parameters with defaults', () => {
      const params = buildOversightQueryParams({
        searchQuery: '',
        statusFilter: 'all',
        typeFilter: 'all',
        academicTermId: 'all',
        courseId: 'all',
        teacherId: 'all',
        page: 1,
        limit: 15,
      });

      expect(params).toEqual({
        page: '1',
        limit: '15',
      });
    });

    it('includes search, status, type, academicTermId, courseId, and teacherId', () => {
      const params = buildOversightQueryParams({
        searchQuery: 'Computer Science',
        statusFilter: ExamStatus.ACTIVE,
        typeFilter: ExamType.FINAL,
        academicTermId: 'term-123',
        courseId: 'course-456',
        teacherId: 'teacher-789',
        page: 2,
        limit: 20,
      });

      expect(params).toEqual({
        page: '2',
        limit: '20',
        search: 'Computer Science',
        status: ExamStatus.ACTIVE,
        type: ExamType.FINAL,
        academicTermId: 'term-123',
        termId: 'term-123',
        courseId: 'course-456',
        teacherId: 'teacher-789',
      });
    });
  });

  describe('getAllowedStatusTransitions', () => {
    it('returns only Emergency Close (CLOSED) for ACTIVE exams', () => {
      const transitions = getAllowedStatusTransitions(ExamStatus.ACTIVE);
      expect(transitions).toHaveLength(1);
      expect(transitions[0]).toEqual({
        targetStatus: ExamStatus.CLOSED,
        label: 'Emergency Close',
        description: expect.stringMatching(/auto-submit all active student sittings/i),
        isDestructive: true,
        severity: 'critical',
      });
    });

    it('returns Activate Early, Cancel, and Return to Draft for SCHEDULED exams', () => {
      const transitions = getAllowedStatusTransitions(ExamStatus.SCHEDULED);
      expect(transitions).toHaveLength(3);

      const targets = transitions.map((t) => t.targetStatus);
      expect(targets).toEqual([ExamStatus.ACTIVE, ExamStatus.CLOSED, ExamStatus.DRAFT]);

      const earlyActivation = transitions.find((t) => t.targetStatus === ExamStatus.ACTIVE);
      expect(earlyActivation?.isDestructive).toBe(false);
      expect(earlyActivation?.severity).toBe('normal');

      const cancellation = transitions.find((t) => t.targetStatus === ExamStatus.CLOSED);
      expect(cancellation?.isDestructive).toBe(true);
      expect(cancellation?.severity).toBe('warning');

      const returnToDraft = transitions.find((t) => t.targetStatus === ExamStatus.DRAFT);
      expect(returnToDraft?.isDestructive).toBe(false);
      expect(returnToDraft?.severity).toBe('normal');
    });

    it('returns Audit Zero Attendees for CLOSED exams', () => {
      const transitions = getAllowedStatusTransitions(ExamStatus.CLOSED);
      expect(transitions).toHaveLength(1);
      expect(transitions[0]).toEqual({
        targetStatus: ExamStatus.CLOSED,
        label: 'Audit Zero Attendees',
        description:
          'Appends authoritative zero-student audit entry to the immutable audit log when exactly zero student sittings exist.',
        isDestructive: false,
        severity: 'normal',
      });
    });

    it('returns Publish Results for GRADING_COMPLETE exams', () => {
      const transitions = getAllowedStatusTransitions(ExamStatus.GRADING_COMPLETE);
      expect(transitions).toHaveLength(1);
      expect(transitions[0]).toEqual({
        targetStatus: ExamStatus.PUBLISHED,
        label: 'Publish Results',
        description: expect.stringMatching(/officially publish examination results/i),
        isDestructive: false,
        severity: 'normal',
      });
    });

    it('returns empty array for terminal or un-overridable statuses', () => {
      expect(getAllowedStatusTransitions(ExamStatus.DRAFT)).toEqual([]);
      expect(getAllowedStatusTransitions(ExamStatus.PUBLISHED)).toEqual([]);
      expect(getAllowedStatusTransitions('UNKNOWN_STATUS')).toEqual([]);
    });
  });

  describe('validateStatusOverrideReason', () => {
    it('rejects empty and whitespace-only reasons', () => {
      expect(validateStatusOverrideReason('')).toEqual({
        isValid: false,
        error: expect.stringMatching(/required/i),
        trimmedLength: 0,
      });

      expect(validateStatusOverrideReason('          ')).toEqual({
        isValid: false,
        error: expect.stringMatching(/required/i),
        trimmedLength: 0,
      });
    });

    it('rejects reasons shorter than 10 characters', () => {
      const res = validateStatusOverrideReason('Too short');
      expect(res.isValid).toBe(false);
      expect(res.trimmedLength).toBe(9);
      expect(res.error).toMatch(/at least 10 characters/i);
    });

    it('accepts reasons with exactly 10 characters', () => {
      const res = validateStatusOverrideReason('1234567890');
      expect(res.isValid).toBe(true);
      expect(res.trimmedLength).toBe(10);
      expect(res.error).toBeUndefined();
    });

    it('accepts valid reasons between 10 and 1000 characters', () => {
      const validReason = 'Emergency shutdown ordered by Department Dean due to laboratory power outage.';
      const res = validateStatusOverrideReason(validReason);
      expect(res.isValid).toBe(true);
      expect(res.trimmedLength).toBe(validReason.length);
      expect(res.error).toBeUndefined();
    });

    it('accepts exactly 1000 characters', () => {
      const res = validateStatusOverrideReason('A'.repeat(1000));
      expect(res.isValid).toBe(true);
      expect(res.trimmedLength).toBe(1000);
      expect(res.error).toBeUndefined();
    });

    it('rejects reasons longer than 1000 characters', () => {
      const res = validateStatusOverrideReason('A'.repeat(1001));
      expect(res.isValid).toBe(false);
      expect(res.trimmedLength).toBe(1001);
      expect(res.error).toMatch(/cannot exceed 1,000 characters/i);
    });
  });
});

