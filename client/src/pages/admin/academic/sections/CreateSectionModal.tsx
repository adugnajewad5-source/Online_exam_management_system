import { useEffect, useState, useRef, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import type {
  AcademicTermDto,
  CourseDto,
  ClassDto,
  TeacherSummaryDto,
  ApiSuccess,
} from '@exam-system/shared';
import { apiClient } from '../../../../lib/axios';
import {
  validateClassSectionInput,
  type ClassSectionFormErrors,
} from '../academicManagement.utils';

interface CreateSectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (sectionCode: string) => void;
}

export function CreateSectionModal({
  isOpen,
  onClose,
  onSuccess,
}: CreateSectionModalProps) {
  const queryClient = useQueryClient();
  const sectionInputRef = useRef<HTMLInputElement>(null);

  const [courseId, setCourseId] = useState('');
  const [termId, setTermId] = useState('');
  const [sectionCode, setSectionCode] = useState('');
  const [teacherId, setTeacherId] = useState('');
  const [capacity, setCapacity] = useState<number | string>(40);
  const [errors, setErrors] = useState<ClassSectionFormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);

  // Fetch terms for selection
  const termsQuery = useQuery({
    queryKey: ['admin', 'terms'],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<{ items: AcademicTermDto[] }>>(
        '/academic/terms',
      );
      return data.data.items;
    },
    enabled: isOpen,
  });

  // Fetch courses for selection
  const coursesQuery = useQuery({
    queryKey: ['admin', 'courses'],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<{ items: CourseDto[] }>>(
        '/academic/courses',
      );
      return data.data.items;
    },
    enabled: isOpen,
  });

  // Fetch teachers for selection - GET /api/users/teachers
  const teachersQuery = useQuery({
    queryKey: ['admin', 'teachers'],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<{ items: TeacherSummaryDto[] }>>(
        '/users/teachers',
      );
      return data.data.items;
    },
    enabled: isOpen,
  });

  const activeTerms = useMemo(
    () => (termsQuery.data ?? []).filter((t) => t.status === 'active'),
    [termsQuery.data],
  );
  const activeCourses = useMemo(
    () => (coursesQuery.data ?? []).filter((c) => c.status === 'active'),
    [coursesQuery.data],
  );
  const activeTeachers = useMemo(
    () => (teachersQuery.data ?? []).filter((t) => t.status === 'active'),
    [teachersQuery.data],
  );

  useEffect(() => {
    if (isOpen) {
      setCourseId('');
      // Default to current term if available
      const currentTerm = activeTerms.find((t) => t.isCurrent);
      setTermId(currentTerm ? currentTerm.id : (activeTerms[0]?.id ?? ''));
      setSectionCode('');
      setTeacherId('');
      setCapacity(40);
      setErrors({});
      setServerError(null);
      setTimeout(() => {
        sectionInputRef.current?.focus();
      }, 50);
    }
  }, [isOpen, activeTerms]);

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
      courseId: string;
      termId: string;
      sectionCode: string;
      teacherId: string;
      capacity: number;
    }) => {
      const { data } = await apiClient.post<ApiSuccess<ClassDto>>(
        '/academic/classes',
        payload,
      );
      return data.data;
    },
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'classes'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'teachers'] });
      onSuccess(created.sectionCode);
      onClose();
    },
    onError: (err) => {
      if (axios.isAxiosError(err)) {
        if (err.response?.status === 409) {
          setErrors((prev) => ({
            ...prev,
            sectionCode:
              'A section with this code already exists for this course and term.',
          }));
          return;
        }
        const message =
          (err.response?.data as { message?: string; error?: { message?: string } })?.message ??
          (err.response?.data as { message?: string; error?: { message?: string } })?.error?.message ??
          'Failed to create class section.';
        setServerError(message);
        return;
      }
      setServerError('An unexpected network error occurred.');
    },
  });

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setServerError(null);

    const validation = validateClassSectionInput({
      courseId,
      termId,
      sectionCode,
      teacherId,
      capacity,
    });

    if (!validation.isValid) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});
    createMutation.mutate({
      courseId,
      termId,
      sectionCode: sectionCode.trim().toUpperCase(),
      teacherId,
      capacity: Number(capacity),
    });
  };

  if (!isOpen) return null;

  return (
    <div
      className="admin-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-section-title"
    >
      <div className="admin-modal">
        <div className="admin-modal__header">
          <h2 id="create-section-title" className="admin-modal__title">
            Create Class Section
          </h2>
          <button
            type="button"
            className="admin-modal__close-btn"
            onClick={onClose}
            aria-label="Close dialog"
            disabled={createMutation.isPending}
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <div className="admin-modal__body">
            {serverError && (
              <div
                className="admin-alert admin-alert--error"
                role="alert"
                style={{ marginBottom: '1.25rem' }}
              >
                {serverError}
              </div>
            )}

            <div className="admin-form-group">
              <label htmlFor="create-section-term" className="admin-form-label">
                Academic Term <span className="admin-form-required">*</span>
              </label>
              <select
                id="create-section-term"
                className={`admin-form-input ${errors.termId ? 'admin-form-input--error' : ''}`}
                value={termId}
                onChange={(e) => setTermId(e.target.value)}
                disabled={createMutation.isPending}
              >
                <option value="">Select an academic term…</option>
                {activeTerms.map((term) => (
                  <option key={term.id} value={term.id}>
                    {term.code} – {term.name} {term.isCurrent ? '(Current Term)' : ''}
                  </option>
                ))}
              </select>
              {errors.termId && (
                <span className="admin-form-error" role="alert">
                  {errors.termId}
                </span>
              )}
            </div>

            <div className="admin-form-group">
              <label htmlFor="create-section-course" className="admin-form-label">
                Course <span className="admin-form-required">*</span>
              </label>
              <select
                id="create-section-course"
                className={`admin-form-input ${errors.courseId ? 'admin-form-input--error' : ''}`}
                value={courseId}
                onChange={(e) => setCourseId(e.target.value)}
                disabled={createMutation.isPending}
              >
                <option value="">Select a course…</option>
                {activeCourses.map((course) => (
                  <option key={course.id} value={course.id}>
                    {course.code} – {course.title} ({course.department})
                  </option>
                ))}
              </select>
              {errors.courseId && (
                <span className="admin-form-error" role="alert">
                  {errors.courseId}
                </span>
              )}
            </div>

            <div className="admin-form-group">
              <label htmlFor="create-section-code" className="admin-form-label">
                Section Code <span className="admin-form-required">*</span>
              </label>
              <input
                ref={sectionInputRef}
                id="create-section-code"
                type="text"
                className={`admin-form-input ${errors.sectionCode ? 'admin-form-input--error' : ''}`}
                placeholder="e.g. SEC-A, A, or 01"
                value={sectionCode}
                onChange={(e) => setSectionCode(e.target.value)}
                maxLength={30}
                disabled={createMutation.isPending}
              />
              <span className="admin-form-help">
                Unique identifier for this course section within the term (e.g. SEC-A).
              </span>
              {errors.sectionCode && (
                <span className="admin-form-error" role="alert">
                  {errors.sectionCode}
                </span>
              )}
            </div>

            <div className="admin-form-group">
              <label htmlFor="create-section-teacher" className="admin-form-label">
                Assigned Instructor <span className="admin-form-required">*</span>
              </label>
              <select
                id="create-section-teacher"
                className={`admin-form-input ${errors.teacherId ? 'admin-form-input--error' : ''}`}
                value={teacherId}
                onChange={(e) => setTeacherId(e.target.value)}
                disabled={createMutation.isPending}
              >
                <option value="">Select an active instructor…</option>
                {activeTeachers.map((teacher) => (
                  <option key={teacher.id} value={teacher.id}>
                    {teacher.name} ({teacher.email})
                  </option>
                ))}
              </select>
              {errors.teacherId && (
                <span className="admin-form-error" role="alert">
                  {errors.teacherId}
                </span>
              )}
            </div>

            <div className="admin-form-group">
              <label htmlFor="create-section-capacity" className="admin-form-label">
                Student Capacity <span className="admin-form-required">*</span>
              </label>
              <input
                id="create-section-capacity"
                type="number"
                min="1"
                step="1"
                className={`admin-form-input ${errors.capacity ? 'admin-form-input--error' : ''}`}
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
                disabled={createMutation.isPending}
              />
              <span className="admin-form-help">
                Maximum enrollment capacity for this section (positive integer).
              </span>
              {errors.capacity && (
                <span className="admin-form-error" role="alert">
                  {errors.capacity}
                </span>
              )}
            </div>
          </div>

          <div className="admin-modal__footer">
            <button
              type="button"
              className="admin-btn admin-btn--secondary"
              onClick={onClose}
              disabled={createMutation.isPending}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="admin-btn admin-btn--primary"
              disabled={createMutation.isPending}
            >
              {createMutation.isPending ? 'Creating…' : 'Create Section'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
