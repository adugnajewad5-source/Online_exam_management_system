import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { ApiSuccess, TeacherSummaryDto } from '@exam-system/shared';
import { ContentState } from '../../../components/ui/ContentState';
import { UserAvatar } from '../../../components/auth/UserAvatar';
import { apiClient } from '../../../lib/axios';
import { fetchAdminStudents } from '../../../lib/passwordResetApi';
import {
  filterTeachers,
  formatTeacherDate,
  getStatusBadgeClass,
  getStatusLabel,
} from '../teachers/teacherManagement.utils';
import {
  AdminPasswordResetModal,
  type PasswordResetTargetUser,
} from './AdminPasswordResetModal';
import { filterStudentsByQuery } from './userManagement.utils';

type UserTab = 'students' | 'teachers';

export function UserManagementSection() {
  const [activeTab, setActiveTab] = useState<UserTab>('students');
  const [studentSearch, setStudentSearch] = useState('');
  const [studentStatusFilter, setStudentStatusFilter] = useState('all');
  const [teacherSearch, setTeacherSearch] = useState('');
  const [teacherStatusFilter, setTeacherStatusFilter] = useState('all');
  const [resetTarget, setResetTarget] = useState<PasswordResetTargetUser | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const studentsQuery = useQuery({
    queryKey: ['admin', 'users', 'students'],
    queryFn: () => fetchAdminStudents({}),
  });

  const teachersQuery = useQuery({
    queryKey: ['admin', 'teachers'],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<{ items: TeacherSummaryDto[] }>>(
        '/users/teachers',
      );
      return data.data.items;
    },
    enabled: activeTab === 'teachers',
  });

  const allStudents = studentsQuery.data ?? [];
  const filteredStudents = filterStudentsByQuery(
    allStudents,
    studentSearch,
    studentStatusFilter,
  );

  const allTeachers = teachersQuery.data ?? [];
  const filteredTeachers = filterTeachers(allTeachers, teacherSearch, teacherStatusFilter);

  return (
    <>
      <div
        className="admin-toolbar"
        role="tablist"
        aria-label="Account role tabs"
        style={{ marginBottom: '16px' }}
      >
        <div className="admin-toolbar__filters" style={{ gap: '8px' }}>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'students'}
            className={`admin-btn-action ${
              activeTab === 'students' ? 'admin-btn-action--status' : 'admin-btn-action--edit'
            }`}
            onClick={() => {
              setActiveTab('students');
              setFeedback(null);
            }}
          >
            Students ({allStudents.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'teachers'}
            className={`admin-btn-action ${
              activeTab === 'teachers' ? 'admin-btn-action--status' : 'admin-btn-action--edit'
            }`}
            onClick={() => {
              setActiveTab('teachers');
              setFeedback(null);
            }}
          >
            Teachers
          </button>
        </div>

        <Link className="admin-text-link" to="/admin/teachers">
          Manage teacher directory →
        </Link>
      </div>

      {feedback && (
        <div
          className={`admin-feedback-banner admin-feedback-banner--${feedback.type}`}
          role={feedback.type === 'error' ? 'alert' : 'status'}
          style={{ marginBottom: '16px' }}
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

      {activeTab === 'students' && (
        <>
          <div className="admin-toolbar" role="region" aria-label="Student password recovery search">
            <div className="admin-toolbar__filters">
              <label htmlFor="student-user-search" className="sr-only">
                Search students by full name, email, or Student FID
              </label>
              <input
                id="student-user-search"
                type="search"
                className="admin-search-input"
                placeholder="Search by full name, email, or Student FID…"
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
              />

              <label htmlFor="student-status-filter" className="sr-only">
                Filter students by account status
              </label>
              <select
                id="student-status-filter"
                className="admin-select"
                value={studentStatusFilter}
                onChange={(e) => setStudentStatusFilter(e.target.value)}
              >
                <option value="all">All statuses</option>
                <option value="active">Active</option>
                <option value="locked">Locked</option>
                <option value="deactivated">Deactivated</option>
              </select>
            </div>
          </div>

          {studentsQuery.isPending && (
            <ContentState
              kind="loading"
              title="Loading student accounts"
              message="Fetching approved student accounts for verification and recovery."
            />
          )}

          {studentsQuery.isError && (
            <ContentState
              kind="error"
              title="Could not load student accounts"
              message="Check your connection and administrator session, then try again."
              onRetry={() => void studentsQuery.refetch()}
            />
          )}

          {studentsQuery.isSuccess && allStudents.length === 0 && (
            <ContentState
              kind="empty"
              title="No approved students found"
              message="Approved student accounts will appear here once applications are approved."
            />
          )}

          {studentsQuery.isSuccess && allStudents.length > 0 && filteredStudents.length === 0 && (
            <ContentState
              kind="empty"
              title="No matching students found"
              message="No student records matched your name, email, or Student FID search."
            />
          )}

          {studentsQuery.isSuccess && filteredStudents.length > 0 && (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <caption className="admin-table__caption">
                  Student account directory ({filteredStudents.length} shown)
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Student</th>
                    <th scope="col">Email</th>
                    <th scope="col">Student FID</th>
                    <th scope="col">Account Status</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredStudents.map((student) => {
                    const isActive = student.status === 'active';
                    return (
                      <tr key={student.id}>
                        <td className="admin-table__primary">
                          <div className="admin-user-cell">
                            <UserAvatar
                              photoUrl={student.profilePhoto?.url}
                              name={student.name}
                              fallbackInitial="S"
                              size="sm"
                              decorative
                            />
                            <span>{student.name}</span>
                          </div>
                        </td>
                        <td>{student.email}</td>
                        <td>{student.studentFid || '—'}</td>
                        <td>
                          <span className={getStatusBadgeClass(student.status)}>
                            <span className="status-dot" aria-hidden="true" />
                            {getStatusLabel(student.status)}
                          </span>
                        </td>
                        <td>
                          <div className="admin-table__actions">
                            <button
                              type="button"
                              className="admin-btn-action admin-btn-action--status"
                              disabled={!isActive}
                              title={
                                isActive
                                  ? `Send password reset link to ${student.name}`
                                  : 'Only active accounts can reset passwords'
                              }
                              aria-label={`Reset password for ${student.name}`}
                              onClick={() => {
                                setFeedback(null);
                                setResetTarget({
                                  id: student.id,
                                  name: student.name,
                                  email: student.email,
                                  role: 'student',
                                  status: student.status,
                                  studentFid: student.studentFid,
                                });
                              }}
                            >
                              Reset Password
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {activeTab === 'teachers' && (
        <>
          <div className="admin-toolbar" role="region" aria-label="Teacher password recovery search">
            <div className="admin-toolbar__filters">
              <label htmlFor="user-mgmt-teacher-search" className="sr-only">
                Search teachers by name or email
              </label>
              <input
                id="user-mgmt-teacher-search"
                type="search"
                className="admin-search-input"
                placeholder="Search by teacher name or email…"
                value={teacherSearch}
                onChange={(e) => setTeacherSearch(e.target.value)}
              />

              <label htmlFor="user-mgmt-teacher-status" className="sr-only">
                Filter teachers by account status
              </label>
              <select
                id="user-mgmt-teacher-status"
                className="admin-select"
                value={teacherStatusFilter}
                onChange={(e) => setTeacherStatusFilter(e.target.value)}
              >
                <option value="all">All statuses</option>
                <option value="active">Active</option>
                <option value="locked">Locked</option>
                <option value="deactivated">Deactivated</option>
              </select>
            </div>
          </div>

          {teachersQuery.isPending && (
            <ContentState
              kind="loading"
              title="Loading teacher accounts"
              message="Fetching teacher accounts for password recovery."
            />
          )}

          {teachersQuery.isError && (
            <ContentState
              kind="error"
              title="Could not load teacher accounts"
              message="Check your connection and administrator session, then try again."
              onRetry={() => void teachersQuery.refetch()}
            />
          )}

          {teachersQuery.isSuccess && allTeachers.length === 0 && (
            <ContentState
              kind="empty"
              title="No teacher accounts found"
              message="Add teachers in the Teachers section to manage their accounts."
            />
          )}

          {teachersQuery.isSuccess && allTeachers.length > 0 && filteredTeachers.length === 0 && (
            <ContentState
              kind="empty"
              title="No matching teachers found"
              message="No teacher records matched your search and status criteria."
            />
          )}

          {teachersQuery.isSuccess && filteredTeachers.length > 0 && (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <caption className="admin-table__caption">
                  Teacher password recovery directory ({filteredTeachers.length} shown)
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Teacher</th>
                    <th scope="col">Email</th>
                    <th scope="col">Assigned Classes</th>
                    <th scope="col">Account Status</th>
                    <th scope="col">Created</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTeachers.map((teacher) => {
                    const isActive = teacher.status === 'active';
                    return (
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
                              disabled={!isActive}
                              title={
                                isActive
                                  ? `Send password reset link to ${teacher.name}`
                                  : 'Only active accounts can reset passwords'
                              }
                              aria-label={`Reset password for ${teacher.name}`}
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
                            >
                              Reset Password
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      <AdminPasswordResetModal
        target={resetTarget}
        isOpen={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        onSuccess={(message) => {
          setFeedback({ type: 'success', message });
        }}
      />
    </>
  );
}
