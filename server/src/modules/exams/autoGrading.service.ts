import {
  ExamStatus,
  QuestionType,
  SessionStatus,
  ShowCorrectAnswers,
} from '@exam-system/shared';

export interface QuestionLike {
  _id?: unknown;
  id?: string | undefined;
  order: number;
  type: QuestionType;
  points: number;
  options?: Array<{ id: string; text: string }> | undefined;
  correctAnswer: unknown;
  explanation?: string | undefined;
}

export interface EvaluatedAnswerResult {
  questionId: string;
  value: unknown;
  savedAt: Date;
  version: number;
  flaggedForReview: boolean;
  marksAwarded?: number | undefined;
  feedback?: string | undefined;
  gradedBy?: unknown | undefined;
  autoGraded: boolean;
  isCorrect?: boolean | undefined;
  isUnanswered: boolean;
  gradedAt?: Date | undefined;
  gradedVersion: number;
  requiresFacultyReview?: boolean | undefined;
  isOrphaned?: boolean | undefined;
  gradingError?: string | undefined;
}

export interface SessionEvaluationResult {
  evaluatedAnswers: Map<string, EvaluatedAnswerResult>;
  hasIntegrityErrors: boolean;
  orphanedQuestionIds: string[];
  defectiveQuestionIds: string[];
}

export interface AnswerTotalsItemLike {
  marksAwarded?: number | undefined;
  autoGraded?: boolean | undefined;
  gradedBy?: unknown | undefined;
  gradedAt?: Date | string | number | undefined;
  requiresFacultyReview?: boolean | undefined;
  isOrphaned?: boolean | undefined;
  isUnanswered?: boolean | undefined;
  gradingError?: string | undefined;
}

export interface ExamTotalsResult {
  totalScore: number | null;
  totalPossibleMarks: number | null;
  percentage: number | null;
  passed: boolean | null;
  isFullyGraded: boolean;
  pendingQuestionsCount: number;
  hasIntegrityErrors: boolean;
  integrityErrors: string[];
}

/**
 * Validates structural question configuration integrity.
 * Returns { isValid: true } if question is safely evaluable, or { isValid: false, error }
 * if question has defective configuration (e.g. correctAnswer ID missing from options).
 */
export function validateQuestionConfiguration(
  question: QuestionLike,
): { isValid: boolean; error?: string } {
  if (
    typeof question.points !== 'number' ||
    Number.isNaN(question.points) ||
    question.points <= 0
  ) {
    return {
      isValid: false,
      error: `Question points must be a positive number (received ${question.points})`,
    };
  }

  if (!Object.values(QuestionType).includes(question.type)) {
    return {
      isValid: false,
      error: `Unrecognized question type '${question.type}'`,
    };
  }

  // 1. MCQ_SINGLE
  if (question.type === QuestionType.MCQ_SINGLE) {
    if (!Array.isArray(question.options) || question.options.length < 2) {
      return {
        isValid: false,
        error: 'Single-choice MCQ must provide at least 2 options',
      };
    }
    const optionIds = new Set<string>();
    for (const opt of question.options) {
      if (!opt || typeof opt.id !== 'string' || !opt.id.trim()) {
        return { isValid: false, error: 'Option missing valid id string' };
      }
      if (optionIds.has(opt.id)) {
        return { isValid: false, error: `Duplicate option ID '${opt.id}' in options` };
      }
      optionIds.add(opt.id);
    }
    if (typeof question.correctAnswer !== 'string' || !optionIds.has(question.correctAnswer)) {
      return {
        isValid: false,
        error: `Correct answer '${question.correctAnswer}' does not match any valid option ID`,
      };
    }
  }

  // 2. MCQ_MULTI
  if (question.type === QuestionType.MCQ_MULTI) {
    if (!Array.isArray(question.options) || question.options.length < 2) {
      return {
        isValid: false,
        error: 'Multiple-choice MCQ must provide at least 2 options',
      };
    }
    const optionIds = new Set<string>();
    for (const opt of question.options) {
      if (!opt || typeof opt.id !== 'string' || !opt.id.trim()) {
        return { isValid: false, error: 'Option missing valid id string' };
      }
      if (optionIds.has(opt.id)) {
        return { isValid: false, error: `Duplicate option ID '${opt.id}' in options` };
      }
      optionIds.add(opt.id);
    }
    if (
      !Array.isArray(question.correctAnswer) ||
      question.correctAnswer.length === 0 ||
      !question.correctAnswer.every((id) => typeof id === 'string' && optionIds.has(id))
    ) {
      return {
        isValid: false,
        error: 'Correct answer must be a non-empty array of matching option IDs',
      };
    }
    const uniqueCorrect = new Set(question.correctAnswer);
    if (uniqueCorrect.size !== question.correctAnswer.length) {
      return {
        isValid: false,
        error: 'Correct answer array contains duplicate option IDs',
      };
    }
  }

  // 3. TRUE_FALSE
  if (question.type === QuestionType.TRUE_FALSE) {
    if (typeof question.correctAnswer !== 'boolean') {
      return {
        isValid: false,
        error: `True/False correct answer must be a boolean (received ${typeof question.correctAnswer})`,
      };
    }
  }

  // 4. SHORT_ANSWER
  if (question.type === QuestionType.SHORT_ANSWER) {
    if (typeof question.correctAnswer !== 'string' || !question.correctAnswer.trim()) {
      return {
        isValid: false,
        error: 'Short answer question must provide a non-empty answer or rubric guide',
      };
    }
  }

  // 5. ESSAY
  if (question.type === QuestionType.ESSAY) {
    if (question.correctAnswer === undefined || question.correctAnswer === null) {
      return {
        isValid: false,
        error: 'Essay question must provide an evaluation guide or rubric in correctAnswer',
      };
    }
  }

  return { isValid: true };
}

/**
 * Pure evaluator for an individual objective question against a student value.
 * Evaluates MCQ_SINGLE, MCQ_MULTI (exact-match), and TRUE_FALSE.
 * Malformed or missing answers evaluate safely to 0 marks without throwing.
 */
export function calculateObjectiveQuestionScore(
  question: QuestionLike,
  studentValue: unknown,
): { marksAwarded: number; isCorrect: boolean } {
  // 1. MCQ_SINGLE
  if (question.type === QuestionType.MCQ_SINGLE) {
    if (
      typeof studentValue === 'string' &&
      typeof question.correctAnswer === 'string' &&
      studentValue.trim() === question.correctAnswer.trim()
    ) {
      return { marksAwarded: question.points, isCorrect: true };
    }
    return { marksAwarded: 0, isCorrect: false };
  }

  // 2. MCQ_MULTI (Exact Match Baseline Rule)
  if (question.type === QuestionType.MCQ_MULTI) {
    if (!Array.isArray(studentValue) || !Array.isArray(question.correctAnswer)) {
      return { marksAwarded: 0, isCorrect: false };
    }

    const studentIds = new Set(
      studentValue
        .filter((v): v is string => typeof v === 'string')
        .map((s) => s.trim()),
    );
    const correctIds = new Set(
      question.correctAnswer
        .filter((v): v is string => typeof v === 'string')
        .map((s) => s.trim()),
    );

    if (studentIds.size === 0 || correctIds.size === 0) {
      return { marksAwarded: 0, isCorrect: false };
    }

    // Exact set equality: student selected all correct options and zero incorrect options
    const isExactMatch =
      studentIds.size === correctIds.size &&
      [...studentIds].every((id) => correctIds.has(id));

    if (isExactMatch) {
      return { marksAwarded: question.points, isCorrect: true };
    }
    return { marksAwarded: 0, isCorrect: false };
  }

  // 3. TRUE_FALSE
  if (question.type === QuestionType.TRUE_FALSE) {
    if (
      typeof studentValue === 'boolean' &&
      typeof question.correctAnswer === 'boolean' &&
      studentValue === question.correctAnswer
    ) {
      return { marksAwarded: question.points, isCorrect: true };
    }
    return { marksAwarded: 0, isCorrect: false };
  }

  // Not an objective question
  return { marksAwarded: 0, isCorrect: false };
}

/**
 * Safely extracts a non-empty, trimmed question identifier.
 * Returns null if the identifier is missing, empty, or whitespace-only.
 */
export function extractValidQuestionId(q: QuestionLike): string | null {
  if (typeof q.id === 'string' && q.id.trim().length > 0) {
    return q.id.trim();
  }
  if (q._id !== undefined && q._id !== null) {
    const str = String(q._id).trim();
    if (str.length > 0 && str !== '[object Object]') {
      return str;
    }
  }
  return null;
}

/**
 * Validates teacher identifier for manual subjective grading.
 */
export function isValidGradedBy(gradedBy: unknown): boolean {
  if (typeof gradedBy === 'string' && gradedBy.trim().length > 0) {
    return true;
  }
  if (gradedBy !== null && gradedBy !== undefined) {
    const str = String(gradedBy).trim();
    if (str.length > 0 && str !== '[object Object]') {
      return true;
    }
  }
  return false;
}

/**
 * Validates timestamp for manual subjective grading.
 */
export function isValidGradedAt(gradedAt: unknown): boolean {
  if (gradedAt instanceof Date && !isNaN(gradedAt.getTime())) {
    return true;
  }
  if (typeof gradedAt === 'number') {
    if (!Number.isFinite(gradedAt)) {
      return false;
    }
    const d = new Date(gradedAt);
    return !isNaN(d.getTime());
  }
  if (typeof gradedAt === 'string') {
    const d = new Date(gradedAt);
    return !isNaN(d.getTime());
  }
  return false;
}

/**
 * Pure evaluation coordinator:
 * Evaluates all valid exam questions, synthesizes unanswered records,
 * and preserves any orphaned records found in existingAnswers without mutating the input map.
 */
export function evaluateSessionAnswers(
  questions: readonly QuestionLike[],
  existingAnswers: ReadonlyMap<string, Partial<EvaluatedAnswerResult>>,
  evaluationTime: Date,
): SessionEvaluationResult {
  const evaluatedAnswers = new Map<string, EvaluatedAnswerResult>();
  const validQuestionMap = new Map<string, QuestionLike>();
  const duplicateQuestionIds = new Set<string>();
  const defectiveQuestionIds: string[] = [];
  const orphanedQuestionIds: string[] = [];

  // 1. Identify and partition questions by valid identifier
  for (const [idx, q] of questions.entries()) {
    const qId = extractValidQuestionId(q);

    if (!qId) {
      const fallbackKey = `__invalid_question_order_${q.order ?? idx + 1}__`;
      defectiveQuestionIds.push(fallbackKey);
      evaluatedAnswers.set(fallbackKey, {
        questionId: fallbackKey,
        value: null,
        savedAt: evaluationTime,
        version: 1,
        flaggedForReview: false,
        marksAwarded: undefined,
        autoGraded: false,
        isCorrect: false,
        isUnanswered: true,
        gradedAt: undefined,
        gradedVersion: 0,
        requiresFacultyReview: true,
        isOrphaned: false,
        gradingError: `CONFIG_ERROR: Encountered question at index ${idx} (order ${q.order ?? idx + 1}) with missing, empty, or whitespace-only identifier`,
      });
      continue;
    }

    if (validQuestionMap.has(qId) || duplicateQuestionIds.has(qId)) {
      duplicateQuestionIds.add(qId);
      validQuestionMap.delete(qId);
      if (!defectiveQuestionIds.includes(qId)) {
        defectiveQuestionIds.push(qId);
      }
      const existing = existingAnswers.get(qId);
      const rawValue = existing?.value;
      let hasAnswer = false;
      if (rawValue !== null && rawValue !== undefined) {
        if (typeof rawValue === 'string') {
          hasAnswer = rawValue.trim().length > 0;
        } else if (Array.isArray(rawValue)) {
          hasAnswer = rawValue.length > 0;
        } else {
          hasAnswer = true;
        }
      }

      evaluatedAnswers.set(qId, {
        questionId: qId,
        value: existing?.value ?? null,
        savedAt: existing?.savedAt ?? evaluationTime,
        version: existing?.version ?? 1,
        flaggedForReview: existing?.flaggedForReview ?? false,
        marksAwarded: undefined,
        autoGraded: false,
        isCorrect: false,
        isUnanswered: !hasAnswer,
        gradedAt: undefined,
        gradedVersion: 0,
        requiresFacultyReview: true,
        isOrphaned: false,
        gradingError: `CONFIG_ERROR: Duplicate question identifier '${qId}'`,
      });
      continue;
    }

    validQuestionMap.set(qId, q);
  }

  // 2. Process all valid questions in the exam
  for (const [qId, q] of validQuestionMap) {
    const existing = existingAnswers.get(qId);
    const configCheck = validateQuestionConfiguration(q);

    if (!configCheck.isValid) {
      defectiveQuestionIds.push(qId);
      evaluatedAnswers.set(qId, {
        questionId: qId,
        value: existing?.value ?? null,
        savedAt: existing?.savedAt ?? evaluationTime,
        version: existing?.version ?? 1,
        flaggedForReview: existing?.flaggedForReview ?? false,
        marksAwarded: undefined,
        autoGraded: false,
        isCorrect: false,
        isUnanswered: existing ? existing.value === null || existing.value === undefined : true,
        gradedAt: undefined,
        gradedVersion: existing?.gradedVersion ?? 0,
        requiresFacultyReview: true,
        isOrphaned: false,
        gradingError: `CONFIG_ERROR: ${configCheck.error}`,
      });
      continue;
    }

    const isObjective =
      q.type === QuestionType.MCQ_SINGLE ||
      q.type === QuestionType.MCQ_MULTI ||
      q.type === QuestionType.TRUE_FALSE;

    if (isObjective) {
      const hasAnswer =
        existing &&
        existing.value !== null &&
        existing.value !== undefined &&
        (typeof existing.value !== 'string' || existing.value.trim() !== '') &&
        (!Array.isArray(existing.value) || existing.value.length > 0);

      if (!hasAnswer) {
        // Unanswered objective
        evaluatedAnswers.set(qId, {
          questionId: qId,
          value: existing?.value ?? null,
          savedAt: existing?.savedAt ?? evaluationTime,
          version: existing?.version ?? 1,
          flaggedForReview: existing?.flaggedForReview ?? false,
          marksAwarded: 0,
          autoGraded: true,
          isCorrect: false,
          isUnanswered: true,
          gradedAt: evaluationTime,
          gradedVersion: 1,
          requiresFacultyReview: false,
          isOrphaned: false,
        });
      } else {
        // Answered objective
        const score = calculateObjectiveQuestionScore(q, existing.value);
        evaluatedAnswers.set(qId, {
          questionId: qId,
          value: existing.value,
          savedAt: existing.savedAt ?? evaluationTime,
          version: existing.version ?? 1,
          flaggedForReview: existing.flaggedForReview ?? false,
          marksAwarded: score.marksAwarded,
          autoGraded: true,
          isCorrect: score.isCorrect,
          isUnanswered: false,
          gradedAt: evaluationTime,
          gradedVersion: 1,
          requiresFacultyReview: false,
          isOrphaned: false,
        });
      }
    } else {
      // Subjective: SHORT_ANSWER or ESSAY
      const hasAnswer =
        existing &&
        existing.value !== null &&
        existing.value !== undefined &&
        (typeof existing.value !== 'string' || existing.value.trim() !== '');

      evaluatedAnswers.set(qId, {
        questionId: qId,
        value: existing?.value ?? null,
        savedAt: existing?.savedAt ?? evaluationTime,
        version: existing?.version ?? 1,
        flaggedForReview: existing?.flaggedForReview ?? false,
        marksAwarded: existing?.marksAwarded, // Preserve if teacher already graded
        feedback: existing?.feedback,
        gradedBy: existing?.gradedBy,
        autoGraded: false, // Never auto-graded
        isCorrect: existing?.isCorrect,
        isUnanswered: !hasAnswer,
        gradedAt: existing?.gradedAt,
        gradedVersion: existing?.gradedVersion ?? 0,
        requiresFacultyReview: false,
        isOrphaned: false,
      });
    }
  }

  // 3. Preserve any orphaned answer records without discarding
  for (const [ansKey, ansRecord] of existingAnswers) {
    if (!validQuestionMap.has(ansKey) && !duplicateQuestionIds.has(ansKey)) {
      orphanedQuestionIds.push(ansKey);
      evaluatedAnswers.set(ansKey, {
        questionId: ansKey,
        value: ansRecord.value ?? null,
        savedAt: ansRecord.savedAt ?? evaluationTime,
        version: ansRecord.version ?? 1,
        flaggedForReview: ansRecord.flaggedForReview ?? false,
        marksAwarded: undefined,
        autoGraded: false,
        isCorrect: false,
        isUnanswered: false,
        gradedAt: undefined,
        gradedVersion: ansRecord.gradedVersion ?? 0,
        requiresFacultyReview: true,
        isOrphaned: true,
        gradingError: `ORPHANED_ANSWER: Question '${ansKey}' does not belong to examination`,
      });
    }
  }

  return {
    evaluatedAnswers,
    hasIntegrityErrors: defectiveQuestionIds.length > 0 || orphanedQuestionIds.length > 0,
    orphanedQuestionIds,
    defectiveQuestionIds,
  };
}

/**
 * Pure score, completeness, and pass/fail calculator:
 * Sums awarded marks against total possible marks, calculates percentage rounded half-up to 2 decimals,
 * and determines pass/fail status (strictly null if passingMarks is absent, null, or 0).
 *
 * Integrity safeguards:
 * - Requires question points to be finite numbers > 0.
 * - Requires question identifiers to be non-empty, valid strings.
 * - Requires awarded marks to be finite numbers where 0 <= marks <= question.points.
 * - Requires manual grading metadata (gradedBy, gradedAt) for subjective or non-autoGraded answers.
 * - Requires passingMarks to be a finite positive number <= totalPossibleMarks (or null/absent/0 for no threshold).
 * - Detects incomplete grading (pending questions) and defective question configurations.
 * - When grading is incomplete or integrity errors exist, does NOT return misleading percentages or pass/fail decisions.
 * - Ignores orphaned records.
 */
export function calculateExamSessionTotals(
  questions: readonly QuestionLike[],
  answers: ReadonlyMap<string, AnswerTotalsItemLike>,
  passingMarks?: number | null | undefined,
): ExamTotalsResult {
  let totalPossible = 0;
  let totalScore = 0;
  let pendingQuestionsCount = 0;
  let hasIntegrityErrors = false;
  const integrityErrors: string[] = [];

  // 1. Validate passingMarks threshold format if provided
  if (passingMarks !== undefined && passingMarks !== null && passingMarks !== 0) {
    if (typeof passingMarks !== 'number' || !Number.isFinite(passingMarks) || passingMarks < 0) {
      hasIntegrityErrors = true;
      integrityErrors.push(
        `Invalid passingMarks: ${passingMarks} (must be a finite positive number)`,
      );
    }
  }

  // 2. Validate questions and accumulate scores
  const seenQuestionIds = new Set<string>();

  for (const [idx, q] of questions.entries()) {
    const qId = extractValidQuestionId(q);
    if (!qId) {
      hasIntegrityErrors = true;
      integrityErrors.push(
        `Question at index ${idx} (order ${q.order ?? idx + 1}) has missing, empty, or whitespace-only identifier`,
      );
      continue;
    }

    if (seenQuestionIds.has(qId)) {
      hasIntegrityErrors = true;
      integrityErrors.push(
        `Duplicate question identifier '${qId}' encountered at index ${idx}`,
      );
      continue;
    }
    seenQuestionIds.add(qId);

    if (typeof q.points !== 'number' || !Number.isFinite(q.points) || q.points <= 0) {
      hasIntegrityErrors = true;
      integrityErrors.push(
        `Question '${qId}' has invalid points: ${q.points} (must be a finite number > 0)`,
      );
      continue;
    }

    totalPossible += q.points;

    const ans = answers.get(qId);
    if (!ans || ans.marksAwarded === undefined) {
      if (ans?.requiresFacultyReview || ans?.gradingError) {
        hasIntegrityErrors = true;
        integrityErrors.push(
          `Question '${qId}' has configuration defect: ${ans.gradingError || 'Requires faculty review'}`,
        );
      } else {
        pendingQuestionsCount++;
      }
      continue;
    }

    // ans.marksAwarded is defined
    const marks = ans.marksAwarded;
    if (typeof marks !== 'number' || !Number.isFinite(marks) || marks < 0 || marks > q.points) {
      hasIntegrityErrors = true;
      integrityErrors.push(
        `Question '${qId}' has invalid marksAwarded: ${marks} (must be a finite number between 0 and ${q.points})`,
      );
      continue;
    }

    if (ans.requiresFacultyReview || ans.gradingError) {
      hasIntegrityErrors = true;
      integrityErrors.push(
        `Question '${qId}' has defect flag: ${ans.gradingError || 'Requires faculty review'}`,
      );
      continue;
    }

    const isSubjective =
      q.type === QuestionType.SHORT_ANSWER || q.type === QuestionType.ESSAY;

    // Manual teacher grading metadata validation:
    // Required for subjective questions, or answers explicitly marked autoGraded: false
    if (isSubjective || ans.autoGraded === false) {
      const hasValidGradedBy = isValidGradedBy(ans.gradedBy);
      const hasValidGradedAt = isValidGradedAt(ans.gradedAt);

      if (!hasValidGradedBy || !hasValidGradedAt) {
        hasIntegrityErrors = true;
        const missingParts: string[] = [];
        if (!hasValidGradedBy) missingParts.push('valid gradedBy identifier');
        if (!hasValidGradedAt) missingParts.push('valid gradedAt timestamp');
        integrityErrors.push(
          `Question '${qId}' has manual marksAwarded without required teacher grading metadata (${missingParts.join(', ')})`,
        );
        continue;
      }
    }

    totalScore += marks;
  }

  const roundedPossible = Math.round(totalPossible * 100) / 100;
  const roundedScore = Math.round(totalScore * 100) / 100;

  // 3. Validate passingMarks threshold against exact unrounded total possible marks
  if (
    typeof passingMarks === 'number' &&
    Number.isFinite(passingMarks) &&
    passingMarks > 0 &&
    passingMarks > totalPossible
  ) {
    hasIntegrityErrors = true;
    integrityErrors.push(
      `Invalid passingMarks: ${passingMarks} exceeds total possible marks (${roundedPossible})`,
    );
  }

  const isFullyGraded = !hasIntegrityErrors && pendingQuestionsCount === 0;

  if (hasIntegrityErrors) {
    return {
      totalScore: null,
      totalPossibleMarks: null,
      percentage: null,
      passed: null,
      isFullyGraded: false,
      pendingQuestionsCount,
      hasIntegrityErrors: true,
      integrityErrors,
    };
  }

  if (!isFullyGraded) {
    return {
      totalScore: roundedScore,
      totalPossibleMarks: roundedPossible,
      percentage: null,
      passed: null,
      isFullyGraded: false,
      pendingQuestionsCount,
      hasIntegrityErrors: false,
      integrityErrors: [],
    };
  }

  let percentage = 0;
  if (roundedPossible > 0) {
    percentage = Math.round((roundedScore / roundedPossible) * 10000) / 100;
  }

  let passed: boolean | null = null;
  if (typeof passingMarks === 'number' && Number.isFinite(passingMarks) && passingMarks > 0) {
    passed = roundedScore >= passingMarks;
  }

  return {
    totalScore: roundedScore,
    totalPossibleMarks: roundedPossible,
    percentage,
    passed,
    isFullyGraded: true,
    pendingQuestionsCount: 0,
    hasIntegrityErrors: false,
    integrityErrors: [],
  };
}

/**
 * Pure authorization predicate:
 * Determines if a student is permitted to view the answer key (correctAnswer and explanation).
 * Ensures correct answers are never revealed while peers can still sit the examination.
 */
export function canStudentViewAnswerKey(
  exam: {
    status: ExamStatus;
    availableTo: Date;
    showCorrectAnswers: ShowCorrectAnswers;
  },
  session: {
    status: SessionStatus;
  },
  now: Date,
): boolean {
  // 1. Student's session must be terminal
  const isSessionTerminal =
    session.status === SessionStatus.SUBMITTED ||
    session.status === SessionStatus.EXPIRED;

  if (!isSessionTerminal) {
    return false;
  }

  // 2. NEVER: Never exposed
  if (exam.showCorrectAnswers === ShowCorrectAnswers.NEVER) {
    return false;
  }

  // 3. AFTER_RESULTS_PUBLISHED: Exposed only after administrative publication
  if (exam.showCorrectAnswers === ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED) {
    return exam.status === ExamStatus.PUBLISHED;
  }

  // 4. AFTER_SUBMISSION: Exposed ONLY when examination is closed to all peers
  if (exam.showCorrectAnswers === ShowCorrectAnswers.AFTER_SUBMISSION) {
    // If exam is still ACTIVE and availableTo has not passed, peers can still sit
    if (exam.status === ExamStatus.ACTIVE && now < exam.availableTo) {
      return false;
    }

    return (
      exam.status === ExamStatus.CLOSED ||
      exam.status === ExamStatus.GRADING_COMPLETE ||
      exam.status === ExamStatus.PUBLISHED ||
      now >= exam.availableTo
    );
  }

  return false;
}

export interface AuthoritativePointsValidationResult {
  isValid: boolean;
  error?: string;
  sumOfPoints?: number;
  expectedTotalMarks?: number;
  difference?: number;
}

/**
 * Validates that an examination paper's authoritative total marks match the sum of its question points.
 * Enforces question list non-emptiness, identifier validity/uniqueness, finite positive points,
 * and total equivalence within an approved tolerance of 0.001.
 * Pure function: does not mutate inputs.
 */
export function verifyExamAuthoritativePoints(
  examTotalMarks: unknown,
  questions: unknown,
): AuthoritativePointsValidationResult {
  // 1. Validate exam total marks: must be finite number > 0
  if (
    typeof examTotalMarks !== 'number' ||
    !Number.isFinite(examTotalMarks) ||
    Number.isNaN(examTotalMarks) ||
    examTotalMarks <= 0
  ) {
    return {
      isValid: false,
      error: `Authoritative exam total marks must be a finite positive number (received ${examTotalMarks})`,
    };
  }

  // 2. Validate question list: must be non-empty array
  if (!Array.isArray(questions) || questions.length === 0) {
    return {
      isValid: false,
      error: 'Question list must be a non-empty array',
    };
  }

  const seenIds = new Set<string>();
  let sumOfPoints = 0;

  for (let index = 0; index < questions.length; index++) {
    const q = questions[index];
    if (!q || typeof q !== 'object') {
      return {
        isValid: false,
        error: `Question at index ${index} is not a valid object`,
      };
    }

    // Extract identifier: support id or _id
    const rawId = (q as any).id ?? (q as any)._id;
    if (rawId === null || rawId === undefined) {
      return {
        isValid: false,
        error: `Question at index ${index} is missing a required identifier`,
      };
    }

    const idStr = String(rawId).trim();
    if (idStr.length === 0) {
      return {
        isValid: false,
        error: `Question at index ${index} has an empty or whitespace-only identifier`,
      };
    }

    if (seenIds.has(idStr)) {
      return {
        isValid: false,
        error: `Duplicate question identifier '${idStr}' detected in assessment paper`,
      };
    }
    seenIds.add(idStr);

    // Validate points: finite number > 0
    const points = (q as any).points;
    if (
      typeof points !== 'number' ||
      !Number.isFinite(points) ||
      Number.isNaN(points) ||
      points <= 0
    ) {
      return {
        isValid: false,
        error: `Question '${idStr}' has invalid points: must be a finite number greater than 0 (received ${points})`,
      };
    }

    sumOfPoints += points;
  }

  // Check tolerance of 0.001 (using floating-point safe comparison)
  const difference = Math.abs(sumOfPoints - examTotalMarks);
  const TOLERANCE = 0.001;
  const isWithinTolerance = difference <= TOLERANCE + 1e-9;

  if (!isWithinTolerance) {
    return {
      isValid: false,
      error: `Sum of question points (${sumOfPoints}) does not match authoritative exam total marks (${examTotalMarks}). Difference ${difference.toFixed(4)} exceeds allowed tolerance of ${TOLERANCE}.`,
      sumOfPoints,
      expectedTotalMarks: examTotalMarks,
      difference,
    };
  }

  return {
    isValid: true,
    sumOfPoints,
    expectedTotalMarks: examTotalMarks,
    difference,
  };
}
