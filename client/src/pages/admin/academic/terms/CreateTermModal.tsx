import { useEffect, useState, useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import type { AcademicTermDto, ApiSuccess } from '@exam-system/shared';
import { apiClient } from '../../../../lib/axios';
import {
  validateTermInput,
  type TermFormErrors,
} from '../academicManagement.utils';

interface CreateTermModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (termName: string) => void;
}

export function CreateTermModal({
  isOpen,
  onClose,
  onSuccess,
}: CreateTermModalProps) {
  const queryClient = useQueryClient();
  const codeInputRef = useRef<HTMLInputElement>(null);

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [isCurrent, setIsCurrent] = useState(false);
  const [errors, setErrors] = useState<TermFormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setCode('');
      setName('');
      setStartDate('');
      setEndDate('');
      setIsCurrent(false);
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
      name: string;
      startDate: string;
      endDate: string;
      isCurrent: boolean;
    }) => {
      const { data } = await apiClient.post<ApiSuccess<AcademicTermDto>>(
        '/academic/terms',
        payload,
      );
      return data.data;
    },
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'terms'] });
      onSuccess(created.name);
      onClose();
    },
    onError: (err) => {
      if (axios.isAxiosError(err)) {
        if (err.response?.status === 409) {
          setErrors((prev) => ({
            ...prev,
            code: 'An academic term with this code already exists',
          }));
          return;
        }
        const message =
          (err.response?.data as { error?: { message?: string } })?.error?.message ??
          'Failed to create academic term.';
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

    const validation = validateTermInput({ code, name, startDate, endDate });
    if (!validation.isValid) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});
    createMutation.mutate({
      code: code.trim().toUpperCase(),
      name: name.trim(),
      startDate,
      endDate,
      isCurrent,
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
        aria-labelledby="create-term-title"
      >
        <div className="admin-modal__header">
          <h3 id="create-term-title" className="admin-modal__title">
            Add Academic Term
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
              <label htmlFor="term-code" className="admin-form-label">
                Term Code <span aria-hidden="true">*</span>
              </label>
              <input
                ref={codeInputRef}
                id="term-code"
                name="code"
                type="text"
                className="admin-form-input"
                placeholder="e.g. 2026-FALL"
                value={code}
                onChange={(e) => {
                  setCode(e.target.value);
                  if (errors.code) setErrors((prev) => ({ ...prev, code: undefined }));
                }}
                disabled={createMutation.isPending}
                aria-invalid={Boolean(errors.code)}
                aria-describedby={errors.code ? 'term-code-error' : 'term-code-hint'}
                required
              />
              <span id="term-code-hint" className="admin-form-hint">
                Unique identifier (e.g. 2026-FALL, 2027-SEM1). Uppercased automatically.
              </span>
              {errors.code && (
                <span id="term-code-error" className="admin-form-error" role="alert">
                  {errors.code}
                </span>
              )}
            </div>

            <div className="admin-form-group">
              <label htmlFor="term-name" className="admin-form-label">
                Term Name <span aria-hidden="true">*</span>
              </label>
              <input
                id="term-name"
                name="name"
                type="text"
                className="admin-form-input"
                placeholder="e.g. Fall Semester 2026"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (errors.name) setErrors((prev) => ({ ...prev, name: undefined }));
                }}
                disabled={createMutation.isPending}
                aria-invalid={Boolean(errors.name)}
                aria-describedby={errors.name ? 'term-name-error' : undefined}
                required
              />
              {errors.name && (
                <span id="term-name-error" className="admin-form-error" role="alert">
                  {errors.name}
                </span>
              )}
            </div>

            <div className="admin-form-row">
              <div className="admin-form-group admin-form-col">
                <label htmlFor="term-start-date" className="admin-form-label">
                  Start Date <span aria-hidden="true">*</span>
                </label>
                <input
                  id="term-start-date"
                  name="startDate"
                  type="date"
                  className="admin-form-input"
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    if (errors.startDate) setErrors((prev) => ({ ...prev, startDate: undefined }));
                  }}
                  disabled={createMutation.isPending}
                  aria-invalid={Boolean(errors.startDate)}
                  aria-describedby={errors.startDate ? 'term-start-error' : undefined}
                  required
                />
                {errors.startDate && (
                  <span id="term-start-error" className="admin-form-error" role="alert">
                    {errors.startDate}
                  </span>
                )}
              </div>

              <div className="admin-form-group admin-form-col">
                <label htmlFor="term-end-date" className="admin-form-label">
                  End Date <span aria-hidden="true">*</span>
                </label>
                <input
                  id="term-end-date"
                  name="endDate"
                  type="date"
                  className="admin-form-input"
                  value={endDate}
                  onChange={(e) => {
                    setEndDate(e.target.value);
                    if (errors.endDate) setErrors((prev) => ({ ...prev, endDate: undefined }));
                  }}
                  disabled={createMutation.isPending}
                  aria-invalid={Boolean(errors.endDate)}
                  aria-describedby={errors.endDate ? 'term-end-error' : undefined}
                  required
                />
                {errors.endDate && (
                  <span id="term-end-error" className="admin-form-error" role="alert">
                    {errors.endDate}
                  </span>
                )}
              </div>
            </div>

            <div className="admin-form-group admin-checkbox-group">
              <label className="admin-checkbox-label">
                <input
                  type="checkbox"
                  checked={isCurrent}
                  onChange={(e) => setIsCurrent(e.target.checked)}
                  disabled={createMutation.isPending}
                />
                <span>Set as the Current Academic Term</span>
              </label>
              <span className="admin-form-hint">
                Only one term can be active as current at any time. Selecting this will
                automatically unset any other current term.
              </span>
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
              {createMutation.isPending ? 'Creating Term…' : 'Create Term'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
