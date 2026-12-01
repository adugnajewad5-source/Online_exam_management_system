import axios from 'axios';
import { EnrollmentStatus, type EnrollmentDto } from '@exam-system/shared';

export interface RosterMetrics {
  total: number;
  enrolled: number;
  withdrawn: number;
  completed: number;
}

/**
 * Aggregates summary counts for a class roster.
 */
export function calculateRosterMetrics(items: EnrollmentDto[]): RosterMetrics {
  let enrolled = 0;
  let withdrawn = 0;
  let completed = 0;

  for (const item of items) {
    if (item.status === EnrollmentStatus.ENROLLED) {
      enrolled += 1;
    } else if (item.status === EnrollmentStatus.WITHDRAWN) {
      withdrawn += 1;
    } else if (item.status === EnrollmentStatus.COMPLETED) {
      completed += 1;
    }
  }

  return {
    total: items.length,
    enrolled,
    withdrawn,
    completed,
  };
}

/**
 * Filters a student roster by search query and enrollment status.
 */
export function filterRoster(
  items: EnrollmentDto[],
  searchQuery: string,
  statusFilter?: string,
): EnrollmentDto[] {
  const query = searchQuery.trim().toLowerCase();

  return items.filter((item) => {
    const student = item.student;
    const name = student?.name?.toLowerCase() ?? '';
    const email = student?.email?.toLowerCase() ?? '';
    const fid = student?.studentFid?.toLowerCase() ?? '';

    const matchesQuery =
      !query ||
      name.includes(query) ||
      email.includes(query) ||
      fid.includes(query);

    const matchesStatus =
      !statusFilter || statusFilter === 'all' || item.status === statusFilter;

    return matchesQuery && matchesStatus;
  });
}

/**
 * Formats an ISO enrollment date into a readable localized format.
 */
export function formatRosterDate(value: string | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Date unavailable'
    : new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium',
      }).format(date);
}

/**
 * Maps an enrollment status to a CSS badge class for the teacher portal.
 */
export function getRosterStatusBadgeClass(status: EnrollmentStatus | string): string {
  switch (status) {
    case EnrollmentStatus.ENROLLED:
      return 'teacher-status-pill teacher-status-pill--active';
    case EnrollmentStatus.WITHDRAWN:
      return 'teacher-status-pill teacher-status-pill--withdrawn';
    case EnrollmentStatus.COMPLETED:
      return 'teacher-status-pill teacher-status-pill--archived';
    default:
      return 'teacher-status-pill';
  }
}

/**
 * Returns human-readable label for an enrollment status.
 */
export function getRosterStatusLabel(status: EnrollmentStatus | string): string {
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
 * Extracts a user-friendly error message from roster API errors.
 */
export function getRosterErrorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    const message = (error.response?.data as { error?: { message?: string } })
      ?.error?.message;

    if (status === 403) {
      return (
        message ||
        'You are not authorized to view the roster for this class section.'
      );
    }
    if (status === 404) {
      return 'Class section not found or no longer available.';
    }
    if (message) {
      return message;
    }
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return 'Failed to load class roster. Please check your connection and try again.';
}

