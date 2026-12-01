import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type {
  ClassDto,
  AcademicTermDto,
  CourseDto,
  ApiSuccess,
} from '@exam-system/shared';
import { ContentState } from '../../../../components/ui/ContentState';
import { apiClient } from '../../../../lib/axios';
import { CreateSectionModal } from './CreateSectionModal';
import { EditSectionModal } from './EditSectionModal';
import {
  filterClassSections,
  getAcademicStatusBadgeClass,
  getAcademicStatusLabel,
} from '../academicManagement.utils';

export function SectionsTab() {
  const [searchQuery, setSearchQuery] = useState('');
  const [termFilter, setTermFilter] = useState('all');
  const [courseFilter, setCourseFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<ClassDto | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const classesQuery = useQuery({
    queryKey: ['admin', 'classes'],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<{ items: ClassDto[] }>>(
        '/academic/classes',
      );
      return data.data.items;
    },
  });

  const termsQuery = useQuery({
    queryKey: ['admin', 'terms'],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<{ items: AcademicTermDto[] }>>(
        '/academic/terms',
      );
      return data.data.items;
    },
  });

  const coursesQuery = useQuery({
    queryKey: ['admin', 'courses'],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<{ items: CourseDto[] }>>(
        '/academic/courses',
      );
      return data.data.items;
    },
  });

  const allClasses = classesQuery.data ?? [];
  const terms = termsQuery.data ?? [];
  const courses = coursesQuery.data ?? [];

  const filteredSections = filterClassSections(
    allClasses,
    searchQuery,
    termFilter,
    courseFilter,
    statusFilter,
  );

  return (
    <>
      <div className="admin-toolbar" role="region" aria-label="Class section controls">
        <div className="admin-toolbar__filters">
          <label htmlFor="section-search" className="sr-only">
            Search class sections
          </label>
          <input
            id="section-search"
            type="search"
            className="admin-search-input"
            placeholder="Search by course, section, instructor, or term…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />

          <label htmlFor="section-term-filter" className="sr-only">
            Filter by academic term
          </label>
          <select
            id="section-term-filter"
            className="admin-filter-select"
            value={termFilter}
            onChange={(e) => setTermFilter(e.target.value)}
          >
            <option value="all">All Academic Terms</option>
            {terms.map((term) => (
              <option key={term.id} value={term.id}>
                {term.code} – {term.name} {term.isCurrent ? '(Current)' : ''}
              </option>
            ))}
          </select>

          <label htmlFor="section-course-filter" className="sr-only">
            Filter by course
          </label>
          <select
            id="section-course-filter"
            className="admin-filter-select"
            value={courseFilter}
            onChange={(e) => setCourseFilter(e.target.value)}
          >
            <option value="all">All Courses</option>
            {courses.map((course) => (
              <option key={course.id} value={course.id}>
                {course.code} – {course.title}
              </option>
            ))}
          </select>

          <label htmlFor="section-status-filter" className="sr-only">
            Filter by status
          </label>
          <select
            id="section-status-filter"
            className="admin-filter-select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="archived">Archived</option>
          </select>
        </div>

        <button
          type="button"
          className="admin-btn admin-btn--primary"
          onClick={() => setIsCreateOpen(true)}
        >
          + Create Class Section
        </button>
      </div>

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

      {classesQuery.isPending && (
        <ContentState
          kind="loading"
          title="Loading class sections"
          message="Fetching sections from the academic service."
        />
      )}

      {classesQuery.isError && (
        <ContentState
          kind="error"
          title="Could not load class sections"
          message="Failed to load class sections. Please verify server connectivity and try again."
          onRetry={() => void classesQuery.refetch()}
        />
      )}

      {classesQuery.isSuccess && allClasses.length === 0 && (
        <ContentState
          kind="empty"
          title="No class sections scheduled"
          message="There are currently no class sections scheduled. Use '+ Create Class Section' above to schedule the first section."
        />
      )}

      {classesQuery.isSuccess && allClasses.length > 0 && filteredSections.length === 0 && (
        <ContentState
          kind="empty"
          title="No matching class sections"
          message="No class sections match the active filter criteria. Try clearing or adjusting your search or filters."
        />
      )}

      {classesQuery.isSuccess && filteredSections.length > 0 && (
        <div className="admin-table-container">
          <table className="admin-table">
            <caption className="sr-only">List of scheduled class sections</caption>
            <thead>
              <tr>
                <th scope="col">Course</th>
                <th scope="col">Academic Term</th>
                <th scope="col">Section</th>
                <th scope="col">Assigned Instructor</th>
                <th scope="col">Capacity</th>
                <th scope="col">Status</th>
                <th scope="col" className="admin-table__actions-header">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredSections.map((item) => (
                <tr key={item.id}>
                  <td>
                    {item.course ? (
                      <div>
                        <span className="admin-code-badge" style={{ marginRight: '0.5rem' }}>
                          {item.course.code}
                        </span>
                        <span style={{ fontWeight: 500 }}>{item.course.title}</span>
                      </div>
                    ) : (
                      <span className="admin-table__muted">{item.courseId}</span>
                    )}
                  </td>
                  <td>
                    {item.term ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                        <span>{item.term.name}</span>
                        {item.term.isCurrent && (
                          <span
                            className="admin-status-pill admin-status-pill--active"
                            style={{ fontSize: '0.72rem', padding: '0.15rem 0.45rem' }}
                          >
                            Current
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className="admin-table__muted">{item.termId}</span>
                    )}
                  </td>
                  <td>
                    <span
                      style={{
                        display: 'inline-block',
                        padding: '0.2rem 0.55rem',
                        fontWeight: 600,
                        fontSize: '0.85rem',
                        borderRadius: '4px',
                        backgroundColor: 'var(--color-bg-secondary, #f1f5f9)',
                        color: 'var(--color-text-primary, #1e293b)',
                        border: '1px solid var(--color-border, #cbd5e1)',
                      }}
                    >
                      {item.sectionCode}
                    </span>
                  </td>
                  <td>
                    {item.teacher ? (
                      <div>
                        <div style={{ fontWeight: 500 }}>{item.teacher.name}</div>
                        <div
                          style={{
                            fontSize: '0.8rem',
                            color: 'var(--color-text-secondary, #64748b)',
                          }}
                        >
                          {item.teacher.email}
                        </div>
                      </div>
                    ) : (
                      <span className="admin-table__muted">Unassigned</span>
                    )}
                  </td>
                  <td style={{ fontWeight: 500 }}>
                    {item.enrolledCount ?? 0} / {item.capacity}
                  </td>
                  <td>
                    <span className={getAcademicStatusBadgeClass(item.status)}>
                      {getAcademicStatusLabel(item.status)}
                    </span>
                  </td>
                  <td className="admin-table__actions">
                    <button
                      type="button"
                      className="admin-btn admin-btn--secondary admin-btn--sm"
                      onClick={() => setEditTarget(item)}
                    >
                      Edit
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <CreateSectionModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        onSuccess={(sectionCode) => {
          setFeedback({
            type: 'success',
            message: `Class section "${sectionCode}" created successfully.`,
          });
        }}
      />

      <EditSectionModal
        isOpen={Boolean(editTarget)}
        section={editTarget}
        onClose={() => setEditTarget(null)}
        onSuccess={(sectionCode) => {
          setFeedback({
            type: 'success',
            message: `Class section "${sectionCode}" updated successfully.`,
          });
        }}
      />
    </>
  );
}
