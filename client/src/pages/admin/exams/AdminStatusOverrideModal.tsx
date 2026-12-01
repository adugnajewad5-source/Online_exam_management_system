import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import {
  ExamStatus,
  type AdminExamOversightResponseDto,
  type AdminExamSummaryDto,
  type AdminUpdateExamStatusDto,
  type ApiSuccess,
} from '@exam-system/shared';
import { apiClient } from '../../../lib/axios';
import {
  getAllowedStatusTransitions,
  getExamStatusBadgeClass,
  getExamStatusLabel,
  validateStatusOverrideReason,
} from './adminExams.utils';

interface AdminStatusOverrideModalProps {
  exam: AdminExamSummaryDto | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (updatedExam: { id: string; title: string; status: ExamStatus }) => void;
}

export function AdminStatusOverrideModal({
  exam,
  isOpen,
  onClose,
  onSuccess,
}: AdminStatusOverrideModalProps) {
  const queryClient = useQueryClient();

  const [currentExamStatus, setCurrentExamStatus] = useState<ExamStatus>(
    exam?.status ?? ExamStatus.DRAFT,
  );
  const [selectedTargetStatus, setSelectedTargetStatus] = useState<ExamStatus | ''>('');
  const [reason, setReason] = useState('');
  const [isConfirmed, setIsConfirmed] = useState(false);
  const [conflictError, setConflictError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [isRefetchingAfterConflict, setIsRefetchingAfterConflict] = useState(false);

  // Synchronize state when exam prop changes or modal opens
  useEffect(() => {
    if (exam) {
      setCurrentExamStatus(exam.status);
      const allowed = getAllowedStatusTransitions(exam.status);
      setSelectedTargetStatus(allowed.length === 1 ? allowed[0]!.targetStatus : '');
      setReason('');
      setIsConfirmed(false);
      setConflictError(null);
      setServerError(null);
    }
  }, [exam, isOpen]);

  // Handle ESC key to close modal (only when mutation is not pending)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const allowedTransitions = getAllowedStatusTransitions(currentExamStatus);
  const isEmergencyClose =
    currentExamStatus === ExamStatus.ACTIVE && selectedTargetStatus === ExamStatus.CLOSED;
  const reasonValidation = validateStatusOverrideReason(reason);

  const selectedTransitionMeta = allowedTransitions.find(
    (t) => t.targetStatus === selectedTargetStatus,
  );

  const activeSessionsCount = exam?.sessionStats?.activeSessions ?? 0;

  // Status override mutation with Optimistic Concurrency Control (OCC)
  const overrideMutation = useMutation({
    mutationFn: async (payload: AdminUpdateExamStatusDto) => {
      if (!exam) throw new Error('No examination selected');
      const { data } = await apiClient.patch<
        ApiSuccess<{
          id: string;
          title: string;
          previousStatus: ExamStatus;
          status: ExamStatus;
          reason: string;
          changedAt: string;
        }>
      >(`/exams/${exam.id}/status`, payload);
      return data.data;
    },
    onSuccess: async (updated) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'exams'] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'exam-audit-history', exam?.id] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'exam-sessions', exam?.id] }),
      ]);
      onSuccess(updated);
      onClose();
    },
    onError: async (err: unknown) => {
      if (axios.isAxiosError(err)) {
        // MANDATORY CORRECTION 3: On HTTP 409 Conflict, KEEP MODAL OPEN, show clear message,
        // refetch fresh data, show updated status, and require administrator review.
        if (err.response?.status === 409) {
          const serverMessage =
            (err.response.data as { error?: { message?: string } })?.error?.message ??
            'Examination status was updated concurrently by another administrator or system process.';
          setConflictError(serverMessage);

          // Refetch fresh status data
          setIsRefetchingAfterConflict(true);
          try {
            await Promise.all([
              queryClient.invalidateQueries({ queryKey: ['admin', 'exams'] }),
              queryClient.invalidateQueries({
                queryKey: ['admin', 'exam-audit-history', exam?.id],
              }),
              queryClient.invalidateQueries({
                queryKey: ['admin', 'exam-sessions', exam?.id],
              }),
            ]);

            // Query latest oversight record to get the exact current status
            const searchParams = new URLSearchParams({
              search: exam?.title ?? '',
              limit: '10',
            });
            const { data } = await apiClient.get<ApiSuccess<AdminExamOversightResponseDto>>(
              `/exams/admin/oversight?${searchParams.toString()}`,
            );
            const fresh = data.data.items.find((item) => item.id === exam?.id);
            if (fresh) {
              setCurrentExamStatus(fresh.status);
              // Reset selection and confirmation so user must explicitly review updated status
              setSelectedTargetStatus('');
              setIsConfirmed(false);
            }
          } catch {
            // Non-critical if background refetch encounters network issue
          } finally {
            setIsRefetchingAfterConflict(false);
          }
          return;
        }

        const message =
          (err.response?.data as { error?: { message?: string } })?.error?.message ??
          'Failed to execute administrative status override.';
        setServerError(message);
        return;
      }

      setServerError('An unexpected network error occurred.');
    },
  });

  if (!isOpen || !exam) return null;

  const isSubmitDisabled =
    overrideMutation.isPending ||
    !selectedTargetStatus ||
    !reasonValidation.isValid ||
    (isEmergencyClose && !isConfirmed) ||
    isRefetchingAfterConflict;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitDisabled) return;

    setConflictError(null);
    setServerError(null);

    overrideMutation.mutate({
      status: selectedTargetStatus as ExamStatus,
      expectedCurrentStatus: currentExamStatus,
      reason: reason.trim(),
    });
  };

  return (
    <div
      className="admin-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !overrideMutation.isPending) {
          onClose();
        }
      }}
    >
      <div
        className="admin-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="status-override-modal-title"
        style={{ maxWidth: '580px', maxHeight: '90vh', overflowY: 'auto' }}
      >
        <div className="admin-modal__header">
          <div>
            <span
              style={{
                fontSize: '11px',
                fontWeight: 700,
                color: '#64748b',
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
              }}
            >
              Administrative Oversight
            </span>
            <h3 id="status-override-modal-title" className="admin-modal__title">
              Override Examination Status
            </h3>
          </div>
          <button
            type="button"
            className="admin-modal__close"
            onClick={onClose}
            disabled={overrideMutation.isPending}
            aria-label="Close status override modal"
          >
            ×
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="admin-modal__body" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {/* Examination context summary banner */}
            <div
              style={{
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: '8px',
                padding: '12px 14px',
                fontSize: '12px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                <strong style={{ color: '#1e293b', fontSize: '13px' }}>{exam.title}</strong>
                <span className={getExamStatusBadgeClass(currentExamStatus)}>
                  <span className="status-dot" aria-hidden="true" />
                  {getExamStatusLabel(currentExamStatus)}
                </span>
              </div>
              <div style={{ marginTop: '4px', color: '#64748b' }}>
                Course: <strong>{exam.course?.code ?? '—'}</strong>
                {exam.class?.sectionCode ? ` • Section ${exam.class.sectionCode}` : ''}
                {exam.teacher?.name ? ` • Faculty: ${exam.teacher.name}` : ''}
              </div>
            </div>

            {/* HTTP 409 Conflict Banner (Mandatory Correction 3) */}
            {conflictError && (
              <div
                role="alert"
                style={{
                  background: '#fef2f2',
                  border: '1px solid #f87171',
                  borderRadius: '8px',
                  padding: '12px 14px',
                  color: '#991b1b',
                  fontSize: '12px',
                }}
              >
                <div style={{ fontWeight: 700, marginBottom: '4px' }}>
                  ⚠️ Concurrency Conflict (HTTP 409)
                </div>
                <div>{conflictError}</div>
                <div style={{ marginTop: '8px', color: '#7f1d1d' }}>
                  {isRefetchingAfterConflict ? (
                    <em>Refetching latest examination status...</em>
                  ) : (
                    <span>
                      The examination status has updated to <strong>{getExamStatusLabel(currentExamStatus)}</strong>.
                      Please review the available actions below before proceeding.
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* General Server Error Banner */}
            {serverError && (
              <div
                role="alert"
                style={{
                  background: '#fef2f2',
                  border: '1px solid #fecaca',
                  borderRadius: '8px',
                  padding: '10px 14px',
                  color: '#b91c1c',
                  fontSize: '12px',
                }}
              >
                {serverError}
              </div>
            )}

            {/* Action selection */}
            {allowedTransitions.length === 0 ? (
              <div
                style={{
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  borderRadius: '8px',
                  padding: '14px',
                  color: '#64748b',
                  fontSize: '12px',
                  fontStyle: 'italic',
                }}
              >
                No administrative status overrides are permitted for examinations in{' '}
                <strong>{getExamStatusLabel(currentExamStatus)}</strong> status. Status overrides are only
                applicable to <strong>Scheduled</strong> or <strong>In Progress</strong> examinations.
              </div>
            ) : (
              <div>
                <label
                  htmlFor="target-status-select"
                  style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}
                >
                  Select Administrative Action <span style={{ color: '#ef4444' }}>*</span>
                </label>
                <select
                  id="target-status-select"
                  className="admin-form-input"
                  value={selectedTargetStatus}
                  onChange={(e) => {
                    setSelectedTargetStatus(e.target.value as ExamStatus);
                    setIsConfirmed(false);
                    setConflictError(null);
                  }}
                  disabled={overrideMutation.isPending || isRefetchingAfterConflict}
                  style={{ width: '100%', padding: '8px 12px', fontSize: '13px' }}
                >
                  <option value="">-- Choose status transition --</option>
                  {allowedTransitions.map((t) => (
                    <option key={t.targetStatus} value={t.targetStatus}>
                      {t.label} ({getExamStatusLabel(t.targetStatus)})
                    </option>
                  ))}
                </select>

                {selectedTransitionMeta && (
                  <p style={{ margin: '6px 0 0', fontSize: '11px', color: '#64748b' }}>
                    {selectedTransitionMeta.description}
                  </p>
                )}
              </div>
            )}

            {/* Severe Emergency Closure Warning (Mandatory Correction 4) */}
            {isEmergencyClose && (
              <div
                role="alert"
                style={{
                  background: '#fef2f2',
                  border: '1px solid #ef4444',
                  borderRadius: '8px',
                  padding: '14px',
                  color: '#991b1b',
                  fontSize: '12px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 800, fontSize: '13px' }}>
                  <span>🚨 Critical Warning: Irreversible Emergency Closure</span>
                </div>
                <p style={{ margin: '8px 0', lineHeight: 1.4 }}>
                  Executing emergency closure will immediately close this examination and auto-submit all{' '}
                  <strong>{activeSessionsCount} in-progress student sitting(s)</strong> with status{' '}
                  <code>admin_force_submit</code>. Saved student answers will be preserved, but students will be
                  permanently locked out and cannot resume.
                </p>
                <div style={{ marginTop: '10px' }}>
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '8px',
                      cursor: 'pointer',
                      fontWeight: 600,
                      color: '#7f1d1d',
                    }}
                  >
                    <input
                      type="checkbox"
                      id="confirm-emergency-close"
                      checked={isConfirmed}
                      onChange={(e) => setIsConfirmed(e.target.checked)}
                      disabled={overrideMutation.isPending}
                      style={{ marginTop: '3px' }}
                    />
                    <span>
                      I understand that active student sittings will be immediately terminated and auto-submitted,
                      and this action cannot be undone.
                    </span>
                  </label>
                </div>
              </div>
            )}

            {/* Informational notices for other transitions */}
            {selectedTargetStatus === ExamStatus.ACTIVE && currentExamStatus === ExamStatus.SCHEDULED && (
              <div
                style={{
                  background: '#ecfdf5',
                  border: '1px solid #a7f3d0',
                  borderRadius: '8px',
                  padding: '10px 14px',
                  color: '#065f46',
                  fontSize: '12px',
                }}
              >
                <strong>Early Activation Notice:</strong> This examination will immediately become active for
                enrolled students. If the scheduled start time is in the future, it will be updated to now.
              </div>
            )}

            {selectedTargetStatus === ExamStatus.DRAFT && currentExamStatus === ExamStatus.SCHEDULED && (
              <div
                style={{
                  background: '#f8fafc',
                  border: '1px solid #cbd5e1',
                  borderRadius: '8px',
                  padding: '10px 14px',
                  color: '#334155',
                  fontSize: '12px',
                }}
              >
                <strong>Return to Draft Notice:</strong> This permits faculty in charge to revise questions. Note
                that this request will be rejected by the server if any student sitting session exists.
              </div>
            )}

            {selectedTargetStatus === ExamStatus.PUBLISHED && currentExamStatus === ExamStatus.GRADING_COMPLETE && (
              <div
                style={{
                  background: '#f0fdf4',
                  border: '1px solid #86efac',
                  borderRadius: '8px',
                  padding: '10px 14px',
                  color: '#166534',
                  fontSize: '12px',
                }}
              >
                <strong>Official Publication Notice:</strong> Publishing releases official performance results and scorecards to enrolled students. The system will verify that all subjective questions have been graded and zero sitting integrity errors exist.
              </div>
            )}

            {/* Mandatory Reason Input with Live Character Counter */}
            {allowedTransitions.length > 0 && (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                  <label
                    htmlFor="override-reason"
                    style={{ fontSize: '12px', fontWeight: 700, color: '#334155' }}
                  >
                    Justification Reason <span style={{ color: '#ef4444' }}>*</span>
                  </label>
                  <span
                    aria-live="polite"
                    style={{
                      fontSize: '11px',
                      color:
                        reasonValidation.trimmedLength < 10
                          ? '#dc2626'
                          : reasonValidation.trimmedLength > 1000
                            ? '#dc2626'
                            : '#059669',
                      fontWeight: 600,
                    }}
                  >
                    {reasonValidation.trimmedLength} / 1,000 characters
                  </span>
                </div>
                <textarea
                  id="override-reason"
                  name="reason"
                  rows={4}
                  className="admin-form-input"
                  placeholder="State the academic or operational justification for this status override (minimum 10 characters)..."
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  disabled={overrideMutation.isPending || isRefetchingAfterConflict}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    fontSize: '12px',
                    fontFamily: 'inherit',
                    resize: 'vertical',
                    borderColor: reason && !reasonValidation.isValid ? '#ef4444' : undefined,
                  }}
                />
                {reason && !reasonValidation.isValid && (
                  <p style={{ margin: '4px 0 0', fontSize: '11px', color: '#dc2626' }}>
                    {reasonValidation.error}
                  </p>
                )}
              </div>
            )}
          </div>

          <div
            className="admin-modal__footer"
            style={{
              borderTop: '1px solid #edf0f6',
              padding: '12px 24px',
              display: 'flex',
              justifyContent: 'flex-end',
              gap: '10px',
            }}
          >
            <button
              type="button"
              className="admin-btn-secondary"
              onClick={onClose}
              disabled={overrideMutation.isPending}
            >
              Cancel
            </button>

            {allowedTransitions.length > 0 && (
              <button
                type="submit"
                className={isEmergencyClose ? 'admin-btn-action' : 'admin-btn-primary'}
                disabled={isSubmitDisabled}
                style={
                  isEmergencyClose
                    ? {
                        background: '#dc2626',
                        color: 'white',
                        border: '1px solid #b91c1c',
                        opacity: isSubmitDisabled ? 0.6 : 1,
                        cursor: isSubmitDisabled ? 'not-allowed' : 'pointer',
                      }
                    : {
                        opacity: isSubmitDisabled ? 0.6 : 1,
                        cursor: isSubmitDisabled ? 'not-allowed' : 'pointer',
                      }
                }
              >
                {overrideMutation.isPending
                  ? 'Applying Override...'
                  : isEmergencyClose
                    ? 'Confirm Emergency Close'
                    : 'Apply Status Override'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}

