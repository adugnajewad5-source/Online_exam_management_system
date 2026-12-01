import axios from 'axios';
import {
  QuestionBankItemStatus,
  QuestionDifficulty,
  QuestionType,
  type QuestionBankItemDto,
  type QuestionBankOptionDto,
} from '@exam-system/shared';
import {
  getQuestionDifficultyBadge,
  getQuestionTypeLabel,
  validateQuestionInput,
  type QuestionFormErrors,
} from '../exams/teacherExams.utils';

export { getQuestionDifficultyBadge, getQuestionTypeLabel };

export interface QuestionBankFormErrors extends QuestionFormErrors {
  courseId?: string;
  tags?: string;
}

export interface TeacherQuestionBankMetrics {
  total: number;
  active: number;
  archived: number;
  totalUsage: number;
  byType: Record<QuestionType, number>;
  byDifficulty: Record<QuestionDifficulty, number>;
}

export interface OCCConflictResult {
  isConflict: boolean;
  message: string;
  serverVersion?: number;
}

/**
 * Returns CSS badge class for Question Bank item status pill.
 */
export function getQuestionBankStatusBadgeClass(status: QuestionBankItemStatus | string): string {
  switch (status) {
    case QuestionBankItemStatus.ACTIVE:
      return 'teacher-status-pill teacher-status-pill--active';
    case QuestionBankItemStatus.ARCHIVED:
      return 'teacher-status-pill teacher-status-pill--archived';
    default:
      return 'teacher-status-pill';
  }
}

/**
 * Returns human-readable label for Question Bank item status.
 */
export function getQuestionBankStatusLabel(status: QuestionBankItemStatus | string): string {
  switch (status) {
    case QuestionBankItemStatus.ACTIVE:
      return 'Active';
    case QuestionBankItemStatus.ARCHIVED:
      return 'Archived';
    default:
      return String(status);
  }
}

/**
 * Parses and normalizes raw tag input into a clean string array.
 * Splits on commas, semicolons, or newlines, converts to lowercase, trims,
 * deduplicates, and limits length to 50 chars per tag (max 20 tags).
 */
export function parseTagsInput(rawInput: string | string[]): string[] {
  if (!rawInput) return [];

  const tokens = Array.isArray(rawInput) ? rawInput : rawInput.split(/[,;\n]+/);
  const seen = new Set<string>();
  const sanitized: string[] = [];

  for (const token of tokens) {
    const cleaned = token.trim().toLowerCase().slice(0, 50);
    if (cleaned && !seen.has(cleaned)) {
      seen.add(cleaned);
      sanitized.push(cleaned);
      if (sanitized.length >= 20) break;
    }
  }

  return sanitized;
}

/**
 * Formats a list of tags for form input display (comma-separated).
 */
export function formatTagsDisplay(tags?: string[]): string {
  if (!tags || tags.length === 0) return '';
  return tags.join(', ');
}

/**
 * Validates a Question Bank item creation or edit input.
 * Reuses validateQuestionInput for core question semantics (type, prompt, points, options, correctAnswer).
 * Validates course selection, tags length/bounds, and points bounds.
 */
export function validateQuestionBankItemInput(input: {
  courseId?: string;
  type: QuestionType;
  prompt: string;
  options?: QuestionBankOptionDto[];
  correctAnswer: unknown;
  defaultPoints: number | string;
  difficulty?: QuestionDifficulty;
  explanation?: string;
  tags?: string[];
  isCreate?: boolean;
}): { isValid: boolean; errors: QuestionBankFormErrors } {
  const errors: QuestionBankFormErrors = {};

  if (input.isCreate && (!input.courseId || !input.courseId.trim())) {
    errors.courseId = 'Please select a valid course section.';
  }

  // Re-use core validator from teacherExams.utils
  const coreResult = validateQuestionInput({
    type: input.type,
    prompt: input.prompt,
    options: input.options,
    correctAnswer: input.correctAnswer,
    points: input.defaultPoints,
    difficulty: input.difficulty,
    explanation: input.explanation,
  });

  if (!coreResult.isValid) {
    if (coreResult.errors.prompt) errors.prompt = coreResult.errors.prompt;
    if (coreResult.errors.points) errors.points = coreResult.errors.points;
    if (coreResult.errors.options) errors.options = coreResult.errors.options;
    if (coreResult.errors.correctAnswer) errors.correctAnswer = coreResult.errors.correctAnswer;
    if (coreResult.errors.explanation) errors.explanation = coreResult.errors.explanation;
    if (coreResult.errors.difficulty) errors.difficulty = coreResult.errors.difficulty;
  }

  // Validate tags if provided
  if (input.tags && input.tags.length > 0) {
    const invalidTag = input.tags.find((t) => t.length > 50);
    if (invalidTag) {
      errors.tags = 'Each tag must be 50 characters or less.';
    } else if (input.tags.length > 20) {
      errors.tags = 'A maximum of 20 tags is permitted.';
    }
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}

/**
 * Filters Question Bank items locally based on query, type, difficulty, status, and tag.
 */
export function filterTeacherQuestionBank(
  items: QuestionBankItemDto[],
  searchQuery: string = '',
  typeFilter: string = 'all',
  difficultyFilter: string = 'all',
  statusFilter: string = 'all',
  tagFilter: string = 'all',
): QuestionBankItemDto[] {
  const normalizedSearch = searchQuery.trim().toLowerCase().slice(0, 100);

  return items.filter((item) => {
    // 1. Status Filter
    if (statusFilter !== 'all' && item.status !== statusFilter) {
      return false;
    }

    // 2. Type Filter
    if (typeFilter !== 'all' && item.type !== typeFilter) {
      return false;
    }

    // 3. Difficulty Filter
    if (difficultyFilter !== 'all' && item.difficulty !== difficultyFilter) {
      return false;
    }

    // 4. Tag Filter
    if (tagFilter !== 'all') {
      const normalizedTag = tagFilter.trim().toLowerCase();
      const hasTag = item.tags.some((t) => t.toLowerCase() === normalizedTag);
      if (!hasTag) return false;
    }

    // 5. Search Query (prompt, tags, author)
    if (normalizedSearch) {
      const matchPrompt = item.prompt.toLowerCase().includes(normalizedSearch);
      const matchTag = item.tags.some((t) => t.toLowerCase().includes(normalizedSearch));
      const matchAuthor = (item.authorName ?? '').toLowerCase().includes(normalizedSearch);
      if (!matchPrompt && !matchTag && !matchAuthor) {
        return false;
      }
    }

    return true;
  });
}

/**
 * Checks whether the current faculty user is authorized to edit or delete a question bank item.
 * True if authorTeacherId matches the current user's ID.
 */
export function canTeacherModifyQuestion(
  item: QuestionBankItemDto,
  currentTeacherId?: string,
): boolean {
  if (!currentTeacherId || !item.authorTeacherId) return false;
  return item.authorTeacherId === currentTeacherId;
}

/**
 * Inspects an API error (AxiosError or generic Error) to determine if it is an
 * Optimistic Concurrency Control (OCC) conflict (HTTP 409).
 * Extracts server version from error message details when available.
 */
export function parseOCCErrorMessage(error: unknown): OCCConflictResult {
  if (!error) {
    return { isConflict: false, message: '' };
  }

  let statusCode: number | undefined;
  let rawMessage = '';

  if (axios.isAxiosError(error)) {
    statusCode = error.response?.status;
    const responseData = error.response?.data as
      | { message?: string; error?: { message?: string } }
      | undefined;
    rawMessage = responseData?.message || responseData?.error?.message || error.message || '';
  } else if (error instanceof Error) {
    rawMessage = error.message;
  }

  const isConflict =
    statusCode === 409 ||
    rawMessage.toLowerCase().includes('concurrent modification') ||
    rawMessage.toLowerCase().includes('version');

  if (!isConflict) {
    return {
      isConflict: false,
      message: rawMessage || 'An unexpected error occurred.',
    };
  }

  const versionMatch = /current version is (\d+)/i.exec(rawMessage);
  const serverVersion = versionMatch && versionMatch[1] ? parseInt(versionMatch[1], 10) : undefined;

  const friendlyMessage = serverVersion
    ? `This question was modified in another session (current version: ${serverVersion}). Please refresh to view recent changes before editing.`
    : 'This question was updated in another session. Please refresh to load the latest changes.';

  return {
    isConflict: true,
    message: friendlyMessage,
    serverVersion,
  };
}

/**
 * Computes statistical metrics across a collection of Question Bank items.
 */
export function calculateTeacherQuestionBankMetrics(
  items: QuestionBankItemDto[],
): TeacherQuestionBankMetrics {
  let active = 0;
  let archived = 0;
  let totalUsage = 0;

  const byType: Record<QuestionType, number> = {
    [QuestionType.MCQ_SINGLE]: 0,
    [QuestionType.MCQ_MULTI]: 0,
    [QuestionType.TRUE_FALSE]: 0,
    [QuestionType.SHORT_ANSWER]: 0,
    [QuestionType.ESSAY]: 0,
  };

  const byDifficulty: Record<QuestionDifficulty, number> = {
    [QuestionDifficulty.EASY]: 0,
    [QuestionDifficulty.MEDIUM]: 0,
    [QuestionDifficulty.HARD]: 0,
  };

  for (const item of items) {
    if (item.status === QuestionBankItemStatus.ACTIVE) {
      active += 1;
    } else if (item.status === QuestionBankItemStatus.ARCHIVED) {
      archived += 1;
    }

    totalUsage += item.usageCount ?? 0;

    if (byType[item.type] !== undefined) {
      byType[item.type] += 1;
    }

    if (byDifficulty[item.difficulty] !== undefined) {
      byDifficulty[item.difficulty] += 1;
    }
  }

  return {
    total: items.length,
    active,
    archived,
    totalUsage,
    byType,
    byDifficulty,
  };
}

