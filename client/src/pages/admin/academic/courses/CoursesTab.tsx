import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import {
  AcademicStatus,
  type CourseDto,
  type ApiSuccess,
} from '@exam-system/shared';
import { ContentState } from '../../../../components/ui/ContentState';
import { apiClient } from '../../../../lib/axios';
import { CreateCourseModal } from './CreateCourseModal';
import { EditCourseModal } from './EditCourseModal';
import {
  filterCourses,
  getAcademicStatusBadgeClass,
  getAcademicStatusLabel,
} from '../academicManagement.utils';

export function CoursesTab() {
  const queryClient = useQueryClient();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [departmentFilter, setDepartmentFilter] = useState('all');
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<CourseDto | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const coursesQuery = useQuery({
    queryKey: ['admin', 'courses'],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<{ items: CourseDto[] }>>(
        '/academic/courses',
      );
      return data.data.items;
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (course: CourseDto) => {
      const { data } = await apiClient.delete<ApiSuccess<{ id: string }>>(
        `/academic/courses/${course.id}`,
      );
      return { ...data, courseTitle: course.title, courseCode: course.code };
    },
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'courses'] });
      setFeedback({
        type: 'success',
        message: `Course "${result.courseCode} - ${result.courseTitle}" deleted successfully.`,
      });
    },
    onError: (err) => {
      if (axios.isAxiosError(err)) {
        if (err.response?.status === 409) {
          setFeedback({
            type: 'error',
            message:
              'Cannot delete this course because class sections reference it. You can edit the course and set its status to "Archived" instead.',
          });
          return;
        }
        const message =
          (err.response?.data as { error?: { message?: string } })?.error?.message ??
          'Failed to delete course.';
        setFeedback({ type: 'error', message });
        return;
      }
      setFeedback({ type: 'error', message: 'An unexpected network error occurred.' });
    },
  });

  const allCourses = coursesQuery.data ?? [];

  const uniqueDepartments = useMemo(() => {
    const items = coursesQuery.data ?? [];
    const set = new Set<string>();
    for (const course of items) {
      if (course.department) set.add(course.department);
    }
    return Array.from(set).sort();
  }, [coursesQuery.data]);

  const filteredCourses = filterCourses(
    allCourses,
    searchQuery,
    statusFilter,
    departmentFilter,
  );

  return (
    <>
      <div className="admin-toolbar" role="region" aria-label="Course catalog controls">
        <div className="admin-toolbar__filters">
          <label htmlFor="course-search" className="sr-only">
            Search courses
          </label>
          <input
            id="course-search"
            type="search"
            className="admin-search-input"
            placeholder="Search code, title, department…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />

          <label htmlFor="course-status-filter" className="sr-only">
            Filter by status
          </label>
          <select
            id="course-status-filter"
            className="admin-select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">All statuses</option>
            <option value={AcademicStatus.ACTIVE}>Active</option>
            <option value={AcademicStatus.ARCHIVED}>Archived</option>
          </select>

          {uniqueDepartments.length > 0 && (
            <>
              <label htmlFor="course-dept-filter" className="sr-only">
                Filter by department
              </label>
              <select
                id="course-dept-filter"
                className="admin-select"
                value={departmentFilter}
                onChange={(e) => setDepartmentFilter(e.target.value)}
              >
                <option value="all">All departments</option>
                {uniqueDepartments.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>

        <button
          type="button"
          className="admin-btn-primary"
          onClick={() => setIsCreateOpen(true)}
        >
          + Add Course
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

      {coursesQuery.isPending && (
        <ContentState
          kind="loading"
          title="Loading course catalog"
          message="Fetching courses from the academic service."
        />
      )}

      {coursesQuery.isError && (
        <ContentState
          kind="error"
          title="Could not load course catalog"
          message="Check your connection and administrator session, then try again."
          onRetry={() => void coursesQuery.refetch()}
        />
      )}

      {coursesQuery.isSuccess && allCourses.length === 0 && (
        <ContentState
          kind="empty"
          title="No courses in catalog"
          message="There are currently no courses defined. Use '+ Add Course' above to catalog the first course."
        />
      )}

      {coursesQuery.isSuccess && allCourses.length > 0 && filteredCourses.length === 0 && (
        <ContentState
          kind="empty"
          title="No matching courses"
          message="No courses matched your search and filter criteria. Try adjusting your query."
        />
      )}

      {coursesQuery.isSuccess && filteredCourses.length > 0 && (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <caption className="admin-table__caption">
              Institution course catalog and academic departments ({filteredCourses.length} shown)
            </caption>
            <thead>
              <tr>
                <th scope="col">Course Code</th>
                <th scope="col">Title</th>
                <th scope="col">Department</th>
                <th scope="col">Credit Hours</th>
                <th scope="col">Status</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredCourses.map((course) => (
                <tr key={course.id}>
                  <td className="admin-table__primary">{course.code}</td>
                  <td>{course.title}</td>
                  <td>{course.department}</td>
                  <td>{course.creditHours} cr</td>
                  <td>
                    <span className={getAcademicStatusBadgeClass(course.status)}>
                      <span className="status-dot" aria-hidden="true" />
                      {getAcademicStatusLabel(course.status)}
                    </span>
                  </td>
                  <td>
                    <div className="admin-table__actions">
                      <button
                        type="button"
                        className="admin-btn-action admin-btn-action--edit"
                        onClick={() => setEditTarget(course)}
                        aria-label={`Edit ${course.code}`}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="admin-btn-action admin-btn-action--delete"
                        onClick={() => {
                          if (window.confirm(`Are you sure you want to delete course "${course.code} - ${course.title}"?`)) {
                            deleteMutation.mutate(course);
                          }
                        }}
                        disabled={deleteMutation.isPending}
                        aria-label={`Delete ${course.code}`}
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <CreateCourseModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        onSuccess={(courseTitle) => {
          setFeedback({
            type: 'success',
            message: `Course "${courseTitle}" was successfully added to catalog.`,
          });
        }}
      />

      <EditCourseModal
        course={editTarget}
        isOpen={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        onSuccess={(courseTitle) => {
          setFeedback({
            type: 'success',
            message: `Course "${courseTitle}" was successfully updated.`,
          });
        }}
      />
    </>
  );
}
