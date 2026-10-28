import type { TeacherSummaryDto, UserStatus } from '@exam-system/shared';

export const UNIVERSITY_EMAIL_DOMAIN = 'ginirpolytechnic.edu.et';

export interface TeacherFormInput {
  name: string;
  email: string;
  password: string;
}

export interface TeacherFormErrors {
  name?: string;
  email?: string;
  password?: string;
}

export function validateTeacherInput(input: TeacherFormInput): {
  isValid: boolean;
  errors: TeacherFormErrors;
} {
  const errors: TeacherFormErrors = {};
  const trimmedName = input.name.trim();

  if (!trimmedName) {
    errors.name = 'Full name is required.';
  } else if (trimmedName.length > 120) {
    errors.name = 'Full name must not exceed 120 characters.';
  }

  const trimmedEmail = input.email.trim().toLowerCase();
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!trimmedEmail) {
    errors.email = 'University email is required.';
  } else if (!emailPattern.test(trimmedEmail)) {
    errors.email = 'Enter a valid email address.';
  } else if (!trimmedEmail.endsWith(`@${UNIVERSITY_EMAIL_DOMAIN}`)) {
    errors.email = `Use a university email address ending in @${UNIVERSITY_EMAIL_DOMAIN}`;
  }

  if (!input.password) {
    errors.password = 'Password is required.';
  } else if (input.password.length < 12) {
    errors.password = 'Password must be at least 12 characters long.';
  } else if (new TextEncoder().encode(input.password).length > 72) {
    errors.password = 'Password is too long (maximum 72 bytes).';
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}

export function filterTeachers(
  items: TeacherSummaryDto[],
  searchQuery: string,
  statusFilter: string,
): TeacherSummaryDto[] {
  const query = searchQuery.trim().toLowerCase();
  return items.filter((teacher) => {
    const matchesQuery =
      !query ||
      teacher.name.toLowerCase().includes(query) ||
      teacher.email.toLowerCase().includes(query);
    const matchesStatus =
      !statusFilter || statusFilter === 'all' || teacher.status === statusFilter;
    return matchesQuery && matchesStatus;
  });
}

export function formatTeacherDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Date unavailable'
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
}

export function getStatusBadgeClass(status: UserStatus | string): string {
  switch (status) {
    case 'active':
      return 'admin-status-pill admin-status-pill--active';
    case 'locked':
      return 'admin-status-pill admin-status-pill--locked';
    case 'deactivated':
      return 'admin-status-pill admin-status-pill--deactivated';
    default:
      return 'admin-status-pill';
  }
}

export function getStatusLabel(status: UserStatus | string): string {
  switch (status) {
    case 'active':
      return 'Active';
    case 'locked':
      return 'Locked';
    case 'deactivated':
      return 'Deactivated';
    default:
      return status;
  }
}
