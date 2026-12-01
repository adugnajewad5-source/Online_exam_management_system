import React, { useState, useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  type ApiSuccess,
  type ExamDto,
  type QuestionDto,
  type QuestionBankItemDto,
  QuestionType,
} from '@exam-system/shared';
import { apiClient } from '../../../lib/axios';
import {
  getExamErrorMessage,
  getQuestionDifficultyBadge,
  getQuestionTypeLabel,
  validateExportTags,
} from './teacherExams.utils';

export interface ExportQuestionModalProps {
  isOpen: boolean;
  exam: ExamDto | null;
  question: QuestionDto | null;
  onClose: () => void;
  onSuccess: (exportedItem: QuestionBankItemDto) => void;
}

export function ExportQuestionModal({
  isOpen,
  exam,
  question,
  onClose,
  onSuccess,
}: ExportQuestionModalProps) {
  const queryClient = useQueryClient();
  const examId = exam?.id;
  const questionId = question?.id;

  const [tagInput, setTagInput] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [tagError, setTagError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  // Reset state when opening for a question
  useEffect(() => {
    if (isOpen && question) {
      setTagInput('');
      setTags([]);
      setTagError(null);
      setServerError(null);
    }
  }, [isOpen, question, questionId]);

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

  // Export mutation
  const exportMutation = useMutation({
    mutationFn: async (payload: { tags: string[] }) => {
      if (!examId || !questionId) throw new Error('Missing examination or question identifier');
      const { data } = await apiClient.post<ApiSuccess<QuestionBankItemDto>>(
        `/exams/${examId}/questions/${questionId}/export-bank`,
        payload,
      );
      return data.data;
    },
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: ['teacher', 'exams', examId] });
      void queryClient.invalidateQueries({ queryKey: ['teacher', 'question-bank'] });
      onSuccess(data);
      onClose();
    },
    onError: (err) => {
      // Preserve entered tags and keep modal open upon HTTP 409 or any error
      setServerError(getExamErrorMessage(err, 'Failed to export question to Question Bank.'));
    },
  });

  const handleAddTag = () => {
    if (!tagInput.trim()) return;
    setTagError(null);

    const validation = validateExportTags([...tags, tagInput]);
    if (!validation.isValid) {
      setTagError(validation.error || 'Invalid tag format.');
      return;
    }

    setTags(validation.tags);
    setTagInput('');
  };

  const handleKeyDownInput = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      handleAddTag();
    }
  };

  const handleRemoveTag = (tagToRemove: string) => {
    setTags((prev) => prev.filter((t) => t !== tagToRemove));
    setTagError(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setServerError(null);
    setTagError(null);

    // If there is any uncommitted text in tagInput, validate and include it
    let finalTags = [...tags];
    if (tagInput.trim()) {
      const validation = validateExportTags([...tags, tagInput]);
      if (!validation.isValid) {
        setTagError(validation.error || 'Invalid tag format.');
        return;
      }
      finalTags = validation.tags;
      setTags(finalTags);
      setTagInput('');
    }

    exportMutation.mutate({ tags: finalTags });
  };

  if (!isOpen || !exam || !question) return null;

  const diffBadge = getQuestionDifficultyBadge(question.difficulty);

  return (
    <div
      className="teacher-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-question-modal-title"
    >
      <div className="teacher-modal teacher-modal--md">
        {/* Modal Header */}
        <div className="teacher-modal__header">
          <div>
            <div className="teacher-modal__eyebrow">
              {exam.course?.code ?? 'Course'} · Question #{question.order}
            </div>
            <h2 id="export-question-modal-title" className="teacher-modal__title">
              Export Question to Bank
            </h2>
          </div>
          <button
            type="button"
            className="teacher-modal__close-btn"
            onClick={onClose}
            aria-label="Close export modal"
          >
            ✕
          </button>
        </div>

        {/* Modal Body */}
        <form onSubmit={handleSubmit}>
          <div className="teacher-modal__body">
            {serverError && (
              <div className="teacher-alert-banner" role="alert">
                {serverError}
              </div>
            )}

            <div className="teacher-alert-banner teacher-alert-banner--warning" role="region" aria-label="Export notice">
              ℹ️ <strong>Repository Archival Notice:</strong> Exporting this question creates a permanent, reusable
              entry in the <strong>{exam.course?.code ?? 'Course'}</strong> Question Bank with an initial usage count of 1.
              Once linked, this exam question cannot be re-exported.
            </div>

            {/* Question Preview Box */}
            <div className="teacher-export-preview" aria-label="Question preview">
              <div className="teacher-question-card__meta" style={{ marginBottom: 8 }}>
                <span className="teacher-question-number">Question #{question.order}</span>
                <span className="teacher-question-type-badge">
                  {getQuestionTypeLabel(question.type)}
                </span>
                <span className={`teacher-difficulty-badge ${diffBadge.className}`}>
                  {diffBadge.label}
                </span>
                <span className="teacher-points-badge">
                  {question.points} pt{question.points === 1 ? '' : 's'}
                </span>
              </div>

              <p className="teacher-import-item__prompt" style={{ fontSize: 14 }}>
                {question.prompt}
              </p>

              {question.options && question.options.length > 0 && (
                <div style={{ marginTop: 8, fontSize: 12, color: '#475569' }}>
                  <strong>Options:</strong> {question.options.map((o) => o.text).join(' · ')}
                </div>
              )}

              {question.type === QuestionType.TRUE_FALSE && (
                <div style={{ marginTop: 6, fontSize: 12, color: '#475569' }}>
                  <strong>Key:</strong> {question.correctAnswer === true ? 'True' : 'False'}
                </div>
              )}
            </div>

            {/* Tags Input */}
            <div className="teacher-form-group teacher-export-tags-group">
              <label htmlFor="export-tag-input" className="teacher-form-label">
                Categorization Tags <small className="teacher-form-optional">(Optional, max 50 chars each)</small>
              </label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  id="export-tag-input"
                  type="text"
                  className={`teacher-form-input ${tagError ? 'teacher-form-input--error' : ''}`}
                  placeholder="e.g. recursion, sorting, midterm-2026…"
                  value={tagInput}
                  onChange={(e) => {
                    setTagInput(e.target.value);
                    setTagError(null);
                  }}
                  onKeyDown={handleKeyDownInput}
                  disabled={exportMutation.isPending}
                />
                <button
                  type="button"
                  className="teacher-btn-secondary"
                  onClick={handleAddTag}
                  disabled={!tagInput.trim() || exportMutation.isPending}
                >
                  Add Tag
                </button>
              </div>

              {tagError && (
                <span className="teacher-form-error" role="alert" style={{ marginTop: 4 }}>
                  {tagError}
                </span>
              )}

              <small className="teacher-form-hint">
                Press Enter or comma to add each tag. Tags allow searching and filtering questions in the Question Bank.
              </small>

              {/* Tag Pills */}
              {tags.length > 0 && (
                <div className="teacher-tag-pills" aria-label="Selected tags" style={{ marginTop: 8 }}>
                  {tags.map((tag) => (
                    <span key={tag} className="teacher-tag-pill">
                      #{tag}
                      <button
                        type="button"
                        className="teacher-tag-pill__remove"
                        onClick={() => handleRemoveTag(tag)}
                        aria-label={`Remove tag ${tag}`}
                        disabled={exportMutation.isPending}
                      >
                        ✕
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Modal Footer */}
          <div className="teacher-modal__footer">
            <span className="teacher-modal__footer-meta">
              Target Course: <strong>{exam.course?.code ?? 'Course'}</strong>
            </span>
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                className="teacher-btn-secondary"
                onClick={onClose}
                disabled={exportMutation.isPending}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="teacher-btn-primary"
                disabled={exportMutation.isPending}
              >
                {exportMutation.isPending ? 'Exporting Question…' : 'Export to Question Bank'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
