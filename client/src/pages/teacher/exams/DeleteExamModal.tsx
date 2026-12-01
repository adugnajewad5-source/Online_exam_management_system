import { useState, useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ExamStatus, type ExamDto, type ApiSuccess } from '@exam-system/shared';
import { apiClient } from '../../../lib/axios';
import { getExamErrorMessage } from './teacherExams.utils';

interface DeleteExamModalProps {
  isOpen: boolean;
  exam: ExamDto | null;
  onClose: () => void;
  onSuccess: (deletedExamId: string) => void;
}

export function DeleteExamModal({
  isOpen,
  exam,
  onClose,
  onSuccess,
}: DeleteExamModalProps) {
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
      if (!exam) throw new Error('No examination selected');
      const { data } = await apiClient.delete<ApiSuccess<void>>(`/exams/${exam.id}`);
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['teacher', 'exams'] });
      if (exam) {
        onSuccess(exam.id);
      }
      onClose();
    },
    onError: (err) => {
      setServerError(
        getExamErrorMessage(
          err,
          'Failed to delete examination. Only draft examinations can be deleted.',
        ),
      );
    },
  });

  if (!isOpen || !exam) return null;

  const isDraft = exam.status === ExamStatus.DRAFT;
  const questionCount = exam.questionCount ?? 0;

  return (
    <div
      className="teacher-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-exam-title"
    >
      <div className="teacher-modal">
        <div className="teacher-modal__header teacher-modal__header--danger">
          <div>
            <span className="teacher-modal__eyebrow" style={{ color: '#dc2626' }}>
              Destructive Action
            </span>
            <h2 id="delete-exam-title" className="teacher-modal__title">
              Delete Examination Draft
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

          {!isDraft ? (
            <div className="teacher-alert-banner" role="alert">
              This examination is in <strong>{exam.status}</strong> status. Only draft examinations can be deleted. Scheduled, active, or finalized examinations cannot be purged.
            </div>
          ) : (
            <div className="teacher-delete-confirm-card">
              <p>
                Are you sure you want to permanently delete the draft examination{' '}
                <strong>&ldquo;{exam.title}&rdquo;</strong>?
              </p>
              <div className="teacher-delete-summary">
                <div>
                  <small>Class Section</small>
                  <strong>
                    {exam.course?.code ?? 'Course'} · Section {exam.class?.sectionCode ?? 'A'}
                  </strong>
                </div>
                <div>
                  <small>Questions</small>
                  <strong style={{ color: questionCount > 0 ? '#b91c1c' : 'inherit' }}>
                    {questionCount} question{questionCount === 1 ? '' : 's'} will be deleted
                  </strong>
                </div>
                <div>
                  <small>Total Marks</small>
                  <strong>{exam.totalMarks} marks</strong>
                </div>
              </div>
              <p className="teacher-delete-warning">
                This operation is irreversible. The examination and all its associated question items will be permanently removed from the institutional database.
              </p>
            </div>
          )}
        </div>

        <div className="teacher-modal__footer">
          <span className="teacher-modal__footer-meta">
            Examination ID: <code>{exam.id}</code>
          </span>
          <div style={{ display: 'flex', gap: '10px' }}>
            <button
              type="button"
              className="teacher-btn-secondary"
              onClick={onClose}
              disabled={deleteMutation.isPending}
            >
              Cancel
            </button>
            {isDraft && (
              <button
                type="button"
                className="teacher-btn-danger"
                onClick={() => deleteMutation.mutate()}
                disabled={deleteMutation.isPending}
              >
                {deleteMutation.isPending ? 'Deleting…' : 'Delete Examination & Questions'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

