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
    label: 'Courses',
    shortLabel: 'Courses',
    path: '/admin/courses',
    icon: 'courses',
    available: false,
    description: 'Course setup and organization.',
  },
  {
    key: 'exams',
    label: 'Exams',
    shortLabel: 'Exams',
    path: '/admin/exams',
    icon: 'exams',
    available: false,
    description: 'Exam scheduling and administration.',
  },
  {
    key: 'grading',
    label: 'Grading',
    shortLabel: 'Grading',
    path: '/admin/grading',
    icon: 'grading',
    available: false,
    description: 'Grading progress and review.',
  },
  {
    key: 'results',
    label: 'Results',
    shortLabel: 'Results',
    path: '/admin/results',
    icon: 'results',
    available: false,
    description: 'Student results and publication.',
  },
] as const;

export type AdminSection = (typeof adminSections)[number];
export type AdminSectionKey = AdminSection['key'];
export type AdminIconName = AdminSection['icon'];
