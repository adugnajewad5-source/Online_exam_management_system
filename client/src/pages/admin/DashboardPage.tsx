import { useQuery } from '@tanstack/react-query';
import type { ApiSuccess } from '@exam-system/shared';
import { Link } from 'react-router-dom';
import { AdminFeatureCard } from '../../components/admin/AdminFeatureCard';
import { ContentState } from '../../components/ui/ContentState';
import { apiClient } from '../../lib/axios';
import { adminSections } from './adminNavigation';

interface PendingApplicant {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

export default function AdminDashboardPage() {
  const applications = useQuery({
    queryKey: ['admin', 'pending-applications'],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<{ items: PendingApplicant[] }>>(
        '/users/students/pending',
      );
      return data.data.items;
    },
  });

  const applicationDetail = applications.isPending
    ? 'Loading the current application list.'
    : applications.isError
      ? 'Application data could not be loaded.'
      : applications.data.length === 0
        ? 'No pending applications.'
        : `${applications.data.length} pending application${applications.data.length === 1 ? '' : 's'}.`;

  return (
    <>
      <section className="admin-page-intro" aria-labelledby="admin-overview-title">
        <span className="admin-page-intro__eyebrow">Workspace overview</span>
        <h2 id="admin-overview-title">Your administration workspace</h2>
        <p>
          Review the available areas below. Information appears only where a connected
          system endpoint exists.
        </p>
      </section>

      <section className="admin-feature-grid" aria-label="Administration areas">
        {adminSections.map((section) => (
          <AdminFeatureCard
            key={section.key}
            section={section}
            detail={section.key === 'applications' ? applicationDetail : section.description}
            statusLabel={
              section.key === 'applications'
                ? applications.isPending
                  ? 'Loading'
                  : applications.isError
                    ? 'Data unavailable'
                    : 'Connected'
                : 'Not connected'
            }
            tone={
              section.key === 'applications'
                ? applications.isPending
                  ? 'loading'
                  : applications.isError
                    ? 'error'
                    : 'available'
                : 'unavailable'
            }
          />
        ))}
      </section>

      <section className="admin-panel" aria-labelledby="admin-activity-title">
        <div className="admin-panel__heading">
          <div>
            <h2 id="admin-activity-title">Student applications</h2>
            <p>Current pending applications from the protected account service.</p>
          </div>
          <Link className="admin-text-link" to="/admin/applications">
            Open applications <span aria-hidden="true">→</span>
          </Link>
        </div>
        {applications.isPending && (
          <ContentState
            kind="loading"
            title="Loading applications"
            message="Fetching the latest pending applications."
          />
        )}
        {applications.isError && (
          <ContentState
            kind="error"
            title="Applications are unavailable"
            message="The protected application endpoint did not return data."
            onRetry={() => void applications.refetch()}
          />
        )}
        {applications.isSuccess && applications.data.length === 0 && (
          <ContentState
            kind="empty"
            title="No pending applications"
            message="There are no student applications waiting for review."
          />
        )}
        {applications.isSuccess && applications.data.length > 0 && (
          <div className="admin-application-summary">
            <span className="admin-application-summary__count">{applications.data.length}</span>
            <span>
              Pending application{applications.data.length === 1 ? '' : 's'} are ready to review.
            </span>
          </div>
        )}
      </section>
    </>
  );
}
