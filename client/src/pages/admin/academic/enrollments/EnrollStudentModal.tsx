import { useState, useEffect, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ClassDto,
  EligibleStudentDto,
  EnrollmentDto,
  ApiSuccess,
} from '@exam-system/shared';
import { apiClient } from '../../../../lib/axios';
import {
  getEnrollmentErrorMessage,
  validateEnrollmentInput,
  type EnrollmentFormErrors,
} from './enrollmentManagement.utils';

interface EnrollStudentModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (studentName: string, sectionCode: string, isReactivation: boolean) => void;
}

export function EnrollStudentModal({
  isOpen,
  onClose,
  onSuccess,
}: EnrollStudentModalProps) {
  const queryClient = useQueryClient();

  const [studentId, setStudentId] = useState('');
  const [classId, setClassId] = useState('');
  const [studentSearch, setStudentSearch] = useState('');
  const [errors, setErrors] = useState<EnrollmentFormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);

  // 1. Fetch eligible students
  const eligibleStudentsQuery = useQuery({
    queryKey: ['admin', 'students', 'eligible'],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<{ items: EligibleStudentDto[] }>>(
        '/users/students/eligible',
      );
      return data.data.items;
    },
    enabled: isOpen,
  });

  // 2. Fetch class sections
  const classesQuery = useQuery({
    queryKey: ['admin', 'classes'],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<{ items: ClassDto[] }>>(
        '/academic/classes',
      );
      return data.data.items;
    },
    enabled: isOpen,
  });

  const allStudents = useMemo(
    () => eligibleStudentsQuery.data ?? [],
    [eligibleStudentsQuery.data],
  );
  const allClasses = useMemo(
    () => classesQuery.data ?? [],
    [classesQuery.data],
  );

  // Filter to active class sections only
  const activeClasses = useMemo(
    () => allClasses.filter((c) => c.status === 'active'),
    [allClasses],
  );

  // Filter eligible students by local search input if provided
  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return allStudents;
    return allStudents.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q) ||
        (s.studentFid?.toLowerCase().includes(q) ?? false),
    );
  }, [allStudents, studentSearch]);

  const selectedClass = useMemo(
    () => activeClasses.find((c) => c.id === classId),
    [activeClasses, classId],
  );

  const selectedStudent = useMemo(
    () => allStudents.find((s) => s.id === studentId),
    [allStudents, studentId],
  );

  const isClassAtCapacity = useMemo(() => {
    if (!selectedClass) return false;
    return (selectedClass.enrolledCount ?? 0) >= selectedClass.capacity;
  }, [selectedClass]);

  useEffect(() => {
    if (isOpen) {
      setStudentId('');
      setClassId('');
      setStudentSearch('');
      setErrors({});
      setServerError(null);
    }
  }, [isOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const enrollMutation = useMutation({
    mutationFn: async (payload: { classId: string; studentId: string }) => {
      const { data } = await apiClient.post<ApiSuccess<EnrollmentDto>>(
        '/academic/enrollments',
        payload,
      );
      return data.data;
    },
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'enrollments'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'classes'] });

      const studentName = selectedStudent?.name ?? 'Student';
      const sectionCode = selectedClass?.sectionCode ?? 'Class section';

      // Detect if this was a reactivation of a previously withdrawn record
      const isReactivation =
        (data.history?.length ?? 0) > 1 ||
        (data.history?.some((h) => h.from === 'withdrawn') ?? false);

      onSuccess(studentName, sectionCode, isReactivation);
      onClose();
    },
    onError: (err) => {
      setServerError(getEnrollmentErrorMessage(err));
    },
  });

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setServerError(null);

    const validation = validateEnrollmentInput(studentId, classId, selectedClass);
    if (!validation.isValid) {
      setErrors(validation.errors);
      return;
    }

    enrollMutation.mutate({ classId, studentId });
  };

  return (
    <div
      className="admin-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="enroll-student-modal-title"
    >
      <div className="admin-modal admin-modal--md">
        <div className="admin-modal__header">
          <h2 id="enroll-student-modal-title" className="admin-modal__title">
            Enroll Student in Class Section
          </h2>
          <button
            type="button"
            className="admin-modal__close-btn"
            onClick={onClose}
            aria-label="Close modal"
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
                <span>{serverError}</span>
              </div>
            )}

            {/* Student Search & Selection */}
            <div className="admin-form-group">
              <label htmlFor="enroll-student-select" className="admin-form-label">
                Approved Student <span className="admin-form-required">*</span>
              </label>

              {allStudents.length > 5 && (
                <input
                  type="search"
                  className="admin-form-input"
                  placeholder="Filter student list by name, email, or FID…"
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  style={{ marginBottom: '0.5rem', fontSize: '0.85rem' }}
                />
              )}

              <select
                id="enroll-student-select"
                className={`admin-form-select ${errors.studentId ? 'admin-form-select--error' : ''}`}
                value={studentId}
                onChange={(e) => {
                  setStudentId(e.target.value);
                  if (errors.studentId) setErrors((prev) => ({ ...prev, studentId: undefined }));
                }}
                disabled={eligibleStudentsQuery.isPending}
              >
                <option value="">
                  {eligibleStudentsQuery.isPending
                    ? 'Loading eligible students…'
                    : filteredStudents.length === 0
                      ? 'No eligible approved students found'
                      : '— Select an approved student —'}
                </option>
                {filteredStudents.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.studentFid ? `[${s.studentFid}] ` : ''}
                    {s.name} ({s.email})
                  </option>
                ))}
              </select>
              {errors.studentId && (
                <span className="admin-form-error">{errors.studentId}</span>
              )}
              <span className="admin-form-hint">
                Only active students with an approved institutional admission and FID are eligible for enrollment.
              </span>
            </div>

            {/* Class Section Selection */}
            <div className="admin-form-group">
              <label htmlFor="enroll-class-select" className="admin-form-label">
                Class Section <span className="admin-form-required">*</span>
              </label>
              <select
                id="enroll-class-select"
                className={`admin-form-select ${errors.classId ? 'admin-form-select--error' : ''}`}
                value={classId}
                onChange={(e) => {
                  setClassId(e.target.value);
                  if (errors.classId) setErrors((prev) => ({ ...prev, classId: undefined }));
                }}
                disabled={classesQuery.isPending}
              >
                <option value="">
                  {classesQuery.isPending
                    ? 'Loading scheduled classes…'
                    : activeClasses.length === 0
                      ? 'No active class sections available'
                      : '— Select a class section —'}
                </option>
                {activeClasses.map((c) => {
                  const enrolled = c.enrolledCount ?? 0;
                  const isFull = enrolled >= c.capacity;
                  const label = `${c.course?.code ?? 'Course'} · Sec ${c.sectionCode} – ${c.term?.name ?? 'Term'} (${enrolled}/${c.capacity} enrolled)${isFull ? ' [FULL]' : ''}`;
                  return (
                    <option key={c.id} value={c.id}>
                      {label}
                    </option>
                  );
                })}
              </select>
              {errors.classId && (
                <span className="admin-form-error">{errors.classId}</span>
              )}
              <span className="admin-form-hint">
                Only active sections under active terms can accept enrollments.
              </span>
            </div>

            {/* Selected Class Section Details / Capacity Callout */}
            {selectedClass && (
              <div
                style={{
                  padding: '0.85rem 1rem',
                  borderRadius: '6px',
                  backgroundColor: isClassAtCapacity ? '#fff1f2' : '#f0fdf4',
                  border: `1px solid ${isClassAtCapacity ? '#fecdd3' : '#bbf7d0'}`,
                  marginBottom: '1rem',
                  fontSize: '0.875rem',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>
                    <strong>{selectedClass.course?.title}</strong> ({selectedClass.course?.code})
                  </span>
                  <span
                    style={{
                      fontWeight: 700,
                      color: isClassAtCapacity ? '#9f1239' : '#166534',
                    }}
                  >
                    Occupancy: {selectedClass.enrolledCount ?? 0} / {selectedClass.capacity}
                  </span>
                </div>
                {isClassAtCapacity && (
                  <p style={{ margin: '0.4rem 0 0', color: '#9f1239', fontSize: '0.8rem' }}>
                    ⚠️ This section has reached maximum capacity. You must increase section capacity or withdraw another student before enrolling.
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="admin-modal__footer">
            <button
              type="button"
              className="admin-btn admin-btn--secondary"
              onClick={onClose}
              disabled={enrollMutation.isPending}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="admin-btn admin-btn--primary"
              disabled={enrollMutation.isPending || isClassAtCapacity}
            >
              {enrollMutation.isPending ? 'Enrolling…' : 'Enroll Student'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
