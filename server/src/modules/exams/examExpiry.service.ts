import mongoose from 'mongoose';
import {
  QuestionType,
  SessionStatus,
  SubmissionType,
} from '@exam-system/shared';
import { Exam } from './exam.model';
import { Question } from './question.model';
import { ExamSession, type ExamSessionDocument } from './examSession.model';
import { evaluateSessionAnswers } from './autoGrading.service';
import { logger } from '../../config/logger';

export interface EffectiveDeadlineResult {
  effectiveDeadline: Date;
  submissionType: typeof SubmissionType.AUTO_TIMER | typeof SubmissionType.AUTO_DEADLINE;
  durationDeadline: Date;
  windowDeadline: Date;
}

export interface SweepPassStats {
  batchesProcessed: number;
  totalDiscovered: number;
  expiredCount: number;
  skippedCount: number;
  failedCount: number;
  remainingBacklog: number;
  durationMs: number;
}

export interface ExpirySweeperOptions {
  batchSize?: number;  // Default: 100
  maxBatches?: number; // Default: 5
}

export type CandidateExpiryOutcome =
  | 'expired'
  | 'skipped'
  | 'failed'
  | 'orphaned';

export interface CandidateDiscoveryRecord {
  _id: mongoose.Types.ObjectId;
  isOrphaned: boolean;
}

// Discriminated TypeScript union for request-time expiry result
export interface ActiveSessionResult {
  outcome: 'active';
  isTerminal: false;
  isExpired: false;
  isSubmitted: false;
  status: typeof SessionStatus.ACTIVE;
  effectiveDeadline: Date;
  submissionType: typeof SubmissionType.AUTO_TIMER | typeof SubmissionType.AUTO_DEADLINE;
  session: ExamSessionDocument;
}

export interface ExpiredNowSessionResult {
  outcome: 'expired_now';
  isTerminal: true;
  isExpired: true;
  isSubmitted: false;
  status: typeof SessionStatus.EXPIRED;
  effectiveDeadline: Date;
  submissionType: typeof SubmissionType.AUTO_TIMER | typeof SubmissionType.AUTO_DEADLINE;
  submittedAt: Date;
  session: ExamSessionDocument;
}

export interface AlreadyExpiredSessionResult {
  outcome: 'already_expired';
  isTerminal: true;
  isExpired: true;
  isSubmitted: false;
  status: typeof SessionStatus.EXPIRED;
  submissionType?: SubmissionType | undefined;
  submittedAt?: Date | undefined;
  session: ExamSessionDocument;
}

export interface AlreadySubmittedSessionResult {
  outcome: 'already_submitted';
  isTerminal: true;
  isExpired: false;
  isSubmitted: true;
  status: typeof SessionStatus.SUBMITTED;
  submissionType?: SubmissionType | undefined;
  submittedAt?: Date | undefined;
  session: ExamSessionDocument;
}

export interface TransitionConflictResult {
  outcome: 'transition_conflict';
  sessionId: string;
  reason: 'conditional_transition_not_applied';
}

export interface MissingSessionResult {
  outcome: 'missing_session';
  sessionId: string;
}

export interface MissingExamResult {
  outcome: 'missing_exam';
  sessionId: string;
  examId: string;
}

export type RequestTimeExpiryResult =
  | ActiveSessionResult
  | ExpiredNowSessionResult
  | AlreadyExpiredSessionResult
  | AlreadySubmittedSessionResult
  | TransitionConflictResult
  | MissingSessionResult
  | MissingExamResult;

/**
 * Authoritative effective deadline calculation.
 * T_effective = min(startedAt + durationMinutes, exam.availableTo)
 * If T_duration < T_window => AUTO_TIMER
 * If T_window <= T_duration => AUTO_DEADLINE (tie goes to deadline)
 */
export function computeEffectiveDeadline(
  startedAt: Date,
  durationMinutes: number,
  availableTo: Date,
): EffectiveDeadlineResult {
  const durationDeadline = new Date(startedAt.getTime() + durationMinutes * 60000);
  const windowDeadline = new Date(availableTo.getTime());

  if (durationDeadline.getTime() < windowDeadline.getTime()) {
    return {
      effectiveDeadline: durationDeadline,
      submissionType: SubmissionType.AUTO_TIMER,
      durationDeadline,
      windowDeadline,
    };
  }

  return {
    effectiveDeadline: windowDeadline,
    submissionType: SubmissionType.AUTO_DEADLINE,
    durationDeadline,
    windowDeadline,
  };
}

/**
 * Evaluates whether an answer value is valid and counted for a given question type.
 * For MCQ_SINGLE and MCQ_MULTI:
 * - validOptionIds MUST be provided and non-empty; otherwise returns false.
 * - Exact string matching against question's stored option IDs (no trimming).
 * - For MCQ_MULTI, duplicate selections are rejected.
 * For TRUE_FALSE:
 * - Strict boolean check (false is valid).
 * For SHORT_ANSWER and ESSAY:
 * - Non-empty trimmed string.
 */
export function isAnswerCounted(
  type: QuestionType,
  value: unknown,
  validOptionIds?: Set<string> | string[],
): boolean {
  if (value === null || value === undefined) return false;

  const optionIdSet =
    validOptionIds instanceof Set
      ? validOptionIds
      : Array.isArray(validOptionIds)
        ? new Set(validOptionIds)
        : undefined;

  switch (type) {
    case QuestionType.MCQ_SINGLE: {
      if (!optionIdSet || optionIdSet.size === 0) return false;
      if (typeof value !== 'string') return false;
      return optionIdSet.has(value);
    }

    case QuestionType.MCQ_MULTI: {
      if (!optionIdSet || optionIdSet.size === 0) return false;
      if (!Array.isArray(value) || value.length === 0) return false;

      const seen = new Set<string>();
      for (const optId of value) {
        if (typeof optId !== 'string') return false;
        if (seen.has(optId)) return false;
        if (!optionIdSet.has(optId)) return false;
        seen.add(optId);
      }
      return true;
    }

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
 * Calculates authoritative answered count across session answers
 * against the provided Question definitions.
 */
export function calculateSessionAnsweredCount(
  answers: Map<string, any> | Record<string, any> | null | undefined,
  questions: Array<{
    _id: mongoose.Types.ObjectId | string;
    type: QuestionType;
    options?: Array<{ id: string; text?: string }>;
  }>,
): number {
  if (!answers || !questions || questions.length === 0) return 0;

  const questionMap = new Map<
    string,
    { type: QuestionType; validOptionIds: Set<string> }
  >();

  for (const q of questions) {
    const qIdStr = q._id.toString();
    const validOptionIds = new Set<string>();
    if (q.options && Array.isArray(q.options)) {
      for (const opt of q.options) {
        if (opt && typeof opt.id === 'string' && opt.id.length > 0) {
          validOptionIds.add(opt.id);
        }
      }
    }
    questionMap.set(qIdStr, { type: q.type, validOptionIds });
  }

  let count = 0;
  const iterator = answers instanceof Map ? answers.entries() : Object.entries(answers);

  for (const [qId, ans] of iterator) {
    if (!ans) continue;
    const qInfo = questionMap.get(qId);
    if (!qInfo) continue;

    if (isAnswerCounted(qInfo.type, ans.value, qInfo.validOptionIds)) {
      count++;
    }
  }

  return count;
}

/**
 * Aggregates over active sessions to discover candidates reaching database-authoritative deadline.
 * Preserves sessions where Exam lookup is empty to detect orphaned sessions.
 */
export async function discoverExpiredCandidateRecords(
  limit: number,
  excludedIds: string[] = [],
): Promise<CandidateDiscoveryRecord[]> {
  const excludedObjectIds = excludedIds
    .filter((id) => mongoose.Types.ObjectId.isValid(id))
    .map((id) => new mongoose.Types.ObjectId(id));

  const pipeline: mongoose.PipelineStage[] = [
    {
      $match: {
        status: SessionStatus.ACTIVE,
        ...(excludedObjectIds.length > 0 ? { _id: { $nin: excludedObjectIds } } : {}),
      },
    },
    {
      $lookup: {
        from: 'exams',
        localField: 'examId',
        foreignField: '_id',
        as: 'exam',
      },
    },
    {
      $unwind: {
        path: '$exam',
        preserveNullAndEmptyArrays: true,
      },
    },
    {
      $match: {
        $or: [
          { exam: null },
          {
            $expr: {
              $lte: [
                {
                  $min: [
                    { $add: ['$startedAt', { $multiply: ['$exam.durationMinutes', 60000] }] },
                    '$exam.availableTo',
                  ],
                },
                '$$NOW',
              ],
            },
          },
        ],
      },
    },
    {
      $project: {
        _id: 1,
        isOrphaned: { $eq: [{ $type: '$exam' }, 'missing'] },
      },
    },
    { $limit: limit },
  ];

  return ExamSession.aggregate<CandidateDiscoveryRecord>(pipeline);
}

/**
 * Counts total remaining active sessions that have reached the database deadline.
 */
export async function countRemainingExpiredActiveSessions(): Promise<number> {
  const pipeline: mongoose.PipelineStage[] = [
    {
      $match: {
        status: SessionStatus.ACTIVE,
      },
    },
    {
      $lookup: {
        from: 'exams',
        localField: 'examId',
        foreignField: '_id',
        as: 'exam',
      },
    },
    {
      $unwind: {
        path: '$exam',
        preserveNullAndEmptyArrays: true,
      },
    },
    {
      $match: {
        $or: [
          { exam: null },
          {
            $expr: {
              $lte: [
                {
                  $min: [
                    { $add: ['$startedAt', { $multiply: ['$exam.durationMinutes', 60000] }] },
                    '$exam.availableTo',
                  ],
                },
                '$$NOW',
              ],
            },
          },
        ],
      },
    },
    {
      $count: 'remaining',
    },
  ];

  const results = await ExamSession.aggregate<{ remaining: number }>(pipeline);
  return results.length > 0 && results[0] ? results[0].remaining : 0;
}

/**
 * Service-owned isolated transaction for a single candidate.
 */
export async function expireSingleCandidate(
  sessionId: string,
): Promise<CandidateExpiryOutcome> {
  const session = await mongoose.startSession();
  try {
    let outcome: CandidateExpiryOutcome = 'failed';
    await session.withTransaction(async () => {
      const sitting = await ExamSession.findOne({
        _id: sessionId,
        status: SessionStatus.ACTIVE,
      }).session(session);

      if (!sitting) {
        outcome = 'skipped';
        return;
      }

      const exam = await Exam.findById(sitting.examId).session(session);
      if (!exam) {
        logger.error('Orphaned session candidate: referenced Exam does not exist', {
          sessionId,
          examId: sitting.examId?.toString(),
        });
        outcome = 'orphaned';
        return;
      }

      const { effectiveDeadline, submissionType } = computeEffectiveDeadline(
        sitting.startedAt,
        exam.durationMinutes,
        exam.availableTo,
      );

      const questions = await Question.find({ examId: exam._id }).session(session);
      const evaluation = evaluateSessionAnswers(questions, sitting.answers, effectiveDeadline);
      const answersObj: Record<string, any> = {};
      for (const [key, evalAns] of evaluation.evaluatedAnswers.entries()) {
        answersObj[key] = evalAns;
      }
      const answeredCount = calculateSessionAnsweredCount(answersObj, questions);

      const result = await ExamSession.updateOne(
        {
          _id: sitting._id,
          status: SessionStatus.ACTIVE,
          $expr: {
            $lte: [effectiveDeadline, '$$NOW'],
          },
        },
        {
          $set: {
            status: SessionStatus.EXPIRED,
            submissionType,
            submittedAt: effectiveDeadline,
            answeredCount,
            answers: answersObj,
          },
          $currentDate: { updatedAt: true },
        },
        { session, timestamps: false },
      );

      if (result.matchedCount === 1 && result.modifiedCount === 1) {
        outcome = 'expired';
      } else {
        outcome = 'skipped';
      }
    });

    return outcome;
  } catch (error) {
    logger.error('Failed to expire single candidate', { sessionId, error });
    return 'failed';
  } finally {
    await session.endSession();
  }
}

/**
 * Caller-owned transaction guard. Operates within clientSession without nesting.
 * Reads fresh session and Exam inside clientSession. If deadline arrived, executes conditional transition.
 * Returns discriminated RequestTimeExpiryResult.
 */
export async function checkAndExpireSessionInTransaction(
  sessionId: string | mongoose.Types.ObjectId,
  clientSession: mongoose.ClientSession,
): Promise<RequestTimeExpiryResult> {
  const sitting = await ExamSession.findById(sessionId).session(clientSession);
  if (!sitting) {
    return { outcome: 'missing_session', sessionId: sessionId.toString() };
  }

  if (sitting.status === SessionStatus.SUBMITTED) {
    return {
      status: SessionStatus.SUBMITTED,
      outcome: 'already_submitted',
      isTerminal: true,
      isExpired: false,
      isSubmitted: true,
      submissionType: sitting.submissionType,
      submittedAt: sitting.submittedAt,
      session: sitting,
    };
  }

  if (sitting.status === SessionStatus.EXPIRED) {
    return {
      status: SessionStatus.EXPIRED,
      outcome: 'already_expired',
      isTerminal: true,
      isExpired: true,
      isSubmitted: false,
      submissionType: sitting.submissionType,
      submittedAt: sitting.submittedAt,
      session: sitting,
    };
  }

  const exam = await Exam.findById(sitting.examId).session(clientSession);
  if (!exam) {
    logger.error('Session references missing Exam inside transaction', {
      sessionId: sitting.id,
      examId: sitting.examId?.toString(),
    });
    return {
      outcome: 'missing_exam',
      sessionId: sitting.id,
      examId: sitting.examId?.toString() ?? '',
    };
  }

  const { effectiveDeadline, submissionType } = computeEffectiveDeadline(
    sitting.startedAt,
    exam.durationMinutes,
    exam.availableTo,
  );

  // Database-authoritative check: Has $$NOW reached or passed the effective deadline?
  const expiredAtDb = await ExamSession.findOne(
    {
      _id: sitting._id,
      status: SessionStatus.ACTIVE,
      $expr: {
        $lte: [effectiveDeadline, '$$NOW'],
      },
    },
    { _id: 1 },
    { session: clientSession },
  );

  if (!expiredAtDb) {
    return {
      status: SessionStatus.ACTIVE,
      outcome: 'active',
      isTerminal: false,
      isExpired: false,
      isSubmitted: false,
      effectiveDeadline,
      submissionType,
      session: sitting,
    };
  }

  // Database confirms deadline arrived: Execute conditional update
  const questions = await Question.find({ examId: exam._id }).session(clientSession);
  const evaluation = evaluateSessionAnswers(questions, sitting.answers, effectiveDeadline);
  const answersObj: Record<string, any> = {};
  for (const [key, evalAns] of evaluation.evaluatedAnswers.entries()) {
    answersObj[key] = evalAns;
  }
  const answeredCount = calculateSessionAnsweredCount(answersObj, questions);

  const updateResult = await ExamSession.updateOne(
    {
      _id: sitting._id,
      status: SessionStatus.ACTIVE,
      $expr: {
        $lte: [effectiveDeadline, '$$NOW'],
      },
    },
    {
      $set: {
        status: SessionStatus.EXPIRED,
        submissionType,
        submittedAt: effectiveDeadline,
        answeredCount,
        answers: answersObj,
      },
      $currentDate: { updatedAt: true },
    },
    { session: clientSession, timestamps: false },
  );

  if (updateResult.matchedCount === 1 && updateResult.modifiedCount === 1) {
    sitting.status = SessionStatus.EXPIRED;
    sitting.submissionType = submissionType;
    sitting.submittedAt = effectiveDeadline;
    sitting.answeredCount = answeredCount;
    for (const [key, evalAns] of evaluation.evaluatedAnswers.entries()) {
      sitting.answers.set(key, evalAns as any);
    }
    return {
      status: SessionStatus.EXPIRED,
      outcome: 'expired_now',
      isTerminal: true,
      isExpired: true,
      isSubmitted: false,
      effectiveDeadline,
      submissionType,
      submittedAt: effectiveDeadline,
      session: sitting,
    };
  }

  // Unsuccessful transition: return ONLY the conflict variant without stale snapshot properties
  return {
    outcome: 'transition_conflict',
    sessionId: sitting.id,
    reason: 'conditional_transition_not_applied',
  };
}

let isSweepRunning = false;
let sweeperIntervalTimer: NodeJS.Timeout | null = null;
let activeSweepPromise: Promise<SweepPassStats> | null = null;

/**
 * Runs a bounded pass of the expiry sweeper (up to maxBatches of batchSize).
 * Governed by an in-process mutex.
 */
export async function runExpirySweepPass(
  options: ExpirySweeperOptions = {},
): Promise<SweepPassStats> {
  const batchSize = options.batchSize ?? 100;
  const maxBatches = options.maxBatches ?? 5;

  const stats: SweepPassStats = {
    batchesProcessed: 0,
    totalDiscovered: 0,
    expiredCount: 0,
    skippedCount: 0,
    failedCount: 0,
    remainingBacklog: 0,
    durationMs: 0,
  };

  if (isSweepRunning) {
    logger.debug('Expiry sweep already in progress; skipping trigger');
    return stats;
  }

  isSweepRunning = true;
  const startTime = Date.now();
  const excludedIds = new Set<string>();

  try {
    for (let batchIndex = 0; batchIndex < maxBatches; batchIndex++) {
      const candidates = await discoverExpiredCandidateRecords(
        batchSize,
        Array.from(excludedIds),
      );

      if (candidates.length === 0) break;

      stats.batchesProcessed++;
      stats.totalDiscovered += candidates.length;

      for (const candidate of candidates) {
        const idStr = candidate._id.toString();

        if (candidate.isOrphaned) {
          logger.error('Orphaned session candidate skipped in sweep pass', { sessionId: idStr });
          excludedIds.add(idStr);
          stats.failedCount++;
          continue;
        }

        const outcome = await expireSingleCandidate(idStr);
        if (outcome === 'expired') {
          stats.expiredCount++;
        } else if (outcome === 'skipped') {
          stats.skippedCount++;
        } else {
          stats.failedCount++;
          excludedIds.add(idStr);
        }
      }

      if (candidates.length < batchSize) break;
    }

    if (stats.batchesProcessed === maxBatches) {
      stats.remainingBacklog = await countRemainingExpiredActiveSessions();
      if (stats.remainingBacklog > 0) {
        logger.warn('Sweep pass reached maximum batch limit; remaining backlog detected', {
          batchesProcessed: stats.batchesProcessed,
          remainingBacklog: stats.remainingBacklog,
        });
      }
    }

    stats.durationMs = Date.now() - startTime;
    return stats;
  } finally {
    isSweepRunning = false;
  }
}

/**
 * Boot-time catch-up execution.
 */
export async function runBootCatchUpSweep(): Promise<SweepPassStats> {
  logger.info('Starting boot-time expiry catch-up sweep...');
  const stats = await runExpirySweepPass({ batchSize: 100, maxBatches: 5 });
  if (stats.remainingBacklog > 0) {
    logger.warn(`Boot catch-up pass completed (processed ${stats.expiredCount}); remaining backlog of ${stats.remainingBacklog} session(s) will be processed across recurring sweeps`, { stats });
  } else {
    logger.info(`Boot catch-up completed: ${stats.expiredCount} expired session(s) processed`, { stats });
  }
  return stats;
}

/**
 * Starts recurring expiry sweep daemon timer.
 */
export function startExpirySweeper(intervalMs = 30000): void {
  if (sweeperIntervalTimer) {
    logger.warn('Expiry sweeper is already running');
    return;
  }

  logger.info(`Starting background expiry sweeper daemon (interval: ${intervalMs}ms)`);
  sweeperIntervalTimer = setInterval(() => {
    activeSweepPromise = runExpirySweepPass().catch((err) => {
      logger.error('Unhandled error in recurring expiry sweep pass', { error: err });
      return {
        batchesProcessed: 0,
        totalDiscovered: 0,
        expiredCount: 0,
        skippedCount: 0,
        failedCount: 0,
        remainingBacklog: 0,
        durationMs: 0,
      };
    });
  }, intervalMs);
}

/**
 * Stops recurring expiry sweeper and awaits completion of any in-flight pass.
 */
export async function stopExpirySweeper(): Promise<void> {
  if (sweeperIntervalTimer) {
    clearInterval(sweeperIntervalTimer);
    sweeperIntervalTimer = null;
    logger.info('Background expiry sweeper timer stopped');
  }

  if (activeSweepPromise) {
    try {
      await activeSweepPromise;
    } catch {
      // Ignore in shutdown
    }
    activeSweepPromise = null;
  }
}
