import { useState, useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ApiSuccess, QuestionBankItemDto } from '@exam-system/shared';
import { apiClient } from '../../../lib/axios';
import {
  getQuestionDifficultyBadge,
  getQuestionTypeLabel,
} from './teacherQuestionBank.utils';

interface DeleteQuestionBankModalProps {
  isOpen: boolean;
  item: QuestionBankItemDto | null;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export function DeleteQuestionBankModal({
  isOpen,
  item,
  onClose,
  onSuccess,
}: DeleteQuestionBankModalProps) {
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);

  // Keyboard accessibility: Escape to close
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
      void queryClient.invalidateQueries({ queryKey: ['teacher', 'question-bank'] });
      const message =
        res.message ||
        (item?.usageCount && item.usageCount > 0
          ? 'Question was archived to preserve assessment records.'
          : 'Question deleted permanently.');
      onSuccess(message);
      onClose();
    },
    onError: (err: unknown) => {
      const msg =
        err instanceof Error ? err.message : 'Failed to delete question bank item.';
      setServerError(msg);
    },
  });

  if (!isOpen || !item) return null;

  const usageCount = item.usageCount ?? 0;
  const isReferenced = usageCount > 0;
  const difficultyBadge = getQuestionDifficultyBadge(item.difficulty);

  return (
    <div
      className="teacher-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-qb-title"
    >
      <div className="teacher-modal">
        <div className="teacher-modal__header teacher-modal__header--danger">
          <div>
            <span className="teacher-modal__eyebrow" style={{ color: '#dc2626' }}>
              {isReferenced ? 'Institutional Archival' : 'Destructive Action'}
            </span>
            <h2 id="delete-qb-title" className="teacher-modal__title">
              {isReferenced ? 'Archive Question Bank Item' : 'Delete Question Bank Item'}
            </h2>
          </div>
          <button
            type="button"
            className="teacher-modal__close-btn"
            onClick={onClose}
            aria-label="Close modal"
          >
            ✕
          </button>
        </div>

        <div className="teacher-modal__body">
          {serverError && (
            <div className="teacher-alert-banner" role="alert">
              {serverError}
            </div>
          )}

          <div className="teacher-delete-warning">
            {isReferenced ? (
              <p>
                This question is currently referenced in{' '}
                <strong>{usageCount} examination paper{usageCount === 1 ? '' : 's'}</strong>. To
                preserve academic grading integrity and historical records, it will be{' '}
                <strong>safely archived</strong> rather than permanently removed.
              </p>
            ) : (
              <p>
                Are you sure you want to permanently delete this question from the Question Bank?
                This question has not been used in any examination papers and will be permanently
                purged.
              </p>
            )}
          </div>

          <div
            className="teacher-exam-summary-card"
            style={{ marginTop: '16px', background: '#f8fafc', padding: '16px', borderRadius: '8px' }}
          >
            <div style={{ display: 'flex', gap: '8px', marginBottom: '8px', flexWrap: 'wrap' }}>
              <span className="teacher-status-pill teacher-status-pill--active">
                {getQuestionTypeLabel(item.type)}
              </span>
              <span className={`teacher-difficulty-badge ${difficultyBadge.className}`}>
                {difficultyBadge.label}
              </span>
              <span className="teacher-status-pill">
                {item.defaultPoints} pt{item.defaultPoints === 1 ? '' : 's'}
              </span>
              <span className="teacher-status-pill">v{item.version}</span>
            </div>

            <p style={{ margin: 0, fontWeight: 600, color: '#1e293b', fontSize: '14px' }}>
              "{item.prompt}"
            </p>

            {item.tags && item.tags.length > 0 && (
              <div style={{ display: 'flex', gap: '4px', marginTop: '8px', flexWrap: 'wrap' }}>
                {item.tags.map((t) => (
                  <span
                    key={t}
                    style={{
                      fontSize: '11px',
                      background: '#e2e8f0',
                      padding: '2px 6px',
                      borderRadius: '4px',
                      color: '#475569',
                    }}
                  >
                    #{t}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="teacher-modal__footer">
          <button
            type="button"
            className="teacher-btn-secondary"
            onClick={onClose}
            disabled={deleteMutation.isPending}
          >
            Cancel
          </button>
          <button
            type="button"
            className="teacher-btn-danger"
            onClick={() => deleteMutation.mutate()}
            disabled={deleteMutation.isPending}
          >
            {deleteMutation.isPending
              ? isReferenced
                ? 'Archiving…'
                : 'Deleting…'
              : isReferenced
                ? 'Confirm Archival'
                : 'Permanently Delete'}
          </button>
        </div>
      </div>
    </div>
  );
}

