import {
  ExamStatus,
  QuestionType,
  type GradingRosterItemDto,
  type TeacherGradingQuestionItemDto,
} from '@exam-system/shared';

export interface RosterGradingProgress {
  totalStudents: number;
  fullyGradedStudents: number;
  totalPendingSubjective: number;
  completionPercentage: number;
  canSubmitForPublication: boolean;
}

export interface SessionGradingSummary {
  totalQuestions: number;
  objectiveCount: number;
  subjectiveCount: number;
  gradedSubjectiveCount: number;
  pendingSubjectiveCount: number;
  totalAwardedMarks: number;
  totalMaxMarks: number;
}

export interface GradeInputValidation {
  isValid: boolean;
  error?: string;
  numericMarks?: number;
}

export interface StatusBadgeInfo {
  label: string;
  variant: 'success' | 'warning' | 'danger' | 'info';
  className: string;
}

/**
 * Checks whether a question type is subjective (requires manual teacher grading).
 */
export function isSubjectiveQuestion(type: QuestionType | string): boolean {
  return type === QuestionType.SHORT_ANSWER || type === QuestionType.ESSAY;
}

/**
 * Aggregates roster-level grading statistics and submission readiness.
 */
export function calculateRosterGradingProgress(
  items: GradingRosterItemDto[],
): RosterGradingProgress {
  const totalStudents = items.length;
  if (totalStudents === 0) {
    return {
      totalStudents: 0,
      fullyGradedStudents: 0,
      totalPendingSubjective: 0,
      completionPercentage: 0,
      canSubmitForPublication: false,
    };
  }

  let fullyGradedStudents = 0;
  let totalPendingSubjective = 0;

  for (const item of items) {
    if (item.isFullyGraded) {
      fullyGradedStudents += 1;
    }
    totalPendingSubjective += item.pendingSubjectiveCount;
  }

  const completionPercentage = Math.round(
    (fullyGradedStudents / totalStudents) * 100,
  );

  return {
    totalStudents,
    fullyGradedStudents,
    totalPendingSubjective,
    completionPercentage,
    canSubmitForPublication: fullyGradedStudents === totalStudents && totalStudents > 0,
  };
}

/**
 * Determines appropriate user-facing status badge and design tokens for a student sitting.
 */
export function getGradingStatusBadge(
  item: GradingRosterItemDto,
): StatusBadgeInfo {
  if (item.hasIntegrityErrors) {
    return {
      label: 'Review Required',
      variant: 'danger',
      className: 'admin-status-pill admin-status-pill--archived text-rose-700 bg-rose-50 border-rose-200',
    };
  }

  if (item.isFullyGraded) {
    return {
      label: 'Graded',
      variant: 'success',
      className: 'admin-status-pill admin-status-pill--active text-emerald-700 bg-emerald-50 border-emerald-200',
    };
  }

  return {
    label: `Pending (${item.pendingSubjectiveCount})`,
    variant: 'warning',
    className: 'admin-status-pill admin-status-pill--locked text-amber-700 bg-amber-50 border-amber-200',
  };
}

/**
 * Summarizes question counts, awarded marks, and completion status for a specific student sitting session.
 */
export function calculateSessionGradingSummary(
  questions: TeacherGradingQuestionItemDto[],
): SessionGradingSummary {
  let objectiveCount = 0;
  let subjectiveCount = 0;
  let gradedSubjectiveCount = 0;
  let pendingSubjectiveCount = 0;
  let totalAwardedMarks = 0;
  let totalMaxMarks = 0;

  for (const q of questions) {
    totalMaxMarks += q.points;
    if (q.marksAwarded != null && !Number.isNaN(q.marksAwarded)) {
      totalAwardedMarks += q.marksAwarded;
    }

    const isSubj = isSubjectiveQuestion(q.type);
    if (isSubj) {
      subjectiveCount += 1;
      const isGraded = q.marksAwarded != null && !Number.isNaN(q.marksAwarded);
      if (isGraded) {
        gradedSubjectiveCount += 1;
      } else {
        pendingSubjectiveCount += 1;
      }
    } else {
      objectiveCount += 1;
    }
  }

  return {
    totalQuestions: questions.length,
    objectiveCount,
    subjectiveCount,
    gradedSubjectiveCount,
    pendingSubjectiveCount,
    totalAwardedMarks: Math.round(totalAwardedMarks * 100) / 100,
    totalMaxMarks: Math.round(totalMaxMarks * 100) / 100,
  };
}

/**
 * Validates manual score input for a subjective question.
 */
export function validateSubjectiveGradeInput(
  rawMarks: number | string,
  maxPoints: number,
  feedback?: string,
): GradeInputValidation {
  if (rawMarks === '' || rawMarks == null) {
    return {
      isValid: false,
      error: 'Score is required.',
    };
  }

  const num = typeof rawMarks === 'string' ? Number(rawMarks) : rawMarks;

  if (Number.isNaN(num) || !Number.isFinite(num)) {
    return {
      isValid: false,
      error: 'Score must be a valid number.',
    };
  }

  if (num < 0) {
    return {
      isValid: false,
      error: 'Score cannot be negative.',
    };
  }

  if (num > maxPoints) {
    return {
      isValid: false,
      error: `Score cannot exceed maximum points (${maxPoints}).`,
    };
  }

  if (feedback && feedback.length > 2000) {
    return {
      isValid: false,
      error: 'Feedback cannot exceed 2,000 characters.',
      numericMarks: num,
    };
  }

  return {
    isValid: true,
    numericMarks: num,
  };
}

/**
 * Formats score display (e.g. "18.5 / 25" or "— / 25").
 */
export function formatScore(
  score: number | null | undefined,
  total: number,
): string {
  if (score == null || Number.isNaN(score)) {
    return `— / ${total}`;
  }
  const cleanScore = Number(score.toFixed(2));
  return `${cleanScore} / ${total}`;
}

/**
 * Determines whether an examination is in CLOSED status and all student sittings are completely graded,
 * enabling the "Submit for Publication" authoritative action.
 */
export function isExamReadyForGradingCompletion(
  examStatus: ExamStatus | string,
  roster: GradingRosterItemDto[],
): boolean {
  if (examStatus !== ExamStatus.CLOSED) {
    return false;
  }
  if (roster.length === 0) {
    return false;
  }
  return roster.every((item) => item.isFullyGraded);
}

