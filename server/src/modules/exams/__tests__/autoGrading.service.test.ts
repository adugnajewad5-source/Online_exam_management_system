import {
  ExamStatus,
  QuestionType,
  SessionStatus,
  ShowCorrectAnswers,
} from '@exam-system/shared';
import {
  calculateExamSessionTotals,
  calculateObjectiveQuestionScore,
  canStudentViewAnswerKey,
  evaluateSessionAnswers,
  extractValidQuestionId,
  QuestionLike,
  validateQuestionConfiguration,
  verifyExamAuthoritativePoints,
} from '../autoGrading.service';

describe('autoGrading.service (Stage 4 Checkpoint 1)', () => {
  // ── 1. Question Configuration Validation ─────────────────────────────────

  describe('validateQuestionConfiguration', () => {
    it('validates correct MCQ_SINGLE question configuration', () => {
      const q: QuestionLike = {
        order: 1,
        type: QuestionType.MCQ_SINGLE,
        points: 2,
        options: [
          { id: 'opt1', text: 'Option 1' },
          { id: 'opt2', text: 'Option 2' },
        ],
        correctAnswer: 'opt1',
      };
      expect(validateQuestionConfiguration(q)).toEqual({ isValid: true });
    });

    it('rejects MCQ_SINGLE when correctAnswer does not match any option ID', () => {
      const q: QuestionLike = {
        order: 1,
        type: QuestionType.MCQ_SINGLE,
        points: 2,
        options: [
          { id: 'opt1', text: 'Option 1' },
          { id: 'opt2', text: 'Option 2' },
        ],
        correctAnswer: 'opt999',
      };
      const result = validateQuestionConfiguration(q);
      expect(result.isValid).toBe(false);
      expect(result.error).toContain("does not match any valid option ID");
    });

    it('rejects MCQ_SINGLE with duplicate option IDs', () => {
      const q: QuestionLike = {
        order: 1,
        type: QuestionType.MCQ_SINGLE,
        points: 2,
        options: [
          { id: 'opt1', text: 'Option 1' },
          { id: 'opt1', text: 'Option 2' },
        ],
        correctAnswer: 'opt1',
      };
      const result = validateQuestionConfiguration(q);
      expect(result.isValid).toBe(false);
      expect(result.error).toContain("Duplicate option ID 'opt1'");
    });

    it('rejects MCQ_SINGLE with fewer than 2 options', () => {
      const q: QuestionLike = {
        order: 1,
        type: QuestionType.MCQ_SINGLE,
        points: 2,
        options: [{ id: 'opt1', text: 'Option 1' }],
        correctAnswer: 'opt1',
      };
      const result = validateQuestionConfiguration(q);
      expect(result.isValid).toBe(false);
      expect(result.error).toContain('at least 2 options');
    });

    it('validates correct MCQ_MULTI question configuration', () => {
      const q: QuestionLike = {
        order: 2,
        type: QuestionType.MCQ_MULTI,
        points: 3,
        options: [
          { id: 'opt1', text: 'Alpha' },
          { id: 'opt2', text: 'Beta' },
          { id: 'opt3', text: 'Gamma' },
        ],
        correctAnswer: ['opt1', 'opt3'],
      };
      expect(validateQuestionConfiguration(q)).toEqual({ isValid: true });
    });

    it('rejects MCQ_MULTI when correctAnswer contains an invalid option ID', () => {
      const q: QuestionLike = {
        order: 2,
        type: QuestionType.MCQ_MULTI,
        points: 3,
        options: [
          { id: 'opt1', text: 'Alpha' },
          { id: 'opt2', text: 'Beta' },
        ],
        correctAnswer: ['opt1', 'opt999'],
      };
      const result = validateQuestionConfiguration(q);
      expect(result.isValid).toBe(false);
      expect(result.error).toContain('matching option IDs');
    });

    it('rejects MCQ_MULTI with duplicate IDs in correctAnswer', () => {
      const q: QuestionLike = {
        order: 2,
        type: QuestionType.MCQ_MULTI,
        points: 3,
        options: [
          { id: 'opt1', text: 'Alpha' },
          { id: 'opt2', text: 'Beta' },
        ],
        correctAnswer: ['opt1', 'opt1'],
      };
      const result = validateQuestionConfiguration(q);
      expect(result.isValid).toBe(false);
      expect(result.error).toContain('contains duplicate option IDs');
    });

    it('validates correct TRUE_FALSE question configuration', () => {
      const qTrue: QuestionLike = {
        order: 3,
        type: QuestionType.TRUE_FALSE,
        points: 1,
        correctAnswer: true,
      };
      const qFalse: QuestionLike = {
        order: 4,
        type: QuestionType.TRUE_FALSE,
        points: 1,
        correctAnswer: false,
      };
      expect(validateQuestionConfiguration(qTrue)).toEqual({ isValid: true });
      expect(validateQuestionConfiguration(qFalse)).toEqual({ isValid: true });
    });

    it('rejects TRUE_FALSE when correctAnswer is non-boolean', () => {
      const q: QuestionLike = {
        order: 3,
        type: QuestionType.TRUE_FALSE,
        points: 1,
        correctAnswer: 'true' as unknown,
      };
      const result = validateQuestionConfiguration(q);
      expect(result.isValid).toBe(false);
      expect(result.error).toContain('must be a boolean');
    });

    it('rejects question with non-positive or NaN points', () => {
      const qZero: QuestionLike = {
        order: 1,
        type: QuestionType.TRUE_FALSE,
        points: 0,
        correctAnswer: true,
      };
      const qNaN: QuestionLike = {
        order: 1,
        type: QuestionType.TRUE_FALSE,
        points: NaN,
        correctAnswer: true,
      };
      expect(validateQuestionConfiguration(qZero).isValid).toBe(false);
      expect(validateQuestionConfiguration(qNaN).isValid).toBe(false);
    });

    it('validates SHORT_ANSWER and ESSAY configurations', () => {
      const qShort: QuestionLike = {
        order: 5,
        type: QuestionType.SHORT_ANSWER,
        points: 5,
        correctAnswer: 'Photosynthesis',
      };
      const qEssay: QuestionLike = {
        order: 6,
        type: QuestionType.ESSAY,
        points: 10,
        correctAnswer: 'Rubric: Detail cellular mechanics and ATP generation.',
      };
      expect(validateQuestionConfiguration(qShort)).toEqual({ isValid: true });
      expect(validateQuestionConfiguration(qEssay)).toEqual({ isValid: true });

      const qEmptyShort: QuestionLike = {
        order: 5,
        type: QuestionType.SHORT_ANSWER,
        points: 5,
        correctAnswer: '   ',
      };
      expect(validateQuestionConfiguration(qEmptyShort).isValid).toBe(false);
    });
  });

  // ── 2. Objective Question Scoring Engine ──────────────────────────────────

  describe('calculateObjectiveQuestionScore', () => {
    describe('MCQ_SINGLE', () => {
      const q: QuestionLike = {
        id: 'q1',
        order: 1,
        type: QuestionType.MCQ_SINGLE,
        points: 2.5,
        options: [
          { id: 'optA', text: 'Option A' },
          { id: 'optB', text: 'Option B' },
        ],
        correctAnswer: 'optA',
      };

      it('awards full points on exact string match', () => {
        const result = calculateObjectiveQuestionScore(q, 'optA');
        expect(result).toEqual({ marksAwarded: 2.5, isCorrect: true });
      });

      it('awards 0 points on wrong option', () => {
        const result = calculateObjectiveQuestionScore(q, 'optB');
        expect(result).toEqual({ marksAwarded: 0, isCorrect: false });
      });

      it('trims whitespace cleanly', () => {
        const result = calculateObjectiveQuestionScore(q, '  optA  ');
        expect(result).toEqual({ marksAwarded: 2.5, isCorrect: true });
      });

      it('defensively awards 0 points on null, undefined, empty string, or wrong types', () => {
        expect(calculateObjectiveQuestionScore(q, null)).toEqual({ marksAwarded: 0, isCorrect: false });
        expect(calculateObjectiveQuestionScore(q, undefined)).toEqual({ marksAwarded: 0, isCorrect: false });
        expect(calculateObjectiveQuestionScore(q, '')).toEqual({ marksAwarded: 0, isCorrect: false });
        expect(calculateObjectiveQuestionScore(q, ['optA'])).toEqual({ marksAwarded: 0, isCorrect: false });
        expect(calculateObjectiveQuestionScore(q, { id: 'optA' })).toEqual({ marksAwarded: 0, isCorrect: false });
        expect(calculateObjectiveQuestionScore(q, 123)).toEqual({ marksAwarded: 0, isCorrect: false });
      });
    });

    describe('MCQ_MULTI (Exact Match Baseline)', () => {
      const q: QuestionLike = {
        id: 'q2',
        order: 2,
        type: QuestionType.MCQ_MULTI,
        points: 4,
        options: [
          { id: 'opt1', text: 'One' },
          { id: 'opt2', text: 'Two' },
          { id: 'opt3', text: 'Three' },
          { id: 'opt4', text: 'Four' },
        ],
        correctAnswer: ['opt1', 'opt3'],
      };

      it('awards full points on exact set match (regardless of order)', () => {
        expect(calculateObjectiveQuestionScore(q, ['opt1', 'opt3'])).toEqual({ marksAwarded: 4, isCorrect: true });
        expect(calculateObjectiveQuestionScore(q, ['opt3', 'opt1'])).toEqual({ marksAwarded: 4, isCorrect: true });
      });

      it('awards 0 points on partial match (missing 1 correct option)', () => {
        expect(calculateObjectiveQuestionScore(q, ['opt1'])).toEqual({ marksAwarded: 0, isCorrect: false });
        expect(calculateObjectiveQuestionScore(q, ['opt3'])).toEqual({ marksAwarded: 0, isCorrect: false });
      });

      it('awards 0 points on over-selection (correct options + 1 incorrect)', () => {
        expect(calculateObjectiveQuestionScore(q, ['opt1', 'opt2', 'opt3'])).toEqual({ marksAwarded: 0, isCorrect: false });
      });

      it('deduplicates student selection array cleanly', () => {
        expect(calculateObjectiveQuestionScore(q, ['opt1', 'opt3', 'opt1'])).toEqual({ marksAwarded: 4, isCorrect: true });
      });

      it('defensively awards 0 points on empty array, null, undefined, or non-array types', () => {
        expect(calculateObjectiveQuestionScore(q, [])).toEqual({ marksAwarded: 0, isCorrect: false });
        expect(calculateObjectiveQuestionScore(q, null)).toEqual({ marksAwarded: 0, isCorrect: false });
        expect(calculateObjectiveQuestionScore(q, 'opt1,opt3')).toEqual({ marksAwarded: 0, isCorrect: false });
        expect(calculateObjectiveQuestionScore(q, [1, 3])).toEqual({ marksAwarded: 0, isCorrect: false });
      });
    });

    describe('TRUE_FALSE', () => {
      const q: QuestionLike = {
        id: 'q3',
        order: 3,
        type: QuestionType.TRUE_FALSE,
        points: 1.5,
        correctAnswer: false,
      };

      it('awards full points on matching boolean', () => {
        expect(calculateObjectiveQuestionScore(q, false)).toEqual({ marksAwarded: 1.5, isCorrect: true });
      });

      it('awards 0 points on inverted boolean', () => {
        expect(calculateObjectiveQuestionScore(q, true)).toEqual({ marksAwarded: 0, isCorrect: false });
      });

      it('defensively awards 0 points on non-boolean types', () => {
        expect(calculateObjectiveQuestionScore(q, 'false')).toEqual({ marksAwarded: 0, isCorrect: false });
        expect(calculateObjectiveQuestionScore(q, 0)).toEqual({ marksAwarded: 0, isCorrect: false });
        expect(calculateObjectiveQuestionScore(q, null)).toEqual({ marksAwarded: 0, isCorrect: false });
      });
    });
  });

  // ── 3. Session Evaluation Coordinator ────────────────────────────────────

  describe('evaluateSessionAnswers', () => {
    const evalTime = new Date('2026-11-04T12:00:00Z');

    const sampleQuestions: QuestionLike[] = [
      {
        id: 'q_mcq1',
        order: 1,
        type: QuestionType.MCQ_SINGLE,
        points: 2,
        options: [
          { id: 'a', text: 'Option A' },
          { id: 'b', text: 'Option B' },
        ],
        correctAnswer: 'a',
      },
      {
        id: 'q_multi2',
        order: 2,
        type: QuestionType.MCQ_MULTI,
        points: 3,
        options: [
          { id: 'x', text: 'X' },
          { id: 'y', text: 'Y' },
          { id: 'z', text: 'Z' },
        ],
        correctAnswer: ['x', 'z'],
      },
      {
        id: 'q_tf3',
        order: 3,
        type: QuestionType.TRUE_FALSE,
        points: 1,
        correctAnswer: true,
      },
      {
        id: 'q_essay4',
        order: 4,
        type: QuestionType.ESSAY,
        points: 10,
        correctAnswer: 'Rubric for essay',
      },
    ];

    it('evaluates answered and synthesizes unanswered objective & subjective questions', () => {
      const existingAnswers = new Map<string, any>([
        [
          'q_mcq1',
          {
            questionId: 'q_mcq1',
            value: 'a',
            savedAt: new Date('2026-11-04T11:45:00Z'),
            version: 2,
            flaggedForReview: false,
          },
        ],
        // q_multi2 is omitted (unanswered)
        [
          'q_tf3',
          {
            questionId: 'q_tf3',
            value: null, // explicit null
            savedAt: new Date('2026-11-04T11:50:00Z'),
            version: 3,
            flaggedForReview: true,
          },
        ],
        // q_essay4 is omitted (unanswered)
      ]);

      const result = evaluateSessionAnswers(sampleQuestions, existingAnswers, evalTime);

      expect(result.hasIntegrityErrors).toBe(false);
      expect(result.defectiveQuestionIds).toEqual([]);
      expect(result.orphanedQuestionIds).toEqual([]);

      // 1. Answered MCQ_SINGLE: correct -> 2 points
      const mcqAns = result.evaluatedAnswers.get('q_mcq1')!;
      expect(mcqAns).toBeDefined();
      expect(mcqAns.marksAwarded).toBe(2);
      expect(mcqAns.autoGraded).toBe(true);
      expect(mcqAns.isCorrect).toBe(true);
      expect(mcqAns.isUnanswered).toBe(false);
      expect(mcqAns.version).toBe(2);

      // 2. Unanswered MCQ_MULTI: synthesized default -> 0 points, autoGraded: true, version: 1
      const multiAns = result.evaluatedAnswers.get('q_multi2')!;
      expect(multiAns).toBeDefined();
      expect(multiAns.marksAwarded).toBe(0);
      expect(multiAns.autoGraded).toBe(true);
      expect(multiAns.isCorrect).toBe(false);
      expect(multiAns.isUnanswered).toBe(true);
      expect(multiAns.version).toBe(1);
      expect(multiAns.value).toBeNull();

      // 3. Existing TRUE_FALSE with value: null -> preserves version 3, savedAt, flaggedForReview, 0 marks
      const tfAns = result.evaluatedAnswers.get('q_tf3')!;
      expect(tfAns).toBeDefined();
      expect(tfAns.marksAwarded).toBe(0);
      expect(tfAns.autoGraded).toBe(true);
      expect(tfAns.isCorrect).toBe(false);
      expect(tfAns.isUnanswered).toBe(true);
      expect(tfAns.version).toBe(3);
      expect(tfAns.flaggedForReview).toBe(true);

      // 4. Unanswered ESSAY: synthesized default -> marksAwarded: undefined, autoGraded: false, isUnanswered: true
      const essayAns = result.evaluatedAnswers.get('q_essay4')!;
      expect(essayAns).toBeDefined();
      expect(essayAns.marksAwarded).toBeUndefined();
      expect(essayAns.autoGraded).toBe(false);
      expect(essayAns.isUnanswered).toBe(true);
      expect(essayAns.version).toBe(1);
    });

    it('preserves answered subjective question without auto-grading', () => {
      const existingAnswers = new Map<string, any>([
        [
          'q_essay4',
          {
            questionId: 'q_essay4',
            value: 'My thorough essay answer analyzing cell biology.',
            savedAt: new Date('2026-11-04T11:55:00Z'),
            version: 5,
            flaggedForReview: false,
          },
        ],
      ]);

      const result = evaluateSessionAnswers(sampleQuestions, existingAnswers, evalTime);
      const essayAns = result.evaluatedAnswers.get('q_essay4')!;
      expect(essayAns.value).toBe('My thorough essay answer analyzing cell biology.');
      expect(essayAns.autoGraded).toBe(false);
      expect(essayAns.marksAwarded).toBeUndefined();
      expect(essayAns.isUnanswered).toBe(false);
      expect(essayAns.version).toBe(5);
    });

    it('rejects questions with missing, empty, or whitespace-only identifiers as defective without throwing', () => {
      const invalidIdQuestions: QuestionLike[] = [
        {
          order: 1,
          type: QuestionType.MCQ_SINGLE,
          points: 2,
          options: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }],
          correctAnswer: 'a',
        } as any,
        {
          id: '',
          order: 2,
          type: QuestionType.TRUE_FALSE,
          points: 1,
          correctAnswer: true,
        },
        {
          id: '   ',
          order: 3,
          type: QuestionType.TRUE_FALSE,
          points: 1,
          correctAnswer: false,
        },
      ];

      const existingAnswers = new Map<string, any>();
      const result = evaluateSessionAnswers(invalidIdQuestions, existingAnswers, evalTime);

      expect(result.hasIntegrityErrors).toBe(true);
      expect(result.defectiveQuestionIds.length).toBe(3);
      for (const defectiveKey of result.defectiveQuestionIds) {
        const record = result.evaluatedAnswers.get(defectiveKey)!;
        expect(record).toBeDefined();
        expect(record.requiresFacultyReview).toBe(true);
        expect(record.gradingError).toContain('CONFIG_ERROR');
      }
    });

    it('preserves orphaned answers even when questions contain defective or missing identifiers', () => {
      const invalidIdQuestions: QuestionLike[] = [
        {
          order: 1,
          type: QuestionType.TRUE_FALSE,
          points: 1,
          correctAnswer: true,
        } as any,
      ];
      const existingAnswers = new Map<string, any>([
        ['orphan_dangling', { value: 'some_answer', version: 1 }],
      ]);

      const result = evaluateSessionAnswers(invalidIdQuestions, existingAnswers, evalTime);
      expect(result.hasIntegrityErrors).toBe(true);
      expect(result.orphanedQuestionIds).toEqual(['orphan_dangling']);
      const orphan = result.evaluatedAnswers.get('orphan_dangling')!;
      expect(orphan.isOrphaned).toBe(true);
      expect(orphan.requiresFacultyReview).toBe(true);
    });

    it('identifies duplicate question identifiers as configuration defects and requires faculty review without overwriting answers', () => {
      const duplicateQuestions: QuestionLike[] = [
        {
          id: 'q_dup',
          order: 1,
          type: QuestionType.MCQ_SINGLE,
          points: 2,
          options: [
            { id: 'opt1', text: 'Option 1' },
            { id: 'opt2', text: 'Option 2' },
          ],
          correctAnswer: 'opt1',
        },
        {
          id: 'q_dup',
          order: 2,
          type: QuestionType.TRUE_FALSE,
          points: 1,
          correctAnswer: true,
        },
        {
          id: 'q_unique',
          order: 3,
          type: QuestionType.TRUE_FALSE,
          points: 1,
          correctAnswer: false,
        },
      ];

      const existingAnswers = new Map<string, any>([
        ['q_dup', { questionId: 'q_dup', value: 'opt1', version: 3, flaggedForReview: true }],
        ['q_unique', { questionId: 'q_unique', value: false, version: 1 }],
        ['orphan_prior', { questionId: 'orphan_prior', value: 'legacy', version: 2 }],
      ]);

      const result = evaluateSessionAnswers(duplicateQuestions, existingAnswers, evalTime);

      expect(result.hasIntegrityErrors).toBe(true);
      expect(result.defectiveQuestionIds).toContain('q_dup');
      expect(result.orphanedQuestionIds).toEqual(['orphan_prior']); // Orphan preservation remains intact

      // Duplicate question must NOT be evaluated as a valid question or silently overwritten with full marks
      const dupRecord = result.evaluatedAnswers.get('q_dup')!;
      expect(dupRecord).toBeDefined();
      expect(dupRecord.requiresFacultyReview).toBe(true);
      expect(dupRecord.autoGraded).toBe(false);
      expect(dupRecord.marksAwarded).toBeUndefined();
      expect(dupRecord.gradingError).toContain("CONFIG_ERROR: Duplicate question identifier 'q_dup'");
      expect(dupRecord.value).toBe('opt1'); // Preserved student answer
      expect(dupRecord.isUnanswered).toBe(false);
      expect(dupRecord.version).toBe(3);
      expect(dupRecord.flaggedForReview).toBe(true);

      // Unique question evaluated normally
      const uniqueRecord = result.evaluatedAnswers.get('q_unique')!;
      expect(uniqueRecord.marksAwarded).toBe(1);
      expect(uniqueRecord.autoGraded).toBe(true);
      expect(uniqueRecord.requiresFacultyReview).toBe(false);
    });

    it('correctly sets isUnanswered for duplicate question definitions based on student content presence', () => {
      const duplicateQuestions: QuestionLike[] = [
        {
          id: 'dup_target',
          order: 1,
          type: QuestionType.MCQ_SINGLE,
          points: 5,
          options: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }],
          correctAnswer: 'a',
        },
        {
          id: 'dup_target',
          order: 2,
          type: QuestionType.SHORT_ANSWER,
          points: 5,
          correctAnswer: 'Any',
        },
      ];

      const testCases: Array<{ name: string; studentValue: unknown; isMissing?: boolean; expectedIsUnanswered: boolean }> = [
        { name: 'Non-empty string', studentValue: 'Answer text', expectedIsUnanswered: false },
        { name: 'Whitespace-only string', studentValue: '   \t\n  ', expectedIsUnanswered: true },
        { name: 'null', studentValue: null, expectedIsUnanswered: true },
        { name: 'undefined / missing', studentValue: undefined, isMissing: true, expectedIsUnanswered: true },
        { name: 'Empty array', studentValue: [], expectedIsUnanswered: true },
        { name: 'Non-empty array', studentValue: ['opt1'], expectedIsUnanswered: false },
        { name: 'false', studentValue: false, expectedIsUnanswered: false },
        { name: '0', studentValue: 0, expectedIsUnanswered: false },
      ];

      for (const tc of testCases) {
        const answersMap = new Map<string, any>();
        if (!tc.isMissing) {
          answersMap.set('dup_target', {
            questionId: 'dup_target',
            value: tc.studentValue,
            savedAt: new Date(1700000000000),
            version: 2,
            flaggedForReview: true,
          });
        }

        const res = evaluateSessionAnswers(duplicateQuestions, answersMap, evalTime);

        expect(res.hasIntegrityErrors).toBe(true);
        expect(res.defectiveQuestionIds).toContain('dup_target');

        const rec = res.evaluatedAnswers.get('dup_target')!;
        expect(rec).toBeDefined();
        expect(rec.isUnanswered).toBe(tc.expectedIsUnanswered);
        expect(rec.marksAwarded).toBeUndefined();
        expect(rec.autoGraded).toBe(false);
        expect(rec.isCorrect).toBe(false);
        expect(rec.requiresFacultyReview).toBe(true);
        expect(rec.isOrphaned).toBe(false);
        expect(rec.gradingError).toContain("CONFIG_ERROR: Duplicate question identifier 'dup_target'");

        if (!tc.isMissing) {
          expect(rec.value).toBe(tc.studentValue);
          expect(rec.version).toBe(2);
          expect(rec.flaggedForReview).toBe(true);
          expect(rec.savedAt.getTime()).toBe(1700000000000);
        } else {
          expect(rec.value).toBeNull();
        }
      }
    });

    it('correctly handles identifier fallback combinations between id and _id', () => {
      // 1. { id: '   ', _id: 'valid_mongo_id' } -> uses _id
      expect(extractValidQuestionId({ id: '   ', _id: 'valid_mongo_id' } as any)).toBe('valid_mongo_id');

      // 2. { id: 'valid_id', _id: '   ' } -> uses id
      expect(extractValidQuestionId({ id: 'valid_id', _id: '   ' } as any)).toBe('valid_id');

      // 3. { id: '   ', _id: '   ' } -> null
      expect(extractValidQuestionId({ id: '   ', _id: '   ' } as any)).toBeNull();

      // Test within evaluateSessionAnswers
      const fallbackQuestions: QuestionLike[] = [
        {
          id: '   ',
          _id: 'mongo_fallback_01',
          order: 1,
          type: QuestionType.TRUE_FALSE,
          points: 2,
          correctAnswer: true,
        },
        {
          id: 'primary_id_02',
          _id: '   ',
          order: 2,
          type: QuestionType.TRUE_FALSE,
          points: 3,
          correctAnswer: false,
        },
      ];

      const answers = new Map<string, any>([
        ['mongo_fallback_01', { value: true }],
        ['primary_id_02', { value: false }],
      ]);

      const result = evaluateSessionAnswers(fallbackQuestions, answers, evalTime);
      expect(result.hasIntegrityErrors).toBe(false);
      expect(result.defectiveQuestionIds).toEqual([]);
      expect(result.evaluatedAnswers.get('mongo_fallback_01')?.marksAwarded).toBe(2);
      expect(result.evaluatedAnswers.get('primary_id_02')?.marksAwarded).toBe(3);
    });

    it('preserves valid teacher grading metadata on subjective questions in evaluateSessionAnswers', () => {
      const gradedAt = new Date('2026-11-04T11:58:00Z');
      const existingAnswers = new Map<string, any>([
        [
          'q_essay4',
          {
            questionId: 'q_essay4',
            value: 'My essay answer.',
            marksAwarded: 8,
            feedback: 'Well articulated.',
            gradedBy: 'teacher_inst_01',
            gradedAt,
            version: 2,
          },
        ],
      ]);

      const result = evaluateSessionAnswers(sampleQuestions, existingAnswers, evalTime);
      const essayAns = result.evaluatedAnswers.get('q_essay4')!;
      expect(essayAns.marksAwarded).toBe(8);
      expect(essayAns.gradedBy).toBe('teacher_inst_01');
      expect(essayAns.gradedAt).toEqual(gradedAt);
      expect(essayAns.feedback).toBe('Well articulated.');
      expect(essayAns.autoGraded).toBe(false);
    });

    it('safely handles defective question configuration without throwing', () => {
      const defectiveQuestions: QuestionLike[] = [
        {
          id: 'q_bad',
          order: 1,
          type: QuestionType.MCQ_SINGLE,
          points: 5,
          options: [{ id: 'opt1', text: 'Only one option' }], // defective! < 2 options
          correctAnswer: 'opt1',
        },
      ];

      const existingAnswers = new Map<string, any>([
        ['q_bad', { questionId: 'q_bad', value: 'opt1', version: 1 }],
      ]);

      const result = evaluateSessionAnswers(defectiveQuestions, existingAnswers, evalTime);

      expect(result.hasIntegrityErrors).toBe(true);
      expect(result.defectiveQuestionIds).toEqual(['q_bad']);

      const badAns = result.evaluatedAnswers.get('q_bad')!;
      expect(badAns.autoGraded).toBe(false);
      expect(badAns.marksAwarded).toBeUndefined();
      expect(badAns.requiresFacultyReview).toBe(true);
      expect(badAns.gradingError).toContain('CONFIG_ERROR');
    });

    it('preserves orphaned answer records without discarding data', () => {
      const existingAnswers = new Map<string, any>([
        [
          'q_mcq1',
          {
            questionId: 'q_mcq1',
            value: 'a',
            savedAt: new Date('2026-11-04T11:45:00Z'),
            version: 2,
          },
        ],
        [
          'orphan_legacy_999',
          {
            questionId: 'orphan_legacy_999',
            value: 'persisted_answer_from_prior_state',
            savedAt: new Date('2026-10-15T08:00:00Z'),
            version: 7,
            flaggedForReview: true,
          },
        ],
      ]);

      const result = evaluateSessionAnswers(sampleQuestions, existingAnswers, evalTime);

      expect(result.hasIntegrityErrors).toBe(true);
      expect(result.orphanedQuestionIds).toEqual(['orphan_legacy_999']);

      // Orphaned record must be preserved in evaluatedAnswers
      const orphan = result.evaluatedAnswers.get('orphan_legacy_999')!;
      expect(orphan).toBeDefined();
      expect(orphan.value).toBe('persisted_answer_from_prior_state');
      expect(orphan.version).toBe(7);
      expect(orphan.savedAt).toEqual(new Date('2026-10-15T08:00:00Z'));
      expect(orphan.flaggedForReview).toBe(true);
      expect(orphan.isOrphaned).toBe(true);
      expect(orphan.requiresFacultyReview).toBe(true);
      expect(orphan.autoGraded).toBe(false);
      expect(orphan.marksAwarded).toBeUndefined();
      expect(orphan.gradingError).toContain('ORPHANED_ANSWER');
    });

    it('guarantees input map immutability', () => {
      const originalMap = new Map<string, any>([
        ['q_mcq1', { questionId: 'q_mcq1', value: 'a', version: 1 }],
      ]);

      const frozenKeysBefore = Array.from(originalMap.keys());
      const sizeBefore = originalMap.size;

      evaluateSessionAnswers(sampleQuestions, originalMap, evalTime);

      expect(originalMap.size).toBe(sizeBefore);
      expect(Array.from(originalMap.keys())).toEqual(frozenKeysBefore);
    });
  });

  // ── 4. Exam Totals and Pass/Fail Calculation ───────────────────────────────

  describe('calculateExamSessionTotals', () => {
    const questions: QuestionLike[] = [
      { id: 'q1', order: 1, type: QuestionType.MCQ_SINGLE, points: 10, correctAnswer: 'a' },
      { id: 'q2', order: 2, type: QuestionType.MCQ_MULTI, points: 10, correctAnswer: ['x'] },
      { id: 'q3', order: 3, type: QuestionType.TRUE_FALSE, points: 10, correctAnswer: true },
    ];

    it('calculates totals, percentage, and pass/fail when passingMarks is provided', () => {
      const answers = new Map<string, any>([
        ['q1', { marksAwarded: 10 }],
        ['q2', { marksAwarded: 10 }],
        ['q3', { marksAwarded: 0 }],
      ]);

      const resultPass = calculateExamSessionTotals(questions, answers, 15);
      expect(resultPass.totalScore).toBe(20);
      expect(resultPass.totalPossibleMarks).toBe(30);
      expect(resultPass.percentage).toBe(66.67);
      expect(resultPass.passed).toBe(true);
      expect(resultPass.isFullyGraded).toBe(true);
      expect(resultPass.pendingQuestionsCount).toBe(0);
      expect(resultPass.hasIntegrityErrors).toBe(false);
      expect(resultPass.integrityErrors).toEqual([]);

      const resultFail = calculateExamSessionTotals(questions, answers, 25);
      expect(resultFail.passed).toBe(false);
      expect(resultFail.isFullyGraded).toBe(true);
      expect(resultFail.hasIntegrityErrors).toBe(false);
    });

    it('returns passed: null when passingMarks is absent, null, or 0', () => {
      const answers = new Map<string, any>([
        ['q1', { marksAwarded: 10 }],
        ['q2', { marksAwarded: 10 }],
        ['q3', { marksAwarded: 10 }],
      ]);

      const resultNoMarks = calculateExamSessionTotals(questions, answers);
      expect(resultNoMarks.totalScore).toBe(30);
      expect(resultNoMarks.percentage).toBe(100);
      expect(resultNoMarks.passed).toBeNull();
      expect(resultNoMarks.isFullyGraded).toBe(true);

      const resultNullMarks = calculateExamSessionTotals(questions, answers, null);
      expect(resultNullMarks.passed).toBeNull();
      expect(resultNullMarks.isFullyGraded).toBe(true);

      const resultZeroMarks = calculateExamSessionTotals(questions, answers, 0);
      expect(resultZeroMarks.passed).toBeNull();
      expect(resultZeroMarks.isFullyGraded).toBe(true);
    });

    it('excludes orphaned answers from totalScore and totalPossibleMarks without error', () => {
      const answersWithOrphan = new Map<string, any>([
        ['q1', { marksAwarded: 10 }],
        ['q2', { marksAwarded: 10 }],
        ['q3', { marksAwarded: 10 }],
        ['orphan_id', { marksAwarded: 50, isOrphaned: true }], // must be ignored
      ]);

      const result = calculateExamSessionTotals(questions, answersWithOrphan, 15);
      expect(result.totalScore).toBe(30);
      expect(result.totalPossibleMarks).toBe(30);
      expect(result.percentage).toBe(100);
      expect(result.passed).toBe(true);
      expect(result.isFullyGraded).toBe(true);
      expect(result.hasIntegrityErrors).toBe(false);
    });

    it('rejects negative marksAwarded as an integrity error', () => {
      const answers = new Map<string, any>([
        ['q1', { marksAwarded: 10 }],
        ['q2', { marksAwarded: -5 }], // Negative marks
        ['q3', { marksAwarded: 5 }],
      ]);

      const result = calculateExamSessionTotals(questions, answers, 15);
      expect(result.hasIntegrityErrors).toBe(true);
      expect(result.isFullyGraded).toBe(false);
      expect(result.totalScore).toBeNull();
      expect(result.totalPossibleMarks).toBeNull();
      expect(result.percentage).toBeNull();
      expect(result.passed).toBeNull();
      expect(result.integrityErrors.length).toBeGreaterThan(0);
      expect(result.integrityErrors[0]).toContain('invalid marksAwarded: -5');
    });

    it('rejects marksAwarded exceeding question points as an integrity error', () => {
      const answers = new Map<string, any>([
        ['q1', { marksAwarded: 10 }],
        ['q2', { marksAwarded: 15 }], // 15 > 10 points
        ['q3', { marksAwarded: 5 }],
      ]);

      const result = calculateExamSessionTotals(questions, answers, 15);
      expect(result.hasIntegrityErrors).toBe(true);
      expect(result.isFullyGraded).toBe(false);
      expect(result.totalScore).toBeNull();
      expect(result.totalPossibleMarks).toBeNull();
      expect(result.percentage).toBeNull();
      expect(result.passed).toBeNull();
      expect(result.integrityErrors[0]).toContain('invalid marksAwarded: 15');
    });

    it('rejects non-finite marksAwarded (NaN, Infinity, -Infinity) as an integrity error', () => {
      const answersNaN = new Map<string, any>([
        ['q1', { marksAwarded: NaN }],
        ['q2', { marksAwarded: 10 }],
        ['q3', { marksAwarded: 10 }],
      ]);
      const resultNaN = calculateExamSessionTotals(questions, answersNaN, 15);
      expect(resultNaN.hasIntegrityErrors).toBe(true);
      expect(resultNaN.totalScore).toBeNull();

      const answersInf = new Map<string, any>([
        ['q1', { marksAwarded: Infinity }],
        ['q2', { marksAwarded: 10 }],
        ['q3', { marksAwarded: 10 }],
      ]);
      const resultInf = calculateExamSessionTotals(questions, answersInf, 15);
      expect(resultInf.hasIntegrityErrors).toBe(true);
      expect(resultInf.totalScore).toBeNull();

      const answersNegInf = new Map<string, any>([
        ['q1', { marksAwarded: -Infinity }],
        ['q2', { marksAwarded: 10 }],
        ['q3', { marksAwarded: 10 }],
      ]);
      const resultNegInf = calculateExamSessionTotals(questions, answersNegInf, 15);
      expect(resultNegInf.hasIntegrityErrors).toBe(true);
      expect(resultNegInf.totalScore).toBeNull();
    });

    it('rejects non-numeric marksAwarded as an integrity error', () => {
      const answersString = new Map<string, any>([
        ['q1', { marksAwarded: '10' as any }],
        ['q2', { marksAwarded: 10 }],
        ['q3', { marksAwarded: 10 }],
      ]);
      const result = calculateExamSessionTotals(questions, answersString, 15);
      expect(result.hasIntegrityErrors).toBe(true);
      expect(result.totalScore).toBeNull();
      expect(result.integrityErrors[0]).toContain('invalid marksAwarded: 10');
    });

    it('rejects negative or zero question points as an integrity error', () => {
      const questionsInvalidPoints: QuestionLike[] = [
        { id: 'q1', order: 1, type: QuestionType.MCQ_SINGLE, points: -10, correctAnswer: 'a' },
        { id: 'q2', order: 2, type: QuestionType.MCQ_MULTI, points: 0, correctAnswer: ['x'] },
      ];
      const answers = new Map<string, any>([
        ['q1', { marksAwarded: 0 }],
        ['q2', { marksAwarded: 0 }],
      ]);

      const result = calculateExamSessionTotals(questionsInvalidPoints, answers);
      expect(result.hasIntegrityErrors).toBe(true);
      expect(result.isFullyGraded).toBe(false);
      expect(result.totalScore).toBeNull();
      expect(result.totalPossibleMarks).toBeNull();
      expect(result.percentage).toBeNull();
      expect(result.passed).toBeNull();
      expect(result.integrityErrors.length).toBe(2);
      expect(result.integrityErrors[0]).toContain('invalid points: -10');
      expect(result.integrityErrors[1]).toContain('invalid points: 0');
    });

    it('rejects non-finite question points (NaN, Infinity) as an integrity error', () => {
      const questionsNonFinite: QuestionLike[] = [
        { id: 'q1', order: 1, type: QuestionType.MCQ_SINGLE, points: NaN, correctAnswer: 'a' },
        { id: 'q2', order: 2, type: QuestionType.MCQ_MULTI, points: Infinity, correctAnswer: ['x'] },
      ];
      const answers = new Map<string, any>([
        ['q1', { marksAwarded: 0 }],
        ['q2', { marksAwarded: 0 }],
      ]);

      const result = calculateExamSessionTotals(questionsNonFinite, answers);
      expect(result.hasIntegrityErrors).toBe(true);
      expect(result.totalScore).toBeNull();
      expect(result.totalPossibleMarks).toBeNull();
      expect(result.integrityErrors.length).toBe(2);
    });

    it('rejects questions missing a valid identifier as an integrity error', () => {
      const questionsMissingId: QuestionLike[] = [
        { order: 1, type: QuestionType.MCQ_SINGLE, points: 10, correctAnswer: 'a' } as any,
      ];
      const answers = new Map<string, any>();

      const result = calculateExamSessionTotals(questionsMissingId, answers, 5);
      expect(result.hasIntegrityErrors).toBe(true);
      expect(result.totalScore).toBeNull();
      expect(result.integrityErrors[0]).toContain('missing, empty, or whitespace-only identifier');
    });

    it('rejects questions with empty or whitespace-only identifiers in totals calculation', () => {
      const questionsWhitespaceId: QuestionLike[] = [
        { id: '', order: 1, type: QuestionType.MCQ_SINGLE, points: 10, correctAnswer: 'a' },
        { id: '   ', order: 2, type: QuestionType.MCQ_MULTI, points: 10, correctAnswer: ['x'] },
      ];
      const answers = new Map<string, any>();

      const result = calculateExamSessionTotals(questionsWhitespaceId, answers);
      expect(result.hasIntegrityErrors).toBe(true);
      expect(result.totalScore).toBeNull();
      expect(result.integrityErrors.length).toBe(2);
      expect(result.integrityErrors[0]).toContain('missing, empty, or whitespace-only identifier');
      expect(result.integrityErrors[1]).toContain('missing, empty, or whitespace-only identifier');
    });

    it('rejects negative passingMarks as an integrity error', () => {
      const answers = new Map<string, any>([
        ['q1', { marksAwarded: 10 }],
        ['q2', { marksAwarded: 10 }],
        ['q3', { marksAwarded: 10 }],
      ]);

      const result = calculateExamSessionTotals(questions, answers, -5);
      expect(result.hasIntegrityErrors).toBe(true);
      expect(result.isFullyGraded).toBe(false);
      expect(result.totalScore).toBeNull();
      expect(result.percentage).toBeNull();
      expect(result.passed).toBeNull();
      expect(result.integrityErrors[0]).toContain('Invalid passingMarks: -5');
    });

    it('rejects non-finite passingMarks (NaN, Infinity, -Infinity) as an integrity error', () => {
      const answers = new Map<string, any>([
        ['q1', { marksAwarded: 10 }],
        ['q2', { marksAwarded: 10 }],
        ['q3', { marksAwarded: 10 }],
      ]);

      const resultNaN = calculateExamSessionTotals(questions, answers, NaN);
      expect(resultNaN.hasIntegrityErrors).toBe(true);
      expect(resultNaN.totalScore).toBeNull();
      expect(resultNaN.passed).toBeNull();

      const resultInf = calculateExamSessionTotals(questions, answers, Infinity);
      expect(resultInf.hasIntegrityErrors).toBe(true);
      expect(resultInf.totalScore).toBeNull();
      expect(resultInf.passed).toBeNull();

      const resultNegInf = calculateExamSessionTotals(questions, answers, -Infinity);
      expect(resultNegInf.hasIntegrityErrors).toBe(true);
      expect(resultNegInf.totalScore).toBeNull();
      expect(resultNegInf.passed).toBeNull();
    });

    it('rejects passingMarks exceeding total possible marks without returning misleading passed: false', () => {
      // 30 total possible marks, student scored 30 (100%), but passing threshold is 50 (impossible)
      const answers = new Map<string, any>([
        ['q1', { marksAwarded: 10 }],
        ['q2', { marksAwarded: 10 }],
        ['q3', { marksAwarded: 10 }],
      ]);

      const result = calculateExamSessionTotals(questions, answers, 50);
      expect(result.hasIntegrityErrors).toBe(true);
      expect(result.isFullyGraded).toBe(false);
      expect(result.totalScore).toBeNull();
      expect(result.totalPossibleMarks).toBeNull();
      expect(result.percentage).toBeNull();
      expect(result.passed).toBeNull(); // Never misleadingly false!
      expect(result.integrityErrors[0]).toContain('exceeds total possible marks');
    });

    it('rejects passingMarks when threshold exceeds exact unrounded totalPossible (10.499 vs 10.50)', () => {
      // Actual total possible marks = 10.499; passingMarks = 10.50 -> integrity error
      const precisionQuestions: QuestionLike[] = [
        { id: 'q1', order: 1, type: QuestionType.MCQ_SINGLE, points: 5.249, correctAnswer: 'a' },
        { id: 'q2', order: 2, type: QuestionType.MCQ_SINGLE, points: 5.25, correctAnswer: 'b' },
      ];

      const answers = new Map<string, any>([
        ['q1', { marksAwarded: 5.249 }],
        ['q2', { marksAwarded: 5.25 }],
      ]);

      const result = calculateExamSessionTotals(precisionQuestions, answers, 10.5);
      expect(result.hasIntegrityErrors).toBe(true);
      expect(result.isFullyGraded).toBe(false);
      expect(result.totalScore).toBeNull();
      expect(result.totalPossibleMarks).toBeNull();
      expect(result.percentage).toBeNull();
      expect(result.passed).toBeNull();
      expect(result.integrityErrors[0]).toContain('exceeds total possible marks');
    });

    it('accepts passingMarks when threshold is within exact unrounded totalPossible (10.501 vs 10.50)', () => {
      // Actual total possible marks = 10.501; passingMarks = 10.50 -> valid threshold
      const precisionQuestions: QuestionLike[] = [
        { id: 'q1', order: 1, type: QuestionType.MCQ_SINGLE, points: 5.251, correctAnswer: 'a' },
        { id: 'q2', order: 2, type: QuestionType.MCQ_SINGLE, points: 5.25, correctAnswer: 'b' },
      ];

      const answers = new Map<string, any>([
        ['q1', { marksAwarded: 5.251 }],
        ['q2', { marksAwarded: 5.25 }],
      ]);

      const result = calculateExamSessionTotals(precisionQuestions, answers, 10.5);
      expect(result.hasIntegrityErrors).toBe(false);
      expect(result.isFullyGraded).toBe(true);
      expect(result.totalScore).toBe(10.5);
      expect(result.totalPossibleMarks).toBe(10.5);
      expect(result.percentage).toBe(100);
      expect(result.passed).toBe(true);
    });

    it('rejects duplicate question identifiers passed to calculateExamSessionTotals as an integrity error', () => {
      const duplicateQuestions: QuestionLike[] = [
        { id: 'dup_id', order: 1, type: QuestionType.MCQ_SINGLE, points: 10, correctAnswer: 'a' },
        { id: 'dup_id', order: 2, type: QuestionType.MCQ_MULTI, points: 10, correctAnswer: ['x'] },
      ];
      const answers = new Map<string, any>([['dup_id', { marksAwarded: 10 }]]);

      const result = calculateExamSessionTotals(duplicateQuestions, answers, 10);
      expect(result.hasIntegrityErrors).toBe(true);
      expect(result.totalScore).toBeNull();
      expect(result.integrityErrors[0]).toContain("Duplicate question identifier 'dup_id'");
    });

    it('treats autoGraded: true with missing marksAwarded as incomplete grading without integrity error', () => {
      const answers = new Map<string, any>([
        ['q1', { marksAwarded: 10, autoGraded: true }],
        ['q2', { autoGraded: true, marksAwarded: undefined }], // Auto-graded question not yet scored
        ['q3', { marksAwarded: 10, autoGraded: true }],
      ]);

      const result = calculateExamSessionTotals(questions, answers, 15);
      expect(result.hasIntegrityErrors).toBe(false);
      expect(result.integrityErrors).toEqual([]);
      expect(result.isFullyGraded).toBe(false);
      expect(result.pendingQuestionsCount).toBe(1);
      expect(result.totalScore).toBe(20);
      expect(result.totalPossibleMarks).toBe(30);
      expect(result.percentage).toBeNull();
      expect(result.passed).toBeNull();
    });

    it('completes grading when subjective question has valid teacher grading metadata', () => {
      const questionsWithSubjective: QuestionLike[] = [
        { id: 'q1', order: 1, type: QuestionType.MCQ_SINGLE, points: 10, correctAnswer: 'a' },
        { id: 'q2', order: 2, type: QuestionType.MCQ_MULTI, points: 10, correctAnswer: ['x'] },
        { id: 'q_essay', order: 3, type: QuestionType.ESSAY, points: 20, correctAnswer: 'Rubric' },
      ];

      const answers = new Map<string, any>([
        ['q1', { marksAwarded: 10, autoGraded: true }],
        ['q2', { marksAwarded: 10, autoGraded: true }],
        [
          'q_essay',
          {
            marksAwarded: 18,
            autoGraded: false,
            gradedBy: 'teacher_prof_01',
            gradedAt: new Date('2026-11-04T12:00:00Z'),
          },
        ],
      ]);

      const result = calculateExamSessionTotals(questionsWithSubjective, answers, 25);
      expect(result.hasIntegrityErrors).toBe(false);
      expect(result.integrityErrors).toEqual([]);
      expect(result.isFullyGraded).toBe(true);
      expect(result.pendingQuestionsCount).toBe(0);
      expect(result.totalScore).toBe(38);
      expect(result.totalPossibleMarks).toBe(40);
      expect(result.percentage).toBe(95);
      expect(result.passed).toBe(true);
    });

    it('rejects subjective question with marksAwarded but missing gradedBy as integrity error', () => {
      const questionsWithSubjective: QuestionLike[] = [
        { id: 'q_essay', order: 1, type: QuestionType.ESSAY, points: 20, correctAnswer: 'Rubric' },
      ];

      const answers = new Map<string, any>([
        [
          'q_essay',
          {
            marksAwarded: 15,
            autoGraded: false,
            gradedAt: new Date('2026-11-04T12:00:00Z'),
            // gradedBy missing!
          },
        ],
      ]);

      const result = calculateExamSessionTotals(questionsWithSubjective, answers, 10);
      expect(result.hasIntegrityErrors).toBe(true);
      expect(result.isFullyGraded).toBe(false);
      expect(result.totalScore).toBeNull();
      expect(result.percentage).toBeNull();
      expect(result.passed).toBeNull();
      expect(result.integrityErrors[0]).toContain('valid gradedBy identifier');
    });

    it('rejects subjective question with marksAwarded but whitespace-only gradedBy as integrity error', () => {
      const questionsWithSubjective: QuestionLike[] = [
        { id: 'q_essay', order: 1, type: QuestionType.ESSAY, points: 20, correctAnswer: 'Rubric' },
      ];

      const answers = new Map<string, any>([
        [
          'q_essay',
          {
            marksAwarded: 15,
            autoGraded: false,
            gradedBy: '   ', // whitespace only!
            gradedAt: new Date('2026-11-04T12:00:00Z'),
          },
        ],
      ]);

      const result = calculateExamSessionTotals(questionsWithSubjective, answers, 10);
      expect(result.hasIntegrityErrors).toBe(true);
      expect(result.totalScore).toBeNull();
      expect(result.integrityErrors[0]).toContain('valid gradedBy identifier');
    });

    it('rejects subjective question with marksAwarded but missing gradedAt as integrity error', () => {
      const questionsWithSubjective: QuestionLike[] = [
        { id: 'q_essay', order: 1, type: QuestionType.ESSAY, points: 20, correctAnswer: 'Rubric' },
      ];

      const answers = new Map<string, any>([
        [
          'q_essay',
          {
            marksAwarded: 15,
            autoGraded: false,
            gradedBy: 'teacher_prof_01',
            // gradedAt missing!
          },
        ],
      ]);

      const result = calculateExamSessionTotals(questionsWithSubjective, answers, 10);
      expect(result.hasIntegrityErrors).toBe(true);
      expect(result.totalScore).toBeNull();
      expect(result.integrityErrors[0]).toContain('valid gradedAt timestamp');
    });

    it('rejects subjective question with marksAwarded but invalid date gradedAt as integrity error', () => {
      const questionsWithSubjective: QuestionLike[] = [
        { id: 'q_essay', order: 1, type: QuestionType.ESSAY, points: 20, correctAnswer: 'Rubric' },
      ];

      const answers = new Map<string, any>([
        [
          'q_essay',
          {
            marksAwarded: 15,
            autoGraded: false,
            gradedBy: 'teacher_prof_01',
            gradedAt: 'not-a-valid-date-string' as any,
          },
        ],
      ]);

      const result = calculateExamSessionTotals(questionsWithSubjective, answers, 10);
      expect(result.hasIntegrityErrors).toBe(true);
      expect(result.totalScore).toBeNull();
      expect(result.integrityErrors[0]).toContain('valid gradedAt timestamp');
    });

    it('rejects subjective question with non-finite numeric gradedAt (NaN, Infinity, -Infinity) as integrity error', () => {
      const questionsWithSubjective: QuestionLike[] = [
        { id: 'q_essay', order: 1, type: QuestionType.ESSAY, points: 20, correctAnswer: 'Rubric' },
      ];

      // 1. NaN
      const answersNaN = new Map<string, any>([
        [
          'q_essay',
          {
            marksAwarded: 15,
            autoGraded: false,
            gradedBy: 'teacher_prof_01',
            gradedAt: NaN,
          },
        ],
      ]);
      const resultNaN = calculateExamSessionTotals(questionsWithSubjective, answersNaN, 10);
      expect(resultNaN.hasIntegrityErrors).toBe(true);
      expect(resultNaN.totalScore).toBeNull();
      expect(resultNaN.integrityErrors[0]).toContain('valid gradedAt timestamp');

      // 2. Infinity
      const answersInf = new Map<string, any>([
        [
          'q_essay',
          {
            marksAwarded: 15,
            autoGraded: false,
            gradedBy: 'teacher_prof_01',
            gradedAt: Infinity,
          },
        ],
      ]);
      const resultInf = calculateExamSessionTotals(questionsWithSubjective, answersInf, 10);
      expect(resultInf.hasIntegrityErrors).toBe(true);
      expect(resultInf.totalScore).toBeNull();
      expect(resultInf.integrityErrors[0]).toContain('valid gradedAt timestamp');

      // 3. -Infinity
      const answersNegInf = new Map<string, any>([
        [
          'q_essay',
          {
            marksAwarded: 15,
            autoGraded: false,
            gradedBy: 'teacher_prof_01',
            gradedAt: -Infinity,
          },
        ],
      ]);
      const resultNegInf = calculateExamSessionTotals(questionsWithSubjective, answersNegInf, 10);
      expect(resultNegInf.hasIntegrityErrors).toBe(true);
      expect(resultNegInf.totalScore).toBeNull();
      expect(resultNegInf.integrityErrors[0]).toContain('valid gradedAt timestamp');
    });

    it('requires teacher grading metadata when objective question has autoGraded: false', () => {
      const answers = new Map<string, any>([
        ['q1', { marksAwarded: 10, autoGraded: false }], // Overridden objective without teacher metadata
        ['q2', { marksAwarded: 10 }],
        ['q3', { marksAwarded: 10 }],
      ]);

      const result = calculateExamSessionTotals(questions, answers, 15);
      expect(result.hasIntegrityErrors).toBe(true);
      expect(result.totalScore).toBeNull();
      expect(result.integrityErrors[0]).toContain('teacher grading metadata');
    });

    it('treats missing marks on pending subjective questions as incomplete grading without integrity error', () => {
      const questionsWithSubjective: QuestionLike[] = [
        { id: 'q1', order: 1, type: QuestionType.MCQ_SINGLE, points: 10, correctAnswer: 'a' },
        { id: 'q2', order: 2, type: QuestionType.MCQ_MULTI, points: 10, correctAnswer: ['x'] },
        { id: 'q_essay', order: 3, type: QuestionType.ESSAY, points: 20, correctAnswer: 'Rubric' },
      ];

      const answers = new Map<string, any>([
        ['q1', { marksAwarded: 10, autoGraded: true }],
        ['q2', { marksAwarded: 10, autoGraded: true }],
        ['q_essay', { marksAwarded: undefined, autoGraded: false }], // Pending subjective
      ]);

      const result = calculateExamSessionTotals(questionsWithSubjective, answers, 25);
      expect(result.hasIntegrityErrors).toBe(false);
      expect(result.integrityErrors).toEqual([]);
      expect(result.isFullyGraded).toBe(false);
      expect(result.pendingQuestionsCount).toBe(1);
      expect(result.totalScore).toBe(20);
      expect(result.totalPossibleMarks).toBe(40);
      expect(result.percentage).toBeNull();
      expect(result.passed).toBeNull();
    });

    it('treats completely omitted answers as pending incomplete questions', () => {
      const answersPartial = new Map<string, any>([
        ['q1', { marksAwarded: 10 }],
        // q2 and q3 are omitted entirely from answers map
      ]);

      const result = calculateExamSessionTotals(questions, answersPartial, 15);
      expect(result.hasIntegrityErrors).toBe(false);
      expect(result.isFullyGraded).toBe(false);
      expect(result.pendingQuestionsCount).toBe(2);
      expect(result.totalScore).toBe(10);
      expect(result.totalPossibleMarks).toBe(30);
      expect(result.percentage).toBeNull();
      expect(result.passed).toBeNull();
    });

    it('counts legitimate zero marks as fully graded', () => {
      const answers = new Map<string, any>([
        ['q1', { marksAwarded: 0 }],
        ['q2', { marksAwarded: 0 }],
        ['q3', { marksAwarded: 0 }],
      ]);

      const result = calculateExamSessionTotals(questions, answers, 15);
      expect(result.hasIntegrityErrors).toBe(false);
      expect(result.isFullyGraded).toBe(true);
      expect(result.pendingQuestionsCount).toBe(0);
      expect(result.totalScore).toBe(0);
      expect(result.totalPossibleMarks).toBe(30);
      expect(result.percentage).toBe(0);
      expect(result.passed).toBe(false);
    });

    it('counts synthesized unanswered objective questions (marksAwarded: 0) as graded', () => {
      const answers = new Map<string, any>([
        ['q1', { marksAwarded: 10, autoGraded: true, isUnanswered: false }],
        ['q2', { marksAwarded: 0, autoGraded: true, isUnanswered: true }], // Unanswered objective
        ['q3', { marksAwarded: 10, autoGraded: true, isUnanswered: false }],
      ]);

      const result = calculateExamSessionTotals(questions, answers, 15);
      expect(result.hasIntegrityErrors).toBe(false);
      expect(result.isFullyGraded).toBe(true);
      expect(result.pendingQuestionsCount).toBe(0);
      expect(result.totalScore).toBe(20);
      expect(result.totalPossibleMarks).toBe(30);
      expect(result.percentage).toBe(66.67);
      expect(result.passed).toBe(true);
    });

    it('detects question configuration defect flags in answers as integrity error', () => {
      const answers = new Map<string, any>([
        ['q1', { marksAwarded: 10 }],
        ['q2', { marksAwarded: undefined, requiresFacultyReview: true, gradingError: 'CONFIG_ERROR: Bad options' }],
        ['q3', { marksAwarded: 10 }],
      ]);

      const result = calculateExamSessionTotals(questions, answers, 15);
      expect(result.hasIntegrityErrors).toBe(true);
      expect(result.isFullyGraded).toBe(false);
      expect(result.totalScore).toBeNull();
      expect(result.totalPossibleMarks).toBeNull();
      expect(result.percentage).toBeNull();
      expect(result.passed).toBeNull();
      expect(result.integrityErrors.length).toBeGreaterThan(0);
      expect(result.integrityErrors[0]).toContain('CONFIG_ERROR: Bad options');
    });
  });

  // ── 5. Correct Answer Key Release Predicate ───────────────────────────────

  describe('canStudentViewAnswerKey', () => {
    const availableTo = new Date('2026-11-04T12:00:00Z');
    const beforeDeadline = new Date('2026-11-04T11:00:00Z');
    const afterDeadline = new Date('2026-11-04T13:00:00Z');

    it('withholds answer key if student session is ACTIVE', () => {
      expect(
        canStudentViewAnswerKey(
          { status: ExamStatus.PUBLISHED, availableTo, showCorrectAnswers: ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED },
          { status: SessionStatus.ACTIVE },
          afterDeadline,
        ),
      ).toBe(false);
    });

    it('NEVER releases answer key when showCorrectAnswers is NEVER', () => {
      expect(
        canStudentViewAnswerKey(
          { status: ExamStatus.PUBLISHED, availableTo, showCorrectAnswers: ShowCorrectAnswers.NEVER },
          { status: SessionStatus.SUBMITTED },
          afterDeadline,
        ),
      ).toBe(false);
    });

    it('AFTER_RESULTS_PUBLISHED releases key only when exam is PUBLISHED', () => {
      // Withheld in ACTIVE, CLOSED, GRADING_COMPLETE
      expect(
        canStudentViewAnswerKey(
          { status: ExamStatus.ACTIVE, availableTo, showCorrectAnswers: ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED },
          { status: SessionStatus.SUBMITTED },
          afterDeadline,
        ),
      ).toBe(false);

      expect(
        canStudentViewAnswerKey(
          { status: ExamStatus.CLOSED, availableTo, showCorrectAnswers: ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED },
          { status: SessionStatus.SUBMITTED },
          afterDeadline,
        ),
      ).toBe(false);

      expect(
        canStudentViewAnswerKey(
          { status: ExamStatus.GRADING_COMPLETE, availableTo, showCorrectAnswers: ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED },
          { status: SessionStatus.SUBMITTED },
          afterDeadline,
        ),
      ).toBe(false);

      // Released when PUBLISHED
      expect(
        canStudentViewAnswerKey(
          { status: ExamStatus.PUBLISHED, availableTo, showCorrectAnswers: ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED },
          { status: SessionStatus.SUBMITTED },
          afterDeadline,
        ),
      ).toBe(true);
    });

    it('AFTER_SUBMISSION protects answer key while peers are still sitting', () => {
      // 1. Exam is still ACTIVE and availableTo has not passed -> WITHHELD
      expect(
        canStudentViewAnswerKey(
          { status: ExamStatus.ACTIVE, availableTo, showCorrectAnswers: ShowCorrectAnswers.AFTER_SUBMISSION },
          { status: SessionStatus.SUBMITTED },
          beforeDeadline,
        ),
      ).toBe(false);

      // 2. Exam is still ACTIVE but availableTo has passed -> RELEASED
      expect(
        canStudentViewAnswerKey(
          { status: ExamStatus.ACTIVE, availableTo, showCorrectAnswers: ShowCorrectAnswers.AFTER_SUBMISSION },
          { status: SessionStatus.SUBMITTED },
          afterDeadline,
        ),
      ).toBe(true);

      // 3. Exam is administratively CLOSED -> RELEASED (peers cannot sit)
      expect(
        canStudentViewAnswerKey(
          { status: ExamStatus.CLOSED, availableTo, showCorrectAnswers: ShowCorrectAnswers.AFTER_SUBMISSION },
          { status: SessionStatus.SUBMITTED },
          beforeDeadline,
        ),
      ).toBe(true);

      // 4. Exam is GRADING_COMPLETE or PUBLISHED -> RELEASED
      expect(
        canStudentViewAnswerKey(
          { status: ExamStatus.GRADING_COMPLETE, availableTo, showCorrectAnswers: ShowCorrectAnswers.AFTER_SUBMISSION },
          { status: SessionStatus.SUBMITTED },
          beforeDeadline,
        ),
      ).toBe(true);

      expect(
        canStudentViewAnswerKey(
          { status: ExamStatus.PUBLISHED, availableTo, showCorrectAnswers: ShowCorrectAnswers.AFTER_SUBMISSION },
          { status: SessionStatus.SUBMITTED },
          beforeDeadline,
        ),
      ).toBe(true);
    });
  });

  // ── 6. Diagnostic Benchmark Test ──────────────────────────────────────────

  describe('Diagnostic Scaling Benchmark', () => {
    it('evaluates 100 questions across 1,000 sessions deterministically', () => {
      // Generate 100 synthetic questions: 50 MCQ_SINGLE, 30 MCQ_MULTI, 20 TRUE_FALSE
      const benchmarkQuestions: QuestionLike[] = [];

      for (let i = 1; i <= 50; i++) {
        benchmarkQuestions.push({
          id: `bm_mcq_${i}`,
          order: i,
          type: QuestionType.MCQ_SINGLE,
          points: 1,
          options: [
            { id: 'opt_a', text: 'Option A' },
            { id: 'opt_b', text: 'Option B' },
          ],
          correctAnswer: 'opt_a',
        });
      }

      for (let i = 51; i <= 80; i++) {
        benchmarkQuestions.push({
          id: `bm_multi_${i}`,
          order: i,
          type: QuestionType.MCQ_MULTI,
          points: 2,
          options: [
            { id: 'm1', text: 'One' },
            { id: 'm2', text: 'Two' },
            { id: 'm3', text: 'Three' },
          ],
          correctAnswer: ['m1', 'm3'],
        });
      }

      for (let i = 81; i <= 100; i++) {
        benchmarkQuestions.push({
          id: `bm_tf_${i}`,
          order: i,
          type: QuestionType.TRUE_FALSE,
          points: 1,
          correctAnswer: true,
        });
      }

      const evalTime = new Date('2026-11-04T12:00:00Z');

      // Prepare a representative student answer map with 70 answered and 30 skipped questions
      const representativeAnswers = new Map<string, any>();
      for (let i = 1; i <= 35; i++) {
        representativeAnswers.set(`bm_mcq_${i}`, { value: 'opt_a', version: 1 }); // correct
      }
      for (let i = 36; i <= 50; i++) {
        representativeAnswers.set(`bm_mcq_${i}`, { value: 'opt_b', version: 1 }); // incorrect
      }
      for (let i = 51; i <= 70; i++) {
        representativeAnswers.set(`bm_multi_${i}`, { value: ['m1', 'm3'], version: 1 }); // correct
      }
      // 71 to 80 omitted (unanswered)
      for (let i = 81; i <= 90; i++) {
        representativeAnswers.set(`bm_tf_${i}`, { value: true, version: 1 }); // correct
      }
      // 91 to 100 omitted (unanswered)

      // Run benchmark over 1,000 simulated student evaluations
      let totalCalculatedScore = 0;
      for (let s = 0; s < 1000; s++) {
        const evalResult = evaluateSessionAnswers(benchmarkQuestions, representativeAnswers, evalTime);
        expect(evalResult.hasIntegrityErrors).toBe(false);

        const totals = calculateExamSessionTotals(benchmarkQuestions, evalResult.evaluatedAnswers, 50);
        totalCalculatedScore += totals.totalScore!;
        // Expected score: 35 (mcq) + 20*2 (multi) + 10 (tf) = 85
        expect(totals.totalScore).toBe(85);
        expect(totals.totalPossibleMarks).toBe(130);
        expect(totals.passed).toBe(true);
        expect(totals.isFullyGraded).toBe(true);
        expect(totals.hasIntegrityErrors).toBe(false);
      }

      expect(totalCalculatedScore).toBe(85000);
    });
  });

  // ── 6. Authoritative Exam Total Validation (Stage 4 Checkpoint 3) ─────────

  describe('verifyExamAuthoritativePoints', () => {
    const validQuestions = [
      { id: 'q1', points: 25 },
      { id: 'q2', points: 35 },
      { id: 'q3', points: 40 },
    ];

    it('validates exact match between question points sum and exam total marks', () => {
      const result = verifyExamAuthoritativePoints(100, validQuestions);
      expect(result.isValid).toBe(true);
      expect(result.sumOfPoints).toBe(100);
      expect(result.expectedTotalMarks).toBe(100);
      expect(result.difference).toBe(0);
      expect(result.error).toBeUndefined();
    });

    it('rejects NaN, positive/negative Infinity, negative, zero, and non-numeric exam totals', () => {
      const invalidTotals = [NaN, Infinity, -Infinity, -100, -0.01, 0, '100', null, undefined, {}, []];

      for (const invalidTotal of invalidTotals) {
        const result = verifyExamAuthoritativePoints(invalidTotal, validQuestions);
        expect(result.isValid).toBe(false);
        expect(result.error).toMatch(/Authoritative exam total marks must be a finite positive number/);
      }
    });

    it('rejects empty question lists and non-array questions', () => {
      expect(verifyExamAuthoritativePoints(100, []).isValid).toBe(false);
      expect(verifyExamAuthoritativePoints(100, []).error).toMatch(/non-empty array/);

      expect(verifyExamAuthoritativePoints(100, null).isValid).toBe(false);
      expect(verifyExamAuthoritativePoints(100, undefined).isValid).toBe(false);
      expect(verifyExamAuthoritativePoints(100, 'not-an-array').isValid).toBe(false);
      expect(verifyExamAuthoritativePoints(100, [null]).isValid).toBe(false);
    });

    it('rejects missing, empty, and whitespace-only question IDs', () => {
      const missingId = [{ points: 50 }, { id: 'q2', points: 50 }];
      expect(verifyExamAuthoritativePoints(100, missingId).isValid).toBe(false);
      expect(verifyExamAuthoritativePoints(100, missingId).error).toMatch(/missing a required identifier/);

      const emptyId = [{ id: '', points: 50 }, { id: 'q2', points: 50 }];
      expect(verifyExamAuthoritativePoints(100, emptyId).isValid).toBe(false);
      expect(verifyExamAuthoritativePoints(100, emptyId).error).toMatch(/empty or whitespace-only identifier/);

      const whitespaceId = [{ id: '   ', points: 50 }, { id: 'q2', points: 50 }];
      expect(verifyExamAuthoritativePoints(100, whitespaceId).isValid).toBe(false);
      expect(verifyExamAuthoritativePoints(100, whitespaceId).error).toMatch(/empty or whitespace-only identifier/);
    });

    it('supports _id as an alternative identifier and rejects duplicate question IDs', () => {
      const withMongoId = [
        { _id: 'mongo_1', points: 40 },
        { id: 'mongo_2', points: 60 },
      ];
      expect(verifyExamAuthoritativePoints(100, withMongoId).isValid).toBe(true);

      const duplicateIds = [
        { id: 'q1', points: 50 },
        { id: 'q1', points: 50 },
      ];
      const dupResult = verifyExamAuthoritativePoints(100, duplicateIds);
      expect(dupResult.isValid).toBe(false);
      expect(dupResult.error).toMatch(/Duplicate question identifier 'q1'/);
    });

    it('rejects missing, invalid, non-finite, zero, or negative question points', () => {
      const invalidPoints = [
        [{ id: 'q1', points: 0 }, { id: 'q2', points: 100 }],
        [{ id: 'q1', points: -10 }, { id: 'q2', points: 110 }],
        [{ id: 'q1', points: NaN }, { id: 'q2', points: 100 }],
        [{ id: 'q1', points: Infinity }, { id: 'q2', points: 100 }],
        [{ id: 'q1', points: -Infinity }, { id: 'q2', points: 100 }],
        [{ id: 'q1', points: '50' as any }, { id: 'q2', points: 50 }],
        [{ id: 'q1' }, { id: 'q2', points: 100 }],
      ];

      for (const qs of invalidPoints) {
        const result = verifyExamAuthoritativePoints(100, qs);
        expect(result.isValid).toBe(false);
        expect(result.error).toMatch(/invalid points: must be a finite number greater than 0/);
      }
    });

    it('accepts points sum difference exactly at the 0.001 tolerance boundary', () => {
      // +0.001 difference
      const plusTolerance = [
        { id: 'q1', points: 50.001 },
        { id: 'q2', points: 50 },
      ];
      const resPlus = verifyExamAuthoritativePoints(100, plusTolerance);
      expect(resPlus.isValid).toBe(true);
      expect(resPlus.difference).toBeCloseTo(0.001, 5);

      // -0.001 difference
      const minusTolerance = [
        { id: 'q1', points: 49.999 },
        { id: 'q2', points: 50 },
      ];
      const resMinus = verifyExamAuthoritativePoints(100, minusTolerance);
      expect(resMinus.isValid).toBe(true);
      expect(resMinus.difference).toBeCloseTo(0.001, 5);
    });

    it('rejects points sum difference greater than the 0.001 tolerance', () => {
      // 0.0011 difference
      const exceeded = [
        { id: 'q1', points: 50.0015 },
        { id: 'q2', points: 50 },
      ];
      const result = verifyExamAuthoritativePoints(100, exceeded);
      expect(result.isValid).toBe(false);
      expect(result.error).toMatch(/exceeds allowed tolerance of 0.001/);
    });

    it('guarantees input immutability with frozen objects and snapshots', () => {
      const q1 = Object.freeze({ id: 'f1', points: 30 });
      const q2 = Object.freeze({ id: 'f2', points: 70 });
      const frozenQuestions = Object.freeze([q1, q2]);

      const snapshotBefore = JSON.stringify(frozenQuestions);
      const result = verifyExamAuthoritativePoints(100, frozenQuestions);
      const snapshotAfter = JSON.stringify(frozenQuestions);

      expect(result.isValid).toBe(true);
      expect(snapshotBefore).toBe(snapshotAfter);
    });
  });
});

