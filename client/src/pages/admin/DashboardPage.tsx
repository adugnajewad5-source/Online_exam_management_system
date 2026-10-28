import { useQuery } from '@tanstack/react-query';
import type { ApiSuccess, TeacherSummaryDto } from '@exam-system/shared';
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

  const teachers = useQuery({
    queryKey: ['admin', 'teachers'],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<{ items: TeacherSummaryDto[] }>>(
        '/users/teachers',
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

  const teacherDetail = teachers.isPending
    ? 'Loading the teacher directory.'
    : teachers.isError
      ? 'Teacher data could not be loaded.'
      : teachers.data.length === 0
        ? 'No teachers registered.'
        : `${teachers.data.length} registered teacher${teachers.data.length === 1 ? '' : 's'}.`;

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
        {adminSections.map((section) => {
          const detail =
            section.key === 'applications'
              ? applicationDetail
              : section.key === 'teachers'
                ? teacherDetail
                : section.description;

          const statusLabel =
            section.key === 'applications'
              ? applications.isPending
                ? 'Loading'
                : applications.isError
                  ? 'Data unavailable'
                  : 'Connected'
              : section.key === 'teachers'
                ? teachers.isPending
                  ? 'Loading'
                  : teachers.isError
                    ? 'Data unavailable'
                    : 'Connected'
                : 'Not connected';

          const tone =
            section.key === 'applications'
              ? applications.isPending
                ? 'loading'
                : applications.isError
                  ? 'error'
                  : 'available'
              : section.key === 'teachers'
                ? teachers.isPending
                  ? 'loading'
                  : teachers.isError
                    ? 'error'
                    : 'available'
                : 'unavailable';

          return (
            <AdminFeatureCard
              key={section.key}
              section={section}
              detail={detail}
              statusLabel={statusLabel}
              tone={tone}
            />
          );
        })}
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
