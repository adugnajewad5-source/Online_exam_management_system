export interface TeacherSection {
  key: string;
  label: string;
  shortLabel: string;
  path: string;
  icon:
    | 'overview'
    | 'profile'
    | 'courses'
    | 'students'
    | 'exams'
    | 'question-bank'
    | 'grading'
    | 'analytics'
    | 'notifications'
    | 'settings';
  description: string;
  available: boolean;
  endpoint?: string;
}

export const teacherSections: TeacherSection[] = [
  {
    key: 'profile',
    label: 'My profile',
    shortLabel: 'My Profile',
    path: '/teacher/profile',
    icon: 'profile',
    available: true,
    description: 'Faculty account profile, institutional credentials, and assigned department.',
    endpoint: '/auth/me',
  },
  {
    key: 'courses',
    label: 'My courses',
    shortLabel: 'My Courses',
    path: '/teacher/courses',
    icon: 'courses',
    available: true,
    description: 'Course catalog and sections assigned to your teaching schedule.',
    endpoint: '/academic/my-classes',
  },
  {
    key: 'students',
    label: 'Students & class lists',
    shortLabel: 'Students / Classes',
    path: '/teacher/students',
    icon: 'students',
    available: true,
    description: 'Enrolled students, section capacities, and class rosters.',
    endpoint: '/academic/my-classes',
  },
  {
    key: 'exams',
    label: 'Examinations',
    shortLabel: 'Exams',
    path: '/teacher/exams',
    icon: 'exams',
    available: true,
    description: 'Create, schedule, configure, and monitor course examinations.',
    endpoint: '/exams/my-assigned',
  },
  {
    key: 'question-bank',
    label: 'Question bank',
    shortLabel: 'Question Bank',
    path: '/teacher/question-bank',
    icon: 'question-bank',
    available: true,
    description: 'Curated question repository, batch CSV/JSON import/export, and diagram management.',
    endpoint: '/question-bank',
  },
  {
    key: 'grading',
    label: 'Grading & submissions',
    shortLabel: 'Grading',
    path: '/teacher/grading',
    icon: 'grading',
    available: true,
    description: 'Candidate submission evaluation, manual grading, and score finalization.',
    endpoint: '/exams/my-assigned',
  },
  {
    key: 'analytics',
    label: 'Performance analytics',
    shortLabel: 'Analytics',
    path: '/teacher/analytics',
    icon: 'analytics',
    available: true,
    description: 'Cohort distributions, pass rates, item difficulty analysis, and telemetry statistics.',
    endpoint: '/exams/my-assigned',
  },
  {
    key: 'notifications',
    label: 'Notifications',
    shortLabel: 'Notifications',
    path: '/teacher/notifications',
    icon: 'notifications',
    available: true,
    description: 'System alerts, examination events, and administrative announcements.',
    endpoint: '/notifications',
  },
  {
    key: 'settings',
    label: 'Account settings',
    shortLabel: 'Settings',
    path: '/teacher/settings',
    icon: 'settings',
    available: true,
    description: 'Authentication credentials, password security, and active session management.',
    endpoint: '/auth/me',
  },
];

export function getTeacherSection(key?: string): TeacherSection | undefined {
  if (!key) return undefined;
  return teacherSections.find((item) => item.key === key);
}
