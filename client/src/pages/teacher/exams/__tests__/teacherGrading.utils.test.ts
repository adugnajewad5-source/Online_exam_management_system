import { describe, expect, it } from 'vitest';
import {
  ExamStatus,
  QuestionType,
  SessionStatus,
  type GradingRosterItemDto,
  type TeacherGradingQuestionItemDto,
} from '@exam-system/shared';
import {
  calculateRosterGradingProgress,
  calculateSessionGradingSummary,
  formatScore,
  getGradingStatusBadge,
  isExamReadyForGradingCompletion,
  isSubjectiveQuestion,
  validateSubjectiveGradeInput,
} from '../teacherGrading.utils';

describe('teacherGrading.utils', () => {
  describe('isSubjectiveQuestion', () => {
    it('identifies SHORT_ANSWER and ESSAY as subjective', () => {
      expect(isSubjectiveQuestion(QuestionType.SHORT_ANSWER)).toBe(true);
      expect(isSubjectiveQuestion(QuestionType.ESSAY)).toBe(true);
    });

    it('identifies MCQ_SINGLE, MCQ_MULTI, and TRUE_FALSE as objective', () => {
      expect(isSubjectiveQuestion(QuestionType.MCQ_SINGLE)).toBe(false);
      expect(isSubjectiveQuestion(QuestionType.MCQ_MULTI)).toBe(false);
      expect(isSubjectiveQuestion(QuestionType.TRUE_FALSE)).toBe(false);
    });
  });

  describe('calculateRosterGradingProgress', () => {
    it('returns zeroed progress metrics for empty roster', () => {
      const progress = calculateRosterGradingProgress([]);
      expect(progress).toEqual({
        totalStudents: 0,
        fullyGradedStudents: 0,
        totalPendingSubjective: 0,
        completionPercentage: 0,
        canSubmitForPublication: false,
      });
    });

    it('calculates progress accurately for partially graded roster', () => {
      const roster: GradingRosterItemDto[] = [
        {
          sessionId: 's1',
          studentId: 'u1',
          studentFid: 'STU001',
          studentName: 'Alice',
          sessionStatus: SessionStatus.SUBMITTED,
          totalQuestions: 5,
          objectiveQuestionsCount: 2,
          subjectiveQuestionsCount: 3,
          objectiveScore: 10,
          pendingSubjectiveCount: 0,
          isFullyGraded: true,
          hasIntegrityErrors: false,
        },
        {
          sessionId: 's2',
          studentId: 'u2',
          studentFid: 'STU002',
          studentName: 'Bob',
          sessionStatus: SessionStatus.SUBMITTED,
          totalQuestions: 5,
          objectiveQuestionsCount: 2,
          subjectiveQuestionsCount: 3,
          objectiveScore: 8,
          pendingSubjectiveCount: 2,
          isFullyGraded: false,
          hasIntegrityErrors: false,
        },
        {
          sessionId: 's3',
          studentId: 'u3',
          studentFid: 'STU003',
          studentName: 'Charlie',
          sessionStatus: SessionStatus.SUBMITTED,
          totalQuestions: 5,
          objectiveQuestionsCount: 2,
          subjectiveQuestionsCount: 3,
          objectiveScore: 10,
          pendingSubjectiveCount: 1,
          isFullyGraded: false,
          hasIntegrityErrors: false,
        },
      ];

      const progress = calculateRosterGradingProgress(roster);
      expect(progress.totalStudents).toBe(3);
      expect(progress.fullyGradedStudents).toBe(1);
      expect(progress.totalPendingSubjective).toBe(3);
      expect(progress.completionPercentage).toBe(33); // 1/3 ~ 33%
      expect(progress.canSubmitForPublication).toBe(false);
    });

    it('enables submission for publication when 100% of students are fully graded', () => {
      const roster: GradingRosterItemDto[] = [
        {
          sessionId: 's1',
          studentId: 'u1',
          studentFid: 'STU001',
          studentName: 'Alice',
          sessionStatus: SessionStatus.SUBMITTED,
          totalQuestions: 5,
          objectiveQuestionsCount: 2,
          subjectiveQuestionsCount: 3,
          objectiveScore: 10,
          pendingSubjectiveCount: 0,
          isFullyGraded: true,
          hasIntegrityErrors: false,
        },
        {
          sessionId: 's2',
          studentId: 'u2',
          studentFid: 'STU002',
          studentName: 'Bob',
          sessionStatus: SessionStatus.SUBMITTED,
          totalQuestions: 5,
          objectiveQuestionsCount: 2,
          subjectiveQuestionsCount: 3,
          objectiveScore: 8,
          pendingSubjectiveCount: 0,
          isFullyGraded: true,
          hasIntegrityErrors: false,
        },
      ];

      const progress = calculateRosterGradingProgress(roster);
      expect(progress.totalStudents).toBe(2);
      expect(progress.fullyGradedStudents).toBe(2);
      expect(progress.totalPendingSubjective).toBe(0);
      expect(progress.completionPercentage).toBe(100);
      expect(progress.canSubmitForPublication).toBe(true);
    });
  });

  describe('getGradingStatusBadge', () => {
    it('returns Review Required variant when hasIntegrityErrors is true', () => {
      const item: GradingRosterItemDto = {
        sessionId: 's1',
        studentId: 'u1',
        studentFid: 'STU001',
        studentName: 'Alice',
        sessionStatus: SessionStatus.SUBMITTED,
        totalQuestions: 5,
        objectiveQuestionsCount: 2,
        subjectiveQuestionsCount: 3,
        objectiveScore: 10,
        pendingSubjectiveCount: 0,
        isFullyGraded: true,
        hasIntegrityErrors: true,
      };

      const badge = getGradingStatusBadge(item);
      expect(badge.label).toBe('Review Required');
      expect(badge.variant).toBe('danger');
      expect(badge.className).toContain('text-rose-700');
    });

    it('returns Graded variant when sitting is fully graded', () => {
      const item: GradingRosterItemDto = {
        sessionId: 's1',
        studentId: 'u1',
        studentFid: 'STU001',
        studentName: 'Alice',
        sessionStatus: SessionStatus.SUBMITTED,
        totalQuestions: 5,
        objectiveQuestionsCount: 2,
        subjectiveQuestionsCount: 3,
        objectiveScore: 10,
        pendingSubjectiveCount: 0,
        isFullyGraded: true,
        hasIntegrityErrors: false,
      };

      const badge = getGradingStatusBadge(item);
      expect(badge.label).toBe('Graded');
      expect(badge.variant).toBe('success');
      expect(badge.className).toContain('text-emerald-700');
    });

    it('returns Pending variant with pending count when subjective questions remain', () => {
      const item: GradingRosterItemDto = {
        sessionId: 's1',
        studentId: 'u1',
        studentFid: 'STU001',
        studentName: 'Alice',
        sessionStatus: SessionStatus.SUBMITTED,
        totalQuestions: 5,
        objectiveQuestionsCount: 2,
        subjectiveQuestionsCount: 3,
        objectiveScore: 10,
        pendingSubjectiveCount: 3,
        isFullyGraded: false,
        hasIntegrityErrors: false,
      };

      const badge = getGradingStatusBadge(item);
      expect(badge.label).toBe('Pending (3)');
      expect(badge.variant).toBe('warning');
      expect(badge.className).toContain('text-amber-700');
    });
  });

  describe('calculateSessionGradingSummary', () => {
    it('summarizes empty question list safely', () => {
      const summary = calculateSessionGradingSummary([]);
      expect(summary).toEqual({
        totalQuestions: 0,
        objectiveCount: 0,
        subjectiveCount: 0,
        gradedSubjectiveCount: 0,
        pendingSubjectiveCount: 0,
        totalAwardedMarks: 0,
        totalMaxMarks: 0,
      });
    });

    it('accurately distinguishes objective and subjective questions and sums awarded marks', () => {
      const questions: TeacherGradingQuestionItemDto[] = [
        {
          questionId: 'q1',
          order: 1,
          prompt: 'What is 2+2?',
          type: QuestionType.MCQ_SINGLE,
          points: 5,
          marksAwarded: 5,
          studentAnswer: '4',
          gradedVersion: 0,
        },
        {
          questionId: 'q2',
          order: 2,
          prompt: 'Explain polymorphism.',
          type: QuestionType.SHORT_ANSWER,
          points: 10,
          marksAwarded: 8.5,
          feedback: 'Good explanation',
          studentAnswer: 'Ability to take multiple forms',
          gradedVersion: 1,
        },
        {
          questionId: 'q3',
          order: 3,
          prompt: 'Discuss database normalization.',
          type: QuestionType.ESSAY,
          points: 15,
          studentAnswer: '1NF, 2NF, 3NF...',
          gradedVersion: 0,
        },
      ];

      const summary = calculateSessionGradingSummary(questions);
      expect(summary.totalQuestions).toBe(3);
      expect(summary.objectiveCount).toBe(1);
      expect(summary.subjectiveCount).toBe(2);
      expect(summary.gradedSubjectiveCount).toBe(1);
      expect(summary.pendingSubjectiveCount).toBe(1);
      expect(summary.totalAwardedMarks).toBe(13.5); // 5 + 8.5
      expect(summary.totalMaxMarks).toBe(30); // 5 + 10 + 15
    });
  });

  describe('validateSubjectiveGradeInput', () => {
    it('rejects empty input', () => {
      expect(validateSubjectiveGradeInput('', 10)).toEqual({
        isValid: false,
        error: 'Score is required.',
      });
    });

    it('rejects non-numeric input', () => {
      expect(validateSubjectiveGradeInput('abc', 10)).toEqual({
        isValid: false,
        error: 'Score must be a valid number.',
      });
    });

    it('rejects negative scores', () => {
      expect(validateSubjectiveGradeInput(-1, 10)).toEqual({
        isValid: false,
        error: 'Score cannot be negative.',
      });
    });

    it('rejects scores exceeding max points', () => {
      expect(validateSubjectiveGradeInput(12, 10)).toEqual({
        isValid: false,
        error: 'Score cannot exceed maximum points (10).',
      });
    });

    it('rejects feedback exceeding 2000 characters', () => {
      const res = validateSubjectiveGradeInput(8, 10, 'A'.repeat(2001));
      expect(res.isValid).toBe(false);
      expect(res.error).toMatch(/cannot exceed 2,000 characters/i);
    });

    it('accepts valid score within range', () => {
      expect(validateSubjectiveGradeInput(8.5, 10, 'Well done')).toEqual({
        isValid: true,
        numericMarks: 8.5,
      });
    });

    it('accepts zero score', () => {
      expect(validateSubjectiveGradeInput(0, 10)).toEqual({
        isValid: true,
        numericMarks: 0,
      });
    });

    it('accepts exact maximum points', () => {
      expect(validateSubjectiveGradeInput(10, 10)).toEqual({
        isValid: true,
        numericMarks: 10,
      });
    });
  });

  describe('formatScore', () => {
    it('formats null or undefined score with placeholder', () => {
      expect(formatScore(null, 25)).toBe('— / 25');
      expect(formatScore(undefined, 25)).toBe('— / 25');
    });

    it('formats numeric score cleanly', () => {
      expect(formatScore(18.5, 25)).toBe('18.5 / 25');
      expect(formatScore(20, 20)).toBe('20 / 20');
      expect(formatScore(0, 10)).toBe('0 / 10');
    });
  });

  describe('isExamReadyForGradingCompletion', () => {
    it('returns false if exam status is not CLOSED', () => {
      const roster: GradingRosterItemDto[] = [
        {
          sessionId: 's1',
          studentId: 'u1',
          studentFid: 'STU001',
          studentName: 'Alice',
          sessionStatus: SessionStatus.SUBMITTED,
          totalQuestions: 5,
          objectiveQuestionsCount: 2,
          subjectiveQuestionsCount: 3,
          objectiveScore: 10,
          pendingSubjectiveCount: 0,
          isFullyGraded: true,
          hasIntegrityErrors: false,
        },
      ];

      expect(isExamReadyForGradingCompletion(ExamStatus.ACTIVE, roster)).toBe(false);
      expect(isExamReadyForGradingCompletion(ExamStatus.SCHEDULED, roster)).toBe(false);
      expect(isExamReadyForGradingCompletion(ExamStatus.GRADING_COMPLETE, roster)).toBe(false);
    });

    it('returns false if roster is empty', () => {
      expect(isExamReadyForGradingCompletion(ExamStatus.CLOSED, [])).toBe(false);
    });

    it('returns false if any student is not fully graded', () => {
      const roster: GradingRosterItemDto[] = [
        {
          sessionId: 's1',
          studentId: 'u1',
          studentFid: 'STU001',
          studentName: 'Alice',
          sessionStatus: SessionStatus.SUBMITTED,
          totalQuestions: 5,
          objectiveQuestionsCount: 2,
          subjectiveQuestionsCount: 3,
          objectiveScore: 10,
          pendingSubjectiveCount: 0,
          isFullyGraded: true,
          hasIntegrityErrors: false,
        },
        {
          sessionId: 's2',
          studentId: 'u2',
          studentFid: 'STU002',
          studentName: 'Bob',
          sessionStatus: SessionStatus.SUBMITTED,
          totalQuestions: 5,
          objectiveQuestionsCount: 2,
          subjectiveQuestionsCount: 3,
          objectiveScore: 8,
          pendingSubjectiveCount: 1,
          isFullyGraded: false,
          hasIntegrityErrors: false,
        },
      ];

      expect(isExamReadyForGradingCompletion(ExamStatus.CLOSED, roster)).toBe(false);
    });

    it('returns true when status is CLOSED and all students are fully graded', () => {
      const roster: GradingRosterItemDto[] = [
        {
          sessionId: 's1',
          studentId: 'u1',
          studentFid: 'STU001',
          studentName: 'Alice',
          sessionStatus: SessionStatus.SUBMITTED,
          totalQuestions: 5,
          objectiveQuestionsCount: 2,
          subjectiveQuestionsCount: 3,
          objectiveScore: 10,
          pendingSubjectiveCount: 0,
          isFullyGraded: true,
          hasIntegrityErrors: false,
        },
        {
          sessionId: 's2',
          studentId: 'u2',
          studentFid: 'STU002',
          studentName: 'Bob',
          sessionStatus: SessionStatus.SUBMITTED,
          totalQuestions: 5,
          objectiveQuestionsCount: 2,
          subjectiveQuestionsCount: 3,
          objectiveScore: 8,
          pendingSubjectiveCount: 0,
          isFullyGraded: true,
          hasIntegrityErrors: false,
        },
      ];

      expect(isExamReadyForGradingCompletion(ExamStatus.CLOSED, roster)).toBe(true);
    });
  });
});
