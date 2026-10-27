/**
 * User roles in the system.
 * Used in JWT payloads, Mongoose schemas, and API route guards.
 */
export const UserRole = {
  ADMIN: 'admin',
  TEACHER: 'teacher',
  STUDENT: 'student',
} as const;

export type UserRole = (typeof UserRole)[keyof typeof UserRole];
