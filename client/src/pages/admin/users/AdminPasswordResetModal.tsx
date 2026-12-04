import { FormEvent, useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import {
  extractApiErrorMessage,
  initiateAdminPasswordReset,
} from '../../../lib/passwordResetApi';
import { getStatusBadgeClass, getStatusLabel } from '../teachers/teacherManagement.utils';
import {
  getVerificationMethodOptions,
  type VerificationMethod,
} from './userManagement.utils';

export interface PasswordResetTargetUser {
  id: string;
  name: string;
  email: string;
  role: 'student' | 'teacher';
  status: string;
  studentFid?: string;
}

interface AdminPasswordResetModalProps {
  target: PasswordResetTargetUser | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export function AdminPasswordResetModal({
  target,
  isOpen,
  onClose,
  onSuccess,
}: AdminPasswordResetModalProps) {
  const [verificationMethod, setVerificationMethod] = useState<VerificationMethod>(
    'student_fid_and_email',
  );
  const [verifiedEmail, setVerifiedEmail] = useState('');
  const [confirmedIdentity, setConfirmedIdentity] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    if (target) {
      setVerificationMethod(
        target.role === 'student' ? 'student_fid_and_email' : 'institutional_email_and_id',
      );
      setVerifiedEmail('');
      setConfirmedIdentity(false);
      setServerError(null);
    }
  }, [target, isOpen]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const resetMutation = useMutation({
    mutationFn: async () => {
      if (!target) throw new Error('No user selected');
      return initiateAdminPasswordReset(target.id, {
        confirmedIdentity: true,
        verifiedEmail: verifiedEmail.trim().toLowerCase(),
        verificationMethod,
      });
    },
    onSuccess: (data) => {
      onSuccess(data.message);
      onClose();
    },
    onError: (err) => {
      const { message } = extractApiErrorMessage(
        err,
        'Unable to send the password reset email. Please verify email configuration and try again.',
      );
      setServerError(message);
    },
  });

  if (!isOpen || !target) return null;

  const normalizedEnteredEmail = verifiedEmail.trim().toLowerCase();
  const normalizedTargetEmail = target.email.trim().toLowerCase();
  const isEmailMatched = normalizedEnteredEmail === normalizedTargetEmail;
  const isAccountActive = target.status === 'active';
  const canSubmit =
    isAccountActive && isEmailMatched && confirmedIdentity && !resetMutation.isPending;

  const methodOptions = getVerificationMethodOptions(target.role);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setServerError(null);

    if (!isAccountActive) {
      setServerError('Only active accounts can receive a password reset email.');
      return;
    }
    if (!isEmailMatched) {
      setServerError('Enter the exact registered email address to verify identity.');
      return;
    }
    if (!confirmedIdentity) {
      setServerError('Confirm that you verified the user identity before proceeding.');
      return;
    }

    resetMutation.mutate();
  }

  return (
    <div
      className="admin-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !resetMutation.isPending) {
          onClose();
        }
      }}
    >
      <div
        className="admin-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-password-reset-title"
      >
        <div className="admin-modal__header">
          <h3 id="admin-password-reset-title" className="admin-modal__title">
            Confirm Password Reset
          </h3>
          <button
            type="button"
            className="admin-modal__close"
            onClick={onClose}
            disabled={resetMutation.isPending}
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
              <strong>{target.name}</strong>
              <small>
                Role: {target.role === 'student' ? 'Student' : 'Teacher'} · {target.email}
              </small>
              {target.studentFid && <small>Student FID: {target.studentFid}</small>}
              <div style={{ marginTop: '6px' }}>
                <span className={getStatusBadgeClass(target.status)}>
                  <span className="status-dot" aria-hidden="true" />
                  {getStatusLabel(target.status)}
                </span>
              </div>
            </div>

            {!isAccountActive && (
              <div className="admin-warning-box" role="alert">
                <strong>Account Inactive:</strong>
                <span>
                  {' '}This account is currently {getStatusLabel(target.status).toLowerCase()}.
                  Accounts must be active before sending a password reset link.
                </span>
              </div>
            )}

            <div className="admin-form-group">
              <label htmlFor="reset-verification-method" className="admin-form-label">
                Identity verification check
              </label>
              <select
                id="reset-verification-method"
                className="admin-select"
                style={{ width: '100%' }}
                value={verificationMethod}
                onChange={(e) => setVerificationMethod(e.target.value as VerificationMethod)}
                disabled={resetMutation.isPending || !isAccountActive}
              >
                {methodOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="admin-form-group">
              <label htmlFor="reset-confirm-email" className="admin-form-label">
                Confirm user&apos;s registered email
              </label>
              <input
                id="reset-confirm-email"
                type="email"
                className="admin-form-input"
                placeholder={target.email}
                value={verifiedEmail}
                onChange={(e) => setVerifiedEmail(e.target.value)}
                disabled={resetMutation.isPending || !isAccountActive}
                required
              />
              <span className="admin-form-hint">
                Re-enter <strong>{target.email}</strong> to prevent sending a reset link to the
                wrong account.
              </span>
            </div>

            <div className="admin-form-group">
              <label
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '8px',
                  fontSize: '13px',
                  color: '#334155',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={confirmedIdentity}
                  onChange={(e) => setConfirmedIdentity(e.target.checked)}
                  disabled={resetMutation.isPending || !isAccountActive}
                  style={{ marginTop: '3px' }}
                />
                <span>
                  I have verified this user&apos;s identity using existing institutional records and
                  authorize dispatching a single-use password reset link.
                </span>
              </label>
            </div>

            <div className="admin-warning-box" role="note">
              <strong>Zero-Password Exposure Policy:</strong>
              <span>
                {' '}Administrators never view or set user passwords. The user will receive a
                single-use link expiring in 20 minutes to choose a new password, and all existing
                sessions will be revoked upon reset.
              </span>
            </div>
          </div>

          <div className="admin-modal__footer">
            <button
              type="button"
              className="admin-btn-secondary"
              onClick={onClose}
              disabled={resetMutation.isPending}
            >
              Cancel
            </button>
            <button type="submit" className="admin-btn-primary" disabled={!canSubmit}>
              {resetMutation.isPending ? 'Sending Reset Link…' : 'Send Reset Link'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
