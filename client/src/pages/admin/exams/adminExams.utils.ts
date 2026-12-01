import {
  ExamStatus,
  ExamType,
  type AdminExamSummaryDto,
} from '@exam-system/shared';

export interface PageExamMetrics {
  pageCount: number;
  pageActiveExams: number;
  pageScheduledExams: number;
  pageClosedExams: number;
  pageDraftExams: number;
  pageGradingCompleteExams: number;
  pageActiveSessions: number;
  pageSubmittedSessions: number;
}

export interface OversightFilterState {
  searchQuery: string;
  statusFilter: string;
  typeFilter: string;
  academicTermId: string;
  courseId: string;
  teacherId: string;
  page: number;
  limit: number;
}

/**
 * Returns CSS badge classes matching the admin status pill design tokens.
 */
export function getExamStatusBadgeClass(status: ExamStatus | string): string {
  switch (status) {
    case ExamStatus.DRAFT:
      return 'admin-status-pill';
    case ExamStatus.SCHEDULED:
      return 'admin-status-pill admin-status-pill--locked';
    case ExamStatus.ACTIVE:
      return 'admin-status-pill admin-status-pill--active';
    case ExamStatus.CLOSED:
      return 'admin-status-pill admin-status-pill--archived';
    case ExamStatus.GRADING_COMPLETE:
      return 'admin-status-pill admin-status-pill--active';
    case ExamStatus.PUBLISHED:
      return 'admin-status-pill admin-status-pill--active';
    default:
      return 'admin-status-pill';
  }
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
 * Returns user-facing label for an examination type.
 */
export function getExamTypeLabel(type: ExamType | string): string {
  switch (type) {
    case ExamType.QUIZ:
      return 'Quiz';
    case ExamType.MIDTERM:
      return 'Midterm';
    case ExamType.FINAL:
      return 'Final';
    case ExamType.PRACTICE:
      return 'Practice';
    default:
      return String(type);
  }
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
 * Converts duration in minutes into a readable string (e.g. "45 mins", "1 hr 30 mins").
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
 * Aggregates examination and student sitting metrics for the currently rendered page.
 * Strictly calculates only from the items provided.
 */
export function calculatePageMetrics(items: AdminExamSummaryDto[]): PageExamMetrics {
  let pageActiveExams = 0;
  let pageScheduledExams = 0;
  let pageClosedExams = 0;
  let pageDraftExams = 0;
  let pageGradingCompleteExams = 0;
  let pageActiveSessions = 0;
  let pageSubmittedSessions = 0;

  for (const item of items) {
    if (item.status === ExamStatus.ACTIVE) {
      pageActiveExams += 1;
    } else if (item.status === ExamStatus.SCHEDULED) {
      pageScheduledExams += 1;
    } else if (item.status === ExamStatus.CLOSED) {
      pageClosedExams += 1;
    } else if (item.status === ExamStatus.DRAFT) {
      pageDraftExams += 1;
    } else if (item.status === ExamStatus.GRADING_COMPLETE) {
      pageGradingCompleteExams += 1;
    }

    if (item.sessionStats) {
      pageActiveSessions += item.sessionStats.activeSessions ?? 0;
      pageSubmittedSessions += item.sessionStats.submittedSessions ?? 0;
    }
  }

  return {
    pageCount: items.length,
    pageActiveExams,
    pageScheduledExams,
    pageClosedExams,
    pageDraftExams,
    pageGradingCompleteExams,
    pageActiveSessions,
    pageSubmittedSessions,
  };
}

/**
 * Computes human-readable display boundaries for pagination controls.
 */
export function computePaginationRange(
  page: number,
  limit: number,
  total: number,
): { start: number; end: number } {
  if (total <= 0) {
    return { start: 0, end: 0 };
  }
  const start = (page - 1) * limit + 1;
  const end = Math.min(page * limit, total);
  return { start, end };
}

/**
 * Builds the exact query parameter payload expected by GET /api/exams/admin/oversight.
 */
export function buildOversightQueryParams(filters: OversightFilterState): Record<string, string> {
  const params: Record<string, string> = {
    page: String(Math.max(1, filters.page)),
    limit: String(Math.max(1, filters.limit)),
  };

  const trimmedSearch = filters.searchQuery.trim();
  if (trimmedSearch) {
    params.search = trimmedSearch;
  }

  if (filters.statusFilter && filters.statusFilter !== 'all') {
    params.status = filters.statusFilter;
  }

  if (filters.typeFilter && filters.typeFilter !== 'all') {
    params.type = filters.typeFilter;
  }

  if (filters.academicTermId && filters.academicTermId !== 'all') {
    params.academicTermId = filters.academicTermId;
    params.termId = filters.academicTermId;
  }

  if (filters.courseId && filters.courseId !== 'all') {
    params.courseId = filters.courseId;
  }

  if (filters.teacherId && filters.teacherId !== 'all') {
    params.teacherId = filters.teacherId;
  }

  return params;
}

export interface StatusTransitionOption {
  targetStatus: ExamStatus;
  label: string;
  description: string;
  isDestructive: boolean;
  severity: 'normal' | 'warning' | 'critical';
}

/**
 * Returns the exact list of allowed administrative status transitions based on current exam status.
 * Any other transition is rejected by both the backend and client validation.
 */
export function getAllowedStatusTransitions(
  currentStatus: ExamStatus | string,
): StatusTransitionOption[] {
  switch (currentStatus) {
    case ExamStatus.ACTIVE:
      return [
        {
          targetStatus: ExamStatus.CLOSED,
          label: 'Emergency Close',
          description:
            'Immediately close examination and auto-submit all active student sittings. Irreversible.',
          isDestructive: true,
          severity: 'critical',
        },
      ];

    case ExamStatus.SCHEDULED:
      return [
        {
          targetStatus: ExamStatus.ACTIVE,
          label: 'Activate Early',
          description:
            'Open examination immediately for enrolled students, adjusting availability window start time if set in the future.',
          isDestructive: false,
          severity: 'normal',
        },
        {
          targetStatus: ExamStatus.CLOSED,
          label: 'Cancel Examination',
          description:
            'Cancel scheduled examination. Rejection occurs if any student session is currently active.',
          isDestructive: true,
          severity: 'warning',
        },
        {
          targetStatus: ExamStatus.DRAFT,
          label: 'Return to Draft',
          description:
            'Revert examination to draft status for question revision. Permitted only if zero student sitting sessions exist.',
          isDestructive: false,
          severity: 'normal',
        },
      ];

    case ExamStatus.CLOSED:
      return [
        {
          targetStatus: ExamStatus.CLOSED,
          label: 'Audit Zero Attendees',
          description:
            'Appends authoritative zero-student audit entry to the immutable audit log when exactly zero student sittings exist.',
          isDestructive: false,
          severity: 'normal',
        },
      ];

    case ExamStatus.GRADING_COMPLETE:
      return [
        {
          targetStatus: ExamStatus.PUBLISHED,
          label: 'Publish Results',
          description:
            'Officially publish examination results and release performance records to enrolled students. Requires 100% grading completion.',
          isDestructive: false,
          severity: 'normal',
        },
      ];

    default:
      // DRAFT, PUBLISHED have 0 permitted admin transitions
      return [];
  }
}

/**
 * Validates the justification reason for administrative status overrides.
 * Enforces non-empty trimmed text between 10 and 1,000 characters.
 */
export function validateStatusOverrideReason(reason: string): {
  isValid: boolean;
  error?: string;
  trimmedLength: number;
} {
  const trimmed = reason.trim();
  const trimmedLength = trimmed.length;

  if (trimmedLength === 0) {
    return {
      isValid: false,
      error: 'A justification reason is required for administrative status overrides.',
      trimmedLength: 0,
    };
  }

  if (trimmedLength < 10) {
    return {
      isValid: false,
      error: `Reason must be at least 10 characters (currently ${trimmedLength} character${trimmedLength === 1 ? '' : 's'}).`,
      trimmedLength,
    };
  }

  if (trimmedLength > 1000) {
    return {
      isValid: false,
      error: `Reason cannot exceed 1,000 characters (currently ${trimmedLength} characters).`,
      trimmedLength,
    };
  }

  return {
    isValid: true,
    trimmedLength,
  };
}


