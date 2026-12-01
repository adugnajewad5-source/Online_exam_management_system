import React, { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  QuestionBankItemStatus,
  QuestionDifficulty,
  QuestionType,
  type ApiSuccess,
  type ClassDto,
  type QuestionBankItemDto,
  type QuestionBankListResponseDto,
} from '@exam-system/shared';
import { apiClient } from '../../../lib/axios';
import { ContentState } from '../../../components/ui/ContentState';
import {
  canTeacherModifyQuestion,
  getQuestionBankStatusBadgeClass,
  getQuestionBankStatusLabel,
  getQuestionDifficultyBadge,
  getQuestionTypeLabel,
} from './teacherQuestionBank.utils';
import { QuestionBankEditorModal } from './QuestionBankEditorModal';
import { DeleteQuestionBankModal } from './DeleteQuestionBankModal';
import { QuestionBankImportModal } from '../../../components/questionBank/QuestionBankImportModal';

interface TeacherQuestionBankSectionProps {
  assignedClasses: ClassDto[];
  currentUserId?: string;
}

export function TeacherQuestionBankSection({
  assignedClasses,
  currentUserId,
}: TeacherQuestionBankSectionProps) {
  // Extract distinct assigned courses
  const availableCourses = useMemo(() => {
    const courseMap = new Map<string, { id: string; code: string; title: string }>();
    for (const c of assignedClasses) {
      const courseId = c.course?.id ?? c.courseId;
      if (courseId && !courseMap.has(courseId)) {
        courseMap.set(courseId, {
          id: courseId,
          code: c.course?.code ?? 'Course',
          title: c.course?.title ?? 'Assigned Course',
        });
      }
    }
    return Array.from(courseMap.values());
  }, [assignedClasses]);

  const [selectedCourseId, setSelectedCourseId] = useState<string>(
    availableCourses[0]?.id ?? '',
  );

  // Sync selected course if list loads asynchronously
  React.useEffect(() => {
    if (!selectedCourseId && availableCourses[0]?.id) {
      setSelectedCourseId(availableCourses[0].id);
    }
  }, [availableCourses, selectedCourseId]);

  // Filters & Pagination State
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [difficultyFilter, setDifficultyFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<string>(QuestionBankItemStatus.ACTIVE);
  const [tagFilter, setTagFilter] = useState('all');
  const [page, setPage] = useState(1);
  const limit = 10;

  // Modals state
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [selectedItemForEdit, setSelectedItemForEdit] = useState<QuestionBankItemDto | null>(null);
  const [selectedItemForDelete, setSelectedItemForDelete] = useState<QuestionBankItemDto | null>(null);

  // Export state
  const [isExporting, setIsExporting] = useState<'csv' | 'json' | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  // Expanded items state (for viewing full answer keys & rubrics)
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  // Notification banner
  const [notification, setNotification] = useState<string | null>(null);

  const showNotification = (msg: string) => {
    setNotification(msg);
    setTimeout(() => {
      setNotification((curr) => (curr === msg ? null : curr));
    }, 6000);
  };

  const handleExport = async (format: 'csv' | 'json') => {
    if (!selectedCourseId) return;
    setIsExporting(format);
    setExportError(null);
    try {
      const params = new URLSearchParams();
      params.set('courseId', selectedCourseId);
      params.set('format', format);
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (typeFilter !== 'all') params.set('type', typeFilter);
      if (difficultyFilter !== 'all') params.set('difficulty', difficultyFilter);
      if (tagFilter !== 'all') params.set('tag', tagFilter);
      if (searchQuery.trim()) params.set('search', searchQuery.trim().slice(0, 100));

      const response = await apiClient.get(`/question-bank/export?${params.toString()}`, {
        responseType: 'blob',
      });
      const mime = format === 'json' ? 'application/json' : 'text/csv';
      const blob = new Blob([response.data], { type: mime });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const safeCourse = (currentCourse?.code || 'course').replace(/[^a-zA-Z0-9_-]/g, '_');
      const dateStr = new Date().toISOString().slice(0, 10);
      link.setAttribute('download', `question-bank-${safeCourse}-${dateStr}.${format}`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch {
      setExportError(`Failed to export questions as ${format.toUpperCase()}. Please try again.`);
    } finally {
      setIsExporting(null);
    }
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  // Reset page when filters change
  const handleFilterChange = (setter: (val: string) => void, val: string) => {
    setter(val);
    setPage(1);
  };

  const handleResetFilters = () => {
    setSearchQuery('');
    setTypeFilter('all');
    setDifficultyFilter('all');
    setStatusFilter(QuestionBankItemStatus.ACTIVE);
    setTagFilter('all');
    setPage(1);
  };

  // Fetch paginated Question Bank items
  const questionBankQuery = useQuery({
    queryKey: [
      'teacher',
      'question-bank',
      {
        courseId: selectedCourseId,
        status: statusFilter,
        type: typeFilter,
        difficulty: difficultyFilter,
        tag: tagFilter,
        search: searchQuery,
        page,
        limit,
      },
    ],
    queryFn: async () => {
      if (!selectedCourseId) return null;

      const params = new URLSearchParams();
      params.set('courseId', selectedCourseId);
      params.set('page', String(page));
      params.set('limit', String(limit));

      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (typeFilter !== 'all') params.set('type', typeFilter);
      if (difficultyFilter !== 'all') params.set('difficulty', difficultyFilter);
      if (tagFilter !== 'all') params.set('tag', tagFilter);
      if (searchQuery.trim()) params.set('search', searchQuery.trim().slice(0, 100));

      const { data } = await apiClient.get<ApiSuccess<QuestionBankListResponseDto>>(
        `/question-bank?${params.toString()}`,
      );
      return data.data;
    },
    enabled: Boolean(selectedCourseId),
  });

  const responseData = questionBankQuery.data;
  const items = responseData?.items ?? [];
  const pagination = responseData?.pagination;
  const totalPages = pagination?.totalPages ?? 1;
  const totalItems = pagination?.total ?? 0;

  const currentCourse = availableCourses.find((c) => c.id === selectedCourseId);

  return (
    <section
      className="teacher-section-panel"
      aria-labelledby="teacher-question-bank-heading"
      id="teacher-question-bank-section"
    >
      <div className="teacher-section-panel__header">
        <div>
          <h2 id="teacher-question-bank-heading">Question Bank &amp; Item Repository</h2>
          <p>
            Create, categorize, version, and manage reusable questions across your assigned academic
            courses.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="teacher-btn-secondary"
            onClick={() => handleExport('csv')}
            disabled={!selectedCourseId || Boolean(isExporting)}
            title="Export Question Bank questions as CSV"
          >
            {isExporting === 'csv' ? 'Exporting…' : '📥 Export CSV'}
          </button>
          <button
            type="button"
            className="teacher-btn-secondary"
            onClick={() => handleExport('json')}
            disabled={!selectedCourseId || Boolean(isExporting)}
            title="Export Question Bank questions as JSON"
          >
            {isExporting === 'json' ? 'Exporting…' : '📥 Export JSON'}
          </button>
          <button
            type="button"
            className="teacher-btn-secondary"
            onClick={() => setIsImportOpen(true)}
            disabled={availableCourses.length === 0}
            title="Import questions from CSV or JSON file"
          >
            📤 Import Questions
          </button>
          <button
            type="button"
            className="teacher-btn-primary"
            onClick={() => {
              setSelectedItemForEdit(null);
              setIsEditorOpen(true);
            }}
            disabled={availableCourses.length === 0}
            title={
              availableCourses.length === 0
                ? 'You need at least one assigned course to manage question bank items.'
                : undefined
            }
          >
            + New Question
          </button>
        </div>
      </div>

      <div className="teacher-section-panel__body">
        {notification && (
          <div className="teacher-success-banner" role="status">
            <span>✓</span> {notification}
          </div>
        )}

        {exportError && (
          <div className="teacher-alert-banner" role="alert">
            <span>⚠</span> {exportError}
          </div>
        )}

        {/* Course Selector & Search/Filter Controls */}
        <div className="teacher-exams-filter-bar">
          {availableCourses.length > 0 && (
            <div className="teacher-exams-filter-group">
              <label htmlFor="qb-course-filter" className="teacher-filter-label">
                Course:
              </label>
              <select
                id="qb-course-filter"
                className="teacher-filter-select"
                value={selectedCourseId}
                onChange={(e) => handleFilterChange(setSelectedCourseId, e.target.value)}
              >
                {availableCourses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} · {c.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="teacher-exams-search-box">
            <input
              type="text"
              className="teacher-exams-search-input"
              placeholder="Search by prompt, tags, or author…"
              value={searchQuery}
              onChange={(e) => handleFilterChange(setSearchQuery, e.target.value)}
              aria-label="Search question bank"
            />
            {searchQuery && (
              <button
                type="button"
                className="teacher-search-clear-btn"
                onClick={() => handleFilterChange(setSearchQuery, '')}
                aria-label="Clear search"
              >
                ✕
              </button>
            )}
          </div>

          <div className="teacher-exams-filter-group">
            <label htmlFor="qb-type-filter" className="teacher-filter-label">
              Type:
            </label>
            <select
              id="qb-type-filter"
              className="teacher-filter-select"
              value={typeFilter}
              onChange={(e) => handleFilterChange(setTypeFilter, e.target.value)}
            >
              <option value="all">All Types</option>
              <option value={QuestionType.MCQ_SINGLE}>Single Choice (MCQ)</option>
              <option value={QuestionType.MCQ_MULTI}>Multiple Select (MCQ)</option>
              <option value={QuestionType.TRUE_FALSE}>True / False</option>
              <option value={QuestionType.SHORT_ANSWER}>Short Answer</option>
              <option value={QuestionType.ESSAY}>Essay / Rubric</option>
            </select>
          </div>

          <div className="teacher-exams-filter-group">
            <label htmlFor="qb-diff-filter" className="teacher-filter-label">
              Difficulty:
            </label>
            <select
              id="qb-diff-filter"
              className="teacher-filter-select"
              value={difficultyFilter}
              onChange={(e) => handleFilterChange(setDifficultyFilter, e.target.value)}
            >
              <option value="all">All Difficulties</option>
              <option value={QuestionDifficulty.EASY}>Easy</option>
              <option value={QuestionDifficulty.MEDIUM}>Medium</option>
              <option value={QuestionDifficulty.HARD}>Hard</option>
            </select>
          </div>

          <div className="teacher-exams-filter-group">
            <label htmlFor="qb-status-filter" className="teacher-filter-label">
              Status:
            </label>
            <select
              id="qb-status-filter"
              className="teacher-filter-select"
              value={statusFilter}
              onChange={(e) => handleFilterChange(setStatusFilter, e.target.value)}
            >
              <option value="all">All Statuses</option>
              <option value={QuestionBankItemStatus.ACTIVE}>Active</option>
              <option value={QuestionBankItemStatus.ARCHIVED}>Archived</option>
            </select>
          </div>

          {(searchQuery ||
            typeFilter !== 'all' ||
            difficultyFilter !== 'all' ||
            statusFilter !== QuestionBankItemStatus.ACTIVE ||
            tagFilter !== 'all') && (
            <button
              type="button"
              className="teacher-btn-action"
              onClick={handleResetFilters}
              style={{ alignSelf: 'center', height: '36px' }}
            >
              Reset Filters
            </button>
          )}
        </div>

        {/* Active Tag Filter Indicator */}
        {tagFilter !== 'all' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px' }}>
            <span style={{ fontSize: '13px', color: '#64748b' }}>Filtered by tag:</span>
            <span className="teacher-status-pill teacher-status-pill--active">
              #{tagFilter}{' '}
              <button
                type="button"
                onClick={() => setTagFilter('all')}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'inherit',
                  cursor: 'pointer',
                  marginLeft: '4px',
                  fontWeight: 'bold',
                }}
              >
                ✕
              </button>
            </span>
          </div>
        )}

        {/* No Assigned Courses State */}
        {availableCourses.length === 0 && (
          <ContentState
            kind="empty"
            title="No Assigned Courses"
            message="You do not currently have any active class sections assigned. You can manage question banks once assigned to courses by an administrator."
          />
        )}

        {/* Loading State */}
        {availableCourses.length > 0 && questionBankQuery.isPending && (
          <ContentState
            kind="loading"
            title="Loading Question Bank"
            message={`Retrieving question bank items for ${currentCourse ? currentCourse.code : 'assigned course'}…`}
          />
        )}

        {/* Error State */}
        {availableCourses.length > 0 && questionBankQuery.isError && (
          <ContentState
            kind="error"
            title="Failed to Load Question Bank"
            message="An error occurred while connecting to the question bank service. Check your connection or verify course authority."
            onRetry={() => void questionBankQuery.refetch()}
            actionLabel="Retry Query"
          />
        )}

        {/* Empty State */}
        {availableCourses.length > 0 &&
          questionBankQuery.isSuccess &&
          items.length === 0 && (
            <ContentState
              kind="empty"
              title="No Questions Found"
              message={
                searchQuery ||
                typeFilter !== 'all' ||
                difficultyFilter !== 'all' ||
                tagFilter !== 'all' ||
                statusFilter !== 'all'
                  ? 'No question bank items matched the specified filter criteria. Try adjusting or resetting your search.'
                  : `No questions have been added to the question bank for ${currentCourse?.code ?? 'this course'} yet.`
              }
            />
          )}

        {/* Question List View */}
        {availableCourses.length > 0 && questionBankQuery.isSuccess && items.length > 0 && (
          <div className="teacher-qb-list">
            {items.map((item, index) => {
              const diffBadge = getQuestionDifficultyBadge(item.difficulty);
              const statusClass = getQuestionBankStatusBadgeClass(item.status);
              const statusLabel = getQuestionBankStatusLabel(item.status);
              const isExpanded = expandedIds.has(item.id);
              const isAuthor = canTeacherModifyQuestion(item, currentUserId);
              const itemNumber = (page - 1) * limit + index + 1;

              return (
                <div key={item.id} className="teacher-qb-card">
                  <div className="teacher-qb-card__header">
                    <div className="teacher-qb-card__meta">
                      <span className="teacher-qb-card__num">#{itemNumber}</span>
                      <span className="teacher-status-pill teacher-status-pill--active">
                        {getQuestionTypeLabel(item.type)}
                      </span>
                      <span className={`teacher-difficulty-badge ${diffBadge.className}`}>
                        {diffBadge.label}
                      </span>
                      <span className="teacher-status-pill">
                        {item.defaultPoints} pt{item.defaultPoints === 1 ? '' : 's'}
                      </span>
                      <span className={statusClass}>
                        <span className="status-dot" aria-hidden="true" />
                        {statusLabel}
                      </span>
                      <span className="teacher-status-pill" title="Optimistic Concurrency Version">
                        v{item.version}
                      </span>
                    </div>

                    <div className="teacher-qb-card__actions">
                      <button
                        type="button"
                        className="teacher-btn-action"
                        onClick={() => toggleExpand(item.id)}
                        aria-expanded={isExpanded}
                      >
                        {isExpanded ? 'Hide Details' : 'View Details'}
                      </button>

                      {isAuthor ? (
                        <>
                          <button
                            type="button"
                            className="teacher-btn-action"
                            onClick={() => {
                              setSelectedItemForEdit(item);
                              setIsEditorOpen(true);
                            }}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="teacher-btn-action teacher-btn-action--danger"
                            onClick={() => setSelectedItemForDelete(item)}
                          >
                            {item.usageCount > 0 ? 'Archive' : 'Delete'}
                          </button>
                        </>
                      ) : (
                        <span
                          className="teacher-status-pill"
                          title="Authored by another faculty member sharing this course"
                        >
                          Authored by {item.authorName ?? 'Faculty'}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="teacher-qb-card__prompt">
                    <p>{item.prompt}</p>
                  </div>

                  {/* Tags and Usage stats */}
                  <div className="teacher-qb-card__footer">
                    <div className="teacher-qb-tags">
                      {item.tags && item.tags.length > 0 ? (
                        item.tags.map((tag) => (
                          <button
                            type="button"
                            key={tag}
                            className="teacher-qb-tag"
                            onClick={() => handleFilterChange(setTagFilter, tag)}
                            title={`Filter by tag #${tag}`}
                          >
                            #{tag}
                          </button>
                        ))
                      ) : (
                        <span style={{ fontSize: '12px', color: '#94a3b8' }}>No tags</span>
                      )}
                    </div>

                    <div className="teacher-qb-stats">
                      <span
                        className="teacher-qb-usage-badge"
                        title={
                          item.usageCount > 0
                            ? `Referenced in ${item.usageCount} examinations`
                            : 'Not used in any examinations yet'
                        }
                      >
                        {item.usageCount > 0
                          ? `Used in ${item.usageCount} exam paper${item.usageCount === 1 ? '' : 's'}`
                          : 'Unused'}
                      </span>
                    </div>
                  </div>

                  {/* Expandable Details Panel: Answers, Options, Rubrics, Explanation */}
                  {isExpanded && (
                    <div className="teacher-qb-card__expanded">
                      {/* MCQ Single / Multi Options */}
                      {(item.type === QuestionType.MCQ_SINGLE ||
                        item.type === QuestionType.MCQ_MULTI) &&
                        item.options && (
                          <div className="teacher-qb-expanded-section">
                            <strong>Options &amp; Answer Key:</strong>
                            <ul className="teacher-qb-options-list">
                              {item.options.map((opt, optIdx) => {
                                const letter = String.fromCharCode(65 + optIdx);
                                const isCorrect =
                                  item.type === QuestionType.MCQ_SINGLE
                                    ? item.correctAnswer === opt.id
                                    : Array.isArray(item.correctAnswer) &&
                                      item.correctAnswer.includes(opt.id);

                                return (
                                  <li
                                    key={opt.id}
                                    className={`teacher-qb-option-item ${isCorrect ? 'teacher-qb-option-item--correct' : ''}`}
                                  >
                                    <span className="teacher-qb-option-letter">{letter}.</span>
                                    <span className="teacher-qb-option-text">{opt.text}</span>
                                    {isCorrect && (
                                      <span className="teacher-qb-correct-badge">✓ Correct</span>
                                    )}
                                  </li>
                                );
                              })}
                            </ul>
                          </div>
                        )}

                      {/* True / False */}
                      {item.type === QuestionType.TRUE_FALSE && (
                        <div className="teacher-qb-expanded-section">
                          <strong>Correct Answer:</strong>{' '}
                          <span
                            className="teacher-status-pill teacher-status-pill--active"
                            style={{ fontWeight: 700 }}
                          >
                            {item.correctAnswer === true ? '✓ True' : '✗ False'}
                          </span>
                        </div>
                      )}

                      {/* Short Answer */}
                      {item.type === QuestionType.SHORT_ANSWER && (
                        <div className="teacher-qb-expanded-section">
                          <strong>Expected Keyword / Answer Key:</strong>
                          <div className="teacher-qb-rubric-box">
                            {String(item.correctAnswer ?? '—')}
                          </div>
                        </div>
                      )}

                      {/* Essay / Rubric */}
                      {item.type === QuestionType.ESSAY && (
                        <div className="teacher-qb-expanded-section">
                          <strong>Evaluation Guide &amp; Scoring Rubric:</strong>
                          <div className="teacher-qb-rubric-box">
                            {String(item.correctAnswer ?? '—')}
                          </div>
                        </div>
                      )}

                      {/* Explanation */}
                      {item.explanation && (
                        <div className="teacher-qb-expanded-section">
                          <strong>Confidential Solution Explanation:</strong>
                          <p style={{ margin: '4px 0 0 0', color: '#475569', fontSize: '13px' }}>
                            {item.explanation}
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Pagination Bar */}
        {availableCourses.length > 0 &&
          questionBankQuery.isSuccess &&
          items.length > 0 &&
          totalPages > 1 && (
            <div className="teacher-pagination-bar" style={{ marginTop: '20px' }}>
              <span className="teacher-pagination-info">
                Showing {(page - 1) * limit + 1} to {Math.min(page * limit, totalItems)} of{' '}
                {totalItems} question{totalItems === 1 ? '' : 's'}
              </span>
              <div className="teacher-pagination-controls">
                <button
                  type="button"
                  className="teacher-btn-action"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  ← Previous
                </button>
                <span className="teacher-pagination-page-num">
                  Page {page} of {totalPages}
                </span>
                <button
                  type="button"
                  className="teacher-btn-action"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next →
                </button>
              </div>
            </div>
          )}
      </div>

      {/* Editor Modal for Create / Edit */}
      <QuestionBankEditorModal
        isOpen={isEditorOpen}
        item={selectedItemForEdit}
        courseId={selectedCourseId}
        availableCourses={availableCourses}
        onClose={() => {
          setIsEditorOpen(false);
          setSelectedItemForEdit(null);
        }}
        onSuccess={(saved, isEdit) => {
          showNotification(
            isEdit
              ? `Question updated successfully (version ${saved.version}).`
              : 'New question added to course question bank.',
          );
        }}
      />

      {/* Deletion / Archival Confirmation Modal */}
      <DeleteQuestionBankModal
        isOpen={Boolean(selectedItemForDelete)}
        item={selectedItemForDelete}
        onClose={() => setSelectedItemForDelete(null)}
        onSuccess={(message) => {
          showNotification(message);
        }}
      />

      {/* Bulk CSV / JSON Import Modal */}
      <QuestionBankImportModal
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
        onSuccess={(message) => {
          showNotification(message);
          void questionBankQuery.refetch();
        }}
        availableCourses={availableCourses}
        defaultCourseId={selectedCourseId}
      />
    </section>
  );
}

