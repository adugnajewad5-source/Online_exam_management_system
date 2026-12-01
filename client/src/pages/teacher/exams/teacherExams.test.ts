import { describe, expect, it } from 'vitest';
import {
  ExamStatus,
  ExamType,
  QuestionDifficulty,
  QuestionType,
  ShowCorrectAnswers,
  type ExamDto,
  type QuestionDto,
  type QuestionBankItemDto,
} from '@exam-system/shared';
import {
  calculateTeacherExamMetrics,
  checkExamSchedulingReadiness,
  filterTeacherExams,
  formatExamDate,
  formatExamDuration,
  getExamErrorMessage,
  getExamStatusBadgeClass,
  getExamStatusLabel,
  getExamTypeLabel,
  getQuestionDifficultyBadge,
  getQuestionTypeLabel,
  validateExamInput,
  validateQuestionInput,
  isQuestionAlreadyLinked,
  isBankItemAlreadyInExam,
  calculateImportPointsPreview,
  validateExportTags,
} from './teacherExams.utils';

describe('teacherExams.utils', () => {
  const sampleExams: ExamDto[] = [
    {
      id: 'exam-1',
      classId: 'class-1',
      courseId: 'course-1',
      termId: 'term-1',
      teacherId: 'teacher-1',
      title: 'CS101 Midterm Exam',
      type: ExamType.MIDTERM,
      durationMinutes: 90,
      totalMarks: 50,
      passingMarks: 25,
      availableFrom: '2026-11-01T09:00:00.000Z',
      availableTo: '2026-11-01T12:00:00.000Z',
      status: ExamStatus.DRAFT,
      showCorrectAnswers: ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED,
      shuffleQuestions: true,
      questionCount: 10,
      course: {
        id: 'course-1',
        code: 'CS101',
        title: 'Introduction to Programming',
      },
      class: {
        id: 'class-1',
        sectionCode: 'SEC-A',
        capacity: 40,
        enrolledCount: 35,
      },
      createdAt: '2026-10-31T00:00:00.000Z',
      updatedAt: '2026-10-31T00:00:00.000Z',
    },
    {
      id: 'exam-2',
      classId: 'class-2',
      courseId: 'course-2',
      termId: 'term-1',
      teacherId: 'teacher-1',
      title: 'Algorithms Quiz 1',
      type: ExamType.QUIZ,
      durationMinutes: 30,
      totalMarks: 20,
      availableFrom: '2026-11-05T14:00:00.000Z',
      availableTo: '2026-11-05T15:00:00.000Z',
      status: ExamStatus.SCHEDULED,
      showCorrectAnswers: ShowCorrectAnswers.AFTER_SUBMISSION,
      shuffleQuestions: false,
      questionCount: 5,
      course: {
        id: 'course-2',
        code: 'CS201',
        title: 'Data Structures and Algorithms',
      },
      class: {
        id: 'class-2',
        sectionCode: 'SEC-B',
        capacity: 30,
        enrolledCount: 28,
      },
      createdAt: '2026-10-31T00:00:00.000Z',
      updatedAt: '2026-10-31T00:00:00.000Z',
    },
    {
      id: 'exam-3',
      classId: 'class-1',
      courseId: 'course-1',
      termId: 'term-1',
      teacherId: 'teacher-1',
      title: 'Programming Practice Test',
      type: ExamType.PRACTICE,
      durationMinutes: 45,
      totalMarks: 30,
      availableFrom: '2026-10-30T09:00:00.000Z',
      availableTo: '2026-10-30T18:00:00.000Z',
      status: ExamStatus.ACTIVE,
      showCorrectAnswers: ShowCorrectAnswers.AFTER_SUBMISSION,
      shuffleQuestions: false,
      questionCount: 8,
      course: {
        id: 'course-1',
        code: 'CS101',
        title: 'Introduction to Programming',
      },
      class: {
        id: 'class-1',
        sectionCode: 'SEC-A',
        capacity: 40,
        enrolledCount: 35,
      },
      createdAt: '2026-10-30T00:00:00.000Z',
      updatedAt: '2026-10-30T00:00:00.000Z',
    },
  ];

  describe('calculateTeacherExamMetrics', () => {
    it('accurately tallies examinations by status', () => {
      const metrics = calculateTeacherExamMetrics(sampleExams);
      expect(metrics.total).toBe(3);
      expect(metrics.draft).toBe(1);
      expect(metrics.scheduled).toBe(1);
      expect(metrics.active).toBe(1);
      expect(metrics.closed).toBe(0);
      expect(metrics.gradingComplete).toBe(0);
      expect(metrics.published).toBe(0);
    });

    it('handles empty exam lists gracefully', () => {
      const metrics = calculateTeacherExamMetrics([]);
      expect(metrics.total).toBe(0);
      expect(metrics.draft).toBe(0);
      expect(metrics.scheduled).toBe(0);
    });
  });

  describe('filterTeacherExams', () => {
    it('returns all items when query and filters are empty or "all"', () => {
      const result = filterTeacherExams(sampleExams, '', 'all', 'all');
      expect(result).toHaveLength(3);
    });

    it('filters by examination title', () => {
      const result = filterTeacherExams(sampleExams, 'algorithms');
      expect(result).toHaveLength(1);
      expect(result[0]!.id).toBe('exam-2');
    });

    it('filters by course code', () => {
      const result = filterTeacherExams(sampleExams, 'CS101');
      expect(result).toHaveLength(2);
    });

    it('filters by section code', () => {
      const result = filterTeacherExams(sampleExams, 'SEC-B');
      expect(result).toHaveLength(1);
      expect(result[0]!.id).toBe('exam-2');
    });

    it('filters by exam status', () => {
      const draftResult = filterTeacherExams(sampleExams, '', ExamStatus.DRAFT);
      expect(draftResult).toHaveLength(1);
      expect(draftResult[0]!.id).toBe('exam-1');

      const scheduledResult = filterTeacherExams(sampleExams, '', ExamStatus.SCHEDULED);
      expect(scheduledResult).toHaveLength(1);
      expect(scheduledResult[0]!.id).toBe('exam-2');
    });

    it('filters by assigned class section ID', () => {
      const result = filterTeacherExams(sampleExams, '', 'all', 'class-2');
      expect(result).toHaveLength(1);
      expect(result[0]!.id).toBe('exam-2');
    });
  });

  describe('formatExamDate & formatExamDuration', () => {
    it('formats ISO dates correctly and handles falsy input', () => {
      expect(formatExamDate()).toBe('—');
      expect(formatExamDate('invalid-date')).toBe('Invalid date');
      const formatted = formatExamDate('2026-11-01T09:00:00.000Z');
      expect(formatted).toContain('2026');
    });

    it('formats duration in minutes, hours, and combinations', () => {
      expect(formatExamDuration()).toBe('—');
      expect(formatExamDuration(0)).toBe('—');
      expect(formatExamDuration(45)).toBe('45 mins');
      expect(formatExamDuration(60)).toBe('1 hr');
      expect(formatExamDuration(120)).toBe('2 hrs');
      expect(formatExamDuration(90)).toBe('1h 30m');
    });
  });

  describe('status and type labels & badges', () => {
    it('maps all examination statuses to badges and labels', () => {
      expect(getExamStatusLabel(ExamStatus.DRAFT)).toBe('Draft');
      expect(getExamStatusLabel(ExamStatus.SCHEDULED)).toBe('Scheduled');
      expect(getExamStatusLabel(ExamStatus.ACTIVE)).toBe('In Progress');
      expect(getExamStatusLabel(ExamStatus.CLOSED)).toBe('Closed');
      expect(getExamStatusLabel(ExamStatus.GRADING_COMPLETE)).toBe('Grading Complete');
      expect(getExamStatusLabel(ExamStatus.PUBLISHED)).toBe('Published');

      expect(getExamStatusBadgeClass(ExamStatus.DRAFT)).toContain('teacher-status-pill--draft');
      expect(getExamStatusBadgeClass(ExamStatus.SCHEDULED)).toContain('teacher-status-pill--scheduled');
      expect(getExamStatusBadgeClass(ExamStatus.ACTIVE)).toContain('teacher-status-pill--active');
    });

    it('maps exam types and question types to friendly names', () => {
      expect(getExamTypeLabel(ExamType.QUIZ)).toBe('Quiz');
      expect(getExamTypeLabel(ExamType.MIDTERM)).toBe('Midterm Exam');
      expect(getExamTypeLabel(ExamType.FINAL)).toBe('Final Exam');

      expect(getQuestionTypeLabel(QuestionType.MCQ_SINGLE)).toBe('Single Choice (MCQ)');
      expect(getQuestionTypeLabel(QuestionType.MCQ_MULTI)).toBe('Multiple Select (MCQ)');
      expect(getQuestionTypeLabel(QuestionType.TRUE_FALSE)).toBe('True / False');
      expect(getQuestionTypeLabel(QuestionType.SHORT_ANSWER)).toBe('Short Answer');
      expect(getQuestionTypeLabel(QuestionType.ESSAY)).toBe('Essay / Rubric');
    });

    it('maps question difficulty levels', () => {
      expect(getQuestionDifficultyBadge(QuestionDifficulty.EASY).label).toBe('Easy');
      expect(getQuestionDifficultyBadge(QuestionDifficulty.MEDIUM).label).toBe('Medium');
      expect(getQuestionDifficultyBadge(QuestionDifficulty.HARD).label).toBe('Hard');
    });
  });

  describe('validateExamInput', () => {
    const futureFrom = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const futureTo = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();

    it('passes on valid exam creation input', () => {
      const result = validateExamInput({
        classId: 'class-1',
        title: 'Valid Final Examination',
        type: ExamType.FINAL,
        durationMinutes: 120,
        passingMarks: 50,
        availableFrom: futureFrom,
        availableTo: futureTo,
        isCreate: true,
      });

      expect(result.isValid).toBe(true);
      expect(result.errors).toEqual({});
    });

    it('rejects missing classId on creation', () => {
      const result = validateExamInput({
        classId: '',
        title: 'Final Exam',
        durationMinutes: 60,
        availableFrom: futureFrom,
        availableTo: futureTo,
        isCreate: true,
      });

      expect(result.isValid).toBe(false);
      expect(result.errors.classId).toBeDefined();
    });

    it('rejects invalid duration values', () => {
      const tooShort = validateExamInput({
        title: 'Final Exam',
        durationMinutes: 4,
        availableFrom: futureFrom,
        availableTo: futureTo,
      });
      expect(tooShort.isValid).toBe(false);
      expect(tooShort.errors.durationMinutes).toBeDefined();

      const tooLong = validateExamInput({
        title: 'Final Exam',
        durationMinutes: 400,
        availableFrom: futureFrom,
        availableTo: futureTo,
      });
      expect(tooLong.isValid).toBe(false);
      expect(tooLong.errors.durationMinutes).toBeDefined();
    });

    it('rejects closing dates that occur before opening dates', () => {
      const inverted = validateExamInput({
        title: 'Final Exam',
        durationMinutes: 60,
        availableFrom: futureTo,
        availableTo: futureFrom,
      });
      expect(inverted.isValid).toBe(false);
      expect(inverted.errors.availableTo).toBeDefined();
    });
  });

  describe('validateQuestionInput for all 5 question types', () => {
    it('validates MCQ_SINGLE: requires >= 2 options and matching correctAnswer', () => {
      const invalidOptions = validateQuestionInput({
        type: QuestionType.MCQ_SINGLE,
        prompt: 'What is 2 + 2?',
        points: 2,
        options: [{ id: 'opt-1', text: '4' }],
        correctAnswer: 'opt-1',
      });
      expect(invalidOptions.isValid).toBe(false);
      expect(invalidOptions.errors.options).toBeDefined();

      const invalidAnswer = validateQuestionInput({
        type: QuestionType.MCQ_SINGLE,
        prompt: 'What is 2 + 2?',
        points: 2,
        options: [
          { id: 'opt-1', text: '4' },
          { id: 'opt-2', text: '5' },
        ],
        correctAnswer: 'non-existent-id',
      });
      expect(invalidAnswer.isValid).toBe(false);
      expect(invalidAnswer.errors.correctAnswer).toBeDefined();

      const valid = validateQuestionInput({
        type: QuestionType.MCQ_SINGLE,
        prompt: 'What is 2 + 2?',
        points: 2,
        options: [
          { id: 'opt-1', text: '4' },
          { id: 'opt-2', text: '5' },
        ],
        correctAnswer: 'opt-1',
      });
      expect(valid.isValid).toBe(true);
    });

    it('validates MCQ_MULTI: requires >= 2 options and array of matching answer IDs', () => {
      const invalidAnswer = validateQuestionInput({
        type: QuestionType.MCQ_MULTI,
        prompt: 'Select prime numbers',
        points: 3,
        options: [
          { id: 'opt-1', text: '2' },
          { id: 'opt-2', text: '3' },
          { id: 'opt-3', text: '4' },
        ],
        correctAnswer: [], // empty array invalid
      });
      expect(invalidAnswer.isValid).toBe(false);
      expect(invalidAnswer.errors.correctAnswer).toBeDefined();

      const valid = validateQuestionInput({
        type: QuestionType.MCQ_MULTI,
        prompt: 'Select prime numbers',
        points: 3,
        options: [
          { id: 'opt-1', text: '2' },
          { id: 'opt-2', text: '3' },
          { id: 'opt-3', text: '4' },
        ],
        correctAnswer: ['opt-1', 'opt-2'],
      });
      expect(valid.isValid).toBe(true);
    });

    it('validates TRUE_FALSE: requires boolean correctAnswer', () => {
      const invalid = validateQuestionInput({
        type: QuestionType.TRUE_FALSE,
        prompt: 'The sky is blue',
        points: 1,
        correctAnswer: 'true', // string is invalid, must be boolean
      });
      expect(invalid.isValid).toBe(false);
      expect(invalid.errors.correctAnswer).toBeDefined();

      const valid = validateQuestionInput({
        type: QuestionType.TRUE_FALSE,
        prompt: 'The sky is blue',
        points: 1,
        correctAnswer: true,
      });
      expect(valid.isValid).toBe(true);
    });

    it('validates SHORT_ANSWER: requires non-empty string', () => {
      const invalid = validateQuestionInput({
        type: QuestionType.SHORT_ANSWER,
        prompt: 'Capital of Ethiopia',
        points: 2,
        correctAnswer: '   ',
      });
      expect(invalid.isValid).toBe(false);
      expect(invalid.errors.correctAnswer).toBeDefined();

      const valid = validateQuestionInput({
        type: QuestionType.SHORT_ANSWER,
        prompt: 'Capital of Ethiopia',
        points: 2,
        correctAnswer: 'Addis Ababa',
      });
      expect(valid.isValid).toBe(true);
    });

    it('validates ESSAY: requires rubric / evaluation criteria', () => {
      const invalid = validateQuestionInput({
        type: QuestionType.ESSAY,
        prompt: 'Discuss polymorphism in OOP',
        points: 10,
        correctAnswer: '',
      });
      expect(invalid.isValid).toBe(false);
      expect(invalid.errors.correctAnswer).toBeDefined();

      const valid = validateQuestionInput({
        type: QuestionType.ESSAY,
        prompt: 'Discuss polymorphism in OOP',
        points: 10,
        correctAnswer: 'Full marks: defines runtime and compile-time polymorphism with code examples.',
      });
      expect(valid.isValid).toBe(true);
    });
  });

  describe('checkExamSchedulingReadiness', () => {
    it('verifies scheduling readiness requirements', () => {
      const readyExam = {
        status: ExamStatus.DRAFT,
        questionCount: 5,
        totalMarks: 25,
        availableTo: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      };
      const readiness = checkExamSchedulingReadiness(readyExam);
      expect(readiness.isReady).toBe(true);
      expect(readiness.reasons).toHaveLength(0);
    });

    it('rejects scheduling if question count is 0', () => {
      const unreadyExam = {
        status: ExamStatus.DRAFT,
        questionCount: 0,
        totalMarks: 0,
        availableTo: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      };
      const readiness = checkExamSchedulingReadiness(unreadyExam);
      expect(readiness.isReady).toBe(false);
      expect(readiness.checks.hasQuestions).toBe(false);
    });

    it('rejects scheduling if deadline has passed', () => {
      const expiredExam = {
        status: ExamStatus.DRAFT,
        questionCount: 3,
        totalMarks: 15,
        availableTo: new Date(Date.now() - 1000).toISOString(),
      };
      const readiness = checkExamSchedulingReadiness(expiredExam);
      expect(readiness.isReady).toBe(false);
      expect(readiness.checks.isFutureDeadline).toBe(false);
    });
  });

  describe('getExamErrorMessage', () => {
    it('returns standard messages for status codes', () => {
      expect(getExamErrorMessage(new Error('Network error'))).toBe('Network error');
    });
  });

  describe('isQuestionAlreadyLinked', () => {
    it('returns true when questionBankItemId is present', () => {
      const q = {
        id: 'q-1',
        examId: 'exam-1',
        order: 1,
        type: QuestionType.MCQ_SINGLE,
        prompt: 'Test',
        points: 5,
        difficulty: QuestionDifficulty.EASY,
        questionBankItemId: 'bank-item-123',
        createdAt: '2026-11-01',
        updatedAt: '2026-11-01',
      } as QuestionDto;
      expect(isQuestionAlreadyLinked(q)).toBe(true);
    });

    it('returns false when questionBankItemId is undefined or null', () => {
      const q = {
        id: 'q-1',
        examId: 'exam-1',
        order: 1,
        type: QuestionType.MCQ_SINGLE,
        prompt: 'Test',
        points: 5,
        difficulty: QuestionDifficulty.EASY,
        createdAt: '2026-11-01',
        updatedAt: '2026-11-01',
      } as QuestionDto;
      expect(isQuestionAlreadyLinked(q)).toBe(false);
      expect(isQuestionAlreadyLinked(null)).toBe(false);
      expect(isQuestionAlreadyLinked(undefined)).toBe(false);
    });
  });

  describe('isBankItemAlreadyInExam', () => {
    const existingQuestions = [
      {
        id: 'q-1',
        examId: 'exam-1',
        order: 1,
        type: QuestionType.MCQ_SINGLE,
        prompt: 'Test 1',
        points: 2,
        difficulty: QuestionDifficulty.EASY,
        questionBankItemId: 'qb-100',
        createdAt: '2026-11-01',
        updatedAt: '2026-11-01',
      },
      {
        id: 'q-2',
        examId: 'exam-1',
        order: 2,
        type: QuestionType.TRUE_FALSE,
        prompt: 'Test 2',
        points: 3,
        difficulty: QuestionDifficulty.MEDIUM,
        createdAt: '2026-11-01',
        updatedAt: '2026-11-01',
      },
    ] as QuestionDto[];

    it('returns true if the bank item id matches an existing question', () => {
      expect(isBankItemAlreadyInExam('qb-100', existingQuestions)).toBe(true);
    });

    it('returns false if the bank item id does not match any existing question', () => {
      expect(isBankItemAlreadyInExam('qb-200', existingQuestions)).toBe(false);
    });
  });

  describe('calculateImportPointsPreview', () => {
    it('sums defaultPoints correctly across QuestionBankItemDto items', () => {
      const items = [
        { id: '1', defaultPoints: 5 } as QuestionBankItemDto,
        { id: '2', defaultPoints: 3 } as QuestionBankItemDto,
        { id: '3', defaultPoints: 4.5 } as QuestionBankItemDto,
      ];
      expect(calculateImportPointsPreview(items)).toBe(12.5);
    });

    it('returns 0 for empty selection', () => {
      expect(calculateImportPointsPreview([])).toBe(0);
    });
  });

  describe('validateExportTags', () => {
    it('sanitizes and deduplicates valid tags', () => {
      const result = validateExportTags(['algorithms', ' trees ', 'Algorithms', 'data-structures']);
      expect(result.isValid).toBe(true);
      expect(result.tags).toEqual(['algorithms', 'trees', 'data-structures']);
      expect(result.error).toBeUndefined();
    });

    it('handles comma-separated string input', () => {
      const result = validateExportTags('midterm, exam, 2026, exam');
      expect(result.isValid).toBe(true);
      expect(result.tags).toEqual(['midterm', 'exam', '2026']);
    });

    it('rejects tags longer than 50 characters', () => {
      const longTag = 'a'.repeat(51);
      const result = validateExportTags(['valid', longTag]);
      expect(result.isValid).toBe(false);
      expect(result.error).toContain('exceeds maximum allowed length of 50 characters');
      expect(result.tags).toHaveLength(0);
    });

    it('ignores empty and whitespace-only tags', () => {
      const result = validateExportTags(['', '   ', 'valid-tag']);
      expect(result.isValid).toBe(true);
      expect(result.tags).toEqual(['valid-tag']);
    });
  });
});


