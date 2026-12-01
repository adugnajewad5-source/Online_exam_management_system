import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ExamStatus,
  ExamType,
  type AcademicTermDto,
  type AdminExamOversightResponseDto,
  type AdminExamSummaryDto,
  type ApiSuccess,
  type CourseDto,
  type TeacherSummaryDto,
} from '@exam-system/shared';
import { ContentState } from '../../../components/ui/ContentState';
import { apiClient } from '../../../lib/axios';
import { AdminExamDetailModal } from './AdminExamDetailModal';
import { AdminStatusOverrideModal } from './AdminStatusOverrideModal';
import {
  buildOversightQueryParams,
  calculatePageMetrics,
  computePaginationRange,
  formatExamDate,
  formatExamDuration,
  getAllowedStatusTransitions,
  getExamStatusBadgeClass,
  getExamStatusLabel,
  getExamTypeLabel,
} from './adminExams.utils';

export function AdminExamsSection() {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [academicTermId, setAcademicTermId] = useState('all');
  const [courseId, setCourseId] = useState('all');
  const [teacherId, setTeacherId] = useState('all');
  const [page, setPage] = useState(1);
  const limit = 15;

  const [selectedExam, setSelectedExam] = useState<AdminExamSummaryDto | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);

  const [statusOverrideExam, setStatusOverrideExam] = useState<AdminExamSummaryDto | null>(null);
  const [isStatusOverrideOpen, setIsStatusOverrideOpen] = useState(false);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);

  // Helper to update filters and reset page to 1
  const updateFilter = (setter: (val: string) => void, val: string) => {
    setter(val);
    setPage(1);
  };

  const resetAllFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
    setTypeFilter('all');
    setAcademicTermId('all');
    setCourseId('all');
    setTeacherId('all');
    setPage(1);
  };

  // 1. Fetch paginated examinations via oversight endpoint
  const queryParams = buildOversightQueryParams({
    searchQuery,
    statusFilter,
    typeFilter,
    academicTermId,
    courseId,
    teacherId,
    page,
    limit,
  });

  const examsQuery = useQuery({
    queryKey: [
      'admin',
      'exams',
      {
        page,
        limit,
        status: statusFilter,
        type: typeFilter,
        academicTermId,
        courseId,
        teacherId,
        search: searchQuery.trim(),
      },
    ],
    queryFn: async () => {
      const searchParams = new URLSearchParams(queryParams);
      const { data } = await apiClient.get<ApiSuccess<AdminExamOversightResponseDto>>(
        `/exams/admin/oversight?${searchParams.toString()}`,
      );
      return data.data;
    },
  });

  // 2. Fetch academic terms for filter dropdown
  const termsQuery = useQuery({
    queryKey: ['admin', 'terms'],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<{ items: AcademicTermDto[] }>>(
        '/academic/terms',
      );
      return data.data.items;
    },
  });

  // 3. Fetch courses for filter dropdown
  const coursesQuery = useQuery({
    queryKey: ['admin', 'courses'],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<{ items: CourseDto[] }>>(
        '/academic/courses',
      );
      return data.data.items;
    },
  });

  // 4. Fetch teachers for filter dropdown
  const teachersQuery = useQuery({
    queryKey: ['admin', 'teachers'],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<{ items: TeacherSummaryDto[] }>>(
        '/users/teachers',
      );
      return data.data.items;
    },
  });

  const terms = termsQuery.data ?? [];
  const courses = coursesQuery.data ?? [];
  const teachers = teachersQuery.data ?? [];

  const oversightData = examsQuery.data;
  const items = oversightData?.items ?? [];
  const total = oversightData?.total ?? 0;
  const totalPages = oversightData?.totalPages ?? 1;

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    statusFilter !== 'all' ||
    typeFilter !== 'all' ||
    academicTermId !== 'all' ||
    courseId !== 'all' ||
    teacherId !== 'all';

  // Compute metrics for the currently rendered page
  const pageMetrics = calculatePageMetrics(items);
  const paginationRange = computePaginationRange(page, limit, total);

  return (
    <>
      {/* ── Success Alert Banner ────────────────────────────────────────── */}
      {successBanner && (
        <div
          role="status"
          style={{
            background: '#ecfdf5',
            border: '1px solid #10b981',
            borderRadius: '8px',
            padding: '10px 16px',
            marginBottom: '1rem',
            color: '#065f46',
            fontSize: '13px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span>✅ {successBanner}</span>
          <button
            type="button"
            onClick={() => setSuccessBanner(null)}
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              color: '#065f46',
              fontSize: '18px',
              padding: '0 4px',
              lineHeight: 1,
            }}
            aria-label="Dismiss message"
          >
            ×
          </button>
        </div>
      )}

      {/* ── Summary Metrics Banner ────────────────────────────────────────── */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
          marginBottom: '1.25rem',
        }}
        role="region"
        aria-label="Examination summary metrics"
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          {/* Global total from API */}
          <div
            className="admin-status-pill admin-status-pill--active"
            style={{ fontSize: '0.85rem', padding: '0.4rem 0.85rem' }}
          >
            <strong>{total}</strong> {hasActiveFilters ? 'Matching Examinations' : 'Total Examinations'}
          </div>

          {/* Current Page Metrics - Explicitly labeled */}
          <div
            className="admin-status-pill admin-status-pill--active"
            style={{ fontSize: '0.8rem', padding: '0.35rem 0.75rem' }}
            title="Active examinations on the current page"
          >
            <strong>{pageMetrics.pageActiveExams}</strong> Page Active Exams
          </div>

          <div
            className="admin-status-pill admin-status-pill--locked"
            style={{ fontSize: '0.8rem', padding: '0.35rem 0.75rem' }}
            title="Scheduled examinations on the current page"
          >
            <strong>{pageMetrics.pageScheduledExams}</strong> Page Scheduled Exams
          </div>

          <div
            className="admin-status-pill"
            style={{ fontSize: '0.8rem', padding: '0.35rem 0.75rem' }}
            title="Draft examinations on the current page"
          >
            <strong>{pageMetrics.pageDraftExams}</strong> Page Draft Exams
          </div>

          <div
            className="admin-status-pill admin-status-pill--archived"
            style={{ fontSize: '0.8rem', padding: '0.35rem 0.75rem' }}
            title="Closed examinations on the current page"
          >
            <strong>{pageMetrics.pageClosedExams}</strong> Page Closed Exams
          </div>

          <div
            className="admin-table__badge"
            style={{ fontSize: '0.8rem', padding: '0.35rem 0.75rem', background: '#ecfdf5', color: '#065f46', border: '1px solid #a7f3d0' }}
            title="Active student sitting sessions on current page"
          >
            <strong>{pageMetrics.pageActiveSessions}</strong> Page Active Sittings
          </div>

          <div
            className="admin-table__badge"
            style={{ fontSize: '0.8rem', padding: '0.35rem 0.75rem', background: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe' }}
            title="Submitted student sitting sessions on current page"
          >
            <strong>{pageMetrics.pageSubmittedSessions}</strong> Page Completed Sittings
          </div>
        </div>

        {total > 0 && (
          <small style={{ color: '#64748b', fontSize: '11px' }}>
            Note: Global total reflects all system records matching query. Colored breakdown chips reflect examinations on the current page ({paginationRange.start}–{paginationRange.end}).
          </small>
        )}
      </div>

      {/* ── Filter Toolbar ─────────────────────────────────────────────────── */}
      <div className="admin-toolbar" role="region" aria-label="Examination directory controls">
        <div className="admin-toolbar__filters" style={{ flexWrap: 'wrap', gap: '8px' }}>
          {/* Keyword Search */}
          <label htmlFor="exam-search" className="sr-only">
            Search examinations
          </label>
          <input
            id="exam-search"
            type="search"
            className="admin-search-input"
            placeholder="Search title, course, section, faculty…"
            style={{ minWidth: '220px' }}
            value={searchQuery}
            onChange={(e) => updateFilter(setSearchQuery, e.target.value)}
          />

          {/* Status Filter */}
          <label htmlFor="exam-status-filter" className="sr-only">
            Filter by status
          </label>
          <select
            id="exam-status-filter"
            className="admin-select"
            value={statusFilter}
            onChange={(e) => updateFilter(setStatusFilter, e.target.value)}
          >
            <option value="all">All statuses</option>
            <option value={ExamStatus.DRAFT}>Draft</option>
            <option value={ExamStatus.SCHEDULED}>Scheduled</option>
            <option value={ExamStatus.ACTIVE}>In Progress (Active)</option>
            <option value={ExamStatus.CLOSED}>Closed</option>
            <option value={ExamStatus.GRADING_COMPLETE}>Grading Complete</option>
            <option value={ExamStatus.PUBLISHED}>Published</option>
          </select>

          {/* Type Filter */}
          <label htmlFor="exam-type-filter" className="sr-only">
            Filter by exam type
          </label>
          <select
            id="exam-type-filter"
            className="admin-select"
            value={typeFilter}
            onChange={(e) => updateFilter(setTypeFilter, e.target.value)}
          >
            <option value="all">All exam types</option>
            <option value={ExamType.QUIZ}>Quiz</option>
            <option value={ExamType.MIDTERM}>Midterm</option>
            <option value={ExamType.FINAL}>Final</option>
            <option value={ExamType.PRACTICE}>Practice</option>
          </select>

          {/* Academic Term Filter */}
          <label htmlFor="exam-term-filter" className="sr-only">
            Filter by academic term
          </label>
          <select
            id="exam-term-filter"
            className="admin-select"
            value={academicTermId}
            onChange={(e) => updateFilter(setAcademicTermId, e.target.value)}
          >
            <option value="all">All academic terms</option>
            {terms.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.code}){t.isCurrent ? ' • Current' : ''}
              </option>
            ))}
          </select>

          {/* Course Filter */}
          <label htmlFor="exam-course-filter" className="sr-only">
            Filter by course
          </label>
          <select
            id="exam-course-filter"
            className="admin-select"
            value={courseId}
            onChange={(e) => updateFilter(setCourseId, e.target.value)}
          >
            <option value="all">All courses</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} — {c.title}
              </option>
            ))}
          </select>

          {/* Teacher Filter */}
          <label htmlFor="exam-teacher-filter" className="sr-only">
            Filter by faculty
          </label>
          <select
            id="exam-teacher-filter"
            className="admin-select"
            value={teacherId}
            onChange={(e) => updateFilter(setTeacherId, e.target.value)}
          >
            <option value="all">All faculty</option>
            {teachers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>

          {/* Reset Filters */}
          {hasActiveFilters && (
            <button
              type="button"
              className="admin-btn-secondary"
              style={{ fontSize: '11px', padding: '6px 10px' }}
              onClick={resetAllFilters}
            >
              Reset Filters
            </button>
          )}
        </div>
      </div>

      {/* ── Table & State Handling ─────────────────────────────────────────── */}
      {examsQuery.isPending && (
        <ContentState
          kind="loading"
          title="Loading examinations"
          message="Fetching examination directory from oversight service."
        />
      )}

      {examsQuery.isError && (
        <ContentState
          kind="error"
          title="Could not load examinations"
          message="An error occurred while fetching the examination oversight directory. Please verify your connection and administrator session."
          onRetry={() => void examsQuery.refetch()}
        />
      )}

      {examsQuery.isSuccess && total === 0 && !hasActiveFilters && (
        <ContentState
          kind="empty"
          title="No examinations found"
          message="No faculty members have created examinations in the system yet."
        />
      )}

      {examsQuery.isSuccess && total === 0 && hasActiveFilters && (
        <ContentState
          kind="empty"
          title="No matching examinations"
          message="No examinations matched your selected filter criteria. Try clearing some filters or searching for different terms."
        >
          <button
            type="button"
            className="admin-btn-primary"
            style={{ marginTop: '12px' }}
            onClick={resetAllFilters}
          >
            Clear All Filters
          </button>
        </ContentState>
      )}

      {examsQuery.isSuccess && total > 0 && (
        <>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <caption className="admin-table__caption">
                Examination oversight directory ({total} total records)
              </caption>
              <thead>
                <tr>
                  <th scope="col">Examination</th>
                  <th scope="col">Type</th>
                  <th scope="col">Course & Section</th>
                  <th scope="col">Faculty In Charge</th>
                  <th scope="col">Window</th>
                  <th scope="col">Questions</th>
                  <th scope="col">Marks</th>
                  <th scope="col">Student Sittings</th>
                  <th scope="col">Status</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((exam) => {
                  const sStats = exam.sessionStats ?? {
                    totalSessions: 0,
                    activeSessions: 0,
                    submittedSessions: 0,
                    expiredSessions: 0,
                  };

                  return (
                    <tr key={exam.id}>
                      <td className="admin-table__primary">
                        <div>{exam.title}</div>
                        <small style={{ color: '#64748b' }}>
                          {formatExamDuration(exam.durationMinutes)} duration
                        </small>
                      </td>
                      <td>
                        <span className="admin-table__badge">{getExamTypeLabel(exam.type)}</span>
                      </td>
                      <td>
                        <div>
                          <strong>{exam.course?.code ?? '—'}</strong>
                          {exam.class?.sectionCode ? ` • Sec ${exam.class.sectionCode}` : ''}
                        </div>
                        <small style={{ color: '#64748b' }}>
                          {exam.term?.code ? `Term: ${exam.term.code}` : ''}
                        </small>
                      </td>
                      <td>
                        <div>{exam.teacher?.name ?? '—'}</div>
                        <small style={{ color: '#64748b' }}>{exam.teacher?.email ?? ''}</small>
                      </td>
                      <td style={{ fontSize: '11px', whiteSpace: 'nowrap' }}>
                        <div>{formatExamDate(exam.availableFrom)}</div>
                        <div style={{ color: '#64748b' }}>to {formatExamDate(exam.availableTo)}</div>
                      </td>
                      <td>
                        <strong>{exam.questionCount ?? 0}</strong> q's
                      </td>
                      <td>
                        <strong>{exam.totalMarks}</strong> pts
                        {exam.passingMarks != null ? (
                          <div style={{ fontSize: '10px', color: '#64748b' }}>
                            Pass: {exam.passingMarks}
                          </div>
                        ) : null}
                      </td>
                      <td>
                        <div>
                          <strong>{sStats.totalSessions}</strong> total
                        </div>
                        {sStats.activeSessions > 0 ? (
                          <div style={{ fontSize: '10px', color: '#047857', fontWeight: 700 }}>
                            {sStats.activeSessions} in progress
                          </div>
                        ) : (
                          <div style={{ fontSize: '10px', color: '#64748b' }}>
                            {sStats.submittedSessions} submitted
                          </div>
                        )}
                      </td>
                      <td>
                        <span className={getExamStatusBadgeClass(exam.status)}>
                          <span className="status-dot" aria-hidden="true" />
                          {getExamStatusLabel(exam.status)}
                        </span>
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <button
                            type="button"
                            className="admin-btn-action"
                            style={{
                              background: '#eff6ff',
                              color: '#1d4ed8',
                              border: '1px solid #bfdbfe',
                              padding: '5px 10px',
                              fontSize: '11px',
                            }}
                            onClick={() => {
                              setSelectedExam(exam);
                              setIsDetailOpen(true);
                            }}
                          >
                            View Details
                          </button>

                          {getAllowedStatusTransitions(exam.status).length > 0 && (
                            <button
                              type="button"
                              className="admin-btn-action"
                              style={{
                                background: exam.status === ExamStatus.ACTIVE ? '#fee2e2' : '#f8fafc',
                                color: exam.status === ExamStatus.ACTIVE ? '#b91c1c' : '#334155',
                                border:
                                  exam.status === ExamStatus.ACTIVE
                                    ? '1px solid #fca5a5'
                                    : '1px solid #cbd5e1',
                                padding: '5px 10px',
                                fontSize: '11px',
                                fontWeight: exam.status === ExamStatus.ACTIVE ? 700 : 500,
                              }}
                              onClick={() => {
                                setStatusOverrideExam(exam);
                                setIsStatusOverrideOpen(true);
                              }}
                              title={
                                exam.status === ExamStatus.ACTIVE
                                  ? 'Emergency close active examination'
                                  : 'Override examination status'
                              }
                            >
                              {exam.status === ExamStatus.ACTIVE ? '🚨 Emergency Close' : '⚡ Override'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* ── Pagination Controls ────────────────────────────────────────── */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '12px 16px',
              borderTop: '1px solid #edf0f6',
              marginTop: '8px',
              flexWrap: 'wrap',
              gap: '12px',
            }}
          >
            <div style={{ fontSize: '12px', color: '#64748b' }}>
              Showing <strong>{paginationRange.start}</strong> to <strong>{paginationRange.end}</strong> of{' '}
              <strong>{total}</strong> examinations
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button
                type="button"
                className="admin-btn-secondary"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                style={{ padding: '6px 12px', fontSize: '11px' }}
              >
                ← Previous
              </button>

              <span style={{ fontSize: '12px', fontWeight: 600, color: '#475569', padding: '0 4px' }}>
                Page {page} of {totalPages}
              </span>

              <button
                type="button"
                className="admin-btn-secondary"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                style={{ padding: '6px 12px', fontSize: '11px' }}
              >
                Next →
              </button>
            </div>
          </div>
        </>
      )}

      {/* ── Safe Details Modal (Never calls GET /api/exams/:id; No answer keys) ── */}
      <AdminExamDetailModal
        exam={selectedExam}
        isOpen={isDetailOpen}
        onClose={() => {
          setIsDetailOpen(false);
          setSelectedExam(null);
        }}
        onOpenStatusOverride={(examToOverride) => {
          setIsDetailOpen(false);
          setSelectedExam(null);
          setStatusOverrideExam(examToOverride);
          setIsStatusOverrideOpen(true);
        }}
      />

      {/* ── Administrative Status Override Modal (OCC protected) ── */}
      <AdminStatusOverrideModal
        exam={statusOverrideExam}
        isOpen={isStatusOverrideOpen}
        onClose={() => {
          setIsStatusOverrideOpen(false);
          setStatusOverrideExam(null);
        }}
        onSuccess={(updated) => {
          setSuccessBanner(
            `Examination "${updated.title}" status successfully updated to ${getExamStatusLabel(updated.status)}.`,
          );
        }}
      />
    </>
  );
}

