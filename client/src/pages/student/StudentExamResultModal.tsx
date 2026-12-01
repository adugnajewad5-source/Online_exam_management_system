import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  type ApiSuccess,
  type StudentExamResultDto,
} from '@exam-system/shared';
import { apiClient } from '../../lib/axios';
import { ContentState } from '../../components/ui/ContentState';
import {
  formatStudentEnrollmentDate,
  getStudentResultBadgeClass,
  getStudentResultStatusLabel,
} from './studentDashboard.utils';

export interface StudentExamResultModalProps {
  examId: string | null;
  isOpen: boolean;
  onClose: () => void;
}

export function StudentExamResultModal({
  examId,
  isOpen,
  onClose,
}: StudentExamResultModalProps) {
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setDownloadError(null);
    }
  }, [isOpen, examId]);

  // ESC key listener for accessibility
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const resultQuery = useQuery({
    queryKey: ['student', 'my-result', examId],
    queryFn: async () => {
      if (!examId) throw new Error('No examination identifier specified');
      const { data } = await apiClient.get<ApiSuccess<StudentExamResultDto>>(
        `/exams/${examId}/my-result`,
      );
      return data.data;
    },
    enabled: isOpen && Boolean(examId),
  });

  if (!isOpen || !examId) return null;

  const result = resultQuery.data;

  const handleDownloadPdf = async () => {
    if (!examId) return;
    setIsDownloadingPdf(true);
    setDownloadError(null);
    try {
      const response = await apiClient.get(`/exams/${examId}/result-slip?format=pdf`, {
        responseType: 'blob',
      });
      const blob = new Blob([response.data], { type: 'application/pdf' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const safeCourse = (result?.courseCode || 'course').replace(/[^a-zA-Z0-9_-]/g, '_');
      link.setAttribute('download', `result-slip-${safeCourse}-${examId}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch {
      setDownloadError('Could not download official result slip. Please try again.');
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  return (
    <div
      className="admin-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.65)',
        backdropFilter: 'blur(4px)',
        zIndex: 50,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
    >
      <div
        className="admin-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="student-result-modal-title"
        style={{
          backgroundColor: '#ffffff',
          borderRadius: '12px',
          boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)',
          width: '100%',
          maxWidth: '800px',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid #e2e8f0',
            backgroundColor: '#f8fafc',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div>
            <span
              style={{
                fontSize: '11px',
                fontWeight: 700,
                color: '#64748b',
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
              }}
            >
              Official Performance Report
            </span>
            <h2
              id="student-result-modal-title"
              style={{
                fontSize: '18px',
                fontWeight: 800,
                color: '#0f172a',
                margin: '2px 0 0',
              }}
            >
              {result?.examTitle ?? 'Examination Results'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close performance report modal"
            style={{
              background: 'none',
              border: 'none',
              fontSize: '22px',
              fontWeight: 700,
              color: '#64748b',
              cursor: 'pointer',
              lineHeight: 1,
              padding: '4px 8px',
            }}
          >
            ×
          </button>
        </div>

        {/* Modal Body */}
        <div
          style={{
            padding: '20px',
            overflowY: 'auto',
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
          }}
        >
          {resultQuery.isLoading && (
            <ContentState
              kind="loading"
              title="Loading official examination results..."
              message="Retrieving verified grades, feedback, and scorecard from institutional registry."
            />
          )}

          {resultQuery.isError && (
            <ContentState
              kind="error"
              title="Unable to load examination results"
              message="The requested examination results could not be retrieved. Please verify your enrollment status or try again."
              actionLabel="Retry"
              onRetry={() => {
                resultQuery.refetch();
              }}
            />
          )}

          {result && (
            <>
              {/* Context & Metadata Bar */}
              <div
                style={{
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  borderRadius: '10px',
                  padding: '14px 16px',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                }}
              >
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 700, color: '#1e293b' }}>
                    {result.courseCode ? `${result.courseCode} — ` : ''}
                    {result.courseTitle || 'Course Assessment'}
                  </div>
                  <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                    {result.sectionCode ? `Section ${result.sectionCode} • ` : ''}
                    Submitted: {formatStudentEnrollmentDate(result.submittedAt)} • Published:{' '}
                    {formatStudentEnrollmentDate(result.publishedAt)}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  {result.passed !== null && (
                    <span className={getStudentResultBadgeClass(result.passed)}>
                      {getStudentResultStatusLabel(result.passed)}
                    </span>
                  )}
                </div>
              </div>

              {/* Scorecard Hero */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                  gap: '12px',
                }}
              >
                <div
                  style={{
                    background: '#ffffff',
                    border: '1px solid #e2e8f0',
                    borderRadius: '10px',
                    padding: '14px',
                    textAlign: 'center',
                  }}
                >
                  <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
                    Total Score
                  </div>
                  <div style={{ fontSize: '24px', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>
                    {result.totalScore} / {result.totalPossibleMarks}
                  </div>
                  <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
                    Points Awarded
                  </div>
                </div>

                <div
                  style={{
                    background: '#ffffff',
                    border: '1px solid #e2e8f0',
                    borderRadius: '10px',
                    padding: '14px',
                    textAlign: 'center',
                  }}
                >
                  <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
                    Percentage
                  </div>
                  <div style={{ fontSize: '24px', fontWeight: 800, color: '#2563eb', marginTop: '4px' }}>
                    {result.percentage}%
                  </div>
                  <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
                    Overall Standing
                  </div>
                </div>

                <div
                  style={{
                    background: '#ffffff',
                    border: '1px solid #e2e8f0',
                    borderRadius: '10px',
                    padding: '14px',
                    textAlign: 'center',
                  }}
                >
                  <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
                    Pass Requirement
                  </div>
                  <div style={{ fontSize: '20px', fontWeight: 700, color: '#334155', marginTop: '6px' }}>
                    {result.passingMarks !== undefined ? `${result.passingMarks} pts` : 'No threshold'}
                  </div>
                  <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
                    Minimum Passing Marks
                  </div>
                </div>

                {result.letterGrade && (
                  <div
                    style={{
                      background: '#ffffff',
                      border: '1px solid #e2e8f0',
                      borderRadius: '10px',
                      padding: '14px',
                      textAlign: 'center',
                    }}
                  >
                    <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
                      Letter Grade
                    </div>
                    <div style={{ fontSize: '24px', fontWeight: 800, color: '#4338ca', marginTop: '4px' }}>
                      {result.letterGrade}
                    </div>
                    <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
                      Official Evaluation
                    </div>
                  </div>
                )}
              </div>

              {/* Answer Key Policy Notice */}
              {!result.canViewAnswerKey && (
                <div
                  style={{
                    background: '#f8fafc',
                    border: '1px solid #cbd5e1',
                    borderRadius: '8px',
                    padding: '10px 14px',
                    fontSize: '12px',
                    color: '#475569',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <span aria-hidden="true">🔒</span>
                  <span>
                    <strong>Answer Key Withheld:</strong> Detailed correct answers and faculty rubrics are
                    restricted under academic integrity regulations for this examination.
                  </span>
                </div>
              )}

              {/* Question Breakdown List */}
              <div style={{ marginTop: '8px' }}>
                <h3
                  style={{
                    fontSize: '14px',
                    fontWeight: 700,
                    color: '#334155',
                    marginBottom: '12px',
                  }}
                >
                  Question Breakdown ({(result.questions ?? []).length})
                </h3>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {(result.questions ?? []).map((q, idx) => {
                    const studentAnsStr =
                      q.studentAnswer === null || q.studentAnswer === undefined || q.isUnanswered
                        ? '(No answer submitted)'
                        : typeof q.studentAnswer === 'string'
                          ? q.studentAnswer
                          : JSON.stringify(q.studentAnswer);

                    return (
                      <div
                        key={q.questionId || idx}
                        style={{
                          border: '1px solid #e2e8f0',
                          borderRadius: '8px',
                          padding: '14px 16px',
                          background: '#ffffff',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            marginBottom: '6px',
                          }}
                        >
                          <span style={{ fontSize: '12px', fontWeight: 700, color: '#64748b' }}>
                            Question {q.order ?? idx + 1}
                          </span>
                          <span
                            style={{
                              fontSize: '12px',
                              fontWeight: 700,
                              color: q.marksAwarded > 0 ? '#15803d' : '#b91c1c',
                              background: q.marksAwarded > 0 ? '#f0fdf4' : '#fef2f2',
                              padding: '2px 8px',
                              borderRadius: '6px',
                            }}
                          >
                            {q.marksAwarded} / {q.points} pts
                          </span>
                        </div>

                        <p
                          style={{
                            fontSize: '13px',
                            fontWeight: 600,
                            color: '#1e293b',
                            margin: '0 0 10px',
                            lineHeight: 1.5,
                          }}
                        >
                          {q.prompt}
                        </p>

                        {q.image && q.image.url && (
                          <div style={{ margin: '8px 0 12px' }}>
                            <img
                              src={q.image.url}
                              alt={q.image.altText || `Diagram for Question ${q.order}`}
                              style={{
                                maxWidth: '100%',
                                maxHeight: '300px',
                                objectFit: 'contain',
                                borderRadius: '6px',
                                border: '1px solid #e2e8f0',
                              }}
                              loading="lazy"
                            />
                            {q.image.altText && (
                              <p style={{ margin: '4px 0 0', fontSize: '11px', color: '#64748b', fontStyle: 'italic' }}>
                                {q.image.altText}
                              </p>
                            )}
                          </div>
                        )}

                        {/* Student submitted answer */}
                        <div
                          style={{
                            background: '#f8fafc',
                            border: '1px solid #f1f5f9',
                            borderRadius: '6px',
                            padding: '8px 12px',
                            fontSize: '12px',
                            color: q.isUnanswered ? '#94a3b8' : '#334155',
                            marginBottom: '6px',
                          }}
                        >
                          <span style={{ fontWeight: 600, color: '#475569' }}>Your Answer: </span>
                          <span style={{ fontStyle: q.isUnanswered ? 'italic' : 'normal' }}>
                            {studentAnsStr}
                          </span>
                        </div>

                        {/* Teacher Feedback if available */}
                        {q.feedback && (
                          <div
                            style={{
                              background: '#eff6ff',
                              border: '1px solid #bfdbfe',
                              borderRadius: '6px',
                              padding: '8px 12px',
                              fontSize: '12px',
                              color: '#1e40af',
                              marginBottom: '6px',
                            }}
                          >
                            <strong>Instructor Feedback: </strong>
                            <span>{q.feedback}</span>
                          </div>
                        )}

                        {/* Released Answer Key (if policy allows) */}
                        {result.canViewAnswerKey && (
                          <div
                            style={{
                              background: '#f0fdf4',
                              border: '1px solid #bbf7d0',
                              borderRadius: '6px',
                              padding: '8px 12px',
                              fontSize: '12px',
                              color: '#166534',
                              marginTop: '6px',
                            }}
                          >
                            {q.correctAnswer !== undefined && q.correctAnswer !== null && (
                              <div>
                                <strong>Correct Answer: </strong>
                                <span>
                                  {typeof q.correctAnswer === 'string'
                                    ? q.correctAnswer
                                    : JSON.stringify(q.correctAnswer)}
                                </span>
                              </div>
                            )}
                            {q.explanation && (
                              <div style={{ marginTop: '4px' }}>
                                <strong>Explanation / Rubric: </strong>
                                <span>{q.explanation}</span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '12px 20px',
            borderTop: '1px solid #e2e8f0',
            backgroundColor: '#f8fafc',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {result && (
              <button
                type="button"
                disabled={isDownloadingPdf}
                onClick={handleDownloadPdf}
                style={{
                  padding: '8px 16px',
                  borderRadius: '6px',
                  border: '1px solid #4338ca',
                  backgroundColor: '#4f46e5',
                  color: '#ffffff',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: isDownloadingPdf ? 'not-allowed' : 'pointer',
                  opacity: isDownloadingPdf ? 0.7 : 1,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
                aria-label="Download Official Result Slip as PDF"
              >
                {isDownloadingPdf ? 'Generating PDF…' : '📄 Download Result Slip (PDF)'}
              </button>
            )}
            {downloadError && (
              <span style={{ color: '#dc2626', fontSize: '12px' }}>
                {downloadError}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              padding: '8px 16px',
              borderRadius: '6px',
              border: '1px solid #cbd5e1',
              backgroundColor: '#ffffff',
              color: '#334155',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Close Report
          </button>
        </div>
      </div>
    </div>
  );
}
