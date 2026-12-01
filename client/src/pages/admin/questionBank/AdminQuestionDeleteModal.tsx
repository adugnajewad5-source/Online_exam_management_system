import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import type { ApiSuccess, QuestionBankItemDto } from '@exam-system/shared';
import { apiClient } from '../../../lib/axios';
import { formatAdminQuestionActionFeedback } from './adminQuestionBank.utils';

interface AdminQuestionDeleteModalProps {
  isOpen: boolean;
  item: QuestionBankItemDto | null;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export function AdminQuestionDeleteModal({
  isOpen,
  item,
  onClose,
  onSuccess,
}: AdminQuestionDeleteModalProps) {
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (isOpen) {
      setServerError(null);
    }
  }, [isOpen]);

  const deleteMutation = useMutation({
    mutationFn: async () => {
      if (!item) throw new Error('No question selected');
      const { data } = await apiClient.delete<ApiSuccess<QuestionBankItemDto | void>>(
        `/question-bank/${item.id}`,
      );
      return data;
    },
    onSuccess: (res) => {
      void queryClient.invalidateQueries({
        queryKey: ['admin', 'question-bank'],
      });
      const message = formatAdminQuestionActionFeedback({
        action: 'delete',
        message: res.message,
      });
      onSuccess(message);
      onClose();
    },
    onError: (err: unknown) => {
      let msg = 'Failed to process question deletion/archival.';
      if (axios.isAxiosError(err)) {
        if (
          err.response?.data &&
          typeof err.response.data === 'object' &&
          'error' in err.response.data
        ) {
          const apiError = (err.response.data as { error?: { message?: string } }).error;
          if (apiError?.message) msg = apiError.message;
        } else if (err.response?.status === 404) {
          msg = 'Question was not found or was already deleted.';
        } else if (err.response?.status === 403) {
          msg = 'You do not have administrative permission to delete this question.';
        }
      } else if (err instanceof Error) {
        msg = err.message;
      }
      setServerError(msg);
    },
  });

  if (!isOpen || !item) {
    return null;
  }

  const promptPreview =
    item.prompt.length > 140
      ? `${item.prompt.slice(0, 140)}…`
      : item.prompt;

  return (
    <div
      className="admin-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-delete-modal-title"
    >
      <div className="admin-modal">
        <div className="admin-modal__header">
          <div>
            <span
              style={{
                display: 'block',
                fontSize: '11px',
                fontWeight: 600,
                color: '#dc2626',
                textTransform: 'uppercase',
                letterSpacing: '.05em',
                marginBottom: '2px',
              }}
            >
              Institutional Oversight Policy
            </span>
            <h2 id="admin-delete-modal-title" className="admin-modal__title">
              Delete or Archive Question
            </h2>
          </div>
          <button
            type="button"
            className="admin-modal__close"
            onClick={onClose}
            disabled={deleteMutation.isPending}
            aria-label="Close delete modal"
          >
            ✕
          </button>
        </div>

        <div className="admin-modal__body">
          {serverError && (
            <div className="admin-modal-error" role="alert">
              {serverError}
            </div>
          )}

          <p style={{ margin: '0 0 12px', fontSize: '13px', color: '#334155', lineHeight: '1.5' }}>
            Are you sure you want to proceed with deleting or archiving this institutional question?
          </p>

          <div
            style={{
              padding: '12px 14px',
              borderRadius: '8px',
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              marginBottom: '14px',
              fontSize: '13px',
            }}
          >
            <div style={{ fontWeight: 600, color: '#1e293b', marginBottom: '4px' }}>
              &ldquo;{promptPreview}&rdquo;
            </div>
            <div style={{ fontSize: '12px', color: '#64748b' }}>
              Course: {item.courseCode ?? 'N/A'} • Type: {item.type} • Version: v{item.version}
            </div>
          </div>

          <div
            style={{
              padding: '10px 14px',
              borderRadius: '8px',
              background: '#fffbeb',
              border: '1px solid #fef3c7',
              color: '#92400e',
              fontSize: '12px',
              lineHeight: '1.5',
            }}
          >
            <strong>Authoritative Retention Notice:</strong> If this question has never been used
            in any examination, it will be <strong>permanently deleted</strong>. If historical examination
            references or derivative questions exist, the backend will preserve assessment integrity by
            <strong> archiving it</strong> instead.
          </div>
        </div>

        <div className="admin-modal__footer">
          <button
            type="button"
            className="admin-btn-secondary"
            onClick={onClose}
            disabled={deleteMutation.isPending}
          >
            Cancel
          </button>
          <button
            type="button"
            className="admin-btn-danger"
            onClick={() => deleteMutation.mutate()}
            disabled={deleteMutation.isPending}
          >
            {deleteMutation.isPending ? 'Processing…' : 'Confirm Action'}
          </button>
        </div>
      </div>
    </div>
  );
}

