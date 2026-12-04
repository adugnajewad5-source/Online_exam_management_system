import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ApiSuccess, TeacherSummaryDto } from '@exam-system/shared';
import { ContentState } from '../../../components/ui/ContentState';
import { UserAvatar } from '../../../components/auth/UserAvatar';
import { apiClient } from '../../../lib/axios';
import { CreateTeacherModal } from './CreateTeacherModal';
import { TeacherStatusModal } from './TeacherStatusModal';
import {
  AdminPasswordResetModal,
  type PasswordResetTargetUser,
} from '../users/AdminPasswordResetModal';
import {
  filterTeachers,
  formatTeacherDate,
  getStatusBadgeClass,
  getStatusLabel,
} from './teacherManagement.utils';

export function TeacherManagementSection() {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [statusTarget, setStatusTarget] = useState<TeacherSummaryDto | null>(null);
  const [resetTarget, setResetTarget] = useState<PasswordResetTargetUser | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const teachersQuery = useQuery({
    queryKey: ['admin', 'teachers'],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<{ items: TeacherSummaryDto[] }>>(
        '/users/teachers',
      );
      return data.data.items;
    },
  });

  const allTeachers = teachersQuery.data ?? [];
  const filteredTeachers = filterTeachers(allTeachers, searchQuery, statusFilter);

  return (
    <>
      <div className="admin-toolbar" role="region" aria-label="Teacher directory controls">
        <div className="admin-toolbar__filters">
          <label htmlFor="teacher-search" className="sr-only">
            Search teachers
          </label>
          <input
            id="teacher-search"
            type="search"
            className="admin-search-input"
            placeholder="Search by name or email…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />

          <label htmlFor="status-filter" className="sr-only">
            Filter by status
          </label>
          <select
            id="status-filter"
            className="admin-select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="locked">Locked</option>
            <option value="deactivated">Deactivated</option>
          </select>
        </div>

        <button
          type="button"
          className="admin-btn-primary"
          onClick={() => setIsCreateOpen(true)}
        >
          + Add Teacher
        </button>
      </div>

      {feedback && (
        <div
          className={`admin-feedback-banner admin-feedback-banner--${feedback.type}`}
          role={feedback.type === 'error' ? 'alert' : 'status'}
          style={{ marginTop: '16px' }}
        >
          <span>{feedback.message}</span>
          <button
            type="button"
            className="admin-feedback-banner__close"
            aria-label="Dismiss notification"
            onClick={() => setFeedback(null)}
          >
            ×
          </button>
        </div>
      )}

      {teachersQuery.isPending && (
        <ContentState
          kind="loading"
          title="Loading teachers"
          message="Fetching the teacher directory from the account service."
        />
      )}

      {teachersQuery.isError && (
        <ContentState
          kind="error"
          title="Could not load teachers"
          message="Check your connection and administrator session, then try again."
          onRetry={() => void teachersQuery.refetch()}
        />
      )}

      {teachersQuery.isSuccess && allTeachers.length === 0 && (
        <ContentState
          kind="empty"
          title="No teachers registered"
          message="There are currently no teacher accounts. Use '+ Add Teacher' above to create the first account."
        />
      )}

      {teachersQuery.isSuccess && allTeachers.length > 0 && filteredTeachers.length === 0 && (
        <ContentState
          kind="empty"
          title="No matching teachers found"
          message="No teacher accounts matched your search and filter criteria. Try adjusting your query."
        />
      )}

      {teachersQuery.isSuccess && filteredTeachers.length > 0 && (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <caption className="admin-table__caption">
              Registered teachers and assigned class statistics ({filteredTeachers.length} shown)
            </caption>
            <thead>
              <tr>
                <th scope="col">Teacher</th>
                <th scope="col">University Email</th>
                <th scope="col">Assigned Classes</th>
                <th scope="col">Status</th>
                <th scope="col">Created</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredTeachers.map((teacher) => (
                <tr key={teacher.id}>
                  <td className="admin-table__primary">
                    <div className="admin-user-cell">
                      <UserAvatar
                        photoUrl={teacher.profilePhoto?.url}
                        name={teacher.name}
                        fallbackInitial="T"
                        size="sm"
                        decorative
                      />
                      <span>{teacher.name}</span>
                    </div>
                  </td>
                  <td>{teacher.email}</td>
                  <td>
                    <span className="admin-table__badge">
                      {teacher.assignedClassCount}{' '}
                      {teacher.assignedClassCount === 1 ? 'class' : 'classes'}
                    </span>
                  </td>
                  <td>
                    <span className={getStatusBadgeClass(teacher.status)}>
                      <span className="status-dot" aria-hidden="true" />
                      {getStatusLabel(teacher.status)}
                    </span>
                  </td>
                  <td>{formatTeacherDate(teacher.createdAt)}</td>
                  <td>
                    <div className="admin-table__actions">
                      <button
                        type="button"
                        className="admin-btn-action admin-btn-action--status"
                        onClick={() => setStatusTarget(teacher)}
                        aria-label={`Change status for ${teacher.name}`}
                      >
                        Change Status
                      </button>
                      <button
                        type="button"
                        className="admin-btn-action admin-btn-action--edit"
                        disabled={teacher.status !== 'active'}
                        onClick={() => {
                          setFeedback(null);
                          setResetTarget({
                            id: teacher.id,
                            name: teacher.name,
                            email: teacher.email,
                            role: 'teacher',
                            status: teacher.status,
                          });
                        }}
                        aria-label={`Reset password for ${teacher.name}`}
                      >
                        Reset Password
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <CreateTeacherModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        onSuccess={(teacherName) => {
          setFeedback({
            type: 'success',
            message: `Teacher account for "${teacherName}" was successfully created.`,
          });
        }}
      />

      <TeacherStatusModal
        teacher={statusTarget}
        isOpen={Boolean(statusTarget)}
        onClose={() => setStatusTarget(null)}
        onSuccess={(teacherName, newStatus) => {
          setFeedback({
            type: 'success',
            message: `Status for "${teacherName}" updated to ${getStatusLabel(newStatus)}.`,
          });
        }}
      />

      <AdminPasswordResetModal
        target={resetTarget}
        isOpen={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        onSuccess={(message) => {
          setFeedback({
            type: 'success',
            message,
          });
        }}
      />
    </>
  );
}
