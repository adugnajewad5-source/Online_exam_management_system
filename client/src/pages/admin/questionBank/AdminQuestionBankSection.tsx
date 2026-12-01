import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import {
  QuestionBankItemStatus,
  QuestionDifficulty,
  QuestionType,
  type ApiSuccess,
  type CourseDto,
  type QuestionBankItemDto,
  type QuestionBankListResponseDto,
} from '@exam-system/shared';
import { apiClient } from '../../../lib/axios';
import { ContentState } from '../../../components/ui/ContentState';
import {
  buildAdminQuestionBankQueryParams,
  calculateAdminQuestionBankMetrics,
  computeQuestionBankPaginationRange,
  formatAdminQuestionActionFeedback,
  getAdminQuestionStatusBadgeClass,
  getAdminQuestionStatusLabel,
} from './adminQuestionBank.utils';
import { AdminQuestionDetailModal } from './AdminQuestionDetailModal';
import { AdminQuestionDeleteModal } from './AdminQuestionDeleteModal';
import { QuestionBankImportModal } from '../../../components/questionBank/QuestionBankImportModal';

function getQuestionTypeLabel(type: QuestionType | string): string {
  switch (type) {
    case QuestionType.MCQ_SINGLE:
      return 'MCQ (Single)';
    case QuestionType.MCQ_MULTI:
      return 'MCQ (Multi)';
    case QuestionType.TRUE_FALSE:
      return 'True / False';
    case QuestionType.SHORT_ANSWER:
      return 'Short Answer';
    case QuestionType.ESSAY:
      return 'Essay';
    default:
      return String(type);
  }
}

function getDifficultyBadgeClass(diff: QuestionDifficulty | string): string {
  switch (diff) {
    case QuestionDifficulty.EASY:
      return 'admin-badge admin-badge--easy';
    case QuestionDifficulty.MEDIUM:
      return 'admin-badge admin-badge--medium';
    case QuestionDifficulty.HARD:
      return 'admin-badge admin-badge--hard';
    default:
      return 'admin-badge';
  }
}

export function AdminQuestionBankSection() {
  const queryClient = useQueryClient();

  // Filters state
  const [courseId, setCourseId] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>(QuestionBankItemStatus.ACTIVE);
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [difficultyFilter, setDifficultyFilter] = useState<string>('all');
  const [tag, setTag] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const limit = 20;

  // Selected modals
  const [detailItem, setDetailItem] = useState<QuestionBankItemDto | null>(null);
  const [deleteItem, setDeleteItem] = useState<QuestionBankItemDto | null>(null);
  const [isImportOpen, setIsImportOpen] = useState(false);

  // Export state
  const [isExporting, setIsExporting] = useState<'csv' | 'json' | null>(null);

  // User feedback notification
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const handleExport = async (format: 'csv' | 'json') => {
    setIsExporting(format);
    try {
      const params = new URLSearchParams();
      if (courseId !== 'all') params.set('courseId', courseId);
      params.set('format', format);
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (typeFilter !== 'all') params.set('type', typeFilter);
      if (difficultyFilter !== 'all') params.set('difficulty', difficultyFilter);
      if (tag.trim()) params.set('tag', tag.trim());
      if (searchQuery.trim()) params.set('search', searchQuery.trim().slice(0, 100));

      const response = await apiClient.get(`/question-bank/export?${params.toString()}`, {
        responseType: 'blob',
      });
      const mime = format === 'json' ? 'application/json' : 'text/csv';
      const blob = new Blob([response.data], { type: mime });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const dateStr = new Date().toISOString().slice(0, 10);
      const coursePrefix = courseId === 'all' ? 'institution' : courseId;
      link.setAttribute('download', `question-bank-${coursePrefix}-${dateStr}.${format}`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch {
      setFeedback({
        type: 'error',
        message: `Failed to export questions as ${format.toUpperCase()}. Please try again.`,
      });
    } finally {
      setIsExporting(null);
    }
  };

  // Fetch courses catalog for the filter dropdown
  const coursesQuery = useQuery({
    queryKey: ['admin', 'courses'],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<{ items: CourseDto[] }>>(
        '/academic/courses',
      );
      return data.data.items;
    },
  });

  // Query parameter calculation
  const queryParams = buildAdminQuestionBankQueryParams({
    courseId,
    statusFilter,
    typeFilter,
    difficultyFilter,
    tag,
    searchQuery,
    page,
    limit,
  });

  // Fetch question bank items
  const itemsQuery = useQuery({
    queryKey: ['admin', 'question-bank', queryParams],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<QuestionBankListResponseDto>>(
        '/question-bank',
        { params: queryParams },
      );
      return data.data;
    },
  });

  // OCC Status toggle (Active <-> Archived)
  const statusMutation = useMutation({
    mutationFn: async ({
      item,
      nextStatus,
    }: {
      item: QuestionBankItemDto;
      nextStatus: QuestionBankItemStatus;
    }) => {
      const { data } = await apiClient.patch<ApiSuccess<QuestionBankItemDto>>(
        `/question-bank/${item.id}`,
        {
          status: nextStatus,
          version: item.version,
        },
      );
      return data;
    },
    onSuccess: (res, variables) => {
      void queryClient.invalidateQueries({
        queryKey: ['admin', 'question-bank'],
      });
      const actionName =
        variables.nextStatus === QuestionBankItemStatus.ARCHIVED ? 'archive' : 'update';
      const message = formatAdminQuestionActionFeedback({
        action: actionName,
        message: res.message,
      });
      setFeedback({ type: 'success', message });
    },
    onError: (err: unknown) => {
      if (axios.isAxiosError(err) && err.response?.status === 409) {
        setFeedback({
          type: 'error',
          message:
            'Concurrency Conflict: This question was modified by another administrator or faculty member. The latest version has been reloaded.',
        });
        void queryClient.invalidateQueries({
          queryKey: ['admin', 'question-bank'],
        });
        return;
      }

      let msg = 'Could not update question status. Try again.';
      if (axios.isAxiosError(err)) {
        if (
          err.response?.data &&
          typeof err.response.data === 'object' &&
          'error' in err.response.data
        ) {
          const apiError = (err.response.data as { error?: { message?: string } }).error;
          if (apiError?.message) msg = apiError.message;
        }
      } else if (err instanceof Error) {
        msg = err.message;
      }
      setFeedback({ type: 'error', message: msg });
    },
  });

  const handleFilterChange = (setter: (val: string) => void, val: string) => {
    setter(val);
    setPage(1);
  };

  const items = itemsQuery.data?.items ?? [];
  const pagination = itemsQuery.data?.pagination ?? {
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  };

  const metrics = calculateAdminQuestionBankMetrics(items);
  const paginationRange = computeQuestionBankPaginationRange(
    pagination.page,
    pagination.limit,
    pagination.total,
  );

  return (
    <div className="admin-qb-workspace">
      {feedback && (
        <div
          className={`admin-feedback-banner admin-feedback-banner--${feedback.type}`}
          role={feedback.type === 'error' ? 'alert' : 'status'}
        >
          <span>{feedback.message}</span>
          <button
            type="button"
            className="admin-feedback-banner__close"
            aria-label="Dismiss notification"
            onClick={() => setFeedback(null)}
          >
            ×
          </button>
        </div>
      )}

      {/* Metrics Banner */}
      <div className="admin-qb-metrics">
        <div className="admin-qb-metric-card admin-qb-metric-card--primary">
          <div className="admin-qb-metric-card__value">
            {itemsQuery.isPending ? '…' : pagination.total}
          </div>
          <div className="admin-qb-metric-card__label">Total Matching Questions</div>
        </div>
        <div className="admin-qb-metric-card">
          <div className="admin-qb-metric-card__value">{metrics.activeCount}</div>
          <div className="admin-qb-metric-card__label">Active on Page</div>
        </div>
        <div className="admin-qb-metric-card">
          <div className="admin-qb-metric-card__value">{metrics.archivedCount}</div>
          <div className="admin-qb-metric-card__label">Archived on Page</div>
        </div>
        <div className="admin-qb-metric-card">
          <div className="admin-qb-metric-card__value">{metrics.uniqueCourses}</div>
          <div className="admin-qb-metric-card__label">Courses on Page</div>
        </div>
        <div className="admin-qb-metric-card">
          <div className="admin-qb-metric-card__value">{metrics.uniqueAuthors}</div>
          <div className="admin-qb-metric-card__label">Authors on Page</div>
        </div>
        <div className="admin-qb-metric-card">
          <div className="admin-qb-metric-card__value">{metrics.totalUsage}</div>
          <div className="admin-qb-metric-card__label">Exam Usages on Page</div>
        </div>
      </div>
      <p className="admin-qb-metrics-note">
        * Overview counts reflect items on the current page ({items.length} questions). &ldquo;Total Matching Questions&rdquo; represents authoritative institutional results.
      </p>

      {/* Action Bar */}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginBottom: '16px', flexWrap: 'wrap' }}>
        <button
          type="button"
          className="admin-btn admin-btn--secondary"
          onClick={() => handleExport('csv')}
          disabled={Boolean(isExporting)}
          title="Export questions matching current filters as CSV"
        >
          {isExporting === 'csv' ? 'Exporting…' : '📥 Export CSV'}
        </button>
        <button
          type="button"
          className="admin-btn admin-btn--secondary"
          onClick={() => handleExport('json')}
          disabled={Boolean(isExporting)}
          title="Export questions matching current filters as JSON"
        >
          {isExporting === 'json' ? 'Exporting…' : '📥 Export JSON'}
        </button>
        <button
          type="button"
          className="admin-btn admin-btn--primary"
          onClick={() => setIsImportOpen(true)}
          title="Import questions from CSV or JSON file"
        >
          📤 Import Questions
        </button>
      </div>

      {/* Filter Bar */}
      <div className="admin-qb-filter-bar">
        <div className="admin-qb-filter-group">
          <label htmlFor="admin-qb-course-filter">Course</label>
          <select
            id="admin-qb-course-filter"
            value={courseId}
            onChange={(e) => handleFilterChange(setCourseId, e.target.value)}
          >
            <option value="all">All Courses</option>
            {coursesQuery.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} — {c.title}
              </option>
            ))}
          </select>
        </div>

        <div className="admin-qb-filter-group">
          <label htmlFor="admin-qb-status-filter">Status</label>
          <select
            id="admin-qb-status-filter"
            value={statusFilter}
            onChange={(e) => handleFilterChange(setStatusFilter, e.target.value)}
          >
            <option value={QuestionBankItemStatus.ACTIVE}>Active</option>
            <option value={QuestionBankItemStatus.ARCHIVED}>Archived</option>
          </select>
        </div>

        <div className="admin-qb-filter-group">
          <label htmlFor="admin-qb-type-filter">Type</label>
          <select
            id="admin-qb-type-filter"
            value={typeFilter}
            onChange={(e) => handleFilterChange(setTypeFilter, e.target.value)}
          >
            <option value="all">All Types</option>
            <option value={QuestionType.MCQ_SINGLE}>MCQ (Single)</option>
            <option value={QuestionType.MCQ_MULTI}>MCQ (Multi)</option>
            <option value={QuestionType.TRUE_FALSE}>True / False</option>
            <option value={QuestionType.SHORT_ANSWER}>Short Answer</option>
            <option value={QuestionType.ESSAY}>Essay</option>
          </select>
        </div>

        <div className="admin-qb-filter-group">
          <label htmlFor="admin-qb-difficulty-filter">Difficulty</label>
          <select
            id="admin-qb-difficulty-filter"
            value={difficultyFilter}
            onChange={(e) => handleFilterChange(setDifficultyFilter, e.target.value)}
          >
            <option value="all">All Difficulties</option>
            <option value={QuestionDifficulty.EASY}>Easy</option>
            <option value={QuestionDifficulty.MEDIUM}>Medium</option>
            <option value={QuestionDifficulty.HARD}>Hard</option>
          </select>
        </div>

        <div className="admin-qb-filter-group">
          <label htmlFor="admin-qb-tag-filter">Tag</label>
          <input
            id="admin-qb-tag-filter"
            type="text"
            placeholder="Filter by tag…"
            value={tag}
            onChange={(e) => handleFilterChange(setTag, e.target.value)}
          />
        </div>

        <div className="admin-qb-filter-group" style={{ flex: 1 }}>
          <label htmlFor="admin-qb-search-input">Search</label>
          <input
            id="admin-qb-search-input"
            type="search"
            placeholder="Search by prompt or tags…"
            value={searchQuery}
            onChange={(e) => handleFilterChange(setSearchQuery, e.target.value)}
          />
        </div>
      </div>

      {/* Main Content States */}
      {itemsQuery.isPending && (
        <ContentState
          kind="loading"
          title="Loading institutional question bank"
          message="Retrieving questions, course metadata, and audit information."
        />
      )}

      {itemsQuery.isError && (
        <ContentState
          kind="error"
          title="Could not load question bank items"
          message="Verify administrator authorization and server connectivity."
          onRetry={() => void itemsQuery.refetch()}
        />
      )}

      {itemsQuery.isSuccess && items.length === 0 && (
        <ContentState
          kind="empty"
          title="No questions found"
          message="No institutional question bank items matched the chosen filters."
        />
      )}

      {itemsQuery.isSuccess && items.length > 0 && (
        <>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <caption className="admin-table__caption">
                Institutional Question Bank Oversight
              </caption>
              <thead>
                <tr>
                  <th scope="col" style={{ minWidth: '260px' }}>Question Prompt</th>
                  <th scope="col">Course</th>
                  <th scope="col">Type &amp; Difficulty</th>
                  <th scope="col">Faculty Author</th>
                  <th scope="col">Status</th>
                  <th scope="col">Usage</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const statusBadgeClass = getAdminQuestionStatusBadgeClass(item.status);
                  const statusLabel = getAdminQuestionStatusLabel(item.status);
                  const diffBadgeClass = getDifficultyBadgeClass(item.difficulty);
                  const typeLabel = getQuestionTypeLabel(item.type);
                  const isArchived = item.status === QuestionBankItemStatus.ARCHIVED;

                  const promptSnippet =
                    item.prompt.length > 95
                      ? `${item.prompt.slice(0, 95)}…`
                      : item.prompt;

                  return (
                    <tr key={item.id}>
                      <td className="admin-table__primary">
                        <div>{promptSnippet}</div>
                        {item.tags && item.tags.length > 0 && (
                          <div style={{ marginTop: '4px' }}>
                            {item.tags.slice(0, 3).map((t) => (
                              <span key={t} className="admin-qb-tag">
                                #{t}
                              </span>
                            ))}
                            {item.tags.length > 3 && (
                              <span style={{ fontSize: '11px', color: '#64748b' }}>
                                +{item.tags.length - 3} more
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td>
                        <span style={{ fontWeight: 600 }}>{item.courseCode ?? 'N/A'}</span>
                        <div style={{ fontSize: '11px', color: '#64748b' }}>
                          {item.courseTitle ?? ''}
                        </div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 500, fontSize: '12px' }}>{typeLabel}</div>
                        <span className={diffBadgeClass} style={{ marginTop: '2px' }}>
                          {item.difficulty}
                        </span>
                      </td>
                      <td>
                        <div>{item.authorName ?? 'Faculty Member'}</div>
                        <div style={{ fontSize: '11px', color: '#64748b' }}>
                          v{item.version}
                        </div>
                      </td>
                      <td>
                        <span className={statusBadgeClass}>
                          <span className="status-dot" aria-hidden="true" />
                          {statusLabel}
                        </span>
                      </td>
                      <td>
                        <span>{item.usageCount ?? 0} exam{item.usageCount === 1 ? '' : 's'}</span>
                      </td>
                      <td>
                        <div className="admin-table__actions">
                          <button
                            type="button"
                            className="admin-btn-action"
                            onClick={() => setDetailItem(item)}
                            aria-label={`View details for question ${promptSnippet}`}
                          >
                            Details
                          </button>

                          <button
                            type="button"
                            className="admin-btn-action"
                            disabled={statusMutation.isPending}
                            onClick={() =>
                              statusMutation.mutate({
                                item,
                                nextStatus: isArchived
                                  ? QuestionBankItemStatus.ACTIVE
                                  : QuestionBankItemStatus.ARCHIVED,
                              })
                            }
                            aria-label={`${isArchived ? 'Restore' : 'Archive'} question ${promptSnippet}`}
                          >
                            {isArchived ? 'Restore' : 'Archive'}
                          </button>

                          <button
                            type="button"
                            className="admin-btn-action admin-btn-action--reject"
                            onClick={() => setDeleteItem(item)}
                            aria-label={`Delete or archive question ${promptSnippet}`}
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination Controls */}
          <div className="admin-qb-pagination">
            <span>
              Showing {paginationRange.start} to {paginationRange.end} of{' '}
              {pagination.total} questions
            </span>
            <div className="admin-qb-pagination__buttons">
              <button
                type="button"
                className="admin-btn-secondary"
                disabled={pagination.page <= 1}
                onClick={() => setPage((prev) => Math.max(1, prev - 1))}
              >
                Previous
              </button>
              <button
                type="button"
                className="admin-btn-secondary"
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => setPage((prev) => prev + 1)}
              >
                Next
              </button>
            </div>
          </div>
        </>
      )}

      {/* Modals */}
      <AdminQuestionDetailModal
        isOpen={Boolean(detailItem)}
        item={detailItem}
        onClose={() => setDetailItem(null)}
      />

      <AdminQuestionDeleteModal
        isOpen={Boolean(deleteItem)}
        item={deleteItem}
        onClose={() => setDeleteItem(null)}
        onSuccess={(msg) => setFeedback({ type: 'success', message: msg })}
      />

      <QuestionBankImportModal
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
        onSuccess={(msg) => {
          setFeedback({ type: 'success', message: msg });
          void itemsQuery.refetch();
        }}
        availableCourses={
          coursesQuery.data?.map((c) => ({
            id: c.id,
            code: c.code,
            title: c.title,
          })) || []
        }
        defaultCourseId={courseId === 'all' ? undefined : courseId}
      />
    </div>
  );
}

