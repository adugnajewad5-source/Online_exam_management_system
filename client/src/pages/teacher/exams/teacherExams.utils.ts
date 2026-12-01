import axios from 'axios';
import {
  ExamStatus,
  ExamType,
  QuestionDifficulty,
  QuestionType,
  type ExamDto,
  type QuestionDto,
  type QuestionOptionDto,
  type QuestionBankItemDto,
} from '@exam-system/shared';

export interface ExamDetailDto extends ExamDto {
  questions: QuestionDto[];
}

export interface ExamFormErrors {
  classId?: string;
  title?: string;
  description?: string;
  instructions?: string;
  type?: string;
  durationMinutes?: string;
  passingMarks?: string;
  availableFrom?: string;
  availableTo?: string;
  showCorrectAnswers?: string;
}

export interface QuestionFormErrors {
  prompt?: string;
  points?: string;
  difficulty?: string;
  options?: string;
  correctAnswer?: string;
  explanation?: string;
}

export interface TeacherExamMetrics {
  total: number;
  draft: number;
  scheduled: number;
  active: number;
  closed: number;
  gradingComplete: number;
  published: number;
}

export interface SchedulingReadiness {
  isReady: boolean;
  checks: {
    hasQuestions: boolean;
    hasMarks: boolean;
    isFutureDeadline: boolean;
    isDraft: boolean;
  };
  reasons: string[];
}

/**
 * Aggregates exam status metrics from an array of exams.
 */
export function calculateTeacherExamMetrics(exams: ExamDto[]): TeacherExamMetrics {
  let draft = 0;
  let scheduled = 0;
  let active = 0;
  let closed = 0;
  let gradingComplete = 0;
  let published = 0;

  for (const exam of exams) {
    switch (exam.status) {
      case ExamStatus.DRAFT:
        draft += 1;
        break;
      case ExamStatus.SCHEDULED:
        scheduled += 1;
        break;
      case ExamStatus.ACTIVE:
        active += 1;
        break;
      case ExamStatus.CLOSED:
        closed += 1;
        break;
      case ExamStatus.GRADING_COMPLETE:
        gradingComplete += 1;
        break;
      case ExamStatus.PUBLISHED:
        published += 1;
        break;
    }
  }

  return {
    total: exams.length,
    draft,
    scheduled,
    active,
    closed,
    gradingComplete,
    published,
  };
}

/**
 * Filters a list of teacher examinations by search query, status, and class section.
 */
export function filterTeacherExams(
  items: ExamDto[],
  searchQuery: string,
  statusFilter?: string,
  classFilter?: string,
): ExamDto[] {
  const query = searchQuery.trim().toLowerCase();

  return items.filter((item) => {
    const title = item.title.toLowerCase();
    const courseCode = item.course?.code?.toLowerCase() ?? '';
    const courseTitle = item.course?.title?.toLowerCase() ?? '';
    const sectionCode = item.class?.sectionCode?.toLowerCase() ?? '';

    const matchesQuery =
      !query ||
      title.includes(query) ||
      courseCode.includes(query) ||
      courseTitle.includes(query) ||
      sectionCode.includes(query);

    const matchesStatus =
      !statusFilter || statusFilter === 'all' || item.status === statusFilter;

    const matchesClass =
      !classFilter || classFilter === 'all' || item.classId === classFilter;

    return matchesQuery && matchesStatus && matchesClass;
  });
}

/**
 * Formats an ISO datetime into a clean, human-readable localized string.
 */
export function formatExamDate(isoString?: string): string {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return 'Invalid date';

  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/**
 * Converts a duration in minutes into a formatted duration label.
 */
export function formatExamDuration(minutes?: number): string {
  if (typeof minutes !== 'number' || Number.isNaN(minutes) || minutes <= 0) {
    return '—';
  }
  if (minutes < 60) {
    return `${minutes} min${minutes === 1 ? '' : 's'}`;
  }
  const hrs = Math.floor(minutes / 60);
  const remainingMins = minutes % 60;
  if (remainingMins === 0) {
    return `${hrs} hr${hrs === 1 ? '' : 's'}`;
  }
  return `${hrs}h ${remainingMins}m`;
}

/**
 * Returns user-facing label for an examination status.
 */
export function getExamStatusLabel(status: ExamStatus | string): string {
  switch (status) {
    case ExamStatus.DRAFT:
      return 'Draft';
    case ExamStatus.SCHEDULED:
      return 'Scheduled';
    case ExamStatus.ACTIVE:
      return 'In Progress';
    case ExamStatus.CLOSED:
      return 'Closed';
    case ExamStatus.GRADING_COMPLETE:
      return 'Grading Complete';
    case ExamStatus.PUBLISHED:
      return 'Published';
    default:
      return String(status);
  }
}

/**
 * Returns CSS badge classes matching the teacher portal status badge design tokens.
 */
export function getExamStatusBadgeClass(status: ExamStatus | string): string {
  switch (status) {
    case ExamStatus.DRAFT:
      return 'teacher-status-pill teacher-status-pill--draft';
    case ExamStatus.SCHEDULED:
      return 'teacher-status-pill teacher-status-pill--scheduled';
    case ExamStatus.ACTIVE:
      return 'teacher-status-pill teacher-status-pill--active';
    case ExamStatus.CLOSED:
      return 'teacher-status-pill teacher-status-pill--closed';
    case ExamStatus.GRADING_COMPLETE:
      return 'teacher-status-pill teacher-status-pill--graded';
    case ExamStatus.PUBLISHED:
      return 'teacher-status-pill teacher-status-pill--published';
    default:
      return 'teacher-status-pill';
  }
}

/**
 * Returns a human-friendly display label for assessment types.
 */
export function getExamTypeLabel(type: ExamType | string): string {
  switch (type) {
    case ExamType.QUIZ:
      return 'Quiz';
    case ExamType.MIDTERM:
      return 'Midterm Exam';
    case ExamType.FINAL:
      return 'Final Exam';
    case ExamType.PRACTICE:
      return 'Practice Assessment';
    default:
      return String(type);
  }
}

/**
 * Returns a human-friendly display label for question types.
 */
export function getQuestionTypeLabel(type: QuestionType | string): string {
  switch (type) {
    case QuestionType.MCQ_SINGLE:
      return 'Single Choice (MCQ)';
    case QuestionType.MCQ_MULTI:
      return 'Multiple Select (MCQ)';
    case QuestionType.TRUE_FALSE:
      return 'True / False';
    case QuestionType.SHORT_ANSWER:
      return 'Short Answer';
    case QuestionType.ESSAY:
      return 'Essay / Rubric';
    default:
      return String(type);
  }
}

/**
 * Returns difficulty badge label and class.
 */
export function getQuestionDifficultyBadge(difficulty: QuestionDifficulty | string): {
  label: string;
  className: string;
} {
  switch (difficulty) {
    case QuestionDifficulty.EASY:
      return { label: 'Easy', className: 'teacher-difficulty-badge--easy' };
    case QuestionDifficulty.HARD:
      return { label: 'Hard', className: 'teacher-difficulty-badge--hard' };
    case QuestionDifficulty.MEDIUM:
    default:
      return { label: 'Medium', className: 'teacher-difficulty-badge--medium' };
  }
}

/**
 * Validates the inputs for creating or editing an examination.
 */
export function validateExamInput(input: {
  classId?: string;
  title?: string;
  type?: string;
  durationMinutes?: number | string;
  passingMarks?: number | string;
  availableFrom?: string;
  availableTo?: string;
  showCorrectAnswers?: string;
  isCreate?: boolean;
}): { isValid: boolean; errors: ExamFormErrors } {
  const errors: ExamFormErrors = {};

  if (input.isCreate && (!input.classId || !input.classId.trim())) {
    errors.classId = 'Please select an assigned class section.';
  }

  if (!input.title || !input.title.trim()) {
    errors.title = 'Examination title is required.';
  } else if (input.title.trim().length > 150) {
    errors.title = 'Title cannot exceed 150 characters.';
  }

  const durationNum = Number(input.durationMinutes);
  if (
    input.durationMinutes === undefined ||
    input.durationMinutes === '' ||
    Number.isNaN(durationNum) ||
    !Number.isInteger(durationNum) ||
    durationNum < 5 ||
    durationNum > 360
  ) {
    errors.durationMinutes = 'Duration must be an integer between 5 and 360 minutes.';
  }

  if (
    input.passingMarks !== undefined &&
    input.passingMarks !== '' &&
    (Number.isNaN(Number(input.passingMarks)) || Number(input.passingMarks) < 0)
  ) {
    errors.passingMarks = 'Passing marks must be a non-negative number.';
  }

  if (!input.availableFrom || !input.availableFrom.trim()) {
    errors.availableFrom = 'Available from start date/time is required.';
  } else if (Number.isNaN(new Date(input.availableFrom).getTime())) {
    errors.availableFrom = 'Available from must be a valid date and time.';
  }

  if (!input.availableTo || !input.availableTo.trim()) {
    errors.availableTo = 'Available to closing date/time is required.';
  } else if (Number.isNaN(new Date(input.availableTo).getTime())) {
    errors.availableTo = 'Available to must be a valid date and time.';
  } else if (
    input.availableFrom &&
    new Date(input.availableTo) <= new Date(input.availableFrom)
  ) {
    errors.availableTo = 'Closing date/time must be strictly after the start date/time.';
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}

/**
 * Validates a question input for any of the 5 supported question types.
 */
export function validateQuestionInput(input: {
  type: QuestionType;
  prompt: string;
  options?: QuestionOptionDto[];
  correctAnswer: unknown;
  points: number | string;
  difficulty?: QuestionDifficulty;
  explanation?: string;
}): { isValid: boolean; errors: QuestionFormErrors } {
  const errors: QuestionFormErrors = {};

  if (!input.prompt || !input.prompt.trim()) {
    errors.prompt = 'Question prompt is required.';
  } else if (input.prompt.trim().length > 10000) {
    errors.prompt = 'Prompt cannot exceed 10,000 characters.';
  }

  const pointsNum = Number(input.points);
  if (
    input.points === undefined ||
    input.points === '' ||
    Number.isNaN(pointsNum) ||
    pointsNum <= 0
  ) {
    errors.points = 'Points must be greater than zero.';
  }

  // Type-specific validations
  if (input.type === QuestionType.MCQ_SINGLE) {
    if (!input.options || input.options.length < 2) {
      errors.options = 'Single-choice MCQ must have at least 2 options.';
    } else {
      const hasEmpty = input.options.some((o) => !o.text || !o.text.trim());
      if (hasEmpty) {
        errors.options = 'All options must have non-empty text.';
      }
    }

    const optionIds = new Set(input.options?.map((o) => o.id) ?? []);
    if (
      typeof input.correctAnswer !== 'string' ||
      !input.correctAnswer.trim() ||
      !optionIds.has(input.correctAnswer)
    ) {
      errors.correctAnswer = 'Please select a valid option as the correct answer.';
    }
  } else if (input.type === QuestionType.MCQ_MULTI) {
    if (!input.options || input.options.length < 2) {
      errors.options = 'Multiple-choice MCQ must have at least 2 options.';
    } else {
      const hasEmpty = input.options.some((o) => !o.text || !o.text.trim());
      if (hasEmpty) {
        errors.options = 'All options must have non-empty text.';
      }
    }

    const optionIds = new Set(input.options?.map((o) => o.id) ?? []);
    if (
      !Array.isArray(input.correctAnswer) ||
      input.correctAnswer.length === 0 ||
      !input.correctAnswer.every((id) => typeof id === 'string' && optionIds.has(id))
    ) {
      errors.correctAnswer =
        'Please select at least one matching option as the correct answer.';
    }
  } else if (input.type === QuestionType.TRUE_FALSE) {
    if (typeof input.correctAnswer !== 'boolean') {
      errors.correctAnswer = 'Please designate whether the statement is True or False.';
    }
  } else if (input.type === QuestionType.SHORT_ANSWER) {
    if (
      typeof input.correctAnswer !== 'string' ||
      !input.correctAnswer.trim()
    ) {
      errors.correctAnswer =
        'Short answer questions require an expected keyword or answer key.';
    }
  } else if (input.type === QuestionType.ESSAY) {
    if (
      input.correctAnswer === undefined ||
      input.correctAnswer === null ||
      (typeof input.correctAnswer === 'string' && !input.correctAnswer.trim())
    ) {
      errors.correctAnswer =
        'Essay questions require an evaluation guide or scoring rubric.';
    }
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}

/**
 * Checks whether an exam is ready to be scheduled based on backend invariants.
 */
export function checkExamSchedulingReadiness(exam?: {
  questionCount?: number;
  totalMarks?: number;
  availableTo?: string;
  status?: string;
}): SchedulingReadiness {
  const hasQuestions = (exam?.questionCount ?? 0) > 0;
  const hasMarks = (exam?.totalMarks ?? 0) > 0;
  const isFutureDeadline =
    Boolean(exam?.availableTo) && new Date(exam!.availableTo!) > new Date();
  const isDraft = exam?.status === ExamStatus.DRAFT;

  const reasons: string[] = [];
  if (!isDraft) {
    reasons.push(`Examination is in '${exam?.status}' status (must be 'draft').`);
  }
  if (!hasQuestions) {
    reasons.push('Add at least one question before scheduling.');
  }
  if (!hasMarks) {
    reasons.push('Examination total marks must be greater than zero.');
  }
  if (!isFutureDeadline) {
    reasons.push('The examination closing date/time has already passed.');
  }

  return {
    isReady: hasQuestions && hasMarks && isFutureDeadline && isDraft,
    checks: {
      hasQuestions,
      hasMarks,
      isFutureDeadline,
      isDraft,
    },
    reasons,
  };
}

/**
 * Extracts a user-friendly error message from an API error response.
 */
export function getExamErrorMessage(error: unknown, defaultMessage = 'An unexpected error occurred.'): string {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    const body = error.response?.data as {
      message?: string;
      error?: { message?: string };
    };
    const serverMsg = body?.message || body?.error?.message;

    if (status === 409) {
      return (
        serverMsg ||
        'This action conflicts with the current status of the examination. Only draft examinations can be modified.'
      );
    }
    if (status === 403) {
      return (
        serverMsg ||
        'You are not authorized to perform this operation. Only the assigned faculty member can manage this examination.'
      );
    }
    if (status === 404) {
      return serverMsg || 'The requested examination resource was not found.';
    }
    if (status === 422) {
      return (
        serverMsg ||
        'Unable to process examination request due to validation rules.'
      );
    }
    if (serverMsg) {
      return serverMsg;
    }
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return defaultMessage;
}

/**
 * Checks whether an exam question is already linked to the Question Bank.
 */
export function isQuestionAlreadyLinked(question: QuestionDto | null | undefined): boolean {
  return Boolean(question?.questionBankItemId);
}

/**
 * Determines whether a Question Bank item is already imported into an examination paper.
 */
export function isBankItemAlreadyInExam(
  bankItemId: string,
  existingQuestions: QuestionDto[],
): boolean {
  return existingQuestions.some((q) => q.questionBankItemId === bankItemId);
}

/**
 * Calculates the total marks preview for a set of selected Question Bank items using defaultPoints.
 */
export function calculateImportPointsPreview(
  selectedItems: QuestionBankItemDto[],
): number {
  return selectedItems.reduce((sum, item) => sum + (item.defaultPoints || 0), 0);
}

/**
 * Sanitizes and validates tags for Question Bank export.
 * Tags must be trimmed, non-empty, and at most 50 characters each.
 */
export function validateExportTags(
  tagsInput: string[] | string,
): { isValid: boolean; tags: string[]; error?: string } {
  const rawList = Array.isArray(tagsInput)
    ? tagsInput
    : tagsInput.split(',').map((t) => t.trim());

  const cleanedTags: string[] = [];
  const seen = new Set<string>();

  for (const tag of rawList) {
    const trimmed = tag.trim();
    if (!trimmed) continue;
    if (trimmed.length > 50) {
      return {
        isValid: false,
        tags: [],
        error: `Tag "${trimmed.slice(0, 20)}…" exceeds maximum allowed length of 50 characters.`,
      };
    }
    const lower = trimmed.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      cleanedTags.push(trimmed);
    }
  }

  return {
    isValid: true,
    tags: cleanedTags,
  };
}

