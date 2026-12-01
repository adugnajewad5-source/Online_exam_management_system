export interface StudentSection {
  key: string;
  label: string;
  shortLabel: string;
  path: string;
  icon:
    | 'overview'
    | 'profile'
    | 'courses'
    | 'exams'
    | 'results'
    | 'history'
    | 'result-slips'
    | 'notifications'
    | 'settings';
  description: string;
  available: boolean;
  endpoint?: string;
}

export const studentSections: StudentSection[] = [
  {
    key: 'profile',
    label: 'My profile',
    shortLabel: 'My Profile',
    path: '/student/profile',
    icon: 'profile',
    available: true,
    description: 'Student identification (FID), contact email, and institutional enrollment standing.',
    endpoint: '/auth/me',
  },
  {
    key: 'courses',
    label: 'My enrolled courses',
    shortLabel: 'My Courses',
    path: '/student/courses',
    icon: 'courses',
    available: true,
    description: 'Active course registrations, instructor details, credit hours, and section schedules.',
    endpoint: '/academic/my-enrollments',
  },
  {
    key: 'exams',
    label: 'Examinations',
    shortLabel: 'Exams',
    path: '/student/exams',
    icon: 'exams',
    available: true,
    description: 'Scheduled, active, and upcoming examinations with secure exam-sitting access.',
    endpoint: '/exams/student/my-exams',
  },
  {
    key: 'results',
    label: 'Grades & results',
    shortLabel: 'Grades & Results',
    path: '/student/results',
    icon: 'results',
    available: true,
    description: 'Published marks, percentage scores, letter grades, and official performance records.',
    endpoint: '/exams/student/my-results',
  },
  {
    key: 'history',
    label: 'Academic history',
    shortLabel: 'Academic History',
    path: '/student/history',
    icon: 'history',
    available: true,
    description: 'Cumulative multi-term transcript, semester grade summaries, and academic progression.',
    endpoint: '/academic/my-history',
  },
  {
    key: 'result-slips',
    label: 'Result slips',
    shortLabel: 'Result Slips',
    path: '/student/result-slips',
    icon: 'result-slips',
    available: true,
    description: 'Official printable institutional result slips and individual exam transcripts.',
    endpoint: '/exams/student/my-results',
  },
  {
    key: 'notifications',
    label: 'Notifications',
    shortLabel: 'Notifications',
    path: '/student/notifications',
    icon: 'notifications',
    available: true,
    description: 'Published result announcements, exam schedules, and institutional notices.',
    endpoint: '/notifications',
  },
  {
    key: 'settings',
    label: 'Account settings',
    shortLabel: 'Settings',
    path: '/student/settings',
    icon: 'settings',
    available: true,
    description: 'Account credentials, password change, and security settings.',
    endpoint: '/auth/me',
  },
];

export function getStudentSection(key?: string): StudentSection | undefined {
  if (!key) return undefined;
  return studentSections.find((item) => item.key === key);
}
