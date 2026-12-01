import { describe, expect, it, vi } from 'vitest';
import {
  EnrollmentStatus,
  QuestionType,
  QuestionDifficulty,
  SessionStatus,
  type EnrollmentDto,
  type StudentQuestionDto,
  type ExamSessionAnswerDto,
  type StudentExamResultSummaryDto,
} from '@exam-system/shared';
import { calculatePaletteMetrics } from '../../components/exam/QuestionPalette.utils';
import {
  isTerminalRecoveryCandidate,
  executeSessionStartupRecovery,
} from './examSitting.utils';
import {
  calculateStudentMetrics,
  filterStudentEnrollments,
  filterStudentResults,
  formatOccupancy,
  formatScorePercentage,
  formatStudentEnrollmentDate,
  getStudentEnrollmentBadgeClass,
  getStudentEnrollmentStatusLabel,
  getStudentExamSittingAction,
  getStudentExamStatusBadgeClass,
  getStudentExamStatusLabel,
  getStudentResultBadgeClass,
  getStudentResultStatusLabel,
} from './studentDashboard.utils';

describe('studentDashboard utils', () => {
  const sampleEnrollments: EnrollmentDto[] = [
    {
      id: 'enr-1',
      classId: 'class-1',
      studentId: 'student-1',
      status: EnrollmentStatus.ENROLLED,
      enrolledAt: '2026-10-25T10:00:00.000Z',
      class: {
        id: 'class-1',
        sectionCode: 'SEC-A',
        capacity: 40,
        enrolledCount: 25,
        courseCode: 'CS101',
        courseTitle: 'Introduction to Programming',
        department: 'Computer Science',
        termCode: '2026-FALL',
        termName: 'Fall 2026',
      },
    },
    {
      id: 'enr-2',
      classId: 'class-2',
      studentId: 'student-1',
      status: EnrollmentStatus.WITHDRAWN,
      enrolledAt: '2026-10-10T08:00:00.000Z',
      withdrawnAt: '2026-10-20T12:00:00.000Z',
      class: {
        id: 'class-2',
        sectionCode: 'SEC-B',
        capacity: 35,
        enrolledCount: 15,
        courseCode: 'MATH201',
        courseTitle: 'Calculus II',
        department: 'Mathematics',
        termCode: '2026-FALL',
        termName: 'Fall 2026',
      },
    },
    {
      id: 'enr-3',
      classId: 'class-3',
      studentId: 'student-1',
      status: EnrollmentStatus.COMPLETED,
      enrolledAt: '2026-05-15T09:00:00.000Z',
      completedAt: '2026-08-30T17:00:00.000Z',
      class: {
        id: 'class-3',
        sectionCode: 'SEC-01',
        capacity: 50,
        enrolledCount: 48,
        courseCode: 'PHYS101',
        courseTitle: 'General Physics I',
        department: 'Physics',
        termCode: '2026-SPRING',
        termName: 'Spring 2026',
      },
    },
  ];

  describe('calculateStudentMetrics', () => {
    it('aggregates enrollment counts correctly', () => {
      const metrics = calculateStudentMetrics(sampleEnrollments);
      expect(metrics.total).toBe(3);
      expect(metrics.enrolledCount).toBe(1);
      expect(metrics.withdrawnCount).toBe(1);
      expect(metrics.completedCount).toBe(1);
    });

    it('returns zeroes for empty list', () => {
      const metrics = calculateStudentMetrics([]);
      expect(metrics).toEqual({
        total: 0,
        enrolledCount: 0,
        withdrawnCount: 0,
        completedCount: 0,
        currentTermName: undefined,
      });
    });

    it('detects current term only when isCurrent is explicitly true', () => {
      const withCurrent: EnrollmentDto[] = [
        {
          ...sampleEnrollments[0]!,
          class: {
            ...sampleEnrollments[0]!.class!,
            ...({ isCurrent: true } as unknown as { isCurrent: boolean }),
          },
        },
      ];
      const metrics = calculateStudentMetrics(withCurrent);
      expect(metrics.currentTermName).toBe('Fall 2026');
    });

    it('does not set currentTermName when isCurrent is false or undefined', () => {
      const metrics = calculateStudentMetrics(sampleEnrollments);
      expect(metrics.currentTermName).toBeUndefined();
    });
  });

  describe('filterStudentEnrollments', () => {
    it('returns all items when search query is empty and status is all', () => {
      expect(filterStudentEnrollments(sampleEnrollments, '', 'all')).toHaveLength(3);
      expect(filterStudentEnrollments(sampleEnrollments, '   ')).toHaveLength(3);
    });

    it('filters by course code', () => {
      const res = filterStudentEnrollments(sampleEnrollments, 'CS101');
      expect(res).toHaveLength(1);
      expect(res[0]?.class?.courseCode).toBe('CS101');
    });

    it('filters by course title (case-insensitive substring)', () => {
      const res = filterStudentEnrollments(sampleEnrollments, 'calculus');
      expect(res).toHaveLength(1);
      expect(res[0]?.class?.courseTitle).toBe('Calculus II');
    });

    it('filters by section code', () => {
      const res = filterStudentEnrollments(sampleEnrollments, 'SEC-01');
      expect(res).toHaveLength(1);
      expect(res[0]?.class?.sectionCode).toBe('SEC-01');
    });

    it('filters by department', () => {
      const res = filterStudentEnrollments(sampleEnrollments, 'Physics');
      expect(res).toHaveLength(1);
      expect(res[0]?.class?.department).toBe('Physics');
    });

    it('filters by term name or code', () => {
      const res = filterStudentEnrollments(sampleEnrollments, 'Spring 2026');
      expect(res).toHaveLength(1);
      expect(res[0]?.class?.termCode).toBe('2026-SPRING');
    });

    it('filters by status', () => {
      const enrolled = filterStudentEnrollments(sampleEnrollments, '', EnrollmentStatus.ENROLLED);
      expect(enrolled).toHaveLength(1);
      expect(enrolled[0]?.id).toBe('enr-1');

      const withdrawn = filterStudentEnrollments(sampleEnrollments, '', EnrollmentStatus.WITHDRAWN);
      expect(withdrawn).toHaveLength(1);
      expect(withdrawn[0]?.id).toBe('enr-2');

      const completed = filterStudentEnrollments(sampleEnrollments, '', EnrollmentStatus.COMPLETED);
      expect(completed).toHaveLength(1);
      expect(completed[0]?.id).toBe('enr-3');
    });

    it('handles items with missing class reference gracefully', () => {
      const itemWithoutClass: EnrollmentDto = {
        id: 'orphan-1',
        classId: 'class-orphan',
        studentId: 'student-1',
        status: EnrollmentStatus.ENROLLED,
        enrolledAt: '2026-10-01T00:00:00.000Z',
      };
      const res = filterStudentEnrollments([itemWithoutClass], 'anything');
      expect(res).toHaveLength(0);

      const all = filterStudentEnrollments([itemWithoutClass], '');
      expect(all).toHaveLength(1);
    });
  });

  describe('formatOccupancy', () => {
    it('accepts enrolledCount = 0 as a valid value and returns 0 / 40 seats', () => {
      expect(formatOccupancy(0, 40)).toBe('0 / 40 seats');
      expect(formatOccupancy(0, 30)).toBe('0 / 30 seats');
    });

    it('returns formatted occupancy string when both counts are valid numbers', () => {
      expect(formatOccupancy(25, 40)).toBe('25 / 40 seats');
    });

    it('rejects negative or non-finite enrolledCount', () => {
      expect(formatOccupancy(-1, 40)).toBeNull();
      expect(formatOccupancy(Infinity, 40)).toBeNull();
      expect(formatOccupancy(-Infinity, 40)).toBeNull();
    });

    it('rejects non-positive or non-finite capacity', () => {
      expect(formatOccupancy(25, 0)).toBeNull();
      expect(formatOccupancy(25, -5)).toBeNull();
      expect(formatOccupancy(25, Infinity)).toBeNull();
    });

    it('returns null when either count is missing, undefined, or NaN', () => {
      expect(formatOccupancy(undefined, 40)).toBeNull();
      expect(formatOccupancy(25, undefined)).toBeNull();
      expect(formatOccupancy(NaN, 40)).toBeNull();
      expect(formatOccupancy(25, NaN)).toBeNull();
    });
  });

  describe('formatStudentEnrollmentDate', () => {
    it('formats ISO date strings correctly', () => {
      const formatted = formatStudentEnrollmentDate('2026-10-25T10:00:00.000Z');
      expect(formatted).toMatch(/Oct(ober)? 25, 2026/);
    });

    it('returns dash for missing or empty date', () => {
      expect(formatStudentEnrollmentDate(undefined)).toBe('—');
      expect(formatStudentEnrollmentDate('')).toBe('—');
    });

    it('returns Date unavailable for invalid date strings', () => {
      expect(formatStudentEnrollmentDate('not-a-date')).toBe('Date unavailable');
    });
  });

  describe('getStudentEnrollmentBadgeClass and getStudentEnrollmentStatusLabel', () => {
    it('returns appropriate badge classes for each status', () => {
      expect(getStudentEnrollmentBadgeClass(EnrollmentStatus.ENROLLED)).toContain('student-status-badge--active');
      expect(getStudentEnrollmentBadgeClass(EnrollmentStatus.WITHDRAWN)).toContain('student-status-badge--withdrawn');
      expect(getStudentEnrollmentBadgeClass(EnrollmentStatus.COMPLETED)).toContain('student-status-badge--completed');
      expect(getStudentEnrollmentBadgeClass('other')).toBe('student-status-badge');
    });

    it('returns appropriate labels for each status', () => {
      expect(getStudentEnrollmentStatusLabel(EnrollmentStatus.ENROLLED)).toBe('Enrolled');
      expect(getStudentEnrollmentStatusLabel(EnrollmentStatus.WITHDRAWN)).toBe('Withdrawn');
      expect(getStudentEnrollmentStatusLabel(EnrollmentStatus.COMPLETED)).toBe('Completed');
      expect(getStudentEnrollmentStatusLabel('unknown')).toBe('unknown');
    });
  });

  describe('getStudentExamSittingAction', () => {
    it('returns Start Examination for not_started', () => {
      const action = getStudentExamSittingAction('not_started');
      expect(action).toEqual({ label: 'Start Examination', enabled: true, isResume: false });
    });

    it('returns Resume Examination for in_progress', () => {
      const action = getStudentExamSittingAction('in_progress');
      expect(action).toEqual({ label: 'Resume Examination', enabled: true, isResume: true });
    });

    it('returns Resume Examination for active sitting status (canonical backend DTO)', () => {
      const action = getStudentExamSittingAction('active');
      expect(action).toEqual({ label: 'Resume Examination', enabled: true, isResume: true });
    });

    it('returns disabled actions for submitted, completed, expired, and missed', () => {
      expect(getStudentExamSittingAction('submitted').enabled).toBe(false);
      expect(getStudentExamSittingAction('completed').enabled).toBe(false);
      expect(getStudentExamSittingAction('expired').enabled).toBe(false);
      expect(getStudentExamSittingAction('missed').enabled).toBe(false);
    });
  });

  describe('getStudentExamStatusBadgeClass and getStudentExamStatusLabel', () => {
    it('returns appropriate CSS classes', () => {
      expect(getStudentExamStatusBadgeClass('not_started')).toContain('student-exam-badge--available');
      expect(getStudentExamStatusBadgeClass('in_progress')).toContain('student-exam-badge--progress');
      expect(getStudentExamStatusBadgeClass('active')).toContain('student-exam-badge--progress');
      expect(getStudentExamStatusBadgeClass('submitted')).toContain('student-exam-badge--submitted');
      expect(getStudentExamStatusBadgeClass('expired')).toContain('student-exam-badge--expired');
    });

    it('returns appropriate human-readable labels', () => {
      expect(getStudentExamStatusLabel('not_started')).toBe('Available');
      expect(getStudentExamStatusLabel('in_progress')).toBe('In Progress');
      expect(getStudentExamStatusLabel('active')).toBe('In Progress');
      expect(getStudentExamStatusLabel('submitted')).toBe('Submitted');
      expect(getStudentExamStatusLabel('expired')).toBe('Expired');
    });
  });

  describe('QuestionPalette metrics immediate reactivity', () => {
    const mockQuestions: StudentQuestionDto[] = [
      {
        id: 'q1',
        order: 1,
        type: QuestionType.MCQ_SINGLE,
        prompt: 'Question 1',
        points: 1,
        difficulty: QuestionDifficulty.EASY,
      },
      {
        id: 'q2',
        order: 2,
        type: QuestionType.SHORT_ANSWER,
        prompt: 'Question 2',
        points: 2,
        difficulty: QuestionDifficulty.MEDIUM,
      },
      {
        id: 'q3',
        order: 3,
        type: QuestionType.TRUE_FALSE,
        prompt: 'Question 3',
        points: 1,
        difficulty: QuestionDifficulty.EASY,
      },
    ];

    it('recalculates summary metrics immediately when reactive draft or flag snapshot changes', () => {
      const serverAnswers: Record<string, ExamSessionAnswerDto> = {};
      const localDraftsRef = { current: {} as Record<string, unknown> };
      const intendedFlagsRef = { current: new Set<string>() };

      // Initial state: 0 answered, 3 unanswered, 0 flagged
      let paletteEdits = { ...localDraftsRef.current };
      let paletteFlags = new Set(intendedFlagsRef.current);
      let metrics = calculatePaletteMetrics(mockQuestions, paletteEdits, serverAnswers, paletteFlags);

      expect(metrics.total).toBe(3);
      expect(metrics.answered).toBe(0);
      expect(metrics.unanswered).toBe(3);
      expect(metrics.flagged).toBe(0);

      // Student edits q1: localDraftsRef updated and reactive snapshot created
      localDraftsRef.current['q1'] = 'opt_a';
      paletteEdits = { ...localDraftsRef.current };
      metrics = calculatePaletteMetrics(mockQuestions, paletteEdits, serverAnswers, paletteFlags);

      expect(metrics.answered).toBe(1);
      expect(metrics.unanswered).toBe(2);

      // Student flags q2: intendedFlagsRef updated and reactive snapshot created
      intendedFlagsRef.current.add('q2');
      paletteFlags = new Set(intendedFlagsRef.current);
      metrics = calculatePaletteMetrics(mockQuestions, paletteEdits, serverAnswers, paletteFlags);

      expect(metrics.flagged).toBe(1);
    });
  });

  describe('Terminal session recovery and genuine error preservation', () => {
    it('qualifies 403 submitted error for terminal recovery via production predicate', () => {
      const error = {
        response: {
          status: 403,
          data: {
            message: 'This examination session has already been submitted and cannot be resumed.',
          },
        },
      };
      expect(isTerminalRecoveryCandidate(error)).toBe(true);
    });

    it('qualifies 403 expired error for terminal recovery via production predicate', () => {
      const error = {
        response: {
          status: 403,
          data: {
            message: 'This examination session has expired and cannot be resumed.',
          },
        },
      };
      expect(isTerminalRecoveryCandidate(error)).toBe(true);
    });

    it('strictly rejects genuine startup errors from terminal recovery', () => {
      // 1. Not enrolled error (403)
      const notEnrolledErr = {
        response: {
          status: 403,
          data: {
            message: 'You are not actively enrolled in the class section for this examination.',
          },
        },
      };
      expect(isTerminalRecoveryCandidate(notEnrolledErr)).toBe(false);

      // 2. Exam not opened yet (403)
      const notOpenedErr = {
        response: {
          status: 403,
          data: {
            message: 'This examination has not opened yet.',
          },
        },
      };
      expect(isTerminalRecoveryCandidate(notOpenedErr)).toBe(false);

      // 3. Examination not found (404)
      const notFoundErr = {
        response: {
          status: 404,
          data: {
            message: 'Examination not found',
          },
        },
      };
      expect(isTerminalRecoveryCandidate(notFoundErr)).toBe(false);

      // 4. Network error (no response status)
      const networkErr = new Error('Network Error: connect ETIMEDOUT');
      expect(isTerminalRecoveryCandidate(networkErr)).toBe(false);
    });

    it('restores terminal submitted session via executeSessionStartupRecovery', async () => {
      const mockFetchSession = vi.fn().mockResolvedValue({
        session: {
          id: 'sess-1',
          status: SessionStatus.SUBMITTED,
          submittedAt: '2026-11-04T10:30:00.000Z',
          answeredCount: 10,
        },
        questions: [],
        answers: {},
      });

      const terminalErr = {
        response: {
          status: 403,
          data: {
            message: 'This examination session has already been submitted and cannot be resumed.',
          },
        },
      };

      const result = await executeSessionStartupRecovery({
        err: terminalErr,
        fetchSession: mockFetchSession,
      });

      expect(mockFetchSession).toHaveBeenCalledTimes(1);
      expect(result.recovered).toBe(true);
      expect(result.terminalStatus).toBe(SessionStatus.SUBMITTED);
    });

    it('restores terminal expired session via executeSessionStartupRecovery', async () => {
      const mockFetchSession = vi.fn().mockResolvedValue({
        session: {
          id: 'sess-1',
          status: SessionStatus.EXPIRED,
          submittedAt: null,
          answeredCount: 3,
        },
        questions: [],
        answers: {},
      });

      const terminalErr = {
        response: {
          status: 403,
          data: {
            message: 'This examination session has expired and cannot be resumed.',
          },
        },
      };

      const result = await executeSessionStartupRecovery({
        err: terminalErr,
        fetchSession: mockFetchSession,
      });

      expect(mockFetchSession).toHaveBeenCalledTimes(1);
      expect(result.recovered).toBe(true);
      expect(result.terminalStatus).toBe(SessionStatus.EXPIRED);
    });
  });

  describe('formatScorePercentage', () => {
    it('formats score and possible marks with explicit percentage', () => {
      expect(formatScorePercentage(25, 50, 50)).toBe('25 / 50 (50%)');
      expect(formatScorePercentage(18.5, 20, 92.5)).toBe('18.5 / 20 (92.5%)');
    });

    it('calculates percentage when omitted', () => {
      expect(formatScorePercentage(8, 10)).toBe('8 / 10 (80%)');
      expect(formatScorePercentage(0, 50)).toBe('0 / 50 (0%)');
    });

    it('safely handles zero total marks', () => {
      expect(formatScorePercentage(0, 0)).toBe('0 / 0 (0%)');
    });
  });

  describe('getStudentResultBadgeClass and getStudentResultStatusLabel', () => {
    it('returns passed badge and label when passed is true', () => {
      expect(getStudentResultBadgeClass(true)).toBe(
        'student-status-badge student-status-badge--active',
      );
      expect(getStudentResultStatusLabel(true)).toBe('Passed');
    });

    it('returns not passed badge and label when passed is false', () => {
      expect(getStudentResultBadgeClass(false)).toBe(
        'student-status-badge student-status-badge--withdrawn',
      );
      expect(getStudentResultStatusLabel(false)).toBe('Did Not Pass');
    });

    it('returns neutral badge and null label when passed is null (no threshold)', () => {
      expect(getStudentResultBadgeClass(null)).toBe(
        'student-status-badge student-status-badge--completed',
      );
      expect(getStudentResultStatusLabel(null)).toBeNull();
    });
  });

  describe('filterStudentResults', () => {
    const sampleResults: StudentExamResultSummaryDto[] = [
      {
        examId: 'ex-1',
        examTitle: 'Distributed Systems Midterm',
        courseCode: 'CS-401',
        courseTitle: 'Distributed Systems',
        sectionCode: 'SEC-01',
        totalScore: 45,
        totalPossibleMarks: 50,
        percentage: 90,
        passed: true,
        passingMarks: 25,
        publishedAt: '2026-11-01T10:00:00.000Z',
        submittedAt: '2026-10-31T15:00:00.000Z',
      },
      {
        examId: 'ex-2',
        examTitle: 'Algorithms Final',
        courseCode: 'CS-302',
        courseTitle: 'Data Structures & Algorithms',
        sectionCode: 'SEC-02',
        totalScore: 80,
        totalPossibleMarks: 100,
        percentage: 80,
        passed: true,
        passingMarks: 50,
        publishedAt: '2026-11-02T10:00:00.000Z',
        submittedAt: '2026-11-01T15:00:00.000Z',
      },
    ];

    it('returns all results when query is empty', () => {
      expect(filterStudentResults(sampleResults, '')).toHaveLength(2);
      expect(filterStudentResults(sampleResults, '   ')).toHaveLength(2);
    });

    it('filters by exam title case-insensitively', () => {
      const filtered = filterStudentResults(sampleResults, 'midterm');
      expect(filtered).toHaveLength(1);
      expect(filtered[0]!.examId).toBe('ex-1');
    });

    it('filters by course code', () => {
      const filtered = filterStudentResults(sampleResults, 'cs-302');
      expect(filtered).toHaveLength(1);
      expect(filtered[0]!.examId).toBe('ex-2');
    });

    it('filters by section code', () => {
      const filtered = filterStudentResults(sampleResults, 'sec-02');
      expect(filtered).toHaveLength(1);
      expect(filtered[0]!.examId).toBe('ex-2');
    });

    it('returns empty array when query does not match', () => {
      expect(filterStudentResults(sampleResults, 'Chemistry')).toHaveLength(0);
    });
  });
});
