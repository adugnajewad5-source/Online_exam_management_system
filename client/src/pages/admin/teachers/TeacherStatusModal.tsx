import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { UserStatus, type ApiSuccess, type TeacherSummaryDto } from '@exam-system/shared';
import { apiClient } from '../../../lib/axios';

interface TeacherStatusModalProps {
  teacher: TeacherSummaryDto | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (teacherName: string, newStatus: string) => void;
}

export function TeacherStatusModal({
  teacher,
  isOpen,
  onClose,
  onSuccess,
}: TeacherStatusModalProps) {
  const queryClient = useQueryClient();
  const [selectedStatus, setSelectedStatus] = useState<UserStatus>(UserStatus.ACTIVE);
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    if (teacher) {
      setSelectedStatus(teacher.status);
      setServerError(null);
    }
  }, [teacher, isOpen]);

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
    mutationFn: async (payload: { status: UserStatus }) => {
      if (!teacher) throw new Error('No teacher selected');
      const { data } = await apiClient.patch<
        ApiSuccess<{ id: string; name: string; email: string; status: UserStatus }>
      >(`/users/teachers/${teacher.id}/status`, payload);
      return data.data;
    },
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'teachers'] });
      onSuccess(updated.name, updated.status);
      onClose();
    },
    onError: (err) => {
      if (axios.isAxiosError(err)) {
        const message =
          (err.response?.data as { error?: { message?: string } })?.error?.message ??
          'Failed to update teacher account status.';
        setServerError(message);
        return;
      }
      setServerError('An unexpected network error occurred.');
    },
  });

  if (!isOpen || !teacher) return null;

  const isStatusUnchanged = selectedStatus === teacher.status;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isStatusUnchanged) {
      onClose();
      return;
    }
    updateMutation.mutate({ status: selectedStatus });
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
        aria-labelledby="teacher-status-title"
      >
        <div className="admin-modal__header">
          <h3 id="teacher-status-title" className="admin-modal__title">
            Manage Teacher Status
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

        <form onSubmit={handleSubmit}>
          <div className="admin-modal__body">
            {serverError && (
              <div
                className="admin-feedback-banner admin-feedback-banner--error"
                role="alert"
              >
                <span>{serverError}</span>
              </div>
            )}

            <div className="admin-account-summary">
              <strong>{teacher.name}</strong>
              <small>{teacher.email}</small>
            </div>

            <fieldset className="admin-status-fieldset">
              <legend className="admin-form-label">Account Status</legend>

              <label className="admin-status-option">
                <input
                  type="radio"
                  name="teacher-status"
                  value={UserStatus.ACTIVE}
                  checked={selectedStatus === UserStatus.ACTIVE}
                  onChange={() => setSelectedStatus(UserStatus.ACTIVE)}
                  disabled={updateMutation.isPending}
                />
                <div>
                  <span className="admin-status-option__title">Active</span>
                  <span className="admin-status-option__desc">
                    Full access to assigned classes and grading workflows.
                  </span>
                </div>
              </label>

              <label className="admin-status-option">
                <input
                  type="radio"
                  name="teacher-status"
                  value={UserStatus.LOCKED}
                  checked={selectedStatus === UserStatus.LOCKED}
                  onChange={() => setSelectedStatus(UserStatus.LOCKED)}
                  disabled={updateMutation.isPending}
                />
                <div>
                  <span className="admin-status-option__title">Locked</span>
                  <span className="admin-status-option__desc">
                    Temporarily lock account. Prevents login until unlocked.
                  </span>
                </div>
              </label>

              <label className="admin-status-option">
                <input
                  type="radio"
                  name="teacher-status"
                  value={UserStatus.DEACTIVATED}
                  checked={selectedStatus === UserStatus.DEACTIVATED}
                  onChange={() => setSelectedStatus(UserStatus.DEACTIVATED)}
                  disabled={updateMutation.isPending}
                />
                <div>
                  <span className="admin-status-option__title">Deactivated</span>
                  <span className="admin-status-option__desc">
                    Indefinitely disable access. Preserves historical records.
                  </span>
                </div>
              </label>
            </fieldset>

            {selectedStatus !== UserStatus.ACTIVE && (
              <div className="admin-warning-box" role="status">
                <strong>Session Revocation Notice:</strong>
                <span>
                  {' '}Setting this status immediately terminates all active sessions for
                  this teacher and increments their security token version.
                </span>
              </div>
            )}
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
              disabled={updateMutation.isPending || isStatusUnchanged}
            >
              {updateMutation.isPending ? 'Updating…' : 'Save Status'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
