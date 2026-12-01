import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { AcademicStatus, type AcademicTermDto, type ApiSuccess } from '@exam-system/shared';
import { apiClient } from '../../../../lib/axios';

interface EditTermModalProps {
  term: AcademicTermDto | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (termName: string) => void;
}

export function EditTermModal({
  term,
  isOpen,
  onClose,
  onSuccess,
}: EditTermModalProps) {
  const queryClient = useQueryClient();

  const [name, setName] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [isCurrent, setIsCurrent] = useState(false);
  const [status, setStatus] = useState<AcademicStatus>(AcademicStatus.ACTIVE);
  const [dateError, setDateError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    if (term) {
      setName(term.name);
      setStartDate(term.startDate.slice(0, 10));
      setEndDate(term.endDate.slice(0, 10));
      setIsCurrent(term.isCurrent);
      setStatus(term.status);
      setDateError(null);
      setServerError(null);
    }
  }, [term, isOpen]);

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
      name: string;
      startDate: string;
      endDate: string;
      isCurrent: boolean;
      status: AcademicStatus;
    }) => {
      if (!term) throw new Error('No term selected');
      const { data } = await apiClient.patch<ApiSuccess<AcademicTermDto>>(
        `/academic/terms/${term.id}`,
        payload,
      );
      return data.data;
    },
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'terms'] });
      onSuccess(updated.name);
      onClose();
    },
    onError: (err) => {
      if (axios.isAxiosError(err)) {
        if (err.response?.status === 422) {
          setDateError('End date must be after start date.');
          return;
        }
        const message =
          (err.response?.data as { error?: { message?: string } })?.error?.message ??
          'Failed to update academic term.';
        setServerError(message);
        return;
      }
      setServerError('An unexpected network error occurred.');
    },
  });

  if (!isOpen || !term) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setServerError(null);
    setDateError(null);

    const start = new Date(startDate).getTime();
    const end = new Date(endDate).getTime();
    if (!startDate || !endDate || Number.isNaN(start) || Number.isNaN(end) || end <= start) {
      setDateError('End date must be after start date.');
      return;
    }

    updateMutation.mutate({
      name: name.trim(),
      startDate,
      endDate,
      isCurrent,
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
        aria-labelledby="edit-term-title"
      >
        <div className="admin-modal__header">
          <h3 id="edit-term-title" className="admin-modal__title">
            Edit Academic Term: {term.code}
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
              <label htmlFor="edit-term-code" className="admin-form-label">
                Term Code
              </label>
              <input
                id="edit-term-code"
                type="text"
                className="admin-form-input admin-form-input--readonly"
                value={term.code}
                disabled
              />
              <span className="admin-form-hint">Term codes cannot be changed after creation.</span>
            </div>

            <div className="admin-form-group">
              <label htmlFor="edit-term-name" className="admin-form-label">
                Term Name <span aria-hidden="true">*</span>
              </label>
              <input
                id="edit-term-name"
                name="name"
                type="text"
                className="admin-form-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={updateMutation.isPending}
                required
              />
            </div>

            <div className="admin-form-row">
              <div className="admin-form-group admin-form-col">
                <label htmlFor="edit-term-start" className="admin-form-label">
                  Start Date <span aria-hidden="true">*</span>
                </label>
                <input
                  id="edit-term-start"
                  name="startDate"
                  type="date"
                  className="admin-form-input"
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    setDateError(null);
                  }}
                  disabled={updateMutation.isPending}
                  required
                />
              </div>

              <div className="admin-form-group admin-form-col">
                <label htmlFor="edit-term-end" className="admin-form-label">
                  End Date <span aria-hidden="true">*</span>
                </label>
                <input
                  id="edit-term-end"
                  name="endDate"
                  type="date"
                  className="admin-form-input"
                  value={endDate}
                  onChange={(e) => {
                    setEndDate(e.target.value);
                    setDateError(null);
                  }}
                  disabled={updateMutation.isPending}
                  required
                />
              </div>
            </div>

            {dateError && (
              <div className="admin-form-error" role="alert" style={{ marginBottom: '16px' }}>
                {dateError}
              </div>
            )}

            <div className="admin-form-group">
              <label htmlFor="edit-term-status" className="admin-form-label">
                Status
              </label>
              <select
                id="edit-term-status"
                className="admin-select"
                value={status}
                onChange={(e) => {
                  const nextStatus = e.target.value as AcademicStatus;
                  setStatus(nextStatus);
                  if (nextStatus === AcademicStatus.ARCHIVED) {
                    setIsCurrent(false);
                  }
                }}
                disabled={updateMutation.isPending}
                style={{ width: '100%' }}
              >
                <option value={AcademicStatus.ACTIVE}>Active</option>
                <option value={AcademicStatus.ARCHIVED}>Archived</option>
              </select>
              {status === AcademicStatus.ARCHIVED && (
                <span className="admin-form-hint">
                  Archiving a term prevents new class offerings and unsets current term status.
                </span>
              )}
            </div>

            <div className="admin-form-group admin-checkbox-group">
              <label className="admin-checkbox-label">
                <input
                  type="checkbox"
                  checked={isCurrent}
                  onChange={(e) => setIsCurrent(e.target.checked)}
                  disabled={updateMutation.isPending || status === AcademicStatus.ARCHIVED}
                />
                <span>Current Academic Term</span>
              </label>
              <span className="admin-form-hint">
                Making this term current automatically unsets any other term as current.
              </span>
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
