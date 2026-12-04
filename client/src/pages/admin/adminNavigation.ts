export const adminSections = [
  {
    key: 'applications',
    label: 'Student applications',
    shortLabel: 'Applications',
    path: '/admin/applications',
    icon: 'applications',
    available: true,
    description: 'Review student applications and approval status.',
    endpoint: '/users/students/pending',
  },
  {
    key: 'teachers',
    label: 'Teachers',
    shortLabel: 'Teachers',
    path: '/admin/teachers',
    icon: 'teachers',
    available: true,
    description: 'Teacher directory and account management.',
    endpoint: '/users/teachers',
  },
  {
    key: 'courses',
    label: 'Academic management',
    shortLabel: 'Courses',
    path: '/admin/courses',
    icon: 'courses',
    available: true,
    description: 'Course catalog, academic terms, and class sections.',
    endpoint: '/academic/courses',
  },
  {
    key: 'exams',
    label: 'Exams',
    shortLabel: 'Exams',
    path: '/admin/exams',
    icon: 'exams',
    available: true,
    description: 'Student results and publication.',
    endpoint: '/exams/admin/oversight',
  },
  {
    key: 'grading',
    label: 'Grading approval',
    shortLabel: 'Grading',
    path: '/admin/grading',
    icon: 'grading',
    available: true,
    description: 'Review completed gradings and approve publication of student results.',
    endpoint: '/exams/admin/oversight?status=grading_complete',
  },
  {
    key: 'results',
    label: 'Results approval',
    shortLabel: 'Results',
    path: '/admin/results',
    icon: 'results',
    available: true,
    description: 'Review completed gradings and approve publication of student results.',
    endpoint: '/exams/admin/oversight?status=grading_complete',
  },
] as const;

export const adminQuestionBankSection = {
  key: 'question-bank',
  label: 'Question bank',
  shortLabel: 'Question Bank',
  path: '/admin/question-bank',
  icon: 'exams' as const,
  available: true,
  description: 'Institutional question bank oversight, course curation, and version audit.',
  endpoint: '/question-bank',
} as const;

export const adminAuditSection = {
  key: 'audit-logs',
  label: 'Audit logs',
  shortLabel: 'Audit Logs',
  path: '/admin/audit-logs',
  icon: 'results' as const,
  available: true,
  description: 'Centralized append-only audit trail and compliance verification.',
  endpoint: '/audit',
} as const;

export const adminUserManagementSection = {
  key: 'users',
  label: 'User Management',
  shortLabel: 'User Management',
  path: '/admin/users',
  icon: 'teachers' as const,
  available: true,
  description: 'Student and teacher account directory and secure password recovery.',
  endpoint: '/users/students',
} as const;

export const adminRegistrationPortalSection = {
  key: 'registration-portal',
  label: 'Student Registration Portal Management',
  shortLabel: 'Student Portal',
  path: '/admin/registration-portal',
  icon: 'applications' as const,
  available: true,
  description: 'Open or close the public student self-registration portal.',
  endpoint: '/users/registration-portal',
} as const;

export const adminAllSections = [
  ...adminSections,
  adminUserManagementSection,
  adminRegistrationPortalSection,
  adminQuestionBankSection,
  adminAuditSection,
] as const;

export function getAdminSection(key?: string): AdminSection | undefined {
  if (!key) return undefined;
  return adminAllSections.find((item) => item.key === key);
}

export type AdminSection =
  | (typeof adminSections)[number]
  | typeof adminUserManagementSection
  | typeof adminRegistrationPortalSection
  | typeof adminQuestionBankSection
  | typeof adminAuditSection;
export type AdminSectionKey = AdminSection['key'];
export type AdminIconName = AdminSection['icon'];
