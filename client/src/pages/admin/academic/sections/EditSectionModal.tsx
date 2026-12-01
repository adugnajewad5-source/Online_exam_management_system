import { useEffect, useState, useRef, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import {
  AcademicStatus,
  type ClassDto,
  type TeacherSummaryDto,
  type ApiSuccess,
} from '@exam-system/shared';
import { apiClient } from '../../../../lib/axios';
import {
  validateClassSectionInput,
  type ClassSectionFormErrors,
} from '../academicManagement.utils';

interface EditSectionModalProps {
  isOpen: boolean;
  section: ClassDto | null;
  onClose: () => void;
  onSuccess: (sectionCode: string) => void;
}

export function EditSectionModal({
  isOpen,
  section,
  onClose,
  onSuccess,
}: EditSectionModalProps) {
  const queryClient = useQueryClient();
  const sectionInputRef = useRef<HTMLInputElement>(null);

  const [sectionCode, setSectionCode] = useState('');
  const [teacherId, setTeacherId] = useState('');
  const [capacity, setCapacity] = useState<number | string>(40);
  const [status, setStatus] = useState<AcademicStatus>(AcademicStatus.ACTIVE);
  const [errors, setErrors] = useState<ClassSectionFormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);

  // Fetch active teachers for reassignment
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

  const activeTeachers = useMemo(
    () => (teachersQuery.data ?? []).filter((t) => t.status === 'active'),
    [teachersQuery.data],
  );

  useEffect(() => {
    if (isOpen && section) {
      setSectionCode(section.sectionCode);
      setTeacherId(section.teacherId);
      setCapacity(section.capacity);
      setStatus(section.status);
      setErrors({});
      setServerError(null);
      setTimeout(() => {
        sectionInputRef.current?.focus();
      }, 50);
    }
  }, [isOpen, section]);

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
      sectionCode: string;
      teacherId: string;
      capacity: number;
      status: AcademicStatus;
    }) => {
      if (!section) throw new Error('No section selected for editing');
      const { data } = await apiClient.put<ApiSuccess<ClassDto>>(
        `/academic/classes/${section.id}`,
        payload,
      );
      return data.data;
    },
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'classes'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'teachers'] });
      onSuccess(updated.sectionCode);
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
          'Failed to update class section.';
        setServerError(message);
        return;
      }
      setServerError('An unexpected network error occurred.');
    },
  });

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!section) return;
    setServerError(null);

    const validation = validateClassSectionInput(
      {
        courseId: section.courseId,
        termId: section.termId,
        sectionCode,
        teacherId,
        capacity,
      },
      0, // enrolledCount fallback
    );

    if (!validation.isValid) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});
    updateMutation.mutate({
      sectionCode: sectionCode.trim().toUpperCase(),
      teacherId,
      capacity: Number(capacity),
      status,
    });
  };

  if (!isOpen || !section) return null;

  return (
    <div
      className="admin-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-section-title"
    >
      <div className="admin-modal">
        <div className="admin-modal__header">
          <h2 id="edit-section-title" className="admin-modal__title">
            Edit Class Section
          </h2>
          <button
            type="button"
            className="admin-modal__close-btn"
            onClick={onClose}
            aria-label="Close dialog"
            disabled={updateMutation.isPending}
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

            {/* Read-only Context */}
            <div
              style={{
                backgroundColor: 'var(--color-bg-secondary, #f8fafc)',
                padding: '0.875rem 1rem',
                borderRadius: '6px',
                marginBottom: '1.25rem',
                fontSize: '0.875rem',
                border: '1px solid var(--color-border, #e2e8f0)',
              }}
            >
              <div style={{ marginBottom: '0.35rem' }}>
                <span style={{ fontWeight: 600, color: 'var(--color-text-secondary, #64748b)' }}>
                  Course:{' '}
                </span>
                <span style={{ fontWeight: 500 }}>
                  {section.course ? `${section.course.code} – ${section.course.title}` : section.courseId}
                </span>
              </div>
              <div>
                <span style={{ fontWeight: 600, color: 'var(--color-text-secondary, #64748b)' }}>
                  Academic Term:{' '}
                </span>
                <span style={{ fontWeight: 500 }}>
                  {section.term ? `${section.term.code} – ${section.term.name}` : section.termId}
                </span>
              </div>
            </div>

            <div className="admin-form-group">
              <label htmlFor="edit-section-code" className="admin-form-label">
                Section Code <span className="admin-form-required">*</span>
              </label>
              <input
                ref={sectionInputRef}
                id="edit-section-code"
                type="text"
                className={`admin-form-input ${errors.sectionCode ? 'admin-form-input--error' : ''}`}
                value={sectionCode}
                onChange={(e) => setSectionCode(e.target.value)}
                maxLength={30}
                disabled={updateMutation.isPending}
              />
              {errors.sectionCode && (
                <span className="admin-form-error" role="alert">
                  {errors.sectionCode}
                </span>
              )}
            </div>

            <div className="admin-form-group">
              <label htmlFor="edit-section-teacher" className="admin-form-label">
                Assigned Instructor <span className="admin-form-required">*</span>
              </label>
              <select
                id="edit-section-teacher"
                className={`admin-form-input ${errors.teacherId ? 'admin-form-input--error' : ''}`}
                value={teacherId}
                onChange={(e) => setTeacherId(e.target.value)}
                disabled={updateMutation.isPending}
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
              <label htmlFor="edit-section-capacity" className="admin-form-label">
                Student Capacity <span className="admin-form-required">*</span>
              </label>
              <input
                id="edit-section-capacity"
                type="number"
                min="1"
                step="1"
                className={`admin-form-input ${errors.capacity ? 'admin-form-input--error' : ''}`}
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
                disabled={updateMutation.isPending}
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

            <div className="admin-form-group">
              <label htmlFor="edit-section-status" className="admin-form-label">
                Section Status
              </label>
              <select
                id="edit-section-status"
                className="admin-form-input"
                value={status}
                onChange={(e) => setStatus(e.target.value as AcademicStatus)}
                disabled={updateMutation.isPending}
              >
                <option value={AcademicStatus.ACTIVE}>Active</option>
                <option value={AcademicStatus.ARCHIVED}>Archived</option>
              </select>
              <span className="admin-form-help">
                Archived sections remain visible in historical records but cannot accept new enrollments.
              </span>
            </div>
          </div>

          <div className="admin-modal__footer">
            <button
              type="button"
              className="admin-btn admin-btn--secondary"
              onClick={onClose}
              disabled={updateMutation.isPending}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="admin-btn admin-btn--primary"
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
