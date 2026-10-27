import { useQuery } from '@tanstack/react-query';
import type { ApiSuccess } from '@exam-system/shared';
import { Link, useParams } from 'react-router-dom';
import { AdminModuleIcon } from '../../components/admin/AdminFeatureCard';
import { ContentState } from '../../components/ui/ContentState';
import { apiClient } from '../../lib/axios';
import { adminSections } from './adminNavigation';

interface PendingApplicant {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

function formattedDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Date unavailable'
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
}

export default function AdminSectionPage() {
  const { section: sectionParam } = useParams();
  const section = adminSections.find((item) => item.key === sectionParam);
  const applications = useQuery({
    queryKey: ['admin', 'pending-applications'],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<{ items: PendingApplicant[] }>>(
        '/users/students/pending',
      );
      return data.data.items;
    },
    enabled: section?.key === 'applications',
  });

  if (!section) {
    return (
      <ContentState
        kind="unavailable"
        title="This admin page was not found"
        message="Choose an area from the administration navigation."
      >
        <Link className="admin-text-link" to="/admin">Return to overview</Link>
      </ContentState>
    );
  }

  return (
    <>
      <section className="admin-page-intro" aria-labelledby="admin-section-title">
        <span className="admin-page-intro__eyebrow">Administration</span>
        <h2 id="admin-section-title">{section.label}</h2>
        <p>{section.description}</p>
      </section>

      <section className="admin-panel admin-section-panel">
        <div className="admin-panel__heading">
          <div className="admin-section-heading">
            <span className="admin-feature-card__icon">
              <AdminModuleIcon name={section.icon} />
            </span>
            <div>
              <h2>{section.label}</h2>
              <p>
                {section.available
                  ? 'Pending student applications from the account service.'
                  : 'This area is shown for navigation, but its data service is not available yet.'}
              </p>
            </div>
          </div>
          <span
            className={`admin-feature-card__status ${
              section.available
                ? 'admin-feature-card__status--available'
                : 'admin-feature-card__status--unavailable'
            }`}
          >
            <span className="status-dot" aria-hidden="true" />
            {section.available ? 'Connected' : 'Not connected'}
          </span>
        </div>

        {!section.available && (
          <ContentState
            kind="unavailable"
            title={`${section.label} is not available yet`}
            message="There is no backend endpoint for this module yet. No sample data or actions are shown."
          />
        )}

        {section.key === 'applications' && applications.isPending && (
          <ContentState
            kind="loading"
            title="Loading applications"
            message="Fetching the latest pending applications."
          />
        )}
        {section.key === 'applications' && applications.isError && (
          <ContentState
            kind="error"
            title="Could not load applications"
            message="Check your connection and administrator session, then try again."
            onRetry={() => void applications.refetch()}
          />
        )}
        {section.key === 'applications' && applications.isSuccess && applications.data.length === 0 && (
          <ContentState
            kind="empty"
            title="No pending applications"
            message="There are currently no student applications waiting for review."
          />
        )}
        {section.key === 'applications' && applications.isSuccess && applications.data.length > 0 && (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <caption className="admin-table__caption">
                Pending student applications
              </caption>
              <thead>
                <tr>
                  <th scope="col">Applicant</th>
                  <th scope="col">University email</th>
                  <th scope="col">Applied</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {applications.data.map((applicant) => (
                  <tr key={applicant.id}>
                    <td className="admin-table__primary">{applicant.name}</td>
                    <td>{applicant.email}</td>
                    <td>{formattedDate(applicant.createdAt)}</td>
                    <td>
                      <span className="admin-status-pill">
                        <span className="status-dot" aria-hidden="true" />
                        Pending review
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="admin-table__note">
              This view is read-only. Application decisions are not part of this phase.
            </p>
          </div>
        )}
      </section>
    </>
  );
}
