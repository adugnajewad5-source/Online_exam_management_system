import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { AcademicStatus, type CourseDto, type ApiSuccess } from '@exam-system/shared';
import { apiClient } from '../../../../lib/axios';
import {
  validateCourseInput,
  type CourseFormErrors,
} from '../academicManagement.utils';

interface EditCourseModalProps {
  course: CourseDto | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (courseTitle: string) => void;
}

export function EditCourseModal({
  course,
  isOpen,
  onClose,
  onSuccess,
}: EditCourseModalProps) {
  const queryClient = useQueryClient();

  const [title, setTitle] = useState('');
  const [department, setDepartment] = useState('');
  const [creditHours, setCreditHours] = useState<number | string>(3);
  const [status, setStatus] = useState<AcademicStatus>(AcademicStatus.ACTIVE);
  const [errors, setErrors] = useState<CourseFormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    if (course) {
      setTitle(course.title);
      setDepartment(course.department);
      setCreditHours(course.creditHours);
      setStatus(course.status);
      setErrors({});
      setServerError(null);
    }
  }, [course, isOpen]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const updateMutation = useMutation({
    mutationFn: async (payload: {
      title: string;
      department: string;
      creditHours: number;
      status: AcademicStatus;
    }) => {
      if (!course) throw new Error('No course selected');
      const { data } = await apiClient.patch<ApiSuccess<CourseDto>>(
        `/academic/courses/${course.id}`,
        payload,
      );
      return data.data;
    },
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'courses'] });
      onSuccess(updated.title);
      onClose();
    },
    onError: (err) => {
      if (axios.isAxiosError(err)) {
        const message =
          (err.response?.data as { error?: { message?: string } })?.error?.message ??
          'Failed to update course.';
        setServerError(message);
        return;
      }
      setServerError('An unexpected network error occurred.');
    },
  });

  if (!isOpen || !course) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setServerError(null);

    const validation = validateCourseInput({
      code: course.code,
      title,
      department,
      creditHours,
    });

    if (!validation.isValid) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});
    updateMutation.mutate({
      title: title.trim(),
      department: department.trim(),
      creditHours: Number(creditHours),
      status,
    });
  };

  return (
    <div
      className="admin-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !updateMutation.isPending) {
          onClose();
        }
      }}
    >
      <div
        className="admin-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-course-title"
      >
        <div className="admin-modal__header">
          <h3 id="edit-course-title" className="admin-modal__title">
            Edit Course: {course.code}
          </h3>
          <button
            type="button"
            className="admin-modal__close"
            onClick={onClose}
            disabled={updateMutation.isPending}
            aria-label="Close dialog"
          >
            ×
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <div className="admin-modal__body">
            {serverError && (
              <div
                className="admin-feedback-banner admin-feedback-banner--error"
                role="alert"
              >
                <span>{serverError}</span>
              </div>
            )}

            <div className="admin-form-group">
              <label htmlFor="edit-course-code" className="admin-form-label">
                Course Code
              </label>
              <input
                id="edit-course-code"
                type="text"
                className="admin-form-input admin-form-input--readonly"
                value={course.code}
                disabled
              />
              <span className="admin-form-hint">Course codes cannot be changed after creation.</span>
            </div>

            <div className="admin-form-group">
              <label htmlFor="edit-course-title-input" className="admin-form-label">
                Course Title <span aria-hidden="true">*</span>
              </label>
              <input
                id="edit-course-title-input"
                name="title"
                type="text"
                className="admin-form-input"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (errors.title) setErrors((prev) => ({ ...prev, title: undefined }));
                }}
                disabled={updateMutation.isPending}
                aria-invalid={Boolean(errors.title)}
                aria-describedby={errors.title ? 'edit-course-title-error' : undefined}
                required
              />
              {errors.title && (
                <span id="edit-course-title-error" className="admin-form-error" role="alert">
                  {errors.title}
                </span>
              )}
            </div>

            <div className="admin-form-row">
              <div className="admin-form-group admin-form-col">
                <label htmlFor="edit-course-department" className="admin-form-label">
                  Department <span aria-hidden="true">*</span>
                </label>
                <input
                  id="edit-course-department"
                  name="department"
                  type="text"
                  className="admin-form-input"
                  value={department}
                  onChange={(e) => {
                    setDepartment(e.target.value);
                    if (errors.department) setErrors((prev) => ({ ...prev, department: undefined }));
                  }}
                  disabled={updateMutation.isPending}
                  aria-invalid={Boolean(errors.department)}
                  aria-describedby={errors.department ? 'edit-course-dept-error' : undefined}
                  required
                />
                {errors.department && (
                  <span id="edit-course-dept-error" className="admin-form-error" role="alert">
                    {errors.department}
                  </span>
                )}
              </div>

              <div className="admin-form-group admin-form-col" style={{ flex: '0 0 140px' }}>
                <label htmlFor="edit-course-credits" className="admin-form-label">
                  Credit Hours <span aria-hidden="true">*</span>
                </label>
                <input
                  id="edit-course-credits"
                  name="creditHours"
                  type="number"
                  min="1"
                  max="12"
                  className="admin-form-input"
                  value={creditHours}
                  onChange={(e) => {
                    setCreditHours(e.target.value);
                    if (errors.creditHours) setErrors((prev) => ({ ...prev, creditHours: undefined }));
                  }}
                  disabled={updateMutation.isPending}
                  aria-invalid={Boolean(errors.creditHours)}
                  aria-describedby={errors.creditHours ? 'edit-course-credits-error' : undefined}
                  required
                />
                {errors.creditHours && (
                  <span id="edit-course-credits-error" className="admin-form-error" role="alert">
                    {errors.creditHours}
                  </span>
                )}
              </div>
            </div>

            <div className="admin-form-group">
              <label htmlFor="edit-course-status" className="admin-form-label">
                Status
              </label>
              <select
                id="edit-course-status"
                className="admin-select"
                value={status}
                onChange={(e) => setStatus(e.target.value as AcademicStatus)}
                disabled={updateMutation.isPending}
                style={{ width: '100%' }}
              >
                <option value={AcademicStatus.ACTIVE}>Active</option>
                <option value={AcademicStatus.ARCHIVED}>Archived</option>
              </select>
              {status === AcademicStatus.ARCHIVED && (
                <span className="admin-form-hint">
                  Archived courses remain in records but cannot be scheduled for new class sections.
                </span>
              )}
            </div>
          </div>

          <div className="admin-modal__footer">
            <button
              type="button"
              className="admin-btn-secondary"
              onClick={onClose}
              disabled={updateMutation.isPending}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="admin-btn-primary"
              disabled={updateMutation.isPending}
            >
              {updateMutation.isPending ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
