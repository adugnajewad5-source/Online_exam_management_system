import axios from 'axios';
import {
  EnrollmentStatus,
  type EnrollmentDto,
  type ClassDto,
} from '@exam-system/shared';

export interface EnrollmentFormErrors {
  studentId?: string;
  classId?: string;
  general?: string;
}

export function filterEnrollments(
  items: EnrollmentDto[],
  searchQuery: string,
  termFilter?: string,
  courseFilter?: string,
  classFilter?: string,
  statusFilter?: string,
): EnrollmentDto[] {
  const query = searchQuery.trim().toLowerCase();

  return items.filter((item) => {
    const sName = item.student?.name?.toLowerCase() ?? '';
    const sEmail = item.student?.email?.toLowerCase() ?? '';
    const sFid = item.student?.studentFid?.toLowerCase() ?? '';
    const cCode = item.class?.courseCode?.toLowerCase() ?? '';
    const cTitle = item.class?.courseTitle?.toLowerCase() ?? '';
    const cSection = item.class?.sectionCode?.toLowerCase() ?? '';
    const tName = item.class?.termName?.toLowerCase() ?? '';

    const matchesQuery =
      !query ||
      sName.includes(query) ||
      sEmail.includes(query) ||
      sFid.includes(query) ||
      cCode.includes(query) ||
      cTitle.includes(query) ||
      cSection.includes(query) ||
      tName.includes(query);

    const matchesTerm =
      !termFilter ||
      termFilter === 'all' ||
      item.class?.termCode === termFilter ||
      (item.class as unknown as { termId?: string })?.termId === termFilter;

    const matchesCourse =
      !courseFilter ||
      courseFilter === 'all' ||
      item.class?.courseCode === courseFilter ||
      (item.class as unknown as { courseId?: string })?.courseId === courseFilter;

    const matchesClass =
      !classFilter || classFilter === 'all' || item.classId === classFilter;

    const matchesStatus =
      !statusFilter || statusFilter === 'all' || item.status === statusFilter;

    return matchesQuery && matchesTerm && matchesCourse && matchesClass && matchesStatus;
  });
}

export function getEnrollmentStatusBadgeClass(
  status: EnrollmentStatus | string,
): string {
  switch (status) {
    case EnrollmentStatus.ENROLLED:
    case 'enrolled':
      return 'admin-status-pill admin-status-pill--active';
    case EnrollmentStatus.COMPLETED:
    case 'completed':
      return 'admin-status-pill admin-status-pill--archived';
    case EnrollmentStatus.WITHDRAWN:
    case 'withdrawn':
      return 'admin-status-pill admin-status-pill--deactivated';
    default:
      return 'admin-status-pill';
  }
}

export function getEnrollmentStatusLabel(
  status: EnrollmentStatus | string,
): string {
  switch (status) {
    case EnrollmentStatus.ENROLLED:
    case 'enrolled':
      return 'Enrolled';
    case EnrollmentStatus.COMPLETED:
    case 'completed':
      return 'Completed';
    case EnrollmentStatus.WITHDRAWN:
    case 'withdrawn':
      return 'Withdrawn';
    default:
      return String(status);
  }
}

export function formatEnrollmentDate(value: string | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Date unavailable'
    : new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(date);
}

export function validateEnrollmentInput(
  studentId: string,
  classId: string,
  selectedClass?: ClassDto,
): {
  isValid: boolean;
  errors: EnrollmentFormErrors;
} {
  const errors: EnrollmentFormErrors = {};

  if (!studentId) {
    errors.studentId = 'Student selection is required.';
  }

  if (!classId) {
    errors.classId = 'Class section selection is required.';
  } else if (selectedClass) {
    const currentEnrolled = selectedClass.enrolledCount ?? 0;
    if (currentEnrolled >= selectedClass.capacity) {
      errors.classId = `Class section is full (${currentEnrolled}/${selectedClass.capacity} capacity).`;
    }
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}

export function getEnrollmentErrorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    const message = (error.response?.data as { error?: { message?: string } })
      ?.error?.message;

    if (status === 409) {
      if (message?.toLowerCase().includes('already actively enrolled')) {
        return 'This student is already actively enrolled in this class section.';
      }
      if (message?.toLowerCase().includes('already completed')) {
        return 'This student has already completed this class section and cannot re-enroll.';
      }
      if (message?.toLowerCase().includes('full') || message?.toLowerCase().includes('capacity')) {
        return 'Enrollment failed: this class section has reached maximum capacity.';
      }
      if (message?.toLowerCase().includes('existing enrollment records')) {
        return 'Cannot delete class section with existing enrollment records. Archive the section instead.';
      }
      return message || 'An enrollment conflict occurred. Please refresh and try again.';
    }

    if (status === 422) {
      if (message?.toLowerCase().includes('approved and active')) {
        return 'Student must be an approved active account with an assigned institutional FID.';
      }
      if (message?.toLowerCase().includes('archived')) {
        return 'Cannot enroll in an archived class section or under an archived academic term.';
      }
      return message || 'Validation failed. Please verify the submitted information.';
    }

    if (status === 404) {
      return message || 'The selected student or class section was not found.';
    }

    return message || 'A server communication error occurred. Please try again.';
  }

  if (error instanceof Error) {
    return error.message;
  }

  return 'An unexpected error occurred. Please try again.';
}

