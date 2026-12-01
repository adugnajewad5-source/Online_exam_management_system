import { useEffect, useState, useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import type { CourseDto, ApiSuccess } from '@exam-system/shared';
import { apiClient } from '../../../../lib/axios';
import {
  validateCourseInput,
  type CourseFormErrors,
} from '../academicManagement.utils';

interface CreateCourseModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (courseTitle: string) => void;
}

export function CreateCourseModal({
  isOpen,
  onClose,
  onSuccess,
}: CreateCourseModalProps) {
  const queryClient = useQueryClient();
  const codeInputRef = useRef<HTMLInputElement>(null);

  const [code, setCode] = useState('');
  const [title, setTitle] = useState('');
  const [department, setDepartment] = useState('');
  const [creditHours, setCreditHours] = useState<number | string>(3);
  const [errors, setErrors] = useState<CourseFormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setCode('');
      setTitle('');
      setDepartment('');
      setCreditHours(3);
      setErrors({});
      setServerError(null);
      setTimeout(() => {
        codeInputRef.current?.focus();
      }, 50);
    }
  }, [isOpen]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const createMutation = useMutation({
    mutationFn: async (payload: {
      code: string;
      title: string;
      department: string;
      creditHours: number;
    }) => {
      const { data } = await apiClient.post<ApiSuccess<CourseDto>>(
        '/academic/courses',
        payload,
      );
      return data.data;
    },
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'courses'] });
      onSuccess(created.title);
      onClose();
    },
    onError: (err) => {
      if (axios.isAxiosError(err)) {
        if (err.response?.status === 409) {
          setErrors((prev) => ({
            ...prev,
            code: 'A course with this code already exists',
          }));
          return;
        }
        const message =
          (err.response?.data as { error?: { message?: string } })?.error?.message ??
          'Failed to create course.';
        setServerError(message);
        return;
      }
      setServerError('An unexpected network error occurred.');
    },
  });

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setServerError(null);

    const validation = validateCourseInput({
      code,
      title,
      department,
      creditHours,
    });

    if (!validation.isValid) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});
    createMutation.mutate({
      code: code.trim().toUpperCase(),
      title: title.trim(),
      department: department.trim(),
      creditHours: Number(creditHours),
    });
  };

  return (
    <div
      className="admin-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !createMutation.isPending) {
          onClose();
        }
      }}
    >
      <div
        className="admin-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-course-title"
      >
        <div className="admin-modal__header">
          <h3 id="create-course-title" className="admin-modal__title">
            Add Course to Catalog
          </h3>
          <button
            type="button"
            className="admin-modal__close"
            onClick={onClose}
            disabled={createMutation.isPending}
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
              <label htmlFor="course-code" className="admin-form-label">
                Course Code <span aria-hidden="true">*</span>
              </label>
              <input
                ref={codeInputRef}
                id="course-code"
                name="code"
                type="text"
                className="admin-form-input"
                placeholder="e.g. CS101, ENG201"
                value={code}
                onChange={(e) => {
                  setCode(e.target.value);
                  if (errors.code) setErrors((prev) => ({ ...prev, code: undefined }));
                }}
                disabled={createMutation.isPending}
                aria-invalid={Boolean(errors.code)}
                aria-describedby={errors.code ? 'course-code-error' : 'course-code-hint'}
                required
              />
              <span id="course-code-hint" className="admin-form-hint">
                Unique identifier across the institution. Uppercased automatically.
              </span>
              {errors.code && (
                <span id="course-code-error" className="admin-form-error" role="alert">
                  {errors.code}
                </span>
              )}
            </div>

            <div className="admin-form-group">
              <label htmlFor="course-title" className="admin-form-label">
                Course Title <span aria-hidden="true">*</span>
              </label>
              <input
                id="course-title"
                name="title"
                type="text"
                className="admin-form-input"
                placeholder="e.g. Introduction to Computer Science"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (errors.title) setErrors((prev) => ({ ...prev, title: undefined }));
                }}
                disabled={createMutation.isPending}
                aria-invalid={Boolean(errors.title)}
                aria-describedby={errors.title ? 'course-title-error' : undefined}
                required
              />
              {errors.title && (
                <span id="course-title-error" className="admin-form-error" role="alert">
                  {errors.title}
                </span>
              )}
            </div>

            <div className="admin-form-row">
              <div className="admin-form-group admin-form-col">
                <label htmlFor="course-department" className="admin-form-label">
                  Department <span aria-hidden="true">*</span>
                </label>
                <input
                  id="course-department"
                  name="department"
                  type="text"
                  className="admin-form-input"
                  placeholder="e.g. Computer Science"
                  value={department}
                  onChange={(e) => {
                    setDepartment(e.target.value);
                    if (errors.department) setErrors((prev) => ({ ...prev, department: undefined }));
                  }}
                  disabled={createMutation.isPending}
                  aria-invalid={Boolean(errors.department)}
                  aria-describedby={errors.department ? 'course-dept-error' : undefined}
                  required
                />
                {errors.department && (
                  <span id="course-dept-error" className="admin-form-error" role="alert">
                    {errors.department}
                  </span>
                )}
              </div>

              <div className="admin-form-group admin-form-col" style={{ flex: '0 0 140px' }}>
                <label htmlFor="course-credits" className="admin-form-label">
                  Credit Hours <span aria-hidden="true">*</span>
                </label>
                <input
                  id="course-credits"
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
                  disabled={createMutation.isPending}
                  aria-invalid={Boolean(errors.creditHours)}
                  aria-describedby={errors.creditHours ? 'course-credits-error' : undefined}
                  required
                />
                {errors.creditHours && (
                  <span id="course-credits-error" className="admin-form-error" role="alert">
                    {errors.creditHours}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="admin-modal__footer">
            <button
              type="button"
              className="admin-btn-secondary"
              onClick={onClose}
              disabled={createMutation.isPending}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="admin-btn-primary"
              disabled={createMutation.isPending}
            >
              {createMutation.isPending ? 'Adding Course…' : 'Add Course'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
