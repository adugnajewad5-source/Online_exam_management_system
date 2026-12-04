import axios from 'axios';
import { UserRole } from '@exam-system/shared';

export type LoginRoleSelection = 'auto' | UserRole;

export interface RolePortalMeta {
  value: LoginRoleSelection;
  label: string;
  helper: string;
}

export const ROLE_PORTAL_OPTIONS: readonly RolePortalMeta[] = [
  {
    value: 'auto',
    label: 'Auto',
    helper: 'Automatically routes Student, Teacher, and Admin accounts to their workspace.',
  },
  {
    value: UserRole.STUDENT,
    label: 'Student',
    helper: 'Use your approved institutional email address to access exams and results.',
  },
  {
    value: UserRole.TEACHER,
    label: 'Teacher',
    helper: 'Use your instructor credentials created by the college administrator.',
  },
  {
    value: UserRole.ADMIN,
    label: 'Admin',
    helper: 'Use your system administrator email and password to manage the portal.',
  },
] as const;

export interface LoginFieldErrors {
  email?: string;
  password?: string;
}

export interface ApplicationFieldErrors {
  name?: string;
  email?: string;
  password?: string;
  confirmationPassword?: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

export function getDashboardPathForRole(role: UserRole): string {
  switch (role) {
    case UserRole.ADMIN:
      return '/admin';
    case UserRole.TEACHER:
      return '/teacher';
    case UserRole.STUDENT:
      return '/student';
  }
}

export function getRoleDisplayName(role: UserRole): string {
  switch (role) {
    case UserRole.ADMIN:
      return 'Admin';
    case UserRole.TEACHER:
      return 'Teacher';
    case UserRole.STUDENT:
      return 'Student';
  }
}

export function getRolePortalMeta(selection: LoginRoleSelection): RolePortalMeta {
  return (
    ROLE_PORTAL_OPTIONS.find((option) => option.value === selection) ??
    ROLE_PORTAL_OPTIONS[0]!
  );
}

export function validateSignInFields(input: {
  email: string;
  password: string;
}): LoginFieldErrors {
  const errors: LoginFieldErrors = {};
  const trimmedEmail = input.email.trim();

  if (!trimmedEmail) {
    errors.email = 'Enter your email address.';
  } else if (!EMAIL_PATTERN.test(trimmedEmail)) {
    errors.email = 'Enter a valid email address (for example, name@ginirpolytechnic.edu.et).';
  }

  if (!input.password) {
    errors.password = 'Enter your password.';
  } else if (utf8ByteLength(input.password) > 72) {
    errors.password = 'Password must be 72 bytes or fewer.';
  }

  return errors;
}

export function validateApplicationFields(input: {
  name: string;
  email: string;
  password: string;
  confirmationPassword: string;
}): ApplicationFieldErrors {
  const errors: ApplicationFieldErrors = {};
  const trimmedName = input.name.trim();
  const trimmedEmail = input.email.trim();

  if (!trimmedName) {
    errors.name = 'Enter your full name.';
  } else if (trimmedName.length > 120) {
    errors.name = 'Full name must be 120 characters or fewer.';
  }

  if (!trimmedEmail) {
    errors.email = 'Enter your college email address.';
  } else if (!EMAIL_PATTERN.test(trimmedEmail)) {
    errors.email = 'Enter a valid college email address.';
  }

  if (!input.password) {
    errors.password = 'Create a password.';
  } else if (input.password.length < 12) {
    errors.password = 'Password must be at least 12 characters.';
  } else if (utf8ByteLength(input.password) > 72) {
    errors.password = 'Password must be 72 bytes or fewer.';
  }

  if (!input.confirmationPassword) {
    errors.confirmationPassword = 'Confirm your password.';
  } else if (input.password !== input.confirmationPassword) {
    errors.confirmationPassword = 'The passwords do not match.';
  }

  return errors;
}

function extractFirstValidationDetail(details: unknown): string | undefined {
  if (typeof details !== 'object' || details === null) return undefined;
  for (const value of Object.values(details)) {
    if (Array.isArray(value)) {
      const first = value.find((item): item is string => typeof item === 'string' && item.trim().length > 0);
      if (first) return first;
    }
  }
  return undefined;
}

export function extractAuthErrorMessage(error: unknown, isApplying: boolean): string {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    if (status === undefined) {
      return 'Unable to reach the authentication server. Verify that the backend service is running and try again.';
    }
    const responseData = error.response?.data as
      | { error?: { message?: unknown; details?: unknown } }
      | undefined;
    const serverMessage =
      typeof responseData?.error?.message === 'string' ? responseData.error.message : undefined;

    if (status === 429) {
      return serverMessage ?? 'Too many authentication attempts. Wait a moment and try again.';
    }
    if (status === 422) {
      return (
        extractFirstValidationDetail(responseData?.error?.details) ??
        serverMessage ??
        'Please check the highlighted fields and try again.'
      );
    }
    if (status >= 500) {
      return 'The authentication service is temporarily unavailable. Please try again in a moment.';
    }
    if (serverMessage) {
      return serverMessage;
    }
    return isApplying ? 'Application failed. Please try again.' : 'Sign-in failed. Please try again.';
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return isApplying ? 'Application failed. Please try again.' : 'Sign-in failed. Please try again.';
}
