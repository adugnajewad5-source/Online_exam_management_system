import { describe, it, expect, vi } from 'vitest';
import {
  QuestionType,
  QuestionDifficulty,
  SessionStatus,
  SubmissionType,
  type StudentQuestionDto,
  type StudentSessionDetailsDto,
  type SubmitExamSessionResponseDto,
} from '@exam-system/shared';
import {
  calculateDeadline,
  computeNextClientVersion,
  getCanonicalEmptyAnswer,
  isAnswerProvided,
  getEffectiveAnswerValue,
  determinePaletteStatus,
  formatStudentFid,
  isQuestionSubmissionDirty,
  getPendingSubmissionQuestions,
  buildFinalAnswersPayload,
  isSubmissionBatchAllowed,
  waitForPendingFlags,
  waitForAutosaveSettled,
  executeSubmissionWorkflow,
  isTerminalRecoveryCandidate,
  executeSessionStartupRecovery,
} from '../examSitting.utils';

describe('examSitting.utils', () => {
  describe('calculateDeadline', () => {
    it('selects sessionLimit when duration expires before exam availableTo', () => {
      const started = '2026-11-04T10:00:00.000Z';
      const duration = 60; // 60 mins -> 11:00:00
      const availableTo = '2026-11-04T12:00:00.000Z';

      const deadline = calculateDeadline(started, duration, availableTo);
      expect(deadline.toISOString()).toBe('2026-11-04T11:00:00.000Z');
    });

    it('selects availableTo when exam window closes before session duration expires', () => {
      const started = '2026-11-04T10:30:00.000Z';
      const duration = 60; // 60 mins -> 11:30:00
      const availableTo = '2026-11-04T11:00:00.000Z';

      const deadline = calculateDeadline(started, duration, availableTo);
      expect(deadline.toISOString()).toBe('2026-11-04T11:00:00.000Z');
    });
  });

  describe('computeNextClientVersion', () => {
    it('returns 1 when persistedVersion is undefined or not a valid integer >= 1', () => {
      expect(computeNextClientVersion(undefined)).toBe(1);
      expect(computeNextClientVersion(0)).toBe(1);
      expect(computeNextClientVersion(-1)).toBe(1);
    });

    it('returns N + 1 for an existing confirmed version', () => {
      expect(computeNextClientVersion(1)).toBe(2);
      expect(computeNextClientVersion(4)).toBe(5);
      expect(computeNextClientVersion(99)).toBe(100);
    });
  });

  describe('getCanonicalEmptyAnswer', () => {
    it('returns correct canonical empty values for all question types', () => {
      expect(getCanonicalEmptyAnswer(QuestionType.MCQ_SINGLE)).toBeNull();
      expect(getCanonicalEmptyAnswer(QuestionType.TRUE_FALSE)).toBeNull();
      expect(getCanonicalEmptyAnswer(QuestionType.MCQ_MULTI)).toEqual([]);
      expect(getCanonicalEmptyAnswer(QuestionType.SHORT_ANSWER)).toBe('');
      expect(getCanonicalEmptyAnswer(QuestionType.ESSAY)).toBe('');
    });
  });

  describe('isAnswerProvided', () => {
    it('correctly evaluates MCQ_SINGLE', () => {
      expect(isAnswerProvided(null, QuestionType.MCQ_SINGLE)).toBe(false);
      expect(isAnswerProvided('', QuestionType.MCQ_SINGLE)).toBe(false);
      expect(isAnswerProvided('  ', QuestionType.MCQ_SINGLE)).toBe(false);
      expect(isAnswerProvided('opt_1', QuestionType.MCQ_SINGLE)).toBe(true);
    });

    it('correctly evaluates MCQ_MULTI', () => {
      expect(isAnswerProvided([], QuestionType.MCQ_MULTI)).toBe(false);
      expect(isAnswerProvided(['opt_1'], QuestionType.MCQ_MULTI)).toBe(true);
    });

    it('correctly evaluates TRUE_FALSE', () => {
      expect(isAnswerProvided(null, QuestionType.TRUE_FALSE)).toBe(false);
      expect(isAnswerProvided(true, QuestionType.TRUE_FALSE)).toBe(true);
      expect(isAnswerProvided(false, QuestionType.TRUE_FALSE)).toBe(true);
    });

    it('correctly evaluates SHORT_ANSWER and ESSAY', () => {
      expect(isAnswerProvided('', QuestionType.SHORT_ANSWER)).toBe(false);
      expect(isAnswerProvided('   ', QuestionType.SHORT_ANSWER)).toBe(false);
      expect(isAnswerProvided('Answer', QuestionType.SHORT_ANSWER)).toBe(true);
      expect(isAnswerProvided('Essay body', QuestionType.ESSAY)).toBe(true);
    });
  });

  describe('getEffectiveAnswerValue', () => {
    it('prioritizes local draft over server answer and canonical empty', () => {
      const drafts = { q1: 'draft_val' };
      const server = { q1: { questionId: 'q1', value: 'server_val', savedAt: '', version: 1 } };
      expect(getEffectiveAnswerValue('q1', drafts, server, QuestionType.SHORT_ANSWER)).toBe('draft_val');
    });

    it('falls back to server answer when no local draft exists', () => {
      const drafts = {};
      const server = { q1: { questionId: 'q1', value: 'server_val', savedAt: '', version: 1 } };
      expect(getEffectiveAnswerValue('q1', drafts, server, QuestionType.SHORT_ANSWER)).toBe('server_val');
    });

    it('falls back to canonical empty when neither draft nor server answer exists', () => {
      expect(getEffectiveAnswerValue('q1', {}, {}, QuestionType.MCQ_MULTI)).toEqual([]);
      expect(getEffectiveAnswerValue('q1', {}, {}, QuestionType.MCQ_SINGLE)).toBeNull();
    });
  });

  describe('determinePaletteStatus', () => {
    it('returns answered_flagged when both flagged and answered', () => {
      expect(determinePaletteStatus(true, true)).toBe('answered_flagged');
    });
    it('returns flagged when flagged but not answered', () => {
      expect(determinePaletteStatus(true, false)).toBe('flagged');
    });
    it('returns answered when answered but not flagged', () => {
      expect(determinePaletteStatus(false, true)).toBe('answered');
    });
    it('returns unanswered when neither flagged nor answered', () => {
      expect(determinePaletteStatus(false, false)).toBe('unanswered');
    });
  });

  describe('formatStudentFid', () => {
    it('returns FID when present and trimmed', () => {
      expect(formatStudentFid('  STU-2026-001  ')).toBe('STU-2026-001');
    });
    it('returns fallback string when null, undefined, or blank', () => {
      expect(formatStudentFid(null)).toBe('FID not assigned');
      expect(formatStudentFid(undefined)).toBe('FID not assigned');
      expect(formatStudentFid('   ')).toBe('FID not assigned');
    });
  });

  describe('isQuestionSubmissionDirty and getPendingSubmissionQuestions', () => {
    const mockQuestions = [
      { id: 'q1', examId: 'e1', order: 1, type: QuestionType.MCQ_SINGLE, prompt: 'Q1', points: 1, difficulty: QuestionDifficulty.EASY },
      { id: 'q2', examId: 'e1', order: 2, type: QuestionType.SHORT_ANSWER, prompt: 'Q2', points: 2, difficulty: QuestionDifficulty.MEDIUM },
      { id: 'q3', examId: 'e1', order: 3, type: QuestionType.TRUE_FALSE, prompt: 'Q3', points: 1, difficulty: QuestionDifficulty.EASY },
    ];

    it('identifies value dirty questions', () => {
      const drafts = { q1: 'opt_b' };
      const server = { q1: { questionId: 'q1', value: 'opt_a', savedAt: '', version: 1 } };
      const flags = new Set<string>();

      expect(isQuestionSubmissionDirty('q1', drafts.q1, server.q1, false)).toBe(true);
      expect(getPendingSubmissionQuestions(mockQuestions, drafts, server, flags)).toEqual(['q1']);
    });

    it('identifies flag-only dirty questions when answer value is identical', () => {
      const drafts = { q1: 'opt_a' };
      const server = { q1: { questionId: 'q1', value: 'opt_a', savedAt: '', version: 1, flaggedForReview: false } };
      const flags = new Set(['q1']); // Student flagged q1

      expect(isQuestionSubmissionDirty('q1', drafts.q1, server.q1, true)).toBe(true);
      expect(getPendingSubmissionQuestions(mockQuestions, drafts, server, flags)).toEqual(['q1']);
    });

    it('identifies unflagged questions when server still has flaggedForReview = true', () => {
      const drafts = {};
      const server = { q1: { questionId: 'q1', value: 'opt_a', savedAt: '', version: 1, flaggedForReview: true } };
      const flags = new Set<string>(); // Student unflagged q1 locally

      expect(isQuestionSubmissionDirty('q1', undefined, server.q1, false)).toBe(true);
      expect(getPendingSubmissionQuestions(mockQuestions, drafts, server, flags)).toEqual(['q1']);
    });

    it('returns empty array when all drafts and flags match server', () => {
      const drafts = { q1: 'opt_a' };
      const server = { q1: { questionId: 'q1', value: 'opt_a', savedAt: '', version: 1, flaggedForReview: true } };
      const flags = new Set(['q1']);

      expect(isQuestionSubmissionDirty('q1', drafts.q1, server.q1, true)).toBe(false);
      expect(getPendingSubmissionQuestions(mockQuestions, drafts, server, flags)).toEqual([]);
    });
  });

  describe('buildFinalAnswersPayload', () => {
    it('correctly constructs BatchSaveAnswersItemDto payload with OCC versions and flags', () => {
      const mockQuestions = [
        { id: 'q1', examId: 'e1', order: 1, type: QuestionType.MCQ_SINGLE, prompt: 'Q1', points: 1, difficulty: QuestionDifficulty.EASY },
        { id: 'q2', examId: 'e1', order: 2, type: QuestionType.SHORT_ANSWER, prompt: 'Q2', points: 2, difficulty: QuestionDifficulty.MEDIUM },
      ];
      const drafts = { q1: 'opt_b', q2: 'typed answer' };
      const server = {
        q1: { questionId: 'q1', value: 'opt_a', savedAt: '', version: 2 },
        // q2 is new (not in server)
      };
      const flags = new Set(['q2']);

      const payload = buildFinalAnswersPayload(['q1', 'q2'], mockQuestions, drafts, server, flags);

      expect(payload).toEqual([
        {
          questionId: 'q1',
          value: 'opt_b',
          clientVersion: 3, // 2 + 1
          flaggedForReview: false,
        },
        {
          questionId: 'q2',
          value: 'typed answer',
          clientVersion: 1, // new
          flaggedForReview: true,
        },
      ]);
    });
  });

  describe('isSubmissionBatchAllowed', () => {
    it('returns true for <= 50 and false for > 50', () => {
      expect(isSubmissionBatchAllowed(0)).toBe(true);
      expect(isSubmissionBatchAllowed(50)).toBe(true);
      expect(isSubmissionBatchAllowed(51)).toBe(false);
    });
  });

  describe('waitForPendingFlags', () => {
    it('resolves immediately when map is empty', async () => {
      const mapRef = { current: new Map<string, boolean>() };
      const res = await waitForPendingFlags(mapRef, 100);
      expect(res.success).toBe(true);
    });

    it('resolves when map is drained within timeout', async () => {
      const mapRef = { current: new Map<string, boolean>([['q1', true]]) };
      setTimeout(() => {
        mapRef.current.delete('q1');
      }, 30);

      const res = await waitForPendingFlags(mapRef, 200, 10);
      expect(res.success).toBe(true);
    });

    it('returns false and unconfirmedIds when timeout expires', async () => {
      const mapRef = { current: new Map<string, boolean>([['q1', true], ['q2', false]]) };
      const res = await waitForPendingFlags(mapRef, 50, 10);
      expect(res.success).toBe(false);
      expect(res.unconfirmedIds).toEqual(['q1', 'q2']);
    });
  });

  describe('waitForAutosaveSettled', () => {
    it('resolves immediately to true when status is not saving', async () => {
      const ref = { current: { status: 'saved' } };
      const res = await waitForAutosaveSettled(ref, 100);
      expect(res).toBe(true);
    });

    it('resolves to true when status changes from saving to saved within timeout', async () => {
      const ref = { current: { status: 'saving' } };
      setTimeout(() => {
        ref.current.status = 'saved';
      }, 30);

      const res = await waitForAutosaveSettled(ref, 200, 10);
      expect(res).toBe(true);
    });

    it('returns false when status remains saving past maxWaitMs', async () => {
      const ref = { current: { status: 'saving' } };
      const res = await waitForAutosaveSettled(ref, 50, 10);
      expect(res).toBe(false);
    });
  });

  describe('executeSubmissionWorkflow', () => {
    const mockQuestions: StudentQuestionDto[] = [
      {
        id: 'q1',
        order: 1,
        type: QuestionType.MCQ_SINGLE,
        prompt: 'Question 1',
        points: 2,
        difficulty: QuestionDifficulty.EASY,
        options: [
          { id: 'opt_a', text: 'Option A' },
          { id: 'opt_b', text: 'Option B' },
        ],
      },
      {
        id: 'q2',
        order: 2,
        type: QuestionType.SHORT_ANSWER,
        prompt: 'Question 2',
        points: 3,
        difficulty: QuestionDifficulty.MEDIUM,
      },
    ];

    const createWorkflowFixtures = () => {
      const pendingFlagTargetsRef = { current: new Map<string, boolean>() };
      const autosaveRef = {
        current: {
          status: 'saved',
          serverAnswers: {},
          localFlags: new Set<string>(),
          flushNow: vi.fn().mockResolvedValue(undefined),
          reconcileWithServer: vi.fn(),
        },
      };
      const examSessionRef = {
        current: {
          isSubmitting: false,
          fetchSession: vi.fn().mockResolvedValue({
            session: {
              id: 'sess-1',
              examId: 'e1',
              status: SessionStatus.ACTIVE,
              startedAt: '2026-11-04T10:00:00.000Z',
              expiresAt: '2026-11-04T11:00:00.000Z',
              serverTime: '2026-11-04T10:30:00.000Z',
              answeredCount: 0,
              totalQuestions: 2,
            },
            questions: mockQuestions,
            answers: {},
          } as StudentSessionDetailsDto),
          submitSession: vi.fn().mockResolvedValue({
            id: 'sess-1',
            examId: 'e1',
            status: SessionStatus.SUBMITTED,
            submittedAt: '2026-11-04T10:30:00.000Z',
            submissionType: SubmissionType.MANUAL,
            answeredCount: 1,
            totalQuestions: 2,
          } as SubmitExamSessionResponseDto),
        },
      };
      const localDraftsRef = { current: {} as Record<string, unknown> };
      const intendedFlagsRef = { current: new Set<string>() };
      const isSubmittingRef = { current: false };
      const setIsSubmittingPhase = vi.fn();
      const setSubmitError = vi.fn();
      const setShowSubmitModal = vi.fn();

      return {
        pendingFlagTargetsRef,
        autosaveRef,
        examSessionRef,
        localDraftsRef,
        intendedFlagsRef,
        isSubmittingRef,
        questions: mockQuestions,
        setIsSubmittingPhase,
        setSubmitError,
        setShowSubmitModal,
      };
    };

    describe('Safeguard 1: Concurrent Submission Rejection', () => {
      it('rejects submission when isSubmittingRef is already locked', async () => {
        const fixtures = createWorkflowFixtures();
        fixtures.isSubmittingRef.current = true;

        const result = await executeSubmissionWorkflow(fixtures);

        expect(result).toEqual({ success: false, error: 'already_submitting' });
        expect(fixtures.examSessionRef.current.fetchSession).not.toHaveBeenCalled();
        expect(fixtures.examSessionRef.current.submitSession).not.toHaveBeenCalled();
      });

      it('rejects submission when examSessionRef hook reports isSubmitting is true', async () => {
        const fixtures = createWorkflowFixtures();
        fixtures.examSessionRef.current.isSubmitting = true;

        const result = await executeSubmissionWorkflow(fixtures);

        expect(result).toEqual({ success: false, error: 'already_submitting' });
        expect(fixtures.examSessionRef.current.fetchSession).not.toHaveBeenCalled();
        expect(fixtures.examSessionRef.current.submitSession).not.toHaveBeenCalled();
      });

      it('prevents concurrent double-dispatches between simultaneous timer and manual clicks', async () => {
        const fixtures = createWorkflowFixtures();

        // Simulate two dispatches launched simultaneously
        const [res1, res2] = await Promise.all([
          executeSubmissionWorkflow(fixtures),
          executeSubmissionWorkflow(fixtures),
        ]);

        const successes = [res1, res2].filter((r) => r.success);
        const alreadySubmittings = [res1, res2].filter((r) => r.error === 'already_submitting');

        expect(successes).toHaveLength(1);
        expect(alreadySubmittings).toHaveLength(1);
        expect(fixtures.examSessionRef.current.submitSession).toHaveBeenCalledTimes(1);
      });
    });

    describe('Safeguard 2: fetchSession Failure Handling', () => {
      it('stops submission and preserves all local drafts and flags when fetchSession fails', async () => {
        const fixtures = createWorkflowFixtures();
        fixtures.localDraftsRef.current = { q1: 'opt_b', q2: 'Student paragraph' };
        fixtures.intendedFlagsRef.current = new Set(['q1']);

        // Network failure during session verification
        fixtures.examSessionRef.current.fetchSession.mockRejectedValue(
          new Error('Network error: server unreachable'),
        );

        const result = await executeSubmissionWorkflow(fixtures);

        // Verification:
        // 1. Result indicates fetch session failure
        expect(result).toEqual({ success: false, error: 'fetch_session_failed' });

        // 2. Clear informative error displayed to student
        expect(fixtures.setSubmitError).toHaveBeenCalledWith(
          'Unable to verify your examination session with the server. Your answers and review flags are safely buffered locally. Please check your internet connection and click Submit Examination again.',
        );

        // 3. Final submission was NEVER dispatched to server
        expect(fixtures.examSessionRef.current.submitSession).not.toHaveBeenCalled();

        // 4. Local drafts and intended flags are 100% PRESERVED
        expect(fixtures.localDraftsRef.current).toEqual({
          q1: 'opt_b',
          q2: 'Student paragraph',
        });
        expect(fixtures.intendedFlagsRef.current.has('q1')).toBe(true);

        // 5. Submission lock is cleanly released
        expect(fixtures.isSubmittingRef.current).toBe(false);
        expect(fixtures.setIsSubmittingPhase).toHaveBeenCalledWith(false);
      });
    });

    describe('Safeguard 3: Flag-Only Submission Preservation', () => {
      it('preserves flag-only changes in finalAnswers payload with incremented OCC version', async () => {
        const fixtures = createWorkflowFixtures();

        // Question q1 already confirmed on server with version 2 and unflagged
        const serverAnswer = {
          questionId: 'q1',
          value: 'opt_a',
          savedAt: '2026-11-04T10:15:00.000Z',
          version: 2,
          flaggedForReview: false,
        };

        fixtures.autosaveRef.current.serverAnswers = { q1: serverAnswer };

        // Student's answer value has NOT changed locally (no draft or identical draft)
        fixtures.localDraftsRef.current = {};

        // Student toggled review flag on question q1
        fixtures.intendedFlagsRef.current = new Set(['q1']);

        // fetchSession snapshot returns authoritative server answer
        fixtures.examSessionRef.current.fetchSession.mockResolvedValue({
          session: {
            id: 'sess-1',
            examId: 'e1',
            status: SessionStatus.ACTIVE,
            startedAt: '2026-11-04T10:00:00.000Z',
            expiresAt: '2026-11-04T11:00:00.000Z',
            serverTime: '2026-11-04T10:30:00.000Z',
            answeredCount: 1,
            totalQuestions: 2,
          },
          questions: mockQuestions,
          answers: { q1: serverAnswer },
        } as StudentSessionDetailsDto);

        const result = await executeSubmissionWorkflow(fixtures);

        expect(result).toEqual({ success: true });

        // Verifications:
        // 1. submitSession was invoked with the flag-only dirty question in payload
        expect(fixtures.examSessionRef.current.submitSession).toHaveBeenCalledTimes(1);
        const submittedCalls = fixtures.examSessionRef.current.submitSession.mock.calls;
        expect(submittedCalls.length).toBe(1);
        const submittedPayload = submittedCalls[0] ? submittedCalls[0][0] : undefined;

        expect(submittedPayload).toEqual([
          {
            questionId: 'q1',
            value: 'opt_a',
            clientVersion: 3, // N + 1 = 2 + 1 = 3
            flaggedForReview: true, // Intended flag preserved
          },
        ]);

        // 2. Local drafts cleared only on confirmed SUBMITTED status
        expect(fixtures.localDraftsRef.current).toEqual({});
        expect(fixtures.setShowSubmitModal).toHaveBeenCalledWith(false);
      });
    });

    describe('Safeguard 4: Bounded Autosave Timeout Handling', () => {
      it('halts submission safely when in-flight autosave times out', async () => {
        const fixtures = createWorkflowFixtures();
        // Autosave stuck in 'saving' status
        fixtures.autosaveRef.current.status = 'saving';

        // Set pending flags map empty so flag barrier passes
        fixtures.pendingFlagTargetsRef.current = new Map();

        // Run workflow with bounded wait (settling timeout should trigger)
        // Note: waitForAutosaveSettled timeout in workflow is 3000ms.
        // We verify that it halts without calling fetchSession or submitSession.
        // We use vi.useFakeTimers to fast-forward the bounded wait.
        vi.useFakeTimers();
        try {
          const promise = executeSubmissionWorkflow(fixtures);
          await vi.advanceTimersByTimeAsync(3200);
          const result = await promise;

          expect(result.success).toBe(false);
          expect(result.error).toBe('autosave_inflight_timeout');
          expect(fixtures.setSubmitError).toHaveBeenCalledWith(
            'Submission paused: An in-flight autosave operation did not settle in time. Your answers and review flags are safely buffered. Please wait a moment and click Submit Examination again.',
          );
          expect(fixtures.examSessionRef.current.fetchSession).not.toHaveBeenCalled();
          expect(fixtures.examSessionRef.current.submitSession).not.toHaveBeenCalled();
          expect(fixtures.isSubmittingRef.current).toBe(false);
        } finally {
          vi.useRealTimers();
        }
      });
    });
  });

  describe('isTerminalRecoveryCandidate & executeSessionStartupRecovery', () => {
    describe('isTerminalRecoveryCandidate', () => {
      it('identifies 403 submitted error from top-level message', () => {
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

      it('identifies 403 submitted error from nested error.message', () => {
        const error = {
          response: {
            status: 403,
            data: {
              error: {
                message: 'Session has been submitted.',
              },
            },
          },
        };
        expect(isTerminalRecoveryCandidate(error)).toBe(true);
      });

      it('identifies 403 expired error from top-level message', () => {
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

      it('identifies 403 expired error from nested error.message', () => {
        const error = {
          response: {
            status: 403,
            data: {
              error: {
                message: 'Session is expired.',
              },
            },
          },
        };
        expect(isTerminalRecoveryCandidate(error)).toBe(true);
      });

      it('strictly rejects genuine 403 not enrolled error', () => {
        const error = {
          response: {
            status: 403,
            data: {
              message: 'You are not actively enrolled in the class section for this examination.',
            },
          },
        };
        expect(isTerminalRecoveryCandidate(error)).toBe(false);
      });

      it('strictly rejects genuine 403 window not open error', () => {
        const error = {
          response: {
            status: 403,
            data: {
              message: 'This examination has not opened yet.',
            },
          },
        };
        expect(isTerminalRecoveryCandidate(error)).toBe(false);
      });

      it('strictly rejects genuine 404 examination not found error', () => {
        const error = {
          response: {
            status: 404,
            data: {
              message: 'Examination not found',
            },
          },
        };
        expect(isTerminalRecoveryCandidate(error)).toBe(false);
      });

      it('strictly rejects genuine 500 internal server error', () => {
        const error = {
          response: {
            status: 500,
            data: {
              message: 'Internal server error occurred while preparing examination session',
            },
          },
        };
        expect(isTerminalRecoveryCandidate(error)).toBe(false);
      });

      it('strictly rejects genuine network failure (no response object)', () => {
        const error = new Error('Network Error: connect ECONNREFUSED');
        expect(isTerminalRecoveryCandidate(error)).toBe(false);
      });

      it('strictly rejects null, undefined, or primitive errors', () => {
        expect(isTerminalRecoveryCandidate(null)).toBe(false);
        expect(isTerminalRecoveryCandidate(undefined)).toBe(false);
        expect(isTerminalRecoveryCandidate('unexpected string error')).toBe(false);
      });
    });

    describe('executeSessionStartupRecovery', () => {
      it('recovers submitted session via fetchSession when error qualifies', async () => {
        const mockFetchSession = vi.fn().mockResolvedValue({
          session: {
            id: 'sess-1',
            status: SessionStatus.SUBMITTED,
            submittedAt: '2026-11-04T10:30:00.000Z',
            answeredCount: 15,
            totalQuestions: 15,
          },
          questions: [],
          answers: {},
        } as unknown as StudentSessionDetailsDto);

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

      it('recovers expired session via fetchSession when error qualifies', async () => {
        const mockFetchSession = vi.fn().mockResolvedValue({
          session: {
            id: 'sess-2',
            status: SessionStatus.EXPIRED,
            submittedAt: null,
            answeredCount: 5,
            totalQuestions: 10,
          },
          questions: [],
          answers: {},
        } as unknown as StudentSessionDetailsDto);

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

      it('handles fetchSession rejection gracefully without throwing unhandled error', async () => {
        const fetchError = new Error('Network timeout during recovery fetch');
        const mockFetchSession = vi.fn().mockRejectedValue(fetchError);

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
        expect(result.recovered).toBe(false);
        expect(result.error).toBe(fetchError);
      });

      it('allows a failed terminal-session recovery to be retried successfully', async () => {
        // Attempt 1: Transient network failure during fetchSession
        const transientError = new Error('Transient network blip');
        const mockFetchSession = vi
          .fn()
          .mockRejectedValueOnce(transientError)
          .mockResolvedValueOnce({
            session: {
              id: 'sess-retry',
              status: SessionStatus.SUBMITTED,
              submittedAt: '2026-11-04T10:45:00.000Z',
              answeredCount: 20,
              totalQuestions: 20,
            },
            questions: [],
            answers: {},
          } as unknown as StudentSessionDetailsDto);

        const terminalErr = {
          response: {
            status: 403,
            data: {
              message: 'This examination session has already been submitted and cannot be resumed.',
            },
          },
        };

        // Initial attempt fails
        const firstResult = await executeSessionStartupRecovery({
          err: terminalErr,
          fetchSession: mockFetchSession,
        });
        expect(firstResult.recovered).toBe(false);
        expect(firstResult.error).toBe(transientError);

        // Retry attempt succeeds
        const retryResult = await executeSessionStartupRecovery({
          err: terminalErr,
          fetchSession: mockFetchSession,
        });
        expect(retryResult.recovered).toBe(true);
        expect(retryResult.terminalStatus).toBe(SessionStatus.SUBMITTED);
        expect(mockFetchSession).toHaveBeenCalledTimes(2);
      });

      it('rejects recovery if fetched session status is inconsistent (not SUBMITTED or EXPIRED)', async () => {
        const mockFetchSession = vi.fn().mockResolvedValue({
          session: {
            id: 'sess-3',
            status: SessionStatus.ACTIVE,
            answeredCount: 0,
            totalQuestions: 10,
          },
          questions: [],
          answers: {},
        } as unknown as StudentSessionDetailsDto);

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
        expect(result.recovered).toBe(false);
        expect(result.error).toBe(terminalErr);
      });

      it('bypasses fetchSession and preserves genuine 403 not enrolled error', async () => {
        const mockFetchSession = vi.fn();
        const notEnrolledErr = {
          response: {
            status: 403,
            data: {
              message: 'You are not actively enrolled in the class section for this examination.',
            },
          },
        };

        const result = await executeSessionStartupRecovery({
          err: notEnrolledErr,
          fetchSession: mockFetchSession,
        });

        expect(mockFetchSession).not.toHaveBeenCalled();
        expect(result.recovered).toBe(false);
        expect(result.error).toBe(notEnrolledErr);
      });

      it('bypasses fetchSession and preserves genuine 403 window not open error', async () => {
        const mockFetchSession = vi.fn();
        const windowClosedErr = {
          response: {
            status: 403,
            data: {
              message: 'This examination has not opened yet.',
            },
          },
        };

        const result = await executeSessionStartupRecovery({
          err: windowClosedErr,
          fetchSession: mockFetchSession,
        });

        expect(mockFetchSession).not.toHaveBeenCalled();
        expect(result.recovered).toBe(false);
        expect(result.error).toBe(windowClosedErr);
      });

      it('bypasses fetchSession and preserves genuine 404 examination not found error', async () => {
        const mockFetchSession = vi.fn();
        const notFoundErr = {
          response: {
            status: 404,
            data: {
              message: 'Examination not found',
            },
          },
        };

        const result = await executeSessionStartupRecovery({
          err: notFoundErr,
          fetchSession: mockFetchSession,
        });

        expect(mockFetchSession).not.toHaveBeenCalled();
        expect(result.recovered).toBe(false);
        expect(result.error).toBe(notFoundErr);
      });

      it('bypasses fetchSession and preserves genuine 500 internal server error', async () => {
        const mockFetchSession = vi.fn();
        const server500Err = {
          response: {
            status: 500,
            data: {
              message: 'Internal server error occurred',
            },
          },
        };

        const result = await executeSessionStartupRecovery({
          err: server500Err,
          fetchSession: mockFetchSession,
        });

        expect(mockFetchSession).not.toHaveBeenCalled();
        expect(result.recovered).toBe(false);
        expect(result.error).toBe(server500Err);
      });

      it('bypasses fetchSession and preserves genuine network connection error', async () => {
        const mockFetchSession = vi.fn();
        const networkErr = new Error('Network Error: connect ETIMEDOUT');

        const result = await executeSessionStartupRecovery({
          err: networkErr,
          fetchSession: mockFetchSession,
        });

        expect(mockFetchSession).not.toHaveBeenCalled();
        expect(result.recovered).toBe(false);
        expect(result.error).toBe(networkErr);
      });
    });
  });
});
