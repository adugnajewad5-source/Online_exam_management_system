import { Link } from 'react-router-dom';
import type { AdminIconName, AdminSection } from '../../pages/admin/adminNavigation';

interface AdminFeatureCardProps {
  section: AdminSection;
  detail: string;
  statusLabel: string;
  tone?: 'available' | 'unavailable' | 'loading' | 'error';
}

const iconPaths: Record<AdminIconName, string> = {
  applications: 'M6 3.75h8l4 4v12.5H6z M14 3.75v4h4 M9 12h6 M9 15.5h6',
  teachers: 'M12 12a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM5 20a7 7 0 0 1 14 0 M18 5.5a3 3 0 0 1 0 5.8 M20 14a5 5 0 0 1 2 4',
  courses: 'M4 5.5 12 3l8 2.5v13L12 21l-8-2.5z M12 3v18 M4 5.5 12 8l8-2.5 M8 6.75v4',
  exams: 'M7 3.5h10v17H7z M10 7h4 M10 11h4 M10 15h4 M5 6H4v16h11v-1.5',
  grading: 'm5 12 4 4L19 6 M4 4h3 M4 20h16',
  results: 'M5 19V11 M12 19V5 M19 19v-8 M3 20h18',
};

export function AdminModuleIcon({
  name,
  className = '',
}: {
  name: AdminIconName;
  className?: string;
}) {
  return (
    <svg
      className={className}
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={iconPaths[name]} />
    </svg>
  );
}

const linkLabels: Record<AdminSection['key'], string> = {
  applications: 'View applications',
  teachers: 'View teachers',
  courses: 'View courses',
  exams: 'View exams',
  grading: 'View grading',
  results: 'View results',
  users: 'Manage users',
  'registration-portal': 'Manage portal',
  'question-bank': 'View question bank',
  'audit-logs': 'View audit logs',
};

export function AdminFeatureCard({
  section,
  detail,
  statusLabel,
  tone = section.available ? 'available' : 'unavailable',
}: AdminFeatureCardProps) {
  return (
    <Link
      className="admin-feature-card"
      to={section.path}
      aria-labelledby={`feature-${section.key}-title`}
    >
      <span className="admin-feature-card__icon">
        <AdminModuleIcon name={section.icon} />
      </span>
      <span className={`admin-feature-card__status admin-feature-card__status--${tone}`}>
        <span className="status-dot" aria-hidden="true" />
        {statusLabel}
      </span>
      <span className="admin-feature-card__title" id={`feature-${section.key}-title`}>
        {section.label}
      </span>
      <span className="admin-feature-card__description">{detail}</span>
      <span className="admin-feature-card__link">
        {section.available ? linkLabels[section.key] : 'View module status'}
        <span aria-hidden="true">→</span>
      </span>
    </Link>
  );
}
