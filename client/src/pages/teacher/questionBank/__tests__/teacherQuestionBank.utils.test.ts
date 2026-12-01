import { describe, expect, it } from 'vitest';
import axios from 'axios';
import {
  QuestionBankItemStatus,
  QuestionDifficulty,
  QuestionType,
  type QuestionBankItemDto,
} from '@exam-system/shared';
import {
  calculateTeacherQuestionBankMetrics,
  canTeacherModifyQuestion,
  filterTeacherQuestionBank,
  formatTagsDisplay,
  getQuestionBankStatusBadgeClass,
  getQuestionBankStatusLabel,
  getQuestionDifficultyBadge,
  getQuestionTypeLabel,
  parseOCCErrorMessage,
  parseTagsInput,
  validateQuestionBankItemInput,
} from '../teacherQuestionBank.utils';

describe('teacherQuestionBank.utils', () => {
  const sampleItems: QuestionBankItemDto[] = [
    {
      id: 'qb-1',
      courseId: 'course-1',
      courseCode: 'CS101',
      courseTitle: 'Introduction to Computer Science',
      authorTeacherId: 'teacher-1',
      authorName: 'Prof. Turing',
      lastModifiedBy: 'teacher-1',
      lastModifiedByName: 'Prof. Turing',
      type: QuestionType.MCQ_SINGLE,
      prompt: 'What does CPU stand for in computer systems?',
      options: [
        { id: 'opt-1', text: 'Central Processing Unit' },
        { id: 'opt-2', text: 'Computer Personal Unit' },
      ],
      correctAnswer: 'opt-1',
      explanation: 'CPU stands for Central Processing Unit.',
      defaultPoints: 2,
      difficulty: QuestionDifficulty.EASY,
      tags: ['hardware', 'architecture', 'fundamentals'],
      status: QuestionBankItemStatus.ACTIVE,
      version: 1,
      usageCount: 3,
      createdAt: '2026-11-01T10:00:00.000Z',
      updatedAt: '2026-11-01T10:00:00.000Z',
    },
    {
      id: 'qb-2',
      courseId: 'course-1',
      courseCode: 'CS101',
      courseTitle: 'Introduction to Computer Science',
      authorTeacherId: 'teacher-2',
      authorName: 'Prof. Lovelace',
      type: QuestionType.TRUE_FALSE,
      prompt: 'A byte consists of 8 bits.',
      correctAnswer: true,
      explanation: 'Standard bytes consist of 8 bits.',
      defaultPoints: 1,
      difficulty: QuestionDifficulty.EASY,
      tags: ['binary', 'fundamentals'],
      status: QuestionBankItemStatus.ACTIVE,
      version: 2,
      usageCount: 0,
      createdAt: '2026-11-02T10:00:00.000Z',
      updatedAt: '2026-11-02T11:00:00.000Z',
    },
    {
      id: 'qb-3',
      courseId: 'course-2',
      courseCode: 'CS201',
      courseTitle: 'Data Structures',
      authorTeacherId: 'teacher-1',
      authorName: 'Prof. Turing',
      type: QuestionType.ESSAY,
      prompt: 'Explain the difference between Dijkstra and A* search algorithms.',
      correctAnswer: 'Rubric: Dijkstra explores all uniform cost paths; A* uses a heuristic.',
      defaultPoints: 10,
      difficulty: QuestionDifficulty.HARD,
      tags: ['algorithms', 'graph', 'search'],
      status: QuestionBankItemStatus.ARCHIVED,
      version: 4,
      usageCount: 5,
      createdAt: '2026-10-15T10:00:00.000Z',
      updatedAt: '2026-11-05T10:00:00.000Z',
    },
  ];

  describe('Status badges and labels', () => {
    it('returns correct CSS classes for active and archived statuses', () => {
      expect(getQuestionBankStatusBadgeClass(QuestionBankItemStatus.ACTIVE)).toBe(
        'teacher-status-pill teacher-status-pill--active',
      );
      expect(getQuestionBankStatusBadgeClass(QuestionBankItemStatus.ARCHIVED)).toBe(
        'teacher-status-pill teacher-status-pill--archived',
      );
      expect(getQuestionBankStatusBadgeClass('OTHER')).toBe('teacher-status-pill');
    });

    it('returns human-readable labels for statuses', () => {
      expect(getQuestionBankStatusLabel(QuestionBankItemStatus.ACTIVE)).toBe('Active');
      expect(getQuestionBankStatusLabel(QuestionBankItemStatus.ARCHIVED)).toBe('Archived');
      expect(getQuestionBankStatusLabel('UNKNOWN')).toBe('UNKNOWN');
    });
  });

  describe('Re-exported helpers from teacherExams.utils', () => {
    it('formats difficulty badge and type labels correctly', () => {
      const badge = getQuestionDifficultyBadge(QuestionDifficulty.HARD);
      expect(badge.label).toBe('Hard');
      expect(badge.className).toBe('teacher-difficulty-badge--hard');

      expect(getQuestionTypeLabel(QuestionType.MCQ_SINGLE)).toBe('Single Choice (MCQ)');
      expect(getQuestionTypeLabel(QuestionType.ESSAY)).toBe('Essay / Rubric');
    });
  });

  describe('parseTagsInput & formatTagsDisplay', () => {
    it('handles empty, null, or undefined input gracefully', () => {
      expect(parseTagsInput('')).toEqual([]);
      expect(parseTagsInput('   ')).toEqual([]);
      expect(parseTagsInput(null as unknown as string)).toEqual([]);
      expect(parseTagsInput(undefined as unknown as string)).toEqual([]);
    });

    it('parses comma, semicolon, and newline separated strings into normalized tokens', () => {
      const input = 'Algorithms, Data Structures; Big-O\nRecursion,  trees  ';
      const result = parseTagsInput(input);
      expect(result).toEqual(['algorithms', 'data structures', 'big-o', 'recursion', 'trees']);
    });

    it('deduplicates tags and normalizes to lowercase', () => {
      const input = 'math, MATH, Math, algebra, ALGEBRA';
      expect(parseTagsInput(input)).toEqual(['math', 'algebra']);
    });

    it('truncates tags longer than 50 characters', () => {
      const longTag = 'a'.repeat(60);
      const result = parseTagsInput(longTag);
      expect(result[0]).toHaveLength(50);
      expect(result[0]).toBe('a'.repeat(50));
    });

    it('caps maximum tags at 20 tokens', () => {
      const manyTags = Array.from({ length: 30 }, (_, i) => `tag-${i}`).join(', ');
      const result = parseTagsInput(manyTags);
      expect(result).toHaveLength(20);
      expect(result[0]).toBe('tag-0');
      expect(result[19]).toBe('tag-19');
    });

    it('handles string array input directly', () => {
      const arrayInput = ['  GRAPH  ', 'TREE', 'graph'];
      expect(parseTagsInput(arrayInput)).toEqual(['graph', 'tree']);
    });

    it('formats tags for display as comma-separated string', () => {
      expect(formatTagsDisplay(['tag1', 'tag2', 'tag3'])).toBe('tag1, tag2, tag3');
      expect(formatTagsDisplay([])).toBe('');
      expect(formatTagsDisplay(undefined)).toBe('');
    });
  });

  describe('validateQuestionBankItemInput', () => {
    it('enforces courseId when isCreate is true', () => {
      const result = validateQuestionBankItemInput({
        isCreate: true,
        courseId: '',
        type: QuestionType.TRUE_FALSE,
        prompt: 'Is this a valid prompt?',
        correctAnswer: true,
        defaultPoints: 1,
      });

      expect(result.isValid).toBe(false);
      expect(result.errors.courseId).toBe('Please select a valid course section.');
    });

    it('allows empty courseId when isCreate is false (edit mode)', () => {
      const result = validateQuestionBankItemInput({
        isCreate: false,
        type: QuestionType.TRUE_FALSE,
        prompt: 'Is this a valid prompt?',
        correctAnswer: true,
        defaultPoints: 1,
      });

      expect(result.isValid).toBe(true);
      expect(result.errors.courseId).toBeUndefined();
    });

    it('validates core question semantics via validateQuestionInput', () => {
      // Empty prompt
      const emptyPrompt = validateQuestionBankItemInput({
        courseId: 'course-1',
        type: QuestionType.TRUE_FALSE,
        prompt: '   ',
        correctAnswer: true,
        defaultPoints: 1,
      });
      expect(emptyPrompt.isValid).toBe(false);
      expect(emptyPrompt.errors.prompt).toBe('Question prompt is required.');

      // Non-positive points
      const invalidPoints = validateQuestionBankItemInput({
        courseId: 'course-1',
        type: QuestionType.TRUE_FALSE,
        prompt: 'Valid prompt',
        correctAnswer: true,
        defaultPoints: 0,
      });
      expect(invalidPoints.isValid).toBe(false);
      expect(invalidPoints.errors.points).toBe('Points must be greater than zero.');

      // MCQ Single invalid correct answer
      const invalidMCQ = validateQuestionBankItemInput({
        courseId: 'course-1',
        type: QuestionType.MCQ_SINGLE,
        prompt: 'Which option is correct?',
        options: [
          { id: 'opt-1', text: 'Option A' },
          { id: 'opt-2', text: 'Option B' },
        ],
        correctAnswer: 'opt-nonexistent',
        defaultPoints: 2,
      });
      expect(invalidMCQ.isValid).toBe(false);
      expect(invalidMCQ.errors.correctAnswer).toBe(
        'Please select a valid option as the correct answer.',
      );
    });

    it('validates tags length and count limits', () => {
      const invalidTagLength = validateQuestionBankItemInput({
        courseId: 'course-1',
        type: QuestionType.SHORT_ANSWER,
        prompt: 'What is O(1)?',
        correctAnswer: 'Constant time',
        defaultPoints: 1,
        tags: ['a'.repeat(51)],
      });
      expect(invalidTagLength.isValid).toBe(false);
      expect(invalidTagLength.errors.tags).toBe('Each tag must be 50 characters or less.');

      const tooManyTags = validateQuestionBankItemInput({
        courseId: 'course-1',
        type: QuestionType.SHORT_ANSWER,
        prompt: 'What is O(1)?',
        correctAnswer: 'Constant time',
        defaultPoints: 1,
        tags: Array.from({ length: 25 }, (_, i) => `tag-${i}`),
      });
      expect(tooManyTags.isValid).toBe(false);
      expect(tooManyTags.errors.tags).toBe('A maximum of 20 tags is permitted.');
    });

    it('returns isValid: true for fully valid item', () => {
      const valid = validateQuestionBankItemInput({
        isCreate: true,
        courseId: 'course-1',
        type: QuestionType.MCQ_SINGLE,
        prompt: 'What is the capital of France?',
        options: [
          { id: 'opt-1', text: 'Paris' },
          { id: 'opt-2', text: 'London' },
        ],
        correctAnswer: 'opt-1',
        defaultPoints: 2,
        difficulty: QuestionDifficulty.EASY,
        explanation: 'Paris is the capital of France.',
        tags: ['geography', 'capitals'],
      });
      expect(valid.isValid).toBe(true);
      expect(valid.errors).toEqual({});
    });
  });

  describe('filterTeacherQuestionBank', () => {
    it('returns all items when filters are default and query is empty', () => {
      const filtered = filterTeacherQuestionBank(sampleItems);
      expect(filtered).toHaveLength(3);
    });

    it('filters by search query matching prompt text', () => {
      const filtered = filterTeacherQuestionBank(sampleItems, 'CPU');
      expect(filtered).toHaveLength(1);
      expect(filtered[0]?.id).toBe('qb-1');
    });

    it('filters by search query matching tag text', () => {
      const filtered = filterTeacherQuestionBank(sampleItems, 'graph');
      expect(filtered).toHaveLength(1);
      expect(filtered[0]?.id).toBe('qb-3');
    });

    it('filters by search query matching author name', () => {
      const filtered = filterTeacherQuestionBank(sampleItems, 'Lovelace');
      expect(filtered).toHaveLength(1);
      expect(filtered[0]?.id).toBe('qb-2');
    });

    it('filters by question type', () => {
      const mcqOnly = filterTeacherQuestionBank(sampleItems, '', QuestionType.MCQ_SINGLE);
      expect(mcqOnly).toHaveLength(1);
      expect(mcqOnly[0]?.id).toBe('qb-1');

      const essayOnly = filterTeacherQuestionBank(sampleItems, '', QuestionType.ESSAY);
      expect(essayOnly).toHaveLength(1);
      expect(essayOnly[0]?.id).toBe('qb-3');
    });

    it('filters by difficulty', () => {
      const hardOnly = filterTeacherQuestionBank(
        sampleItems,
        '',
        'all',
        QuestionDifficulty.HARD,
      );
      expect(hardOnly).toHaveLength(1);
      expect(hardOnly[0]?.id).toBe('qb-3');

      const easyOnly = filterTeacherQuestionBank(
        sampleItems,
        '',
        'all',
        QuestionDifficulty.EASY,
      );
      expect(easyOnly).toHaveLength(2);
    });

    it('filters by status', () => {
      const activeOnly = filterTeacherQuestionBank(
        sampleItems,
        '',
        'all',
        'all',
        QuestionBankItemStatus.ACTIVE,
      );
      expect(activeOnly).toHaveLength(2);

      const archivedOnly = filterTeacherQuestionBank(
        sampleItems,
        '',
        'all',
        'all',
        QuestionBankItemStatus.ARCHIVED,
      );
      expect(archivedOnly).toHaveLength(1);
      expect(archivedOnly[0]?.id).toBe('qb-3');
    });

    it('filters by exact tag match', () => {
      const fundamentalsTag = filterTeacherQuestionBank(
        sampleItems,
        '',
        'all',
        'all',
        'all',
        'fundamentals',
      );
      expect(fundamentalsTag).toHaveLength(2);

      const nonExistentTag = filterTeacherQuestionBank(
        sampleItems,
        '',
        'all',
        'all',
        'all',
        'nonexistent',
      );
      expect(nonExistentTag).toHaveLength(0);
    });

    it('combines multiple filters simultaneously', () => {
      const combined = filterTeacherQuestionBank(
        sampleItems,
        'byte',
        QuestionType.TRUE_FALSE,
        QuestionDifficulty.EASY,
        QuestionBankItemStatus.ACTIVE,
        'binary',
      );
      expect(combined).toHaveLength(1);
      expect(combined[0]?.id).toBe('qb-2');
    });
  });

  describe('canTeacherModifyQuestion', () => {
    it('returns true when teacher matches authorTeacherId', () => {
      expect(canTeacherModifyQuestion(sampleItems[0]!, 'teacher-1')).toBe(true);
    });

    it('returns false when teacher does not match authorTeacherId', () => {
      expect(canTeacherModifyQuestion(sampleItems[0]!, 'teacher-2')).toBe(false);
    });

    it('returns false when current teacher id is missing', () => {
      expect(canTeacherModifyQuestion(sampleItems[0]!, undefined)).toBe(false);
      expect(canTeacherModifyQuestion(sampleItems[0]!, '')).toBe(false);
    });
  });

  describe('parseOCCErrorMessage', () => {
    it('handles null or undefined error input', () => {
      expect(parseOCCErrorMessage(null)).toEqual({ isConflict: false, message: '' });
      expect(parseOCCErrorMessage(undefined)).toEqual({ isConflict: false, message: '' });
    });

    it('handles generic non-conflict errors', () => {
      const error = new Error('Network error');
      const result = parseOCCErrorMessage(error);
      expect(result.isConflict).toBe(false);
      expect(result.message).toBe('Network error');
    });

    it('parses AxiosError with 409 status and extracts server version', () => {
      const axiosError = new axios.AxiosError(
        'Request failed with status code 409',
        'ERR_BAD_REQUEST',
        undefined,
        undefined,
        {
          status: 409,
          statusText: 'Conflict',
          headers: {},
          config: { headers: {} as any },
          data: {
            message:
              'Concurrent modification detected. Current version is 3, submitted version was 2. Please refresh and retry.',
          },
        } as any,
      );

      const result = parseOCCErrorMessage(axiosError);
      expect(result.isConflict).toBe(true);
      expect(result.serverVersion).toBe(3);
      expect(result.message).toContain('current version: 3');
    });

    it('parses error with concurrent modification in message when status code is omitted', () => {
      const error = new Error('Concurrent modification detected during save');
      const result = parseOCCErrorMessage(error);
      expect(result.isConflict).toBe(true);
      expect(result.message).toContain('This question was updated in another session');
    });
  });

  describe('calculateTeacherQuestionBankMetrics', () => {
    it('computes accurate totals, statuses, usages, types, and difficulties', () => {
      const metrics = calculateTeacherQuestionBankMetrics(sampleItems);
      expect(metrics.total).toBe(3);
      expect(metrics.active).toBe(2);
      expect(metrics.archived).toBe(1);
      expect(metrics.totalUsage).toBe(8); // 3 + 0 + 5

      expect(metrics.byType[QuestionType.MCQ_SINGLE]).toBe(1);
      expect(metrics.byType[QuestionType.TRUE_FALSE]).toBe(1);
      expect(metrics.byType[QuestionType.ESSAY]).toBe(1);
      expect(metrics.byType[QuestionType.SHORT_ANSWER]).toBe(0);

      expect(metrics.byDifficulty[QuestionDifficulty.EASY]).toBe(2);
      expect(metrics.byDifficulty[QuestionDifficulty.HARD]).toBe(1);
      expect(metrics.byDifficulty[QuestionDifficulty.MEDIUM]).toBe(0);
    });

    it('handles empty items array gracefully', () => {
      const metrics = calculateTeacherQuestionBankMetrics([]);
      expect(metrics.total).toBe(0);
      expect(metrics.active).toBe(0);
      expect(metrics.archived).toBe(0);
      expect(metrics.totalUsage).toBe(0);
    });
  });
});

