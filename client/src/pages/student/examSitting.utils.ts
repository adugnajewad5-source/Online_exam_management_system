import {
  QuestionType,
  SessionStatus,
  MAX_BATCH_SAVE_ANSWERS,
  type BatchSaveAnswersItemDto,
  type ExamSessionAnswerDto,
  type StudentQuestionDto,
  type StudentSessionDetailsDto,
  type SubmitExamSessionResponseDto,
} from '@exam-system/shared';
import { reconcileAnswerState } from '../../hooks/useAutosave';

export type QuestionPaletteStatus = 'answered' | 'unanswered' | 'flagged' | 'answered_flagged';

/**
 * Calculates effective examination session deadline.
 * Strict Formula: min(session.startedAt + exam.durationMinutes, exam.availableTo)
 */
export function calculateDeadline(
  sessionStartedAt: string,
  durationMinutes: number,
  examAvailableTo: string,
): Date {
  const startedTime = new Date(sessionStartedAt).getTime();
  const durationMs = durationMinutes * 60 * 1000;
  const sessionLimitTime = startedTime + durationMs;
  const availableToTime = new Date(examAvailableTo).getTime();

  const effectiveTime = Math.min(sessionLimitTime, availableToTime);
  return new Date(effectiveTime);
}

/**
 * Derives next sequential OCC version for an answer write.
 * C = N + 1 for an existing server answer version N; 1 for a new answer.
 */
export function computeNextClientVersion(persistedVersion?: number): number {
  return typeof persistedVersion === 'number' && persistedVersion >= 1
    ? persistedVersion + 1
    : 1;
}

/**
 * Returns the canonical empty representation for each question type.
 * Compatible with backend validation and calculateSessionAnsweredCount.
 */
export function getCanonicalEmptyAnswer(questionType: QuestionType): unknown {
  switch (questionType) {
    case QuestionType.MCQ_SINGLE:
    case QuestionType.TRUE_FALSE:
      return null;
    case QuestionType.MCQ_MULTI:
      return [];
    case QuestionType.SHORT_ANSWER:
    case QuestionType.ESSAY:
      return '';
    default:
      return null;
  }
}

/**
 * Evaluates whether a given value constitutes an active (answered) response
 * based on question type semantics.
 */
export function isAnswerProvided(value: unknown, questionType: QuestionType): boolean {
  if (value === null || value === undefined) return false;

  switch (questionType) {
    case QuestionType.MCQ_SINGLE:
      return typeof value === 'string' && value.trim().length > 0;
    case QuestionType.MCQ_MULTI:
      return Array.isArray(value) && value.length > 0;
    case QuestionType.TRUE_FALSE:
      return typeof value === 'boolean';
    case QuestionType.SHORT_ANSWER:
    case QuestionType.ESSAY:
      return typeof value === 'string' && value.trim().length > 0;
    default:
      return false;
  }
}

/**
 * Resolves the effective answer value for a question:
 * 1. Uncommitted local draft (if present)
 * 2. Authoritative server answer (if present)
 * 3. Canonical empty value for the question type
 */
export function getEffectiveAnswerValue(
  questionId: string,
  localDrafts: Record<string, unknown>,
  serverAnswers: Record<string, ExamSessionAnswerDto>,
  questionType: QuestionType,
): unknown {
  if (questionId in localDrafts) {
    return localDrafts[questionId];
  }
  const serverAns = serverAnswers[questionId];
  if (serverAns && serverAns.value !== null && serverAns.value !== undefined) {
    return serverAns.value;
  }
  return getCanonicalEmptyAnswer(questionType);
}

/**
 * Determines palette indicator status from review flag and answer presence.
 */
export function determinePaletteStatus(
  isFlagged: boolean,
  isAnswered: boolean,
): QuestionPaletteStatus {
  if (isFlagged && isAnswered) return 'answered_flagged';
  if (isFlagged) return 'flagged';
  if (isAnswered) return 'answered';
  return 'unanswered';
}

/**
 * Formats student institutional FID safely.
 * Never displays student name or raw email as FID.
 */
export function formatStudentFid(studentFid?: string | null): string {
  if (!studentFid) return 'FID not assigned';
  const trimmed = studentFid.trim();
  return trimmed.length > 0 ? trimmed : 'FID not assigned';
}

/**
 * Checks whether a question has unconfirmed changes (answer value or review flag)
 * relative to the authoritative server answer.
 */
export function isQuestionSubmissionDirty(
  questionId: string,
  localDraft: unknown | undefined,
  serverAnswer: ExamSessionAnswerDto | undefined,
  intendedFlag: boolean,
): boolean {
  // 1. Answer value dirty check
  const isValueDirty =
    localDraft !== undefined &&
    JSON.stringify(localDraft) !== JSON.stringify(serverAnswer?.value);

  // 2. Review flag dirty check (compared against authoritative server answer)
  const isFlagDirty = intendedFlag !== Boolean(serverAnswer?.flaggedForReview);

  return isValueDirty || isFlagDirty;
}

/**
 * Identifies all question IDs that must be included in finalAnswers.
 * Guarantees flag-only changes and answer edits are preserved.
 */
export function getPendingSubmissionQuestions(
  questions: StudentQuestionDto[],
  localDrafts: Record<string, unknown>,
  serverAnswers: Record<string, ExamSessionAnswerDto>,
  intendedFlags: Set<string>,
): string[] {
  const dirtyIds: string[] = [];

  for (const q of questions) {
    const qid = q.id;
    const isDirty = isQuestionSubmissionDirty(
      qid,
      localDrafts[qid],
      serverAnswers[qid],
      intendedFlags.has(qid),
    );

    if (isDirty) {
      dirtyIds.push(qid);
    }
  }

  return dirtyIds;
}

/**
 * Builds finalAnswers payload using authoritative snapshot server answers and intended flags.
 */
export function buildFinalAnswersPayload(
  dirtyQids: string[],
  questions: StudentQuestionDto[],
  localDrafts: Record<string, unknown>,
  serverAnswers: Record<string, ExamSessionAnswerDto>,
  intendedFlags: Set<string>,
): BatchSaveAnswersItemDto[] {
  const questionMap = new Map(questions.map((q) => [q.id, q]));
  const payload: BatchSaveAnswersItemDto[] = [];

  for (const qid of dirtyQids) {
    const question = questionMap.get(qid);
    const questionType = question?.type ?? QuestionType.SHORT_ANSWER;
    const serverAns = serverAnswers[qid];
    const clientVersion = computeNextClientVersion(serverAns?.version);
    const value = getEffectiveAnswerValue(qid, localDrafts, serverAnswers, questionType);
    const flaggedForReview = intendedFlags.has(qid);

    payload.push({
      questionId: qid,
      value,
      clientVersion,
      flaggedForReview,
    });
  }

  return payload;
}

/**
 * Validates whether the number of pending answers is within the backend's allowed batch size.
 */
export function isSubmissionBatchAllowed(pendingCount: number): boolean {
  return pendingCount <= MAX_BATCH_SAVE_ANSWERS;
}

/**
 * Bounded asynchronous wait for pending flag operations to enter the autosave queue.
 * Never loops indefinitely; returns { success: false } on timeout.
 */
export async function waitForPendingFlags(
  pendingMapRef: { current: Map<string, boolean> },
  maxWaitMs = 1500,
  pollIntervalMs = 20,
): Promise<{ success: boolean; unconfirmedIds?: string[] }> {
  const start = Date.now();

  while (pendingMapRef.current.size > 0) {
    if (Date.now() - start > maxWaitMs) {
      return {
        success: false,
        unconfirmedIds: Array.from(pendingMapRef.current.keys()),
      };
    }
    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
  }

  return { success: true };
}

/**
 * Bounded wait helper that polls until autosave is no longer in 'saving' status.
 * Prevents indefinite hanging if an HTTP connection stalls.
 */
export async function waitForAutosaveSettled(
  autosaveRef: { current: { status: string } },
  maxWaitMs = 3000,
  pollIntervalMs = 50,
): Promise<boolean> {
  const start = Date.now();
  while ((autosaveRef.current.status as string) === 'saving') {
    if (Date.now() - start > maxWaitMs) {
      return false; // Timed out
    }
    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
  }
  return true;
}

export interface SubmissionWorkflowParams {
  pendingFlagTargetsRef: { current: Map<string, boolean> };
  autosaveRef: {
    current: {
      status: string;
      serverAnswers: Record<string, ExamSessionAnswerDto>;
      localFlags: Set<string>;
      flushNow: () => Promise<void>;
      reconcileWithServer: (answers: Record<string, ExamSessionAnswerDto>, count?: number) => void;
    };
  };
  examSessionRef: {
    current: {
      fetchSession: () => Promise<StudentSessionDetailsDto>;
      submitSession: (payload?: any) => Promise<SubmitExamSessionResponseDto | null>;
      isSubmitting: boolean;
    };
  };
  localDraftsRef: { current: Record<string, unknown> };
  intendedFlagsRef: { current: Set<string> };
  isSubmittingRef: { current: boolean };
  questions: StudentQuestionDto[];
  setIsSubmittingPhase: (val: boolean) => void;
  setSubmitError: (msg: string | null) => void;
  setShowSubmitModal?: (show: boolean) => void;
}

/**
 * Coordinated submission execution workflow implementing all 9 safety invariants.
 */
export async function executeSubmissionWorkflow(
  params: SubmissionWorkflowParams,
): Promise<{ success: boolean; error?: string }> {
  const {
    pendingFlagTargetsRef,
    autosaveRef,
    examSessionRef,
    localDraftsRef,
    intendedFlagsRef,
    isSubmittingRef,
    questions,
    setIsSubmittingPhase,
    setSubmitError,
    setShowSubmitModal,
  } = params;

  // 1. Synchronous double-click and concurrent submission guard
  if (isSubmittingRef.current || examSessionRef.current.isSubmitting) {
    return { success: false, error: 'already_submitting' };
  }
  isSubmittingRef.current = true;
  setIsSubmittingPhase(true);
  setSubmitError(null);

  try {
    // 2. Bounded Flag Barrier
    const barrier = await waitForPendingFlags(pendingFlagTargetsRef, 1500);
    if (!barrier.success) {
      const msg = `Submission paused: Review flag updates for question(s) [${barrier.unconfirmedIds?.join(', ')}] could not be synchronized with the autosave queue. Please wait a moment and try again.`;
      setSubmitError(msg);
      return { success: false, error: 'flag_barrier_timeout' };
    }

    // 3. Settle active in-flight autosave request with bounded wait
    const inFlightSettled = await waitForAutosaveSettled(autosaveRef, 3000);
    if (!inFlightSettled) {
      const msg =
        'Submission paused: An in-flight autosave operation did not settle in time. Your answers and review flags are safely buffered. Please wait a moment and click Submit Examination again.';
      setSubmitError(msg);
      return { success: false, error: 'autosave_inflight_timeout' };
    }

    // 4. Flush remaining queued answers and settle with bounded wait
    await autosaveRef.current.flushNow();
    const flushSettled = await waitForAutosaveSettled(autosaveRef, 3000);
    if (!flushSettled) {
      const msg =
        'Submission paused: Autosave flush could not be confirmed in time. Your answers and review flags are safely buffered. Please wait a moment and click Submit Examination again.';
      setSubmitError(msg);
      return { success: false, error: 'autosave_flush_timeout' };
    }

    // 5. Authoritative server verification
    let snapshot: StudentSessionDetailsDto;
    try {
      snapshot = await examSessionRef.current.fetchSession();
    } catch {
      const msg =
        'Unable to verify your examination session with the server. Your answers and review flags are safely buffered locally. Please check your internet connection and click Submit Examination again.';
      setSubmitError(msg);
      return { success: false, error: 'fetch_session_failed' };
    }

    // 6. Pure deterministic reconciliation
    const { reconciledServerAnswers, preservedLocalEdits } = reconcileAnswerState(
      autosaveRef.current.serverAnswers,
      localDraftsRef.current,
      snapshot.answers,
    );
    localDraftsRef.current = preservedLocalEdits;
    autosaveRef.current.reconcileWithServer(snapshot.answers, snapshot.session.answeredCount);

    // 7. Detect dirty questions (both value changes and flag-only changes)
    const dirtyQids = getPendingSubmissionQuestions(
      questions,
      localDraftsRef.current,
      reconciledServerAnswers,
      intendedFlagsRef.current,
    );

    // 8. Enforce MAX_BATCH_SAVE_ANSWERS (50)
    if (!isSubmissionBatchAllowed(dirtyQids.length)) {
      const msg = `Network connection required: You have ${dirtyQids.length} unsaved updates. The server accepts at most 50 updates in a final submission batch. Please restore your connection to allow autosave to persist updates before submitting.`;
      setSubmitError(msg);
      return { success: false, error: 'batch_limit_exceeded' };
    }

    // 9. Build finalAnswers payload using snapshot OCC versions
    let finalAnswersPayload = undefined;
    if (dirtyQids.length > 0) {
      finalAnswersPayload = buildFinalAnswersPayload(
        dirtyQids,
        questions,
        localDraftsRef.current,
        reconciledServerAnswers,
        intendedFlagsRef.current,
      );
    }

    // 10. Dispatch submission
    const result = await examSessionRef.current.submitSession(finalAnswersPayload);

    if (result && result.status === SessionStatus.SUBMITTED) {
      localDraftsRef.current = {};
      setShowSubmitModal?.(false);
      return { success: true };
    }

    return { success: false, error: 'unconfirmed_submission' };
  } finally {
    isSubmittingRef.current = false;
    setIsSubmittingPhase(false);
  }
}

/**
 * Evaluates whether an error caught during startOrResumeSession indicates
 * that the session exists on the backend in a terminal state (403 submitted or expired)
 * and should be restored via fetchSession().
 * Strictly rejects genuine startup errors (403 not enrolled, 403 window closed, 404 not found, network timeouts, 500s).
 */
export function isTerminalRecoveryCandidate(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    return false;
  }
  const axiosErr = err as {
    response?: {
      status?: number;
      data?: { error?: { message?: string }; message?: string };
    };
  };
  const errMsg = (
    axiosErr.response?.data?.error?.message ??
    axiosErr.response?.data?.message ??
    ''
  ).toLowerCase();

  return (
    axiosErr.response?.status === 403 &&
    (errMsg.includes('submitted') || errMsg.includes('expired'))
  );
}

export interface StartupRecoveryOptions {
  err: unknown;
  fetchSession: () => Promise<StudentSessionDetailsDto>;
}

export interface StartupRecoveryResult {
  recovered: boolean;
  terminalStatus?: SessionStatus;
  error?: unknown;
}

/**
 * Coordinates session recovery on startup/mount when startOrResumeSession encounters an error.
 * If the error is a qualified terminal candidate (403 submitted/expired), attempts fetchSession().
 * Returns { recovered: true, terminalStatus } if successfully restored to SUBMITTED or EXPIRED.
 * Otherwise returns { recovered: false, error }, leaving genuine startup errors to be handled normally.
 */
export async function executeSessionStartupRecovery({
  err,
  fetchSession,
}: StartupRecoveryOptions): Promise<StartupRecoveryResult> {
  if (!isTerminalRecoveryCandidate(err)) {
    return { recovered: false, error: err };
  }

  try {
    const recovered = await fetchSession();
    const status = recovered?.session?.status;
    if (status === SessionStatus.SUBMITTED || status === SessionStatus.EXPIRED) {
      return { recovered: true, terminalStatus: status };
    }
    return { recovered: false, error: err };
  } catch (fetchErr) {
    return { recovered: false, error: fetchErr };
  }
}


