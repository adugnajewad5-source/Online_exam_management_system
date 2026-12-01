import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import {
  ExamStatus,
  type AcademicTermDto,
  type AdminExamOversightResponseDto,
  type AdminExamSummaryDto,
  type ApiSuccess,
  type CourseDto,
} from '@exam-system/shared';
import { ContentState } from '../../../components/ui/ContentState';
import { apiClient } from '../../../lib/axios';
import { AdminExamDetailModal } from '../exams/AdminExamDetailModal';
import {
  getExamStatusBadgeClass,
  getExamStatusLabel,
  getExamTypeLabel,
} from '../exams/adminExams.utils';

export function AdminResultsSection() {
  const queryClient = useQueryClient();

  const [searchQuery, setSearchQuery] = useState('');
  const [academicTermId, setAcademicTermId] = useState('all');
  const [courseId, setCourseId] = useState('all');
  const [page, setPage] = useState(1);
  const limit = 15;

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [inspectingExam, setInspectingExam] = useState<AdminExamSummaryDto | null>(null);
  const [publishingExam, setPublishingExam] = useState<AdminExamSummaryDto | null>(null);
  const [publishReason, setPublishReason] = useState('Administrative approval and results publication');
  const [publishError, setPublishError] = useState<string | null>(null);
  const [exportingExamId, setExportingExamId] = useState<string | null>(null);

  const handleExportCsv = async (exam: AdminExamSummaryDto) => {
    setExportingExamId(exam.id);
    try {
      const response = await apiClient.get(`/exams/${exam.id}/export-grades?format=csv`, {
        responseType: 'blob',
      });
      const blob = new Blob([response.data], { type: 'text/csv;charset=utf-8;' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const safeTitle = (exam.title || 'gradebook').replace(/[^a-zA-Z0-9_-]/g, '_');
      link.setAttribute('download', `gradebook-${safeTitle}-${exam.id}.csv`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      setFeedback({
        type: 'success',
        message: `Gradebook CSV for "${exam.title}" downloaded successfully.`,
      });
    } catch {
      setFeedback({
        type: 'error',
        message: `Failed to export gradebook CSV for "${exam.title}".`,
      });
    } finally {
      setExportingExamId(null);
    }
  };

  // 1. Fetch academic terms for filter dropdown
  const termsQuery = useQuery({
    queryKey: ['admin', 'terms'],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<{ items: AcademicTermDto[] }>>(
        '/academic/terms',
      );
      return data.data.items;
    },
    staleTime: 5 * 60 * 1000,
  });

  // 2. Fetch courses for filter dropdown
  const coursesQuery = useQuery({
    queryKey: ['admin', 'courses'],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<{ items: CourseDto[] }>>(
        '/academic/courses',
      );
      return data.data.items;
    },
    staleTime: 5 * 60 * 1000,
  });

  // 3. Query results queue: exams in GRADING_COMPLETE status
  const queueQueryParams = new URLSearchParams({
    status: ExamStatus.GRADING_COMPLETE,
    page: String(page),
    limit: String(limit),
  });

  if (searchQuery.trim()) {
    queueQueryParams.set('search', searchQuery.trim());
  }
  if (academicTermId !== 'all') {
    queueQueryParams.set('termId', academicTermId);
  }
  if (courseId !== 'all') {
    queueQueryParams.set('courseId', courseId);
  }

  const resultsQuery = useQuery({
    queryKey: [
      'admin',
      'results-queue',
      {
        page,
        limit,
        search: searchQuery.trim(),
        termId: academicTermId,
        courseId,
      },
    ],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<AdminExamOversightResponseDto>>(
        `/exams/admin/oversight?${queueQueryParams.toString()}`,
      );
      return data.data;
    },
  });

  // 4. Mutation to approve and publish results via existing status transition endpoint
  const publishMutation = useMutation({
    mutationFn: async ({
      examId,
      reason,
    }: {
      examId: string;
      reason: string;
    }) => {
      const { data } = await apiClient.patch<ApiSuccess<Record<string, unknown>>>(
        `/exams/${examId}/status`,
        {
          status: ExamStatus.PUBLISHED,
          expectedCurrentStatus: ExamStatus.GRADING_COMPLETE,
          reason,
        },
      );
      return data.data;
    },
    onSuccess: () => {
      const examTitle = publishingExam?.title ?? 'Examination';
      setFeedback({
        type: 'success',
        message: `Results for "${examTitle}" have been successfully approved and published to students.`,
      });
      setPublishingExam(null);
      setPublishError(null);
      setPublishReason('Administrative approval and results publication');
      void queryClient.invalidateQueries({ queryKey: ['admin', 'results-queue'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'results-queue-count'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'exams'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'exams-count'] });
    },
    onError: (err: unknown) => {
      if (axios.isAxiosError(err)) {
        const responseData = err.response?.data as
          | { error?: { message?: string }; message?: string }
          | undefined;
        const apiMessage = responseData?.error?.message ?? responseData?.message;

        if (err.response?.status === 409) {
          setPublishError(
            apiMessage ||
              'Concurrent conflict: This examination was already published or updated concurrently. Refreshing queue...',
          );
          void queryClient.invalidateQueries({ queryKey: ['admin', 'results-queue'] });
          void queryClient.invalidateQueries({ queryKey: ['admin', 'results-queue-count'] });
          void queryClient.invalidateQueries({ queryKey: ['admin', 'exams'] });
          void queryClient.invalidateQueries({ queryKey: ['admin', 'exams-count'] });
          return;
        }
        setPublishError(
          apiMessage || 'Failed to approve and publish examination results.',
        );
      } else {
        setPublishError('An unexpected error occurred while approving results.');
      }
    },
  });

  const handleOpenPublishModal = (exam: AdminExamSummaryDto) => {
    setPublishingExam(exam);
    setPublishReason('Administrative approval and results publication');
    setPublishError(null);
  };

  const handleConfirmPublish = () => {
    if (!publishingExam) return;
    const trimmedReason = publishReason.trim();
    if (trimmedReason.length < 10) {
      setPublishError('A meaningful justification of at least 10 characters is required.');
      return;
    }
    publishMutation.mutate({
      examId: publishingExam.id,
      reason: trimmedReason,
    });
  };

  const resetFilters = () => {
    setSearchQuery('');
    setAcademicTermId('all');
    setCourseId('all');
    setPage(1);
  };

  const items = resultsQuery.data?.items ?? [];
  const total = resultsQuery.data?.total ?? 0;
  const totalPages = resultsQuery.data?.totalPages ?? 1;

  // Overview metrics
  const uniqueCoursesOnPage = new Set(items.map((i) => i.courseId)).size;
  const totalCandidatesOnPage = items.reduce(
    (acc, curr) => acc + (curr.sessionStats?.totalSessions ?? 0),
    0,
  );
  const totalGradedOnPage = items.reduce(
    (acc, curr) => acc + (curr.sessionStats?.gradedSessions ?? curr.sessionStats?.submittedSessions ?? 0),
    0,
  );

  return (
    <div className="admin-results-section">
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
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: '12px',
          margin: '16px 0',
        }}
      >
        <div
          style={{
            background: 'white',
            border: '1px solid #e2e8f0',
            borderRadius: '10px',
            padding: '14px 16px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
          }}
        >
          <div style={{ fontSize: '24px', fontWeight: 700, color: '#312e81' }}>
            {resultsQuery.isPending ? '…' : total}
          </div>
          <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600, marginTop: '2px' }}>
            Awaiting Approval
          </div>
        </div>
        <div
          style={{
            background: 'white',
            border: '1px solid #e2e8f0',
            borderRadius: '10px',
            padding: '14px 16px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
          }}
        >
          <div style={{ fontSize: '24px', fontWeight: 700, color: '#065f46' }}>
            {resultsQuery.isPending ? '…' : totalCandidatesOnPage}
          </div>
          <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600, marginTop: '2px' }}>
            Candidates on Page
          </div>
        </div>
        <div
          style={{
            background: 'white',
            border: '1px solid #e2e8f0',
            borderRadius: '10px',
            padding: '14px 16px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
          }}
        >
          <div style={{ fontSize: '24px', fontWeight: 700, color: '#0284c7' }}>
            {resultsQuery.isPending ? '…' : totalGradedOnPage}
          </div>
          <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600, marginTop: '2px' }}>
            Graded Sessions (100%)
          </div>
        </div>
        <div
          style={{
            background: 'white',
            border: '1px solid #e2e8f0',
            borderRadius: '10px',
            padding: '14px 16px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
          }}
        >
          <div style={{ fontSize: '24px', fontWeight: 700, color: '#475569' }}>
            {resultsQuery.isPending ? '…' : uniqueCoursesOnPage}
          </div>
          <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600, marginTop: '2px' }}>
            Courses on Page
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '12px',
          alignItems: 'center',
          background: 'white',
          padding: '12px 16px',
          borderRadius: '8px',
          border: '1px solid #edf0f6',
          marginBottom: '16px',
        }}
      >
        <div style={{ flex: '1 1 220px', minWidth: '180px' }}>
          <label
            htmlFor="results-search"
            style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}
          >
            Search examination
          </label>
          <input
            id="results-search"
            type="search"
            className="admin-form-input"
            placeholder="Search by title, course, or teacher…"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
          />
        </div>

        <div style={{ flex: '0 1 180px', minWidth: '140px' }}>
          <label
            htmlFor="results-term"
            style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}
          >
            Academic Term
          </label>
          <select
            id="results-term"
            className="admin-form-input"
            value={academicTermId}
            onChange={(e) => {
              setAcademicTermId(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">All terms</option>
            {termsQuery.data?.map((term) => (
              <option key={term.id} value={term.id}>
                {term.name} ({term.code})
              </option>
            ))}
          </select>
        </div>

        <div style={{ flex: '0 1 180px', minWidth: '140px' }}>
          <label
            htmlFor="results-course"
            style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}
          >
            Course
          </label>
          <select
            id="results-course"
            className="admin-form-input"
            value={courseId}
            onChange={(e) => {
              setCourseId(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">All courses</option>
            {coursesQuery.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} — {c.title}
              </option>
            ))}
          </select>
        </div>

        {(searchQuery || academicTermId !== 'all' || courseId !== 'all') && (
          <div style={{ alignSelf: 'flex-end' }}>
            <button
              type="button"
              className="admin-btn-action admin-btn-action--edit"
              onClick={resetFilters}
              style={{ height: '34px' }}
            >
              Reset filters
            </button>
          </div>
        )}
      </div>

      {/* Loading state */}
      {resultsQuery.isPending && (
        <ContentState
          kind="loading"
          title="Loading results queue"
          message="Fetching completed examinations awaiting results publication…"
        />
      )}

      {/* Error state */}
      {resultsQuery.isError && (
        <ContentState
          kind="error"
          title="Could not load results queue"
          message="Check your network connection and administrator credentials, then try again."
          onRetry={() => void resultsQuery.refetch()}
        />
      )}

      {/* Empty state */}
      {resultsQuery.isSuccess && items.length === 0 && (
        <ContentState
          kind="empty"
          title="No results awaiting approval"
          message={
            searchQuery || academicTermId !== 'all' || courseId !== 'all'
              ? 'No grading-complete examinations match your filter criteria.'
              : 'There are currently no examinations in grading-complete status. When faculty finish grading their assigned exams, they will appear here for administrative approval.'
          }
        />
      )}

      {/* Results Table */}
      {resultsQuery.isSuccess && items.length > 0 && (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <caption className="admin-table__caption">
              Examinations with completed grading awaiting results approval ({total} total)
            </caption>
            <thead>
              <tr>
                <th scope="col">Examination</th>
                <th scope="col">Course & Term</th>
                <th scope="col">Section & Faculty</th>
                <th scope="col">Cohort & Grading</th>
                <th scope="col">Total / Passing Marks</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((exam) => {
                const totalCandidates =
                  exam.sessionStats?.totalSessions ?? exam.class?.enrolledCount ?? 0;
                const gradedCount =
                  exam.sessionStats?.gradedSessions ??
                  exam.sessionStats?.submittedSessions ??
                  0;
                const isCurrentPublishing =
                  publishingExam?.id === exam.id && publishMutation.isPending;

                return (
                  <tr key={exam.id}>
                    <td className="admin-table__primary">
                      <div style={{ fontWeight: 600 }}>{exam.title}</div>
                      <div style={{ display: 'flex', gap: '6px', marginTop: '4px' }}>
                        <span className={getExamStatusBadgeClass(exam.status)}>
                          <span className="status-dot" aria-hidden="true" />
                          {getExamStatusLabel(exam.status)}
                        </span>
                        <span className="admin-table__badge">{getExamTypeLabel(exam.type)}</span>
                      </div>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>
                        {exam.course ? `${exam.course.code} — ${exam.course.title}` : '—'}
                      </div>
                      <div style={{ color: '#64748b', fontSize: '11px', marginTop: '2px' }}>
                        {exam.term ? `${exam.term.name} (${exam.term.code})` : 'Term unassigned'}
                      </div>
                    </td>
                    <td>
                      <div>
                        Section{' '}
                        <strong>{exam.class?.sectionCode ?? 'Unassigned'}</strong>
                      </div>
                      <div style={{ color: '#64748b', fontSize: '11px', marginTop: '2px' }}>
                        {exam.teacher ? `${exam.teacher.name}` : 'Unassigned'}
                      </div>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>
                        {gradedCount} / {totalCandidates} graded
                      </div>
                      <div style={{ color: '#065f46', fontSize: '11px', fontWeight: 600, marginTop: '2px' }}>
                        100% Faculty Graded
                      </div>
                    </td>
                    <td>
                      <div>
                        {exam.totalMarks} pts
                        {exam.passingMarks !== undefined && (
                          <span style={{ color: '#64748b', fontSize: '11px' }}>
                            {' '}(pass: {exam.passingMarks})
                          </span>
                        )}
                      </div>
                      <div style={{ color: '#64748b', fontSize: '11px', marginTop: '2px' }}>
                        {exam.durationMinutes} min • {exam.questionCount} questions
                      </div>
                    </td>
                    <td>
                      <div className="admin-table__actions">
                        <button
                          type="button"
                          className="admin-btn-action admin-btn-action--status"
                          onClick={() => setInspectingExam(exam)}
                          aria-label={`Review ${exam.title}`}
                        >
                          Review
                        </button>
                        <button
                          type="button"
                          className="admin-btn-action admin-btn-action--edit"
                          onClick={() => handleExportCsv(exam)}
                          disabled={exportingExamId === exam.id}
                          aria-label={`Export grades for ${exam.title} as CSV`}
                        >
                          {exportingExamId === exam.id ? 'Exporting…' : 'Export CSV'}
                        </button>
                        <button
                          type="button"
                          className="admin-btn-action admin-btn-action--approve"
                          onClick={() => handleOpenPublishModal(exam)}
                          disabled={isCurrentPublishing}
                          aria-label={`Approve and publish results for ${exam.title}`}
                        >
                          Approve & Publish
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {/* Pagination */}
          {totalPages > 1 && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 16px',
                borderTop: '1px solid #edf0f6',
              }}
            >
              <div style={{ fontSize: '12px', color: '#64748b' }}>
                Page {page} of {totalPages} ({total} examinations)
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  className="admin-btn-action admin-btn-action--edit"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="admin-btn-action admin-btn-action--edit"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Review Modal (Reusing AdminExamDetailModal) */}
      {inspectingExam && (
        <AdminExamDetailModal
          exam={inspectingExam}
          isOpen={!!inspectingExam}
          onClose={() => setInspectingExam(null)}
        />
      )}

      {/* Confirmation Dialog Modal for Approve & Publish */}
      {publishingExam && (
        <div
          className="admin-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !publishMutation.isPending) {
              setPublishingExam(null);
            }
          }}
        >
          <div
            className="admin-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="publish-results-title"
            style={{ maxWidth: '600px' }}
          >
            <div className="admin-modal__header">
              <h3 id="publish-results-title" className="admin-modal__title">
                Approve & Publish Examination Results
              </h3>
              <button
                type="button"
                className="admin-modal__close"
                onClick={() => setPublishingExam(null)}
                disabled={publishMutation.isPending}
                aria-label="Close dialog"
              >
                ×
              </button>
            </div>

            <div className="admin-modal__body">
              {publishError && (
                <div className="admin-modal-error" role="alert">
                  {publishError}
                </div>
              )}

              <div
                style={{
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  borderRadius: '8px',
                  padding: '14px',
                  marginBottom: '16px',
                }}
              >
                <div style={{ fontWeight: 700, fontSize: '15px', color: '#1e293b' }}>
                  {publishingExam.title}
                </div>
                <div style={{ fontSize: '12px', color: '#475569', marginTop: '4px' }}>
                  <strong>Course:</strong>{' '}
                  {publishingExam.course
                    ? `${publishingExam.course.code} — ${publishingExam.course.title}`
                    : '—'}
                </div>
                <div style={{ fontSize: '12px', color: '#475569', marginTop: '2px' }}>
                  <strong>Class Section:</strong>{' '}
                  {publishingExam.class?.sectionCode ?? '—'} •{' '}
                  <strong>Faculty:</strong>{' '}
                  {publishingExam.teacher?.name ?? '—'}
                </div>
                <div style={{ fontSize: '12px', color: '#475569', marginTop: '2px' }}>
                  <strong>Total Submissions:</strong>{' '}
                  {publishingExam.sessionStats?.submittedSessions ?? 0} candidate(s) (100% graded)
                </div>
                <div style={{ fontSize: '12px', color: '#475569', marginTop: '2px' }}>
                  <strong>Total Points:</strong> {publishingExam.totalMarks} (Passing threshold:{' '}
                  {publishingExam.passingMarks})
                </div>
              </div>

              <div
                style={{
                  background: '#fffbeb',
                  border: '1px solid #fef3c7',
                  borderRadius: '8px',
                  padding: '12px 14px',
                  marginBottom: '16px',
                  fontSize: '12px',
                  color: '#92400e',
                  lineHeight: '1.5',
                }}
              >
                <strong>Notice:</strong> Approving publication makes all scores, marks, and faculty
                evaluations immediately visible to enrolled students. Notification alerts will be
                dispatched and an audit event will be recorded in the centralized compliance ledger.
                This action cannot be undone.
              </div>

              <div className="admin-form-group">
                <label
                  htmlFor="publish-reason"
                  className="admin-form-label"
                  style={{ display: 'block', marginBottom: '6px' }}
                >
                  Administrative Approval Justification <span style={{ color: '#dc2626' }}>*</span>
                </label>
                <textarea
                  id="publish-reason"
                  className="admin-form-input"
                  rows={3}
                  value={publishReason}
                  onChange={(e) => setPublishReason(e.target.value)}
                  disabled={publishMutation.isPending}
                  placeholder="Provide an audit note justifying results publication (min 10 characters)…"
                  aria-invalid={publishReason.trim().length < 10}
                />
                <div
                  className="admin-form-hint"
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    marginTop: '4px',
                    fontSize: '11px',
                    color: publishReason.trim().length < 10 ? '#dc2626' : '#64748b',
                  }}
                >
                  <span>Minimum 10 characters required.</span>
                  <span>{publishReason.trim().length} / 1000</span>
                </div>
              </div>
            </div>

            <div className="admin-modal__footer">
              <button
                type="button"
                className="admin-btn-action admin-btn-action--edit"
                onClick={() => setPublishingExam(null)}
                disabled={publishMutation.isPending}
              >
                Cancel
              </button>
              <button
                type="button"
                className="admin-btn-action admin-btn-action--approve"
                onClick={handleConfirmPublish}
                disabled={publishMutation.isPending || publishReason.trim().length < 10}
              >
                {publishMutation.isPending ? 'Publishing…' : 'Confirm & Publish'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
