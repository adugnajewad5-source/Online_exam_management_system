import { useState, useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  EnrollmentStatus,
  type EnrollmentDto,
  type ApiSuccess,
} from '@exam-system/shared';
import { apiClient } from '../../../../lib/axios';
import {
  getEnrollmentErrorMessage,
  getEnrollmentStatusLabel,
} from './enrollmentManagement.utils';

interface EnrollmentStatusModalProps {
  isOpen: boolean;
  enrollment: EnrollmentDto | null;
  targetStatus: typeof EnrollmentStatus.WITHDRAWN | typeof EnrollmentStatus.COMPLETED | null;
  onClose: () => void;
  onSuccess: (studentName: string, statusLabel: string) => void;
}

export function EnrollmentStatusModal({
  isOpen,
  enrollment,
  targetStatus,
  onClose,
  onSuccess,
}: EnrollmentStatusModalProps) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setReason('');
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

  const statusMutation = useMutation({
    mutationFn: async ({
      id,
      status,
      reasonText,
    }: {
      id: string;
      status: string;
      reasonText?: string;
    }) => {
      const { data } = await apiClient.patch<ApiSuccess<EnrollmentDto>>(
        `/academic/enrollments/${id}/status`,
        {
          status,
          ...(reasonText?.trim() ? { reason: reasonText.trim() } : {}),
        },
      );
      return data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'enrollments'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'classes'] });
      const studentName = enrollment?.student?.name ?? 'Student';
      const label = targetStatus ? getEnrollmentStatusLabel(targetStatus) : 'Updated';
      onSuccess(studentName, label);
      onClose();
    },
    onError: (err) => {
      setServerError(getEnrollmentErrorMessage(err));
    },
  });

  if (!isOpen || !enrollment || !targetStatus) return null;

  const isWithdraw = targetStatus === EnrollmentStatus.WITHDRAWN;
  const actionTitle = isWithdraw ? 'Withdraw Student' : 'Mark as Completed';
  const actionButtonText = isWithdraw ? 'Confirm Withdrawal' : 'Confirm Completion';
  const actionButtonClass = isWithdraw
    ? 'admin-btn admin-btn--danger'
    : 'admin-btn admin-btn--primary';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setServerError(null);
    statusMutation.mutate({
      id: enrollment.id,
      status: targetStatus,
      reasonText: reason,
    });
  };

  return (
    <div
      className="admin-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="enrollment-status-modal-title"
    >
      <div className="admin-modal admin-modal--md">
        <div className="admin-modal__header">
          <h2 id="enrollment-status-modal-title" className="admin-modal__title">
            {actionTitle}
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

            <div
              style={{
                backgroundColor: 'var(--color-bg-secondary, #f8fafc)',
                padding: '1rem',
                borderRadius: '6px',
                border: '1px solid var(--color-border, #e2e8f0)',
                marginBottom: '1.25rem',
              }}
            >
              <div style={{ marginBottom: '0.5rem' }}>
                <span style={{ fontSize: '0.8rem', color: '#64748b' }}>Student: </span>
                <strong style={{ fontWeight: 600 }}>
                  {enrollment.student?.name}
                </strong>{' '}
                {enrollment.student?.studentFid && (
                  <span className="admin-code-badge" style={{ marginLeft: '0.25rem' }}>
                    {enrollment.student.studentFid}
                  </span>
                )}
              </div>
              <div style={{ marginBottom: '0.5rem' }}>
                <span style={{ fontSize: '0.8rem', color: '#64748b' }}>Course: </span>
                <span>
                  {enrollment.class?.courseCode} – {enrollment.class?.courseTitle}
                </span>
              </div>
              <div>
                <span style={{ fontSize: '0.8rem', color: '#64748b' }}>Section: </span>
                <span style={{ fontWeight: 600 }}>{enrollment.class?.sectionCode}</span>
                {enrollment.class?.termName && (
                  <span style={{ color: '#64748b', marginLeft: '0.5rem' }}>
                    ({enrollment.class.termName})
                  </span>
                )}
              </div>
            </div>

            <p style={{ fontSize: '0.875rem', color: '#334155', marginBottom: '1rem' }}>
              {isWithdraw
                ? 'Withdrawing the student will release 1 capacity seat in this class section, allowing another eligible student to enroll. The student record is preserved and can be reactivated if re-enrolled.'
                : 'Marking this enrollment as completed indicates the student has fulfilled the section requirements. This releases 1 capacity seat while permanently retaining the academic completion history.'}
            </p>

            <div className="admin-form-group">
              <label htmlFor="status-reason-input" className="admin-form-label">
                Reason / Remarks (Optional)
              </label>
              <textarea
                id="status-reason-input"
                className="admin-form-input"
                rows={3}
                placeholder={
                  isWithdraw
                    ? 'e.g., Medical leave, schedule conflict, course drop request…'
                    : 'e.g., End-of-semester completion finalized…'
                }
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={250}
              />
              <span className="admin-form-hint">
                Maximum 250 characters. This reason is recorded in the enrollment audit history.
              </span>
            </div>
          </div>

          <div className="admin-modal__footer">
            <button
              type="button"
              className="admin-btn admin-btn--secondary"
              onClick={onClose}
              disabled={statusMutation.isPending}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={actionButtonClass}
              disabled={statusMutation.isPending}
            >
              {statusMutation.isPending ? 'Processing…' : actionButtonText}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

