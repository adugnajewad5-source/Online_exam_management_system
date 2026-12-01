import {
  type QuestionType,
  type StudentQuestionDto,
  type ExamSessionAnswerDto,
} from '@exam-system/shared';
import { isQuestionAnswered } from './QuestionRenderer.utils';

export type QuestionPaletteStatus = 'active' | 'answered' | 'unanswered';

export interface PaletteMetrics {
  total: number;
  answered: number;
  unanswered: number;
  flagged: number;
}

/**
 * Derives the visual state of a question button in the palette:
 * - 'active' if the question is currently being viewed.
 * - 'answered' if the student has provided an answer (in local draft or confirmed on server).
 * - 'unanswered' if no answer has been entered or the answer was cleared.
 */
export function deriveQuestionStatus(
  questionId: string,
  questionType: QuestionType,
  isCurrent: boolean,
  localEdits: Record<string, unknown>,
  serverAnswers: Record<string, ExamSessionAnswerDto>,
): QuestionPaletteStatus {
  if (isCurrent) {
    return 'active';
  }

  const effectiveValue = Object.prototype.hasOwnProperty.call(localEdits, questionId)
    ? localEdits[questionId]
    : serverAnswers[questionId]?.value;

  return isQuestionAnswered(questionType, effectiveValue) ? 'answered' : 'unanswered';
}

/**
 * Checks whether a question is flagged for review.
 * Honors local flag toggles first, falling back to server-confirmed answers.
 */
export function isQuestionFlagged(
  questionId: string,
  localFlags: Set<string> | undefined,
  serverAnswers: Record<string, ExamSessionAnswerDto>,
): boolean {
  if (localFlags !== undefined) {
    return localFlags.has(questionId);
  }
  return Boolean(serverAnswers[questionId]?.flaggedForReview);
}

/**
 * Aggregates summary counts across all examination questions for the palette summary cards.
 */
export function calculatePaletteMetrics(
  questions: StudentQuestionDto[],
  localEdits: Record<string, unknown>,
  serverAnswers: Record<string, ExamSessionAnswerDto>,
  localFlags: Set<string>,
): PaletteMetrics {
  let answered = 0;
  let flagged = 0;

  for (const q of questions) {
    const effectiveValue = Object.prototype.hasOwnProperty.call(localEdits, q.id)
      ? localEdits[q.id]
      : serverAnswers[q.id]?.value;

    if (isQuestionAnswered(q.type, effectiveValue)) {
      answered++;
    }

    if (isQuestionFlagged(q.id, localFlags, serverAnswers)) {
      flagged++;
    }
  }

  return {
    total: questions.length,
    answered,
    unanswered: Math.max(0, questions.length - answered),
    flagged,
  };
}

