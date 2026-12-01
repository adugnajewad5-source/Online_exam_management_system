import { useState, useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  EnrollmentStatus,
  type ClassDto,
  type EnrollmentDto,
  type ApiSuccess,
} from '@exam-system/shared';
import { apiClient } from '../../lib/axios';
import { ContentState } from '../../components/ui/ContentState';
import { UserAvatar } from '../../components/auth/UserAvatar';
import {
  calculateRosterMetrics,
  filterRoster,
  formatRosterDate,
  getRosterErrorMessage,
  getRosterStatusBadgeClass,
  getRosterStatusLabel,
} from './classRoster.utils';

interface ClassRosterModalProps {
  isOpen: boolean;
  classSection: ClassDto | null;
  onClose: () => void;
}

export function ClassRosterModal({
  isOpen,
  classSection,
  onClose,
}: ClassRosterModalProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  // Reset filters when a new class section is opened
  useEffect(() => {
    if (isOpen) {
      setSearchQuery('');
      setStatusFilter('all');
    }
  }, [isOpen, classSection?.id]);

  // Keyboard accessibility: Escape key closes modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const classId = classSection?.id;

  const rosterQuery = useQuery({
    queryKey: ['teacher', 'classes', classId, 'roster'],
    queryFn: async () => {
      if (!classId) return [];
      const { data } = await apiClient.get<ApiSuccess<{ items: EnrollmentDto[] }>>(
        `/academic/my-classes/${classId}/roster`,
      );
      return data.data.items;
    },
    enabled: Boolean(isOpen && classId),
  });

  const allRoster = useMemo(() => rosterQuery.data ?? [], [rosterQuery.data]);
  const metrics = useMemo(() => calculateRosterMetrics(allRoster), [allRoster]);
  const filteredRoster = useMemo(
    () => filterRoster(allRoster, searchQuery, statusFilter),
    [allRoster, searchQuery, statusFilter],
  );

  const errorMessage = rosterQuery.error
    ? getRosterErrorMessage(rosterQuery.error)
    : 'Unable to load class roster.';

  if (!isOpen || !classSection) {
    return null;
  }

  const courseCode = classSection.course?.code ?? 'Course';
  const courseTitle = classSection.course?.title ?? 'Class Section Roster';
  const sectionCode = classSection.sectionCode;
  const termName = classSection.term?.name ?? classSection.term?.code ?? 'Academic Term';
  const capacity = classSection.capacity;
  const enrolledCount = classSection.enrolledCount ?? metrics.enrolled;

  return (
    <div
      className="teacher-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="class-roster-title"
    >
      <div className="teacher-modal teacher-modal--lg">
        {/* Modal Header */}
        <div className="teacher-modal__header">
          <div>
            <div className="teacher-modal__eyebrow">
              {courseCode} · Section {sectionCode}
            </div>
            <h2 id="class-roster-title" className="teacher-modal__title">
              {courseTitle}
            </h2>
          </div>
          <button
            type="button"
            className="teacher-modal__close-btn"
            onClick={onClose}
            aria-label="Close roster modal"
          >
            ✕
          </button>
        </div>

        {/* Modal Body */}
        <div className="teacher-modal__body">
          {/* Class Section Info Card */}
          <div className="teacher-roster-info-card">
            <div className="teacher-roster-info-card__grid">
              <div>
                <span className="teacher-roster-info-card__label">Academic Term</span>
                <div className="teacher-roster-info-card__value">
                  {termName}
                  {classSection.term?.isCurrent && (
                    <span className="teacher-current-badge" style={{ marginLeft: '6px' }}>
                      Current
                    </span>
                  )}
                </div>
              </div>
              <div>
                <span className="teacher-roster-info-card__label">Department</span>
                <div className="teacher-roster-info-card__value">
                  {classSection.course?.department ?? 'General Studies'}
                </div>
              </div>
              <div>
                <span className="teacher-roster-info-card__label">Section Capacity</span>
                <div className="teacher-roster-info-card__value">
                  <strong>{enrolledCount}</strong> / {capacity} seats occupied
                </div>
              </div>
              <div>
                <span className="teacher-roster-info-card__label">Section Status</span>
                <div className="teacher-roster-info-card__value">
                  <span
                    className={`teacher-status-pill teacher-status-pill--${classSection.status}`}
                  >
                    <span className="status-dot" aria-hidden="true" />
                    {classSection.status === 'active' ? 'Active' : 'Archived'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Roster Metrics Summary */}
          <div className="teacher-roster-metrics">
            <div className="teacher-roster-metric-item">
              <span className="teacher-roster-metric-item__count">{metrics.total}</span>
              <span className="teacher-roster-metric-item__label">Total Records</span>
            </div>
            <div className="teacher-roster-metric-item teacher-roster-metric-item--active">
              <span className="teacher-roster-metric-item__count">{metrics.enrolled}</span>
              <span className="teacher-roster-metric-item__label">Active Enrolled</span>
            </div>
            <div className="teacher-roster-metric-item teacher-roster-metric-item--withdrawn">
              <span className="teacher-roster-metric-item__count">{metrics.withdrawn}</span>
              <span className="teacher-roster-metric-item__label">Withdrawn</span>
            </div>
            <div className="teacher-roster-metric-item teacher-roster-metric-item--completed">
              <span className="teacher-roster-metric-item__count">{metrics.completed}</span>
              <span className="teacher-roster-metric-item__label">Completed</span>
            </div>
          </div>

          {/* Roster Filter Toolbar */}
          <div className="teacher-roster-toolbar" role="region" aria-label="Roster filters">
            <div className="teacher-roster-toolbar__search">
              <label htmlFor="teacher-roster-search" className="sr-only">
                Search enrolled students
              </label>
              <input
                id="teacher-roster-search"
                type="search"
                className="teacher-search-input"
                placeholder="Search by student FID, name, or email…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <div className="teacher-roster-toolbar__filter">
              <label htmlFor="teacher-roster-status-filter" className="sr-only">
                Filter by status
              </label>
              <select
                id="teacher-roster-status-filter"
                className="teacher-filter-select"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="all">All Statuses ({metrics.total})</option>
                <option value={EnrollmentStatus.ENROLLED}>
                  Active Enrolled ({metrics.enrolled})
                </option>
                <option value={EnrollmentStatus.WITHDRAWN}>
                  Withdrawn ({metrics.withdrawn})
                </option>
                <option value={EnrollmentStatus.COMPLETED}>
                  Completed ({metrics.completed})
                </option>
              </select>
            </div>
          </div>

          {/* States Handling */}
          {rosterQuery.isPending && (
            <ContentState
              kind="loading"
              title="Loading student roster"
              message="Fetching enrollment records and student identification for this section."
            />
          )}

          {rosterQuery.isError && (
            <ContentState
              kind="error"
              title="Could not load roster"
              message={errorMessage}
              onRetry={() => void rosterQuery.refetch()}
              actionLabel="Retry"
            />
          )}

          {rosterQuery.isSuccess && allRoster.length === 0 && (
            <ContentState
              kind="empty"
              title="No students enrolled yet"
              message="There are currently no students enrolled in this class section. Student enrollments are administered by academic administrators."
            />
          )}

          {rosterQuery.isSuccess && allRoster.length > 0 && filteredRoster.length === 0 && (
            <ContentState
              kind="empty"
              title="No matching students found"
              message="No enrolled students match your search query or status filter. Try clearing or modifying your filter."
            />
          )}

          {/* Roster Data Table */}
          {rosterQuery.isSuccess && filteredRoster.length > 0 && (
            <div className="teacher-table-wrap">
              <table className="teacher-table">
                <caption className="teacher-table__caption">
                  Student Enrollment Roster ({filteredRoster.length} of {allRoster.length} shown)
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Institutional FID</th>
                    <th scope="col">Student Name</th>
                    <th scope="col">Contact Email</th>
                    <th scope="col">Enrollment Date</th>
                    <th scope="col">Enrollment Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRoster.map((item) => {
                    const student = item.student;
                    const fid = student?.studentFid;
                    const name = student?.name ?? 'Student Name Unavailable';
                    const email = student?.email ?? '—';
                    const statusClass = getRosterStatusBadgeClass(item.status);
                    const statusLabel = getRosterStatusLabel(item.status);

                    return (
                      <tr key={item.id}>
                        <td>
                          {fid ? (
                            <span className="teacher-fid-badge">{fid}</span>
                          ) : (
                            <span className="teacher-fid-badge teacher-fid-badge--pending">
                              Pending FID
                            </span>
                          )}
                        </td>
                        <td className="teacher-table__primary">
                          <div className="teacher-user-cell">
                            <UserAvatar
                              photoUrl={student?.profilePhoto?.url}
                              name={name}
                              fallbackInitial="S"
                              size="sm"
                              decorative
                            />
                            <span>{name}</span>
                          </div>
                        </td>
                        <td>
                          {email !== '—' ? (
                            <a
                              href={`mailto:${email}`}
                              className="teacher-email-link"
                              title={`Send email to ${name}`}
                            >
                              {email}
                            </a>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td>{formatRosterDate(item.enrolledAt)}</td>
                        <td>
                          <span className={statusClass}>
                            <span className="status-dot" aria-hidden="true" />
                            {statusLabel}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="teacher-modal__footer">
          <div className="teacher-modal__footer-meta">
            {metrics.enrolled} active student{metrics.enrolled === 1 ? '' : 's'} enrolled
          </div>
          <button
            type="button"
            className="teacher-btn-secondary"
            onClick={onClose}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

