import {
  QuestionType,
  QuestionDifficulty,
  type ExamSessionAnswerDto,
} from '@exam-system/shared';

export const SHORT_ANSWER_MAX_LENGTH = 1000;
export const ESSAY_MAX_LENGTH = 50000;

/**
 * Resolves the effective answer value for a question:
 * Prioritizes active in-memory local drafts over server-confirmed answers.
 */
export function getQuestionAnswerValue(
  questionId: string,
  localEdits: Record<string, unknown>,
  serverAnswers: Record<string, ExamSessionAnswerDto>,
): unknown {
  if (Object.prototype.hasOwnProperty.call(localEdits, questionId)) {
    return localEdits[questionId];
  }
  if (serverAnswers[questionId]) {
    return serverAnswers[questionId].value;
  }
  return undefined;
}

/**
 * Canonical cleared/empty answer representations strictly matching backend validation contracts.
 * - MCQ_SINGLE: null
 * - MCQ_MULTI: []
 * - TRUE_FALSE: null
 * - SHORT_ANSWER: ""
 * - ESSAY: ""
 */
export function getClearedAnswerValue(type: QuestionType): unknown {
  switch (type) {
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
 * Determines whether a question is answered.
 * Strictly mirrors backend `isAnswerCounted` logic:
 * - Empty string, null, or empty array are NOT counted as answered.
 */
export function isQuestionAnswered(type: QuestionType, value: unknown): boolean {
  if (value === undefined || value === null) {
    return false;
  }

  switch (type) {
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
 * Counts whitespace-delimited words in a string.
 */
export function calculateWordCount(text: unknown): number {
  if (typeof text !== 'string') {
    return 0;
  }
  const trimmed = text.trim();
  if (!trimmed) {
    return 0;
  }
  return trimmed.split(/\s+/).filter(Boolean).length;
}

/**
 * Validates text input lengths against backend validation boundaries.
 */
export function validateInputBounds(
  type: QuestionType,
  value: unknown,
): { isValid: boolean; error?: string } {
  if (typeof value !== 'string') {
    return { isValid: true };
  }

  if (type === QuestionType.SHORT_ANSWER && value.length > SHORT_ANSWER_MAX_LENGTH) {
    return {
      isValid: false,
      error: `Short answer exceeds maximum allowed length of ${SHORT_ANSWER_MAX_LENGTH.toLocaleString()} characters.`,
    };
  }

  if (type === QuestionType.ESSAY && value.length > ESSAY_MAX_LENGTH) {
    return {
      isValid: false,
      error: `Essay exceeds maximum allowed length of ${ESSAY_MAX_LENGTH.toLocaleString()} characters.`,
    };
  }

  return { isValid: true };
}

/**
 * Formats points badge string.
 */
export function formatPointsLabel(points: number): string {
  return `${points} pt${points === 1 ? '' : 's'}`;
}

/**
 * Returns human-readable label for difficulty badge.
 */
export function getDifficultyLabel(difficulty: QuestionDifficulty): string {
  switch (difficulty) {
    case QuestionDifficulty.EASY:
      return 'Easy';
    case QuestionDifficulty.MEDIUM:
      return 'Medium';
    case QuestionDifficulty.HARD:
      return 'Hard';
    default:
      return 'Medium';
  }
}

