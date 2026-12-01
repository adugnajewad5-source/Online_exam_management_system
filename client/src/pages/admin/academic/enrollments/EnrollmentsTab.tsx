import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  EnrollmentStatus,
  type EnrollmentDto,
  type AcademicTermDto,
  type CourseDto,
  type ClassDto,
  type ApiSuccess,
} from '@exam-system/shared';
import { ContentState } from '../../../../components/ui/ContentState';
import { apiClient } from '../../../../lib/axios';
import { EnrollStudentModal } from './EnrollStudentModal';
import { EnrollmentStatusModal } from './EnrollmentStatusModal';
import {
  filterEnrollments,
  formatEnrollmentDate,
  getEnrollmentStatusBadgeClass,
  getEnrollmentStatusLabel,
} from './enrollmentManagement.utils';

export function EnrollmentsTab() {
  const [searchQuery, setSearchQuery] = useState('');
  const [termFilter, setTermFilter] = useState('all');
  const [courseFilter, setCourseFilter] = useState('all');
  const [classFilter, setClassFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  const [isEnrollOpen, setIsEnrollOpen] = useState(false);
  const [statusTarget, setStatusTarget] = useState<{
    enrollment: EnrollmentDto;
    targetStatus: typeof EnrollmentStatus.WITHDRAWN | typeof EnrollmentStatus.COMPLETED;
  } | null>(null);

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // 1. Fetch all enrollments
  const enrollmentsQuery = useQuery({
    queryKey: ['admin', 'enrollments'],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<{ items: EnrollmentDto[] }>>(
        '/academic/enrollments',
      );
      return data.data.items;
    },
  });

  // 2. Fetch academic terms for filtering
  const termsQuery = useQuery({
    queryKey: ['admin', 'terms'],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<{ items: AcademicTermDto[] }>>(
        '/academic/terms',
      );
      return data.data.items;
    },
  });

  // 3. Fetch courses for filtering
  const coursesQuery = useQuery({
    queryKey: ['admin', 'courses'],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<{ items: CourseDto[] }>>(
        '/academic/courses',
      );
      return data.data.items;
    },
  });

  // 4. Fetch class sections for filtering
  const classesQuery = useQuery({
    queryKey: ['admin', 'classes'],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<{ items: ClassDto[] }>>(
        '/academic/classes',
      );
      return data.data.items;
    },
  });

  const allEnrollments = enrollmentsQuery.data ?? [];
  const terms = termsQuery.data ?? [];
  const courses = coursesQuery.data ?? [];
  const classes = classesQuery.data ?? [];

  const filteredEnrollments = filterEnrollments(
    allEnrollments,
    searchQuery,
    termFilter,
    courseFilter,
    classFilter,
    statusFilter,
  );

  // Statistics
  const activeCount = allEnrollments.filter((e) => e.status === EnrollmentStatus.ENROLLED).length;
  const withdrawnCount = allEnrollments.filter((e) => e.status === EnrollmentStatus.WITHDRAWN).length;
  const completedCount = allEnrollments.filter((e) => e.status === EnrollmentStatus.COMPLETED).length;

  return (
    <>
      {/* Metric chips bar */}
      <div
        style={{
          display: 'flex',
          gap: '1rem',
          flexWrap: 'wrap',
          marginBottom: '1.25rem',
        }}
        role="region"
        aria-label="Enrollment summary metrics"
      >
        <div className="admin-status-pill admin-status-pill--active" style={{ fontSize: '0.8rem', padding: '0.4rem 0.75rem' }}>
          <strong>{activeCount}</strong> Actively Enrolled
        </div>
        <div className="admin-status-pill admin-status-pill--archived" style={{ fontSize: '0.8rem', padding: '0.4rem 0.75rem' }}>
          <strong>{completedCount}</strong> Completed
        </div>
        <div className="admin-status-pill admin-status-pill--deactivated" style={{ fontSize: '0.8rem', padding: '0.4rem 0.75rem' }}>
          <strong>{withdrawnCount}</strong> Withdrawn
        </div>
        <div className="admin-status-pill" style={{ fontSize: '0.8rem', padding: '0.4rem 0.75rem', backgroundColor: '#f1f5f9' }}>
          <strong>{allEnrollments.length}</strong> Total Records
        </div>
      </div>

      {/* Toolbar & Filters */}
      <div className="admin-toolbar" role="region" aria-label="Student enrollment controls">
        <div className="admin-toolbar__filters">
          <label htmlFor="enrollment-search" className="sr-only">
            Search student enrollments
          </label>
          <input
            id="enrollment-search"
            type="search"
            className="admin-search-input"
            placeholder="Search by student FID, name, email, course, section…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />

          <label htmlFor="enrollment-term-filter" className="sr-only">
            Filter by academic term
          </label>
          <select
            id="enrollment-term-filter"
            className="admin-filter-select"
            value={termFilter}
            onChange={(e) => setTermFilter(e.target.value)}
          >
            <option value="all">All Academic Terms</option>
            {terms.map((term) => (
              <option key={term.id} value={term.code}>
                {term.code} – {term.name} {term.isCurrent ? '(Current)' : ''}
              </option>
            ))}
          </select>

          <label htmlFor="enrollment-course-filter" className="sr-only">
            Filter by course
          </label>
          <select
            id="enrollment-course-filter"
            className="admin-filter-select"
            value={courseFilter}
            onChange={(e) => setCourseFilter(e.target.value)}
          >
            <option value="all">All Courses</option>
            {courses.map((course) => (
              <option key={course.id} value={course.code}>
                {course.code} – {course.title}
              </option>
            ))}
          </select>

          <label htmlFor="enrollment-class-filter" className="sr-only">
            Filter by section
          </label>
          <select
            id="enrollment-class-filter"
            className="admin-filter-select"
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
          >
            <option value="all">All Class Sections</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.course?.code ?? 'Course'} · Sec {c.sectionCode}
              </option>
            ))}
          </select>

          <label htmlFor="enrollment-status-filter" className="sr-only">
            Filter by enrollment status
          </label>
          <select
            id="enrollment-status-filter"
            className="admin-filter-select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">All Statuses</option>
            <option value={EnrollmentStatus.ENROLLED}>Enrolled</option>
            <option value={EnrollmentStatus.COMPLETED}>Completed</option>
            <option value={EnrollmentStatus.WITHDRAWN}>Withdrawn</option>
          </select>
        </div>

        <button
          type="button"
          className="admin-btn admin-btn--primary"
          onClick={() => setIsEnrollOpen(true)}
        >
          + Enroll Student
        </button>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`admin-alert admin-alert--${feedback.type}`}
          role="status"
          style={{ marginBottom: '1.25rem' }}
        >
          <span>{feedback.message}</span>
          <button
            type="button"
            className="admin-alert__close-btn"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss alert"
          >
            ✕
          </button>
        </div>
      )}

      {/* Loading & Error States */}
      {enrollmentsQuery.isPending && (
        <ContentState
          kind="loading"
          title="Loading student enrollments"
          message="Fetching enrollment records from the academic service."
        />
      )}

      {enrollmentsQuery.isError && (
        <ContentState
          kind="error"
          title="Could not load student enrollments"
          message="Failed to load student enrollments. Please verify server connectivity and try again."
          onRetry={() => void enrollmentsQuery.refetch()}
        />
      )}

      {/* Empty States */}
      {enrollmentsQuery.isSuccess && allEnrollments.length === 0 && (
        <ContentState
          kind="empty"
          title="No student enrollments found"
          message="No students have been enrolled into class sections yet. Use '+ Enroll Student' above to enroll an approved student."
        />
      )}

      {enrollmentsQuery.isSuccess && allEnrollments.length > 0 && filteredEnrollments.length === 0 && (
        <ContentState
          kind="empty"
          title="No matching student enrollments"
          message="No enrollment records match the selected filter criteria. Try clearing or adjusting your search or filters."
        />
      )}

      {/* Directory Table */}
      {enrollmentsQuery.isSuccess && filteredEnrollments.length > 0 && (
        <div className="admin-table-container">
          <table className="admin-table">
            <caption className="sr-only">List of student enrollments</caption>
            <thead>
              <tr>
                <th scope="col">Institutional FID</th>
                <th scope="col">Student</th>
                <th scope="col">Course</th>
                <th scope="col">Section</th>
                <th scope="col">Academic Term</th>
                <th scope="col">Status</th>
                <th scope="col">Enrolled Date</th>
                <th scope="col" className="admin-table__actions-header">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredEnrollments.map((item) => {
                const isActive = item.status === EnrollmentStatus.ENROLLED;

                return (
                  <tr key={item.id}>
                    <td>
                      {item.student?.studentFid ? (
                        <span className="admin-code-badge">
                          {item.student.studentFid}
                        </span>
                      ) : (
                        <span className="admin-table__muted">Pending FID</span>
                      )}
                    </td>
                    <td>
                      {item.student ? (
                        <div>
                          <div style={{ fontWeight: 600 }}>{item.student.name}</div>
                          <div
                            style={{
                              fontSize: '0.8rem',
                              color: 'var(--color-text-secondary, #64748b)',
                            }}
                          >
                            {item.student.email}
                          </div>
                        </div>
                      ) : (
                        <span className="admin-table__muted">{item.studentId}</span>
                      )}
                    </td>
                    <td>
                      {item.class?.courseCode ? (
                        <div>
                          <span className="admin-code-badge" style={{ marginRight: '0.4rem' }}>
                            {item.class.courseCode}
                          </span>
                          <span style={{ fontWeight: 500 }}>{item.class.courseTitle}</span>
                        </div>
                      ) : (
                        <span className="admin-table__muted">Course details unavailable</span>
                      )}
                    </td>
                    <td>
                      {item.class ? (
                        <div>
                          <span
                            style={{
                              display: 'inline-block',
                              padding: '0.15rem 0.45rem',
                              fontWeight: 600,
                              fontSize: '0.82rem',
                              borderRadius: '4px',
                              backgroundColor: 'var(--color-bg-secondary, #f1f5f9)',
                              color: 'var(--color-text-primary, #1e293b)',
                              border: '1px solid var(--color-border, #cbd5e1)',
                            }}
                          >
                            {item.class.sectionCode}
                          </span>
                          <span
                            style={{
                              marginLeft: '0.4rem',
                              fontSize: '0.78rem',
                              color: 'var(--color-text-secondary, #64748b)',
                            }}
                          >
                            ({item.class.enrolledCount}/{item.class.capacity})
                          </span>
                        </div>
                      ) : (
                        <span className="admin-table__muted">{item.classId}</span>
                      )}
                    </td>
                    <td>
                      {item.class?.termName ? (
                        <span>{item.class.termName}</span>
                      ) : (
                        <span className="admin-table__muted">{item.class?.termCode ?? '—'}</span>
                      )}
                    </td>
                    <td>
                      <span className={getEnrollmentStatusBadgeClass(item.status)}>
                        {getEnrollmentStatusLabel(item.status)}
                      </span>
                    </td>
                    <td style={{ fontSize: '0.85rem' }}>
                      {formatEnrollmentDate(item.enrolledAt)}
                    </td>
                    <td className="admin-table__actions">
                      {isActive ? (
                        <div style={{ display: 'flex', gap: '0.35rem' }}>
                          <button
                            type="button"
                            className="admin-btn admin-btn--secondary admin-btn--sm"
                            onClick={() =>
                              setStatusTarget({
                                enrollment: item,
                                targetStatus: EnrollmentStatus.WITHDRAWN,
                              })
                            }
                          >
                            Withdraw
                          </button>
                          <button
                            type="button"
                            className="admin-btn admin-btn--secondary admin-btn--sm"
                            onClick={() =>
                              setStatusTarget({
                                enrollment: item,
                                targetStatus: EnrollmentStatus.COMPLETED,
                              })
                            }
                          >
                            Complete
                          </button>
                        </div>
                      ) : (
                        <span
                          style={{
                            fontSize: '0.75rem',
                            color: 'var(--color-text-secondary, #94a3b8)',
                          }}
                        >
                          {item.status === EnrollmentStatus.WITHDRAWN
                            ? `Withdrawn on ${formatEnrollmentDate(item.withdrawnAt)}`
                            : `Completed on ${formatEnrollmentDate(item.completedAt)}`}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Enroll Student Modal */}
      <EnrollStudentModal
        isOpen={isEnrollOpen}
        onClose={() => setIsEnrollOpen(false)}
        onSuccess={(studentName, sectionCode, isReactivation) => {
          setFeedback({
            type: 'success',
            message: isReactivation
              ? `Student "${studentName}" re-enrolled into section "${sectionCode}". Existing record reactivated.`
              : `Student "${studentName}" successfully enrolled into section "${sectionCode}".`,
          });
        }}
      />

      {/* Status Transition Modal */}
      <EnrollmentStatusModal
        isOpen={Boolean(statusTarget)}
        enrollment={statusTarget?.enrollment ?? null}
        targetStatus={statusTarget?.targetStatus ?? null}
        onClose={() => setStatusTarget(null)}
        onSuccess={(studentName, statusLabel) => {
          setFeedback({
            type: 'success',
            message: `Enrollment for "${studentName}" updated to ${statusLabel}.`,
          });
        }}
      />
    </>
  );
}

