import React, { useState, useEffect, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  QuestionBankItemStatus,
  QuestionDifficulty,
  QuestionType,
  type ApiSuccess,
  type ExamDto,
  type QuestionDto,
  type QuestionBankItemDto,
  type QuestionBankListResponseDto,
  type ImportBankQuestionsResponseDto,
} from '@exam-system/shared';
import { apiClient } from '../../../lib/axios';
import { ContentState } from '../../../components/ui/ContentState';
import {
  calculateImportPointsPreview,
  getExamErrorMessage,
  getQuestionDifficultyBadge,
  getQuestionTypeLabel,
  isBankItemAlreadyInExam,
} from './teacherExams.utils';

export interface ImportQuestionBankModalProps {
  isOpen: boolean;
  exam: ExamDto | null;
  existingQuestions: QuestionDto[];
  onClose: () => void;
  onSuccess: (importedCount: number, addedPoints: number) => void;
}

const MAX_BATCH_LIMIT = 50;

export function ImportQuestionBankModal({
  isOpen,
  exam,
  existingQuestions,
  onClose,
  onSuccess,
}: ImportQuestionBankModalProps) {
  const queryClient = useQueryClient();
  const examId = exam?.id;
  const courseId = exam?.courseId;

  // Selection state preserved across pagination
  const [selectedBankItemIds, setSelectedBankItemIds] = useState<string[]>([]);
  const [selectedItemsMap, setSelectedItemsMap] = useState<Map<string, QuestionBankItemDto>>(
    new Map(),
  );

  // Filters and Pagination
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [difficultyFilter, setDifficultyFilter] = useState('all');
  const [tagFilter, setTagFilter] = useState('all');
  const [page, setPage] = useState(1);
  const limit = 20;

  const [serverError, setServerError] = useState<string | null>(null);

  // Reset state when modal is opened for an exam
  useEffect(() => {
    if (isOpen) {
      setSelectedBankItemIds([]);
      setSelectedItemsMap(new Map());
      setSearchQuery('');
      setTypeFilter('all');
      setDifficultyFilter('all');
      setTagFilter('all');
      setPage(1);
      setServerError(null);
    }
  }, [isOpen, examId]);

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

  // Fetch active Question Bank items for the current course
  const bankQuery = useQuery({
    queryKey: [
      'teacher',
      'question-bank',
      {
        courseId,
        status: QuestionBankItemStatus.ACTIVE,
        type: typeFilter,
        difficulty: difficultyFilter,
        tag: tagFilter,
        search: searchQuery,
        page,
        limit,
      },
    ],
    queryFn: async () => {
      if (!courseId) return null;
      const params = new URLSearchParams();
      params.set('courseId', courseId);
      params.set('status', QuestionBankItemStatus.ACTIVE);
      params.set('page', String(page));
      params.set('limit', String(limit));

      if (typeFilter !== 'all') params.set('type', typeFilter);
      if (difficultyFilter !== 'all') params.set('difficulty', difficultyFilter);
      if (tagFilter !== 'all') params.set('tag', tagFilter);
      if (searchQuery.trim()) params.set('search', searchQuery.trim().slice(0, 100));

      const { data } = await apiClient.get<ApiSuccess<QuestionBankListResponseDto>>(
        `/question-bank?${params.toString()}`,
      );
      return data.data;
    },
    enabled: Boolean(isOpen && courseId),
  });

  const queryItems = bankQuery.data?.items ?? [];
  const pagination = bankQuery.data?.pagination;

  // Import mutation
  const importMutation = useMutation({
    mutationFn: async (bankItemIds: string[]) => {
      if (!examId) throw new Error('No examination selected');
      const { data } = await apiClient.post<ApiSuccess<ImportBankQuestionsResponseDto>>(
        `/exams/${examId}/questions/import-bank`,
        { bankItemIds },
      );
      return data.data;
    },
    onSuccess: (data) => {
      const selectedItemsList = selectedBankItemIds
        .map((id) => selectedItemsMap.get(id))
        .filter(Boolean) as QuestionBankItemDto[];
      const totalPoints = calculateImportPointsPreview(selectedItemsList);

      void queryClient.invalidateQueries({ queryKey: ['teacher', 'exams', examId] });
      void queryClient.invalidateQueries({ queryKey: ['teacher', 'exams'] });
      void queryClient.invalidateQueries({ queryKey: ['teacher', 'question-bank'] });

      onSuccess(data.importedCount, totalPoints);
      onClose();
    },
    onError: (err) => {
      setServerError(getExamErrorMessage(err, 'Failed to import questions from Question Bank.'));
    },
  });

  // Calculate live preview of marks using defaultPoints
  const selectedItemsList = useMemo(() => {
    return selectedBankItemIds
      .map((id) => selectedItemsMap.get(id))
      .filter(Boolean) as QuestionBankItemDto[];
  }, [selectedBankItemIds, selectedItemsMap]);

  const marksPreview = useMemo(() => {
    return calculateImportPointsPreview(selectedItemsList);
  }, [selectedItemsList]);

  // Toggle item selection (preserves deterministic selection order)
  const handleToggleItem = (item: QuestionBankItemDto) => {
    if (isBankItemAlreadyInExam(item.id, existingQuestions)) {
      return;
    }

    setServerError(null);

    const isAlreadySelected = selectedBankItemIds.includes(item.id);

    if (isAlreadySelected) {
      setSelectedBankItemIds((prev) => prev.filter((id) => id !== item.id));
      setSelectedItemsMap((prev) => {
        const next = new Map(prev);
        next.delete(item.id);
        return next;
      });
    } else {
      if (selectedBankItemIds.length >= MAX_BATCH_LIMIT) {
        setServerError(`Cannot select more than ${MAX_BATCH_LIMIT} items in a single import.`);
        return;
      }
      setSelectedBankItemIds((prev) => [...prev, item.id]);
      setSelectedItemsMap((prev) => {
        const next = new Map(prev);
        next.set(item.id, item);
        return next;
      });
    }
  };

  // Select all available (non-disabled) items on the current page up to limit
  const handleSelectAllOnPage = () => {
    setServerError(null);
    const availableOnPage = queryItems.filter(
      (item) => !isBankItemAlreadyInExam(item.id, existingQuestions),
    );

    const newIds = [...selectedBankItemIds];
    const newMap = new Map(selectedItemsMap);

    for (const item of availableOnPage) {
      if (!newIds.includes(item.id)) {
        if (newIds.length >= MAX_BATCH_LIMIT) break;
        newIds.push(item.id);
        newMap.set(item.id, item);
      }
    }

    setSelectedBankItemIds(newIds);
    setSelectedItemsMap(newMap);
  };

  // Clear all selections across pages
  const handleDeselectAll = () => {
    setSelectedBankItemIds([]);
    setSelectedItemsMap(new Map());
    setServerError(null);
  };

  const handleImportSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedBankItemIds.length === 0 || selectedBankItemIds.length > MAX_BATCH_LIMIT) {
      return;
    }
    setServerError(null);
    importMutation.mutate(selectedBankItemIds);
  };

  if (!isOpen || !exam) return null;

  return (
    <div
      className="teacher-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-bank-modal-title"
    >
      <div className="teacher-modal teacher-modal--import-bank">
        {/* Modal Header */}
        <div className="teacher-modal__header">
          <div>
            <div className="teacher-modal__eyebrow">
              {exam.course?.code ?? 'Course'} · {exam.course?.title ?? 'Examination Course'}
            </div>
            <h2 id="import-bank-modal-title" className="teacher-modal__title">
              Import from Question Bank
            </h2>
            <div className="teacher-import-header-meta">
              <small className="teacher-form-hint">
                Select active questions from the {exam.course?.code ?? 'course'} Question Bank repository to add into &ldquo;{exam.title}&rdquo;.
              </small>
            </div>
          </div>
          <button
            type="button"
            className="teacher-modal__close-btn"
            onClick={onClose}
            aria-label="Close question bank import modal"
          >
            ✕
          </button>
        </div>

        {/* Modal Body */}
        <div className="teacher-modal__body">
          {serverError && (
            <div className="teacher-alert-banner" role="alert">
              {serverError}
            </div>
          )}

          {/* Filters Toolbar */}
          <div className="teacher-import-toolbar" role="region" aria-label="Question Bank search and filters">
            <div className="teacher-import-toolbar__row">
              <input
                type="search"
                className="teacher-form-input"
                placeholder="Search prompt or tags…"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                aria-label="Search Question Bank items"
                style={{ flex: 1, minWidth: 200 }}
              />

              <select
                className="teacher-form-select"
                value={typeFilter}
                onChange={(e) => {
                  setTypeFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by question type"
              >
                <option value="all">All Question Types</option>
                <option value={QuestionType.MCQ_SINGLE}>Single Choice (MCQ)</option>
                <option value={QuestionType.MCQ_MULTI}>Multiple Select (MCQ)</option>
                <option value={QuestionType.TRUE_FALSE}>True / False</option>
                <option value={QuestionType.SHORT_ANSWER}>Short Answer</option>
                <option value={QuestionType.ESSAY}>Essay / Rubric</option>
              </select>

              <select
                className="teacher-form-select"
                value={difficultyFilter}
                onChange={(e) => {
                  setDifficultyFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by difficulty"
              >
                <option value="all">All Difficulties</option>
                <option value={QuestionDifficulty.EASY}>Easy</option>
                <option value={QuestionDifficulty.MEDIUM}>Medium</option>
                <option value={QuestionDifficulty.HARD}>Hard</option>
              </select>
            </div>

            {/* Selection Status Bar */}
            <div className="teacher-import-stats-bar">
              <div>
                Selected: <strong>{selectedBankItemIds.length}</strong> of{' '}
                <strong>{MAX_BATCH_LIMIT} max</strong> items (
                <strong>+{marksPreview}</strong> total marks)
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="teacher-btn-action"
                  onClick={handleSelectAllOnPage}
                  disabled={queryItems.length === 0 || selectedBankItemIds.length >= MAX_BATCH_LIMIT}
                >
                  Select Page Items
                </button>
                {selectedBankItemIds.length > 0 && (
                  <button
                    type="button"
                    className="teacher-btn-action"
                    onClick={handleDeselectAll}
                  >
                    Clear Selection ({selectedBankItemIds.length})
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* List States */}
          {bankQuery.isPending && (
            <ContentState
              kind="loading"
              title="Loading Question Bank repository"
              message={`Fetching available active assessment questions for ${exam.course?.code ?? 'this course'}…`}
            />
          )}

          {bankQuery.isError && (
            <ContentState
              kind="error"
              title="Could not load Question Bank items"
              message={getExamErrorMessage(bankQuery.error, 'Unable to retrieve items for this course.')}
              onRetry={() => void bankQuery.refetch()}
              actionLabel="Retry"
            />
          )}

          {bankQuery.isSuccess && queryItems.length === 0 && (
            <ContentState
              kind="empty"
              title="No active Question Bank items found"
              message={
                searchQuery || typeFilter !== 'all' || difficultyFilter !== 'all'
                  ? 'No questions match your current search and filter criteria. Try resetting your filters.'
                  : `There are no active Question Bank items recorded for ${exam.course?.code ?? 'this course'}. You can author manual questions directly or add items in the Question Bank tab.`
              }
            />
          )}

          {/* Items List */}
          {bankQuery.isSuccess && queryItems.length > 0 && (
            <div className="teacher-import-list" role="list" aria-label="Question Bank items for import">
              {queryItems.map((item) => {
                const diffBadge = getQuestionDifficultyBadge(item.difficulty);
                const isAlreadyInExam = isBankItemAlreadyInExam(item.id, existingQuestions);
                const isSelected = selectedBankItemIds.includes(item.id);
                const selectionIndex = selectedBankItemIds.indexOf(item.id);
                const isBatchFull = selectedBankItemIds.length >= MAX_BATCH_LIMIT && !isSelected;

                return (
                  <article
                    key={item.id}
                    className={`teacher-import-item ${isSelected ? 'teacher-import-item--selected' : ''} ${
                      isAlreadyInExam ? 'teacher-import-item--disabled' : ''
                    }`}
                    onClick={() => {
                      if (!isAlreadyInExam && !isBatchFull) {
                        handleToggleItem(item);
                      }
                    }}
                    role="listitem"
                  >
                    <input
                      type="checkbox"
                      className="teacher-import-item__checkbox"
                      checked={isSelected}
                      disabled={isAlreadyInExam || isBatchFull}
                      onChange={() => handleToggleItem(item)}
                      onClick={(e) => e.stopPropagation()}
                      aria-label={`Select Question: ${item.prompt.slice(0, 50)}`}
                    />

                    <div className="teacher-import-item__body">
                      <div className="teacher-import-item__meta">
                        {isSelected && (
                          <span
                            className="teacher-points-badge"
                            style={{ background: '#4f46e5', color: '#ffffff', borderColor: '#4338ca' }}
                            title="Import Order Position"
                          >
                            #{selectionIndex + 1}
                          </span>
                        )}
                        <span className="teacher-question-type-badge">
                          {getQuestionTypeLabel(item.type)}
                        </span>
                        <span className={`teacher-difficulty-badge ${diffBadge.className}`}>
                          {diffBadge.label}
                        </span>
                        <span className="teacher-points-badge">
                          {item.defaultPoints} pt{item.defaultPoints === 1 ? '' : 's'}
                        </span>

                        {isAlreadyInExam && (
                          <span className="teacher-import-already-badge">
                            ✓ Already in Exam
                          </span>
                        )}
                      </div>

                      <p className="teacher-import-item__prompt">{item.prompt}</p>

                      {item.tags && item.tags.length > 0 && (
                        <div className="teacher-tag-pills" style={{ marginTop: 4 }}>
                          {item.tags.map((tag) => (
                            <span key={tag} className="teacher-tag-pill">
                              #{tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* Pagination Controls */}
          {pagination && pagination.totalPages > 1 && (
            <div
              className="teacher-pagination"
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 14 }}
            >
              <button
                type="button"
                className="teacher-btn-secondary"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                ← Previous
              </button>
              <span className="teacher-pagination__info" style={{ fontSize: 13, color: '#475569' }}>
                Page <strong>{pagination.page}</strong> of <strong>{pagination.totalPages}</strong> ({pagination.total} total)
              </span>
              <button
                type="button"
                className="teacher-btn-secondary"
                disabled={page >= pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next →
              </button>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="teacher-modal__footer">
          <span className="teacher-modal__footer-meta">
            {selectedBankItemIds.length} item{selectedBankItemIds.length === 1 ? '' : 's'} selected ·{' '}
            <strong>+{marksPreview} marks</strong> to be added
          </span>
          <div style={{ display: 'flex', gap: 10 }}>
            <button
              type="button"
              className="teacher-btn-secondary"
              onClick={onClose}
              disabled={importMutation.isPending}
            >
              Cancel
            </button>
            <button
              type="button"
              className="teacher-btn-primary"
              onClick={handleImportSubmit}
              disabled={selectedBankItemIds.length === 0 || importMutation.isPending}
            >
              {importMutation.isPending
                ? 'Importing Questions…'
                : `Import ${selectedBankItemIds.length} Question${selectedBankItemIds.length === 1 ? '' : 's'}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

