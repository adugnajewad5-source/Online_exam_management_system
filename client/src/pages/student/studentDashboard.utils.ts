import {
  EnrollmentStatus,
  type EnrollmentDto,
  type StudentExamResultSummaryDto,
} from '@exam-system/shared';

export interface StudentEnrollmentMetrics {
  total: number;
  enrolledCount: number;
  withdrawnCount: number;
  completedCount: number;
  currentTermName?: string;
}

/**
 * Calculates summary metrics from student enrollment records.
 * Identifies the current academic term ONLY when isCurrent === true.
 */
export function calculateStudentMetrics(items: EnrollmentDto[]): StudentEnrollmentMetrics {
  let enrolledCount = 0;
  let withdrawnCount = 0;
  let completedCount = 0;
  let currentTermName: string | undefined;

  for (const item of items) {
    if (item.status === EnrollmentStatus.ENROLLED) {
      enrolledCount += 1;
    } else if (item.status === EnrollmentStatus.WITHDRAWN) {
      withdrawnCount += 1;
    } else if (item.status === EnrollmentStatus.COMPLETED) {
      completedCount += 1;
    }

    // Check if term is explicitly marked current
    const classTerm = item.class as unknown as { isCurrent?: boolean };
    if (classTerm?.isCurrent === true && !currentTermName) {
      currentTermName = item.class?.termName ?? item.class?.termCode;
    }
  }

  return {
    total: items.length,
    enrolledCount,
    withdrawnCount,
    completedCount,
    currentTermName,
  };
}

/**
 * Filters student enrollment records by search query and optional status.
 */
export function filterStudentEnrollments(
  items: EnrollmentDto[],
  searchQuery: string,
  statusFilter?: string,
): EnrollmentDto[] {
  const query = searchQuery.trim().toLowerCase();

  return items.filter((item) => {
    const courseCode = item.class?.courseCode?.toLowerCase() ?? '';
    const courseTitle = item.class?.courseTitle?.toLowerCase() ?? '';
    const sectionCode = item.class?.sectionCode?.toLowerCase() ?? '';
    const department = item.class?.department?.toLowerCase() ?? '';
    const termName = item.class?.termName?.toLowerCase() ?? '';
    const termCode = item.class?.termCode?.toLowerCase() ?? '';

    const matchesQuery =
      !query ||
      courseCode.includes(query) ||
      courseTitle.includes(query) ||
      sectionCode.includes(query) ||
      department.includes(query) ||
      termName.includes(query) ||
      termCode.includes(query);

    const matchesStatus =
      !statusFilter || statusFilter === 'all' || item.status === statusFilter;

    return matchesQuery && matchesStatus;
  });
}

/**
 * Formats class section occupancy ONLY when enrolledCount is a non-negative finite number
 * and capacity is a positive finite number.
 * Returns null if either value is invalid, missing, or capacity <= 0.
 */
export function formatOccupancy(
  enrolledCount?: number,
  capacity?: number,
): string | null {
  if (
    typeof enrolledCount === 'number' &&
    Number.isFinite(enrolledCount) &&
    enrolledCount >= 0 &&
    typeof capacity === 'number' &&
    Number.isFinite(capacity) &&
    capacity > 0
  ) {
    return `${enrolledCount} / ${capacity} seats`;
  }
  return null;
}

/**
 * Formats an ISO enrollment or transition date into a readable string.
 */
export function formatStudentEnrollmentDate(value?: string): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Date unavailable'
    : new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium',
      }).format(date);
}

/**
 * Returns CSS badge class for student enrollment status pills.
 */
export function getStudentEnrollmentBadgeClass(
  status: EnrollmentStatus | string,
): string {
  switch (status) {
    case EnrollmentStatus.ENROLLED:
      return 'student-status-badge student-status-badge--active';
    case EnrollmentStatus.WITHDRAWN:
      return 'student-status-badge student-status-badge--withdrawn';
    case EnrollmentStatus.COMPLETED:
      return 'student-status-badge student-status-badge--completed';
    default:
      return 'student-status-badge';
  }
}

/**
 * Returns readable label for student enrollment status.
 */
export function getStudentEnrollmentStatusLabel(
  status: EnrollmentStatus | string,
): string {
  switch (status) {
    case EnrollmentStatus.ENROLLED:
      return 'Enrolled';
    case EnrollmentStatus.WITHDRAWN:
      return 'Withdrawn';
    case EnrollmentStatus.COMPLETED:
      return 'Completed';
    default:
      return String(status);
  }
}

/**
 * Returns human-readable label and action button configuration for student examination cards.
 */
export function getStudentExamSittingAction(
  sittingStatus: string,
): { label: string; enabled: boolean; isResume: boolean } {
  switch (sittingStatus) {
    case 'not_started':
      return { label: 'Start Examination', enabled: true, isResume: false };
    case 'active':
    case 'in_progress':
      return { label: 'Resume Examination', enabled: true, isResume: true };
    case 'submitted':
      return { label: 'Submitted', enabled: false, isResume: false };
    case 'completed':
      return { label: 'Completed', enabled: false, isResume: false };
    case 'expired':
      return { label: 'Expired', enabled: false, isResume: false };
    case 'missed':
      return { label: 'Missed', enabled: false, isResume: false };
    default:
      return { label: 'Unavailable', enabled: false, isResume: false };
  }
}

/**
 * Returns CSS badge class for student examination sitting status pills.
 */
export function getStudentExamStatusBadgeClass(sittingStatus: string): string {
  switch (sittingStatus) {
    case 'not_started':
      return 'student-exam-badge student-exam-badge--available';
    case 'active':
    case 'in_progress':
      return 'student-exam-badge student-exam-badge--progress';
    case 'submitted':
      return 'student-exam-badge student-exam-badge--submitted';
    case 'completed':
      return 'student-exam-badge student-exam-badge--completed';
    case 'expired':
      return 'student-exam-badge student-exam-badge--expired';
    case 'missed':
      return 'student-exam-badge student-exam-badge--missed';
    default:
      return 'student-exam-badge';
  }
}

/**
 * Returns readable label for student examination sitting status.
 */
export function getStudentExamStatusLabel(sittingStatus: string): string {
  switch (sittingStatus) {
    case 'not_started':
      return 'Available';
    case 'active':
    case 'in_progress':
      return 'In Progress';
    case 'submitted':
      return 'Submitted';
    case 'completed':
      return 'Completed';
    case 'expired':
      return 'Expired';
    case 'missed':
      return 'Missed';
    default:
      return String(sittingStatus);
  }
}

/**
 * Formats awarded score and total possible marks with percentage string.
 */
export function formatScorePercentage(score: number, total: number, percentage?: number): string {
  const safeScore = Number.isFinite(score) ? score : 0;
  const safeTotal = Number.isFinite(total) ? total : 0;
  const pct =
    typeof percentage === 'number' && Number.isFinite(percentage)
      ? percentage
      : safeTotal > 0
        ? Math.round((safeScore / safeTotal) * 10000) / 100
        : 0;

  return `${safeScore} / ${safeTotal} (${pct}%)`;
}

/**
 * Returns CSS badge class for student examination official pass/fail outcome.
 * Returns neutral class when passingMarks was not configured.
 */
export function getStudentResultBadgeClass(passed: boolean | null): string {
  if (passed === true) {
    return 'student-status-badge student-status-badge--active';
  }
  if (passed === false) {
    return 'student-status-badge student-status-badge--withdrawn';
  }
  return 'student-status-badge student-status-badge--completed';
}

/**
 * Returns readable label for official pass/fail outcome.
 * Returns null when passingMarks was not configured (pass threshold absent).
 */
export function getStudentResultStatusLabel(passed: boolean | null): string | null {
  if (passed === true) return 'Passed';
  if (passed === false) return 'Did Not Pass';
  return null;
}

/**
 * Filters student official results by exam title, course code, course title, or section.
 */
export function filterStudentResults(
  items: StudentExamResultSummaryDto[],
  searchQuery: string,
): StudentExamResultSummaryDto[] {
  const query = searchQuery.trim().toLowerCase();
  if (!query) return items;

  return items.filter((item) => {
    const title = item.examTitle.toLowerCase();
    const courseCode = item.courseCode?.toLowerCase() ?? '';
    const courseTitle = item.courseTitle?.toLowerCase() ?? '';
    const sectionCode = item.sectionCode?.toLowerCase() ?? '';

    return (
      title.includes(query) ||
      courseCode.includes(query) ||
      courseTitle.includes(query) ||
      sectionCode.includes(query)
    );
  });
}


