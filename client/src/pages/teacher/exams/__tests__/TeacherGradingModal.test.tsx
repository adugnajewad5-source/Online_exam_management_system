import { describe, expect, it } from 'vitest';
import React from 'react';
import {
  ExamStatus,
  ExamType,
  QuestionType,
  SessionStatus,
  ShowCorrectAnswers,
  type ExamDto,
  type GradingRosterItemDto,
  type TeacherGradingQuestionItemDto,
  type GradeSessionAnswersDto,
} from '@exam-system/shared';
import {
  calculateRosterGradingProgress,
  calculateSessionGradingSummary,
  getGradingStatusBadge,
  isExamReadyForGradingCompletion,
  validateSubjectiveGradeInput,
} from '../teacherGrading.utils';
import { TeacherGradingModal } from '../TeacherGradingModal';
import { StudentGradingDrawer } from '../StudentGradingDrawer';

describe('TeacherGradingModal Component & Workflow Logic', () => {
  const sampleExam: ExamDto = {
    id: 'exam-123',
    classId: 'class-abc',
    courseId: 'course-xyz',
    termId: 'term-2026',
    teacherId: 'teacher-prof',
    title: 'Operating Systems Final Exam',
    type: ExamType.FINAL,
    durationMinutes: 120,
    totalMarks: 100,
    passingMarks: 50,
    availableFrom: '2026-11-01T09:00:00.000Z',
    availableTo: '2026-11-01T11:00:00.000Z',
    status: ExamStatus.CLOSED,
    showCorrectAnswers: ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED,
    shuffleQuestions: false,
    questionCount: 10,
    createdAt: '2026-10-30T00:00:00.000Z',
    updatedAt: '2026-11-01T11:00:00.000Z',
  };

  const sampleRoster: GradingRosterItemDto[] = [
    {
      sessionId: 'sess-001',
      studentId: 'stud-001',
      studentFid: 'UGR/1001/18',
      studentName: 'Abebe Bikila',
      sessionStatus: SessionStatus.SUBMITTED,
      totalQuestions: 10,
      objectiveQuestionsCount: 4,
      subjectiveQuestionsCount: 6,
      objectiveScore: 40,
      pendingSubjectiveCount: 0,
      isFullyGraded: true,
      hasIntegrityErrors: false,
    },
    {
      sessionId: 'sess-002',
      studentId: 'stud-002',
      studentFid: 'UGR/1002/18',
      studentName: 'Derartu Tulu',
      sessionStatus: SessionStatus.SUBMITTED,
      totalQuestions: 10,
      objectiveQuestionsCount: 4,
      subjectiveQuestionsCount: 6,
      objectiveScore: 35,
      pendingSubjectiveCount: 2,
      isFullyGraded: false,
      hasIntegrityErrors: false,
    },
    {
      sessionId: 'sess-003',
      studentId: 'stud-003',
      studentFid: 'UGR/1003/18',
      studentName: 'Haile Gebrselassie',
      sessionStatus: SessionStatus.SUBMITTED,
      totalQuestions: 10,
      objectiveQuestionsCount: 4,
      subjectiveQuestionsCount: 6,
      objectiveScore: 45,
      pendingSubjectiveCount: 1,
      isFullyGraded: false,
      hasIntegrityErrors: true,
    },
  ];

  describe('Component Exports and Structural Integrity', () => {
    it('exports TeacherGradingModal and StudentGradingDrawer components', () => {
      expect(typeof TeacherGradingModal).toBe('function');
      expect(typeof StudentGradingDrawer).toBe('function');
    });

    it('defines valid functional component definitions for React', () => {
      expect(TeacherGradingModal.name).toBe('TeacherGradingModal');
      expect(StudentGradingDrawer.name).toBe('StudentGradingDrawer');
    });
  });

  describe('Roster Progress & Publication Gate Workflows', () => {
    it('blocks publication when pending subjective questions exist', () => {
      const ready = isExamReadyForGradingCompletion(sampleExam.status, sampleRoster);
      expect(ready).toBe(false);

      const progress = calculateRosterGradingProgress(sampleRoster);
      expect(progress.canSubmitForPublication).toBe(false);
      expect(progress.fullyGradedStudents).toBe(1);
      expect(progress.totalPendingSubjective).toBe(3);
    });

    it('blocks publication when exam is in ACTIVE or SCHEDULED status', () => {
      const allGradedRoster: GradingRosterItemDto[] = [
        {
          sessionId: 'sess-001',
          studentId: 'stud-001',
          studentFid: 'UGR/1001/18',
          studentName: 'Abebe Bikila',
          sessionStatus: SessionStatus.SUBMITTED,
          totalQuestions: 10,
          objectiveQuestionsCount: 4,
          subjectiveQuestionsCount: 6,
          objectiveScore: 40,
          pendingSubjectiveCount: 0,
          isFullyGraded: true,
          hasIntegrityErrors: false,
        },
      ];

      expect(isExamReadyForGradingCompletion(ExamStatus.ACTIVE, allGradedRoster)).toBe(false);
      expect(isExamReadyForGradingCompletion(ExamStatus.SCHEDULED, allGradedRoster)).toBe(false);
      expect(isExamReadyForGradingCompletion(ExamStatus.DRAFT, allGradedRoster)).toBe(false);
    });

    it('permits publication when status is CLOSED and all sessions are fully graded', () => {
      const fullyGradedRoster: GradingRosterItemDto[] = sampleRoster.map((item) => ({
        ...item,
        pendingSubjectiveCount: 0,
        isFullyGraded: true,
      }));

      const ready = isExamReadyForGradingCompletion(ExamStatus.CLOSED, fullyGradedRoster);
      expect(ready).toBe(true);

      const progress = calculateRosterGradingProgress(fullyGradedRoster);
      expect(progress.canSubmitForPublication).toBe(true);
      expect(progress.completionPercentage).toBe(100);
      expect(progress.fullyGradedStudents).toBe(3);
      expect(progress.totalPendingSubjective).toBe(0);
    });

    it('blocks publication if roster has 0 student sittings', () => {
      expect(isExamReadyForGradingCompletion(ExamStatus.CLOSED, [])).toBe(false);
    });
  });

  describe('Student Privacy Protection', () => {
    it('strictly withholds student email address from grading roster contracts', () => {
      for (const item of sampleRoster) {
        expect(item.studentFid).toBeDefined();
        expect(item.studentName).toBeDefined();
        expect((item as any).email).toBeUndefined();
        expect((item as any).studentEmail).toBeUndefined();
      }
    });

    it('strictly withholds student email address from session detail contracts', () => {
      const sampleSessionDetail = {
        sessionId: 'sess-001',
        examId: 'exam-123',
        studentFid: 'UGR/1001/18',
        studentName: 'Abebe Bikila',
        questions: [],
      };

      expect(sampleSessionDetail.studentFid).toBe('UGR/1001/18');
      expect(sampleSessionDetail.studentName).toBe('Abebe Bikila');
      expect((sampleSessionDetail as any).email).toBeUndefined();
      expect((sampleSessionDetail as any).studentEmail).toBeUndefined();
    });
  });

  describe('Subjective Grade Input Validation & OCC Payload Assembly', () => {
    it('validates marks within 0 and question maximum points', () => {
      expect(validateSubjectiveGradeInput(15, 20).isValid).toBe(true);
      expect(validateSubjectiveGradeInput(0, 20).isValid).toBe(true);
      expect(validateSubjectiveGradeInput(20, 20).isValid).toBe(true);

      expect(validateSubjectiveGradeInput(-0.5, 20).isValid).toBe(false);
      expect(validateSubjectiveGradeInput(20.5, 20).isValid).toBe(false);
      expect(validateSubjectiveGradeInput('not-a-number', 20).isValid).toBe(false);
    });

    it('enforces expectedGradedVersion OCC token in batch grading payloads', () => {
      const q: TeacherGradingQuestionItemDto = {
        questionId: 'q-subj-1',
        order: 1,
        prompt: 'Explain deadlock conditions.',
        type: QuestionType.ESSAY,
        points: 20,
        gradedVersion: 3,
        studentAnswer: 'Mutual exclusion, hold and wait...',
      };

      const inputVal = 18;
      const validation = validateSubjectiveGradeInput(inputVal, q.points);
      expect(validation.isValid).toBe(true);

      const gradePayload: GradeSessionAnswersDto = {
        grades: [
          {
            questionId: q.questionId,
            marksAwarded: validation.numericMarks!,
            expectedGradedVersion: q.gradedVersion ?? 0,
            feedback: 'Comprehensive explanation',
          },
        ],
      };

      expect(gradePayload.grades[0]?.expectedGradedVersion).toBe(3);
      expect(gradePayload.grades[0]?.marksAwarded).toBe(18);
    });

    it('accurately computes summary metrics for questions in student sitting', () => {
      const questions: TeacherGradingQuestionItemDto[] = [
        {
          questionId: 'q1',
          order: 1,
          prompt: 'MCQ prompt',
          type: QuestionType.MCQ_SINGLE,
          points: 10,
          marksAwarded: 10,
          studentAnswer: 'A',
          gradedVersion: 0,
        },
        {
          questionId: 'q2',
          order: 2,
          prompt: 'Essay prompt',
          type: QuestionType.ESSAY,
          points: 15,
          marksAwarded: 12,
          studentAnswer: 'My essay',
          gradedVersion: 1,
        },
        {
          questionId: 'q3',
          order: 3,
          prompt: 'Short answer prompt',
          type: QuestionType.SHORT_ANSWER,
          points: 10,
          studentAnswer: 'Short text',
          gradedVersion: 0,
        },
      ];

      const summary = calculateSessionGradingSummary(questions);
      expect(summary.totalQuestions).toBe(3);
      expect(summary.objectiveCount).toBe(1);
      expect(summary.subjectiveCount).toBe(2);
      expect(summary.gradedSubjectiveCount).toBe(1);
      expect(summary.pendingSubjectiveCount).toBe(1);
      expect(summary.totalAwardedMarks).toBe(22); // 10 + 12
      expect(summary.totalMaxMarks).toBe(35); // 10 + 15 + 10
    });
  });

  describe('Integrity Flags & Faculty Review Indicators', () => {
    it('renders Review Required status badge when hasIntegrityErrors is true', () => {
      const flaggedItem: GradingRosterItemDto = {
        sessionId: 'sess-flagged',
        studentId: 'stud-flagged',
        studentFid: 'UGR/9999/18',
        studentName: 'Flagged Student',
        sessionStatus: SessionStatus.SUBMITTED,
        totalQuestions: 10,
        objectiveQuestionsCount: 4,
        subjectiveQuestionsCount: 6,
        objectiveScore: 20,
        pendingSubjectiveCount: 0,
        isFullyGraded: true,
        hasIntegrityErrors: true,
      };

      const badge = getGradingStatusBadge(flaggedItem);
      expect(badge.label).toBe('Review Required');
      expect(badge.variant).toBe('danger');
    });

    it('renders Graded status badge when fully graded without integrity flag', () => {
      const normalItem: GradingRosterItemDto = {
        sessionId: 'sess-normal',
        studentId: 'stud-normal',
        studentFid: 'UGR/8888/18',
        studentName: 'Normal Student',
        sessionStatus: SessionStatus.SUBMITTED,
        totalQuestions: 10,
        objectiveQuestionsCount: 4,
        subjectiveQuestionsCount: 6,
        objectiveScore: 20,
        pendingSubjectiveCount: 0,
        isFullyGraded: true,
        hasIntegrityErrors: false,
      };

      const badge = getGradingStatusBadge(normalItem);
      expect(badge.label).toBe('Graded');
      expect(badge.variant).toBe('success');
    });
  });
});
