import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import type { RegistrationPortalStatusDto } from '@exam-system/shared';
import { ContentState } from '../../../components/ui/ContentState';
import {
  fetchAdminRegistrationPortalStatus,
  updateAdminRegistrationPortalStatus,
} from '../../../lib/registrationPortalApi';
import {
  formatPortalTimestamp,
  getPortalStatusBadgeText,
} from './registrationPortal.utils';

export interface StudentRegistrationPortalSectionProps {
  embedded?: boolean;
}

export function StudentRegistrationPortalSection({
  embedded = false,
}: StudentRegistrationPortalSectionProps) {
  const queryClient = useQueryClient();
  const [selectedIsOpen, setSelectedIsOpen] = useState<boolean | null>(null);
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const portalQuery = useQuery<RegistrationPortalStatusDto>({
    queryKey: ['admin', 'registration-portal'],
    queryFn: fetchAdminRegistrationPortalStatus,
  });

  useEffect(() => {
    if (portalQuery.data !== undefined && selectedIsOpen === null) {
      setSelectedIsOpen(portalQuery.data.isOpen);
    }
  }, [portalQuery.data, selectedIsOpen]);

  const updateMutation = useMutation({
    mutationFn: updateAdminRegistrationPortalStatus,
    onSuccess: (result) => {
      queryClient.setQueryData(['admin', 'registration-portal'], result.portal);
      queryClient.setQueryData(['registration-portal-status'], result.portal);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'registration-portal'] });
      void queryClient.invalidateQueries({ queryKey: ['registration-portal-status'] });
      setSelectedIsOpen(result.portal.isOpen);
      setConfirmCloseOpen(false);
      setFeedback({
        type: 'success',
        message: result.message ?? getPortalStatusBadgeText(result.portal.isOpen),
      });
    },
    onError: (error) => {
      setConfirmCloseOpen(false);
      let message = 'Could not update the student registration portal status. Please try again.';
      if (axios.isAxiosError(error)) {
        const apiMessage = (
          error.response?.data as { error?: { message?: string } } | undefined
        )?.error?.message;
        if (apiMessage) {
          message = apiMessage;
        }
      }
      setFeedback({ type: 'error', message });
    },
  });

  useEffect(() => {
    if (!confirmCloseOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !updateMutation.isPending) {
        setConfirmCloseOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [confirmCloseOpen, updateMutation.isPending]);

  const currentIsOpen = portalQuery.data?.isOpen ?? false;
  const draftIsOpen = selectedIsOpen ?? currentIsOpen;
  const hasUnsavedChange =
    portalQuery.isSuccess && draftIsOpen !== portalQuery.data.isOpen;

  function handleSaveClick() {
    setFeedback(null);
    if (!portalQuery.isSuccess) return;
    if (!draftIsOpen && portalQuery.data.isOpen) {
      setConfirmCloseOpen(true);
      return;
    }
    updateMutation.mutate(draftIsOpen);
  }

  return (
    <section
      className={embedded ? 'admin-portal-card admin-portal-card--embedded' : 'admin-portal-card'}
      aria-labelledby="student-portal-management-title"
    >
      <div className="admin-portal-card__header">
        <div>
          <h3 id="student-portal-management-title" className="admin-portal-card__title">
            Student Registration Portal Management
          </h3>
          <p className="admin-portal-card__subtitle">
            Control whether new students can submit self-registration applications. Existing student,
            teacher, and administrator sign-in remains active regardless of portal status.
          </p>
        </div>

        {portalQuery.isSuccess && (
          <span
            className={`admin-status-pill ${
              currentIsOpen ? 'admin-status-pill--active' : 'admin-status-pill--deactivated'
            }`}
          >
            <span className="status-dot" aria-hidden="true" />
            {getPortalStatusBadgeText(currentIsOpen)}
          </span>
        )}
      </div>

      {feedback && (
        <div
          className={`admin-feedback-banner admin-feedback-banner--${feedback.type}`}
          role={feedback.type === 'error' ? 'alert' : 'status'}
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

      {portalQuery.isPending && (
        <ContentState
          kind="loading"
          title="Loading portal status"
          message="Checking the saved student registration portal state."
        />
      )}

      {portalQuery.isError && (
        <ContentState
          kind="error"
          title="Could not load portal status"
          message="Verify your administrator session and backend connection, then retry."
          onRetry={() => void portalQuery.refetch()}
        />
      )}

      {portalQuery.isSuccess && (
        <div className="admin-portal-card__body">
          <div className="admin-portal-options" role="radiogroup" aria-label="Portal availability">
            <label
              className={`admin-portal-option${draftIsOpen ? ' is-selected is-open' : ''}`}
            >
              <input
                type="radio"
                name="student-registration-portal-status"
                checked={draftIsOpen}
                disabled={updateMutation.isPending}
                onChange={() => {
                  setSelectedIsOpen(true);
                  setFeedback(null);
                }}
              />
              <div>
                <strong>OPEN — Students can register.</strong>
                <span>
                  Displays the registration form to new students and accepts pending applications.
                </span>
              </div>
            </label>

            <label
              className={`admin-portal-option${!draftIsOpen ? ' is-selected is-closed' : ''}`}
            >
              <input
                type="radio"
                name="student-registration-portal-status"
                checked={!draftIsOpen}
                disabled={updateMutation.isPending}
                onChange={() => {
                  setSelectedIsOpen(false);
                  setFeedback(null);
                }}
              />
              <div>
                <strong>CLOSED — New student registration is disabled.</strong>
                <span>
                  Hides registration submission and informs applicants that the portal is closed.
                </span>
              </div>
            </label>
          </div>

          <div className="admin-portal-card__footer">
            <p className="admin-portal-card__meta">
              Last updated: {formatPortalTimestamp(portalQuery.data.updatedAt)}
            </p>
            <div className="admin-portal-card__actions">
              <button
                type="button"
                className="admin-btn-secondary"
                disabled={portalQuery.isFetching || updateMutation.isPending}
                onClick={() => {
                  setSelectedIsOpen(null);
                  void portalQuery.refetch();
                }}
              >
                {portalQuery.isFetching ? 'Refreshing…' : 'Refresh'}
              </button>
              <button
                type="button"
                className="admin-btn-primary"
                disabled={!hasUnsavedChange || updateMutation.isPending}
                onClick={handleSaveClick}
              >
                {updateMutation.isPending ? 'Saving changes…' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmCloseOpen && (
        <div
          className="admin-modal-backdrop"
          role="presentation"
          onClick={() => {
            if (!updateMutation.isPending) setConfirmCloseOpen(false);
          }}
        >
          <div
            className="admin-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-close-portal-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="admin-modal__header">
              <h2 id="confirm-close-portal-title" className="admin-modal__title">
                Close Student Registration Portal?
              </h2>
              <button
                type="button"
                className="admin-modal__close"
                aria-label="Cancel closing portal"
                disabled={updateMutation.isPending}
                onClick={() => setConfirmCloseOpen(false)}
              >
                ×
              </button>
            </div>
            <div className="admin-modal__body">
              <p className="admin-portal-confirm-copy">
                Closing the portal will immediately change its status to{' '}
                <strong>CLOSED — New student registration is disabled.</strong> New students will not
                be able to submit applications until an administrator reopens it. Existing approved
                students can continue logging in normally.
              </p>
            </div>
            <div className="admin-modal__footer">
              <button
                type="button"
                className="admin-btn-secondary"
                disabled={updateMutation.isPending}
                onClick={() => setConfirmCloseOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="admin-btn-action admin-btn-action--reject"
                style={{ height: '38px', padding: '0 16px', fontSize: '12px' }}
                disabled={updateMutation.isPending}
                onClick={() => updateMutation.mutate(false)}
              >
                {updateMutation.isPending ? 'Closing portal…' : 'Confirm Close Portal'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
