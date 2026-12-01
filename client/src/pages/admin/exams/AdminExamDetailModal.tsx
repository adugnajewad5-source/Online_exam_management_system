import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ExamStatus,
  SessionStatus,
  type AdminExamAuditHistoryResponseDto,
  type AdminExamSessionsResponseDto,
  type AdminExamSummaryDto,
  type ApiSuccess,
} from '@exam-system/shared';
import { ContentState } from '../../../components/ui/ContentState';
import { apiClient } from '../../../lib/axios';
import {
  formatExamDate,
  formatExamDuration,
  getAllowedStatusTransitions,
  getExamStatusBadgeClass,
  getExamStatusLabel,
  getExamTypeLabel,
} from './adminExams.utils';

interface AdminExamDetailModalProps {
  exam: AdminExamSummaryDto | null;
  isOpen: boolean;
  onClose: () => void;
  onOpenStatusOverride?: (exam: AdminExamSummaryDto) => void;
}

export function AdminExamDetailModal({
  exam,
  isOpen,
  onClose,
  onOpenStatusOverride,
}: AdminExamDetailModalProps) {
  const [activeTab, setActiveTab] = useState<'overview' | 'sessions'>('overview');
  const [isExportingCsv, setIsExportingCsv] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const handleExportCsv = async () => {
    if (!exam) return;
    setIsExportingCsv(true);
    setExportError(null);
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
    } catch {
      setExportError('Failed to export gradebook CSV.');
    } finally {
      setIsExportingCsv(false);
    }
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Query student session oversight data when modal is open
  const sessionsQuery = useQuery({
    queryKey: ['admin', 'exam-sessions', exam?.id],
    queryFn: async () => {
      if (!exam) throw new Error('No exam selected');
      const { data } = await apiClient.get<ApiSuccess<AdminExamSessionsResponseDto>>(
        `/exams/${exam.id}/sessions?limit=50`,
      );
      return data.data;
    },
    enabled: isOpen && !!exam,
  });

  // Query privacy-safe status audit history when modal is open
  const auditQuery = useQuery({
    queryKey: ['admin', 'exam-audit-history', exam?.id],
    queryFn: async () => {
      if (!exam) throw new Error('No exam selected');
      const { data } = await apiClient.get<ApiSuccess<AdminExamAuditHistoryResponseDto>>(
        `/exams/${exam.id}/audit-history`,
      );
      return data.data;
    },
    enabled: isOpen && !!exam,
  });

  if (!isOpen || !exam) return null;

  const sessionStats = exam.sessionStats ?? {
    totalSessions: 0,
    activeSessions: 0,
    submittedSessions: 0,
    expiredSessions: 0,
  };

  const statusHistory = auditQuery.data?.history ?? exam.statusHistory ?? [];

  return (
    <div
      className="admin-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className="admin-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="exam-detail-title"
        style={{ maxWidth: '850px', maxHeight: '90vh', overflowY: 'auto' }}
      >
        <div className="admin-modal__header">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
              <span className={getExamStatusBadgeClass(exam.status)}>
                <span className="status-dot" aria-hidden="true" />
                {getExamStatusLabel(exam.status)}
              </span>
              <span className="admin-table__badge">
                {getExamTypeLabel(exam.type)}
              </span>
            </div>
            <h3 id="exam-detail-title" className="admin-modal__title">
              {exam.title}
            </h3>
          </div>
          <button
            type="button"
            className="admin-modal__close"
            onClick={onClose}
            aria-label="Close dialog"
          >
            ×
          </button>
        </div>

        {/* Tab navigation */}
        <div
          style={{
            display: 'flex',
            gap: '8px',
            borderBottom: '1px solid #edf0f6',
            padding: '0 24px',
            background: '#fafbfe',
          }}
          role="tablist"
          aria-label="Examination details tabs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'overview'}
            onClick={() => setActiveTab('overview')}
            style={{
              padding: '12px 16px',
              border: 'none',
              borderBottom: activeTab === 'overview' ? '2px solid #3b82f6' : '2px solid transparent',
              background: 'transparent',
              color: activeTab === 'overview' ? '#1d4ed8' : '#64748b',
              fontWeight: activeTab === 'overview' ? 700 : 500,
              fontSize: '12px',
              cursor: 'pointer',
            }}
          >
            Examination Overview & Audit Trail
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'sessions'}
            onClick={() => setActiveTab('sessions')}
            style={{
              padding: '12px 16px',
              border: 'none',
              borderBottom: activeTab === 'sessions' ? '2px solid #3b82f6' : '2px solid transparent',
              background: 'transparent',
              color: activeTab === 'sessions' ? '#1d4ed8' : '#64748b',
              fontWeight: activeTab === 'sessions' ? 700 : 500,
              fontSize: '12px',
              cursor: 'pointer',
            }}
          >
            Student Sittings ({sessionStats.totalSessions})
          </button>
        </div>

        <div className="admin-modal__body" style={{ padding: '20px 24px' }}>
          {activeTab === 'overview' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              {/* Description & Instructions if present */}
              {(exam.description || exam.instructions) && (
                <div style={{ background: '#f8fafc', padding: '12px 16px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                  {exam.description && (
                    <div style={{ marginBottom: exam.instructions ? '10px' : '0' }}>
                      <span style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Description</span>
                      <p style={{ margin: '4px 0 0', fontSize: '12px', color: '#334155' }}>{exam.description}</p>
                    </div>
                  )}
                  {exam.instructions && (
                    <div>
                      <span style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Instructions</span>
                      <p style={{ margin: '4px 0 0', fontSize: '12px', color: '#334155' }}>{exam.instructions}</p>
                    </div>
                  )}
                </div>
              )}

              {/* Academic Hierarchy Context */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
                <div style={{ background: '#f8fafc', padding: '10px 14px', borderRadius: '6px', border: '1px solid #edf2f7' }}>
                  <span style={{ fontSize: '10px', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>Course</span>
                  <div style={{ marginTop: '4px', fontWeight: 700, fontSize: '13px', color: '#1e293b' }}>
                    {exam.course?.code ?? '—'}
                  </div>
                  <div style={{ fontSize: '11px', color: '#64748b' }}>
                    {exam.course?.title ?? 'No course info'}
                  </div>
                </div>

                <div style={{ background: '#f8fafc', padding: '10px 14px', borderRadius: '6px', border: '1px solid #edf2f7' }}>
                  <span style={{ fontSize: '10px', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>Academic Term</span>
                  <div style={{ marginTop: '4px', fontWeight: 700, fontSize: '13px', color: '#1e293b' }}>
                    {exam.term?.code ?? '—'}
                  </div>
                  <div style={{ fontSize: '11px', color: '#64748b' }}>
                    {exam.term?.name ?? 'No term info'}
                  </div>
                </div>

                <div style={{ background: '#f8fafc', padding: '10px 14px', borderRadius: '6px', border: '1px solid #edf2f7' }}>
                  <span style={{ fontSize: '10px', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>Class Section</span>
                  <div style={{ marginTop: '4px', fontWeight: 700, fontSize: '13px', color: '#1e293b' }}>
                    {exam.class?.sectionCode ?? '—'}
                  </div>
                  <div style={{ fontSize: '11px', color: '#64748b' }}>
                    {exam.class ? `${exam.class.enrolledCount} / ${exam.class.capacity} seats` : 'No section info'}
                  </div>
                </div>

                <div style={{ background: '#f8fafc', padding: '10px 14px', borderRadius: '6px', border: '1px solid #edf2f7' }}>
                  <span style={{ fontSize: '10px', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>Assigned Faculty</span>
                  <div style={{ marginTop: '4px', fontWeight: 700, fontSize: '13px', color: '#1e293b' }}>
                    {exam.teacher?.name ?? '—'}
                  </div>
                  <div style={{ fontSize: '11px', color: '#64748b' }}>
                    {exam.teacher?.email ?? 'No teacher info'}
                  </div>
                </div>
              </div>

              {/* Timing, Marks, and Questions Count */}
              <div>
                <h4 style={{ margin: '0 0 10px', fontSize: '12px', color: '#475569', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Configuration & Rules
                </h4>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '10px' }}>
                  <div style={{ border: '1px solid #e2e8f0', borderRadius: '6px', padding: '10px 12px' }}>
                    <span style={{ fontSize: '11px', color: '#64748b' }}>Duration</span>
                    <div style={{ fontWeight: 700, fontSize: '13px', marginTop: '2px' }}>{formatExamDuration(exam.durationMinutes)}</div>
                  </div>
                  <div style={{ border: '1px solid #e2e8f0', borderRadius: '6px', padding: '10px 12px' }}>
                    <span style={{ fontSize: '11px', color: '#64748b' }}>Questions</span>
                    <div style={{ fontWeight: 700, fontSize: '13px', marginTop: '2px' }}>{exam.questionCount ?? 0} total</div>
                  </div>
                  <div style={{ border: '1px solid #e2e8f0', borderRadius: '6px', padding: '10px 12px' }}>
                    <span style={{ fontSize: '11px', color: '#64748b' }}>Total Marks</span>
                    <div style={{ fontWeight: 700, fontSize: '13px', marginTop: '2px' }}>{exam.totalMarks} pts</div>
                  </div>
                  <div style={{ border: '1px solid #e2e8f0', borderRadius: '6px', padding: '10px 12px' }}>
                    <span style={{ fontSize: '11px', color: '#64748b' }}>Passing Marks</span>
                    <div style={{ fontWeight: 700, fontSize: '13px', marginTop: '2px' }}>{exam.passingMarks != null ? `${exam.passingMarks} pts` : 'None'}</div>
                  </div>
                  <div style={{ border: '1px solid #e2e8f0', borderRadius: '6px', padding: '10px 12px' }}>
                    <span style={{ fontSize: '11px', color: '#64748b' }}>Shuffle Questions</span>
                    <div style={{ fontWeight: 700, fontSize: '13px', marginTop: '2px' }}>{exam.shuffleQuestions ? 'Enabled' : 'Disabled'}</div>
                  </div>
                  <div style={{ border: '1px solid #e2e8f0', borderRadius: '6px', padding: '10px 12px' }}>
                    <span style={{ fontSize: '11px', color: '#64748b' }}>Show Correct Answers</span>
                    <div style={{ fontWeight: 700, fontSize: '12px', marginTop: '2px', wordBreak: 'break-word' }}>{exam.showCorrectAnswers}</div>
                  </div>
                </div>
              </div>

              {/* Availability Window */}
              <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '6px', padding: '10px 14px', fontSize: '12px' }}>
                <strong style={{ color: '#166534' }}>Availability Window:</strong>{' '}
                <span style={{ color: '#14532d' }}>
                  {formatExamDate(exam.availableFrom)} — {formatExamDate(exam.availableTo)}
                </span>
              </div>

              {/* Status Audit Trail */}
              <div>
                <h4 style={{ margin: '0 0 10px', fontSize: '12px', color: '#475569', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Status Audit History
                </h4>
                {auditQuery.isPending && (
                  <ContentState
                    kind="loading"
                    title="Loading audit history"
                    message="Fetching official status transition audit trail..."
                  />
                )}

                {auditQuery.isError && (
                  <ContentState
                    kind="error"
                    title="Could not load audit history"
                    message="An error occurred while fetching status transitions."
                    onRetry={() => void auditQuery.refetch()}
                  />
                )}

                {auditQuery.isSuccess && statusHistory.length === 0 && (
                  <p style={{ fontSize: '12px', color: '#64748b', fontStyle: 'italic', margin: 0 }}>
                    No status transitions recorded yet. Examination is in initial draft state.
                  </p>
                )}

                {auditQuery.isSuccess && statusHistory.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {statusHistory.map((item, idx) => (
                      <div
                        key={idx}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '8px 12px',
                          background: '#f8fafc',
                          borderRadius: '6px',
                          border: '1px solid #e2e8f0',
                          fontSize: '11px',
                        }}
                      >
                        <div>
                          <strong style={{ color: '#334155' }}>
                            {getExamStatusLabel(item.fromStatus)} → {getExamStatusLabel(item.toStatus)}
                          </strong>
                          <div style={{ color: '#64748b', marginTop: '2px' }}>{item.reason}</div>
                        </div>
                        <div style={{ color: '#94a3b8', textAlign: 'right' }}>
                          <div>{formatExamDate(item.changedAt)}</div>
                          <small>
                            Actor: {item.changedByName ?? item.changedBy}
                            {item.changedByEmail ? ` (${item.changedByEmail})` : ''}
                          </small>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'sessions' && (
            <div>
              {/* Session Metrics Bar */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
                  gap: '8px',
                  marginBottom: '16px',
                }}
              >
                <div style={{ background: '#f8fafc', padding: '10px', borderRadius: '6px', border: '1px solid #e2e8f0', textAlign: 'center' }}>
                  <div style={{ fontSize: '18px', fontWeight: 800, color: '#1e293b' }}>{sessionStats.totalSessions}</div>
                  <div style={{ fontSize: '10px', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>Total Sittings</div>
                </div>
                <div style={{ background: '#ecfdf5', padding: '10px', borderRadius: '6px', border: '1px solid #a7f3d0', textAlign: 'center' }}>
                  <div style={{ fontSize: '18px', fontWeight: 800, color: '#065f46' }}>{sessionStats.activeSessions}</div>
                  <div style={{ fontSize: '10px', color: '#047857', fontWeight: 700, textTransform: 'uppercase' }}>In Progress</div>
                </div>
                <div style={{ background: '#eff6ff', padding: '10px', borderRadius: '6px', border: '1px solid #bfdbfe', textAlign: 'center' }}>
                  <div style={{ fontSize: '18px', fontWeight: 800, color: '#1d4ed8' }}>{sessionStats.submittedSessions}</div>
                  <div style={{ fontSize: '10px', color: '#2563eb', fontWeight: 700, textTransform: 'uppercase' }}>Submitted</div>
                </div>
                <div style={{ background: '#fef2f2', padding: '10px', borderRadius: '6px', border: '1px solid #fecaca', textAlign: 'center' }}>
                  <div style={{ fontSize: '18px', fontWeight: 800, color: '#b91c1c' }}>{sessionStats.expiredSessions}</div>
                  <div style={{ fontSize: '10px', color: '#dc2626', fontWeight: 700, textTransform: 'uppercase' }}>Timed Out / Expired</div>
                </div>
              </div>

              {/* Sittings list */}
              {sessionsQuery.isPending && (
                <ContentState
                  kind="loading"
                  title="Loading sittings"
                  message="Fetching student examination sessions from oversight service."
                />
              )}

              {sessionsQuery.isError && (
                <ContentState
                  kind="error"
                  title="Could not load student sittings"
                  message="An error occurred while fetching sitting records."
                  onRetry={() => void sessionsQuery.refetch()}
                />
              )}

              {sessionsQuery.isSuccess && sessionsQuery.data.items.length === 0 && (
                <ContentState
                  kind="empty"
                  title="No student sittings yet"
                  message="No students have started an examination session for this exam."
                />
              )}

              {sessionsQuery.isSuccess && sessionsQuery.data.items.length > 0 && (
                <div className="admin-table-wrap">
                  <table className="admin-table" style={{ marginTop: 0 }}>
                    <caption className="admin-table__caption">
                      Registered student examination sessions (strictly omitting student answers)
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Student</th>
                        <th scope="col">Faculty ID</th>
                        <th scope="col">Status</th>
                        <th scope="col">Started</th>
                        <th scope="col">Submitted</th>
                        <th scope="col">Answered</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sessionsQuery.data.items.map((s) => (
                        <tr key={s.id}>
                          <td className="admin-table__primary">
                            <div>{s.student?.name ?? 'Unknown Student'}</div>
                            <small style={{ color: '#64748b' }}>{s.student?.email ?? ''}</small>
                          </td>
                          <td>{s.student?.studentFid ?? '—'}</td>
                          <td>
                            <span
                              className={`admin-status-pill ${
                                s.status === SessionStatus.ACTIVE
                                  ? 'admin-status-pill--active'
                                  : s.status === SessionStatus.SUBMITTED
                                    ? 'admin-status-pill--archived'
                                    : 'admin-status-pill--deactivated'
                              }`}
                            >
                              <span className="status-dot" aria-hidden="true" />
                              {s.status === SessionStatus.ACTIVE
                                ? 'In Progress'
                                : s.status === SessionStatus.SUBMITTED
                                  ? 'Submitted'
                                  : 'Expired'}
                            </span>
                          </td>
                          <td>{formatExamDate(s.startedAt)}</td>
                          <td>{formatExamDate(s.submittedAt)}</td>
                          <td>
                            <strong>{s.answeredCount}</strong> / {s.totalQuestions} questions
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>

        <div
          className="admin-modal__footer"
          style={{
            borderTop: '1px solid #edf0f6',
            padding: '12px 24px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            {(exam.status === ExamStatus.GRADING_COMPLETE || exam.status === ExamStatus.PUBLISHED) && (
              <button
                type="button"
                className="admin-btn-action admin-btn-action--edit"
                disabled={isExportingCsv}
                onClick={handleExportCsv}
                aria-label={`Export grades for ${exam.title} as CSV`}
              >
                {isExportingCsv ? 'Exporting…' : '📥 Export CSV'}
              </button>
            )}
            {exportError && (
              <span style={{ color: '#dc2626', fontSize: '11px' }}>{exportError}</span>
            )}
            {onOpenStatusOverride && getAllowedStatusTransitions(exam.status).length > 0 && (
              <button
                type="button"
                className="admin-btn-action"
                style={{
                  background: exam.status === ExamStatus.ACTIVE ? '#fee2e2' : '#eff6ff',
                  color: exam.status === ExamStatus.ACTIVE ? '#b91c1c' : '#1d4ed8',
                  border:
                    exam.status === ExamStatus.ACTIVE ? '1px solid #fca5a5' : '1px solid #bfdbfe',
                  fontWeight: 600,
                  fontSize: '12px',
                  padding: '6px 12px',
                }}
                onClick={() => onOpenStatusOverride(exam)}
              >
                {exam.status === ExamStatus.ACTIVE ? '🚨 Emergency Close' : '⚡ Override Status'}
              </button>
            )}
          </div>
          <button type="button" className="admin-btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
