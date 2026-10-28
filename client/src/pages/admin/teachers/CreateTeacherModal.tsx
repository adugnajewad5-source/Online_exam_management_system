import { useEffect, useState, useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import type { ApiSuccess } from '@exam-system/shared';
import { apiClient } from '../../../lib/axios';
import {
  UNIVERSITY_EMAIL_DOMAIN,
  validateTeacherInput,
  type TeacherFormErrors,
} from './teacherManagement.utils';

interface CreateTeacherModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (teacherName: string) => void;
}

export function CreateTeacherModal({
  isOpen,
  onClose,
  onSuccess,
}: CreateTeacherModalProps) {
  const queryClient = useQueryClient();
  const nameInputRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<TeacherFormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setName('');
      setEmail('');
      setPassword('');
      setErrors({});
      setServerError(null);
      setTimeout(() => {
        nameInputRef.current?.focus();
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
    mutationFn: async (payload: { name: string; email: string; password: string }) => {
      const { data } = await apiClient.post<
        ApiSuccess<{ id: string; name: string; email: string; role: string; status: string }>
      >('/users/teachers', payload);
      return data.data;
    },
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'teachers'] });
      onSuccess(created.name);
      onClose();
    },
    onError: (err) => {
      if (axios.isAxiosError(err)) {
        if (err.response?.status === 409) {
          setErrors((prev) => ({
            ...prev,
            email: 'An account already exists for this email address',
          }));
          return;
        }
        const message =
          (err.response?.data as { error?: { message?: string } })?.error?.message ??
          'Failed to create teacher account.';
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

    const validation = validateTeacherInput({ name, email, password });
    if (!validation.isValid) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});
    createMutation.mutate({
      name: name.trim(),
      email: email.trim().toLowerCase(),
      password,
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
        aria-labelledby="create-teacher-title"
      >
        <div className="admin-modal__header">
          <h3 id="create-teacher-title" className="admin-modal__title">
            Add New Teacher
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
              <label htmlFor="teacher-name" className="admin-form-label">
                Full Name <span aria-hidden="true">*</span>
              </label>
              <input
                ref={nameInputRef}
                id="teacher-name"
                name="name"
                type="text"
                className="admin-form-input"
                placeholder="e.g. Dr. Abebe Bekele"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (errors.name) setErrors((prev) => ({ ...prev, name: undefined }));
                }}
                disabled={createMutation.isPending}
                aria-invalid={Boolean(errors.name)}
                aria-describedby={errors.name ? 'teacher-name-error' : undefined}
                required
              />
              {errors.name && (
                <span id="teacher-name-error" className="admin-form-error" role="alert">
                  {errors.name}
                </span>
              )}
            </div>

            <div className="admin-form-group">
              <label htmlFor="teacher-email" className="admin-form-label">
                University Email <span aria-hidden="true">*</span>
              </label>
              <input
                id="teacher-email"
                name="email"
                type="email"
                className="admin-form-input"
                placeholder={`username@${UNIVERSITY_EMAIL_DOMAIN}`}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (errors.email) setErrors((prev) => ({ ...prev, email: undefined }));
                }}
                disabled={createMutation.isPending}
                aria-invalid={Boolean(errors.email)}
                aria-describedby={
                  errors.email ? 'teacher-email-error' : 'teacher-email-hint'
                }
                required
              />
              <span id="teacher-email-hint" className="admin-form-hint">
                Must end with @{UNIVERSITY_EMAIL_DOMAIN}
              </span>
              {errors.email && (
                <span id="teacher-email-error" className="admin-form-error" role="alert">
                  {errors.email}
                </span>
              )}
            </div>

            <div className="admin-form-group">
              <label htmlFor="teacher-password" className="admin-form-label">
                Temporary Password <span aria-hidden="true">*</span>
              </label>
              <input
                id="teacher-password"
                name="password"
                type="password"
                className="admin-form-input"
                placeholder="At least 12 characters"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (errors.password) setErrors((prev) => ({ ...prev, password: undefined }));
                }}
                disabled={createMutation.isPending}
                aria-invalid={Boolean(errors.password)}
                aria-describedby={
                  errors.password ? 'teacher-password-error' : 'teacher-password-hint'
                }
                required
              />
              <span id="teacher-password-hint" className="admin-form-hint">
                Minimum 12 characters. The teacher can sign in and change this later.
              </span>
              {errors.password && (
                <span
                  id="teacher-password-error"
                  className="admin-form-error"
                  role="alert"
                >
                  {errors.password}
                </span>
              )}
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
              {createMutation.isPending ? 'Creating Account…' : 'Create Teacher'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
