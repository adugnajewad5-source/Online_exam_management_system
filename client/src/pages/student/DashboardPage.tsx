import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ApiSuccess } from '@exam-system/shared';
import { apiClient } from '../../lib/axios';
import { useLogout } from '../../features/auth/useLogout';
import { ContentState } from '../../components/ui/ContentState';
import './StudentDashboard.css';

interface CurrentStudentProfile {
  id: string;
  name: string;
  email: string;
  role: string;
  studentFid?: string;
}

type CopyStatus = 'idle' | 'copied' | 'error';

export default function StudentDashboardPage() {
  const { logout, isLoggingOut, error: logoutError } = useLogout();
  const [copyStatus, setCopyStatus] = useState<CopyStatus>('idle');
  const [copyFeedback, setCopyFeedback] = useState('');

  const profileQuery = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<{ user: CurrentStudentProfile }>>(
        '/auth/me',
      );
      return data.data.user;
    },
  });

  const handleCopyFid = async (fid: string) => {
    if (!navigator?.clipboard?.writeText) {
      setCopyStatus('error');
      setCopyFeedback('Clipboard access is unavailable in this browser.');
      setTimeout(() => {
        setCopyStatus('idle');
        setCopyFeedback('');
      }, 3500);
      return;
    }

    try {
      await navigator.clipboard.writeText(fid);
      setCopyStatus('copied');
      setCopyFeedback('Institutional FID copied to clipboard.');
      setTimeout(() => {
        setCopyStatus('idle');
        setCopyFeedback('');
      }, 2200);
    } catch {
      setCopyStatus('error');
      setCopyFeedback('Could not copy FID. Please select and copy manually.');
      setTimeout(() => {
        setCopyStatus('idle');
        setCopyFeedback('');
      }, 3500);
    }
  };

  const student = profileQuery.data;
  const studentInitial = student?.name ? student.name.charAt(0).toUpperCase() : 'S';
  const displayFid = student?.studentFid ?? 'Pending assignment';
  const roleLabel = student?.role
    ? student.role.charAt(0).toUpperCase() + student.role.slice(1)
    : 'Student';

  return (
    <div className="student-portal">
      <a className="student-skip-link" href="#student-main-content">
        Skip to main content
      </a>

      <header className="student-topbar">
        <div className="student-brand">
          <div className="student-brand__mark" aria-hidden="true">
            E
          </div>
          <div className="student-brand__info">
            <strong>EXAMINITY</strong>
            <small>Ginir Polytechnic Student Portal</small>
          </div>
        </div>

        <div className="student-topbar__actions">
          {student && (
            <div className="student-profile-pill" aria-label="Student profile summary">
              <span className="student-profile-pill__avatar" aria-hidden="true">
                {studentInitial}
              </span>
              <div className="student-profile-pill__meta">
                <strong>{student.name}</strong>
                <small>{student.studentFid ?? 'Student'}</small>
              </div>
            </div>
          )}

          <button
            className="student-btn-signout"
            type="button"
            onClick={() => void logout()}
            disabled={isLoggingOut}
            aria-label="Sign out of student portal"
          >
            {isLoggingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      </header>

      <main className="student-content" id="student-main-content">
        {logoutError && (
          <div className="student-alert-banner" role="alert">
            {logoutError}
          </div>
        )}

        {profileQuery.isPending && (
          <ContentState
            kind="loading"
            title="Loading student workspace"
            message="Connecting to the institutional examination service and verifying your student account."
          />
        )}

        {profileQuery.isError && (
          <ContentState
            kind="error"
            title="Unable to load student profile"
            message="The system could not retrieve your student credentials from the authenticated session. Please check your connection or try signing in again."
            onRetry={() => void profileQuery.refetch()}
            actionLabel="Retry verification"
          />
        )}

        {profileQuery.isSuccess && student && (
          <>
            <section className="student-hero" aria-labelledby="student-welcome-title">
              <div>
                <span className="student-hero__eyebrow">Academic Workspace</span>
                <h1 id="student-welcome-title">Welcome, {student.name}</h1>
                <p>
                  Access your scheduled examination sessions, review official academic
                  records, and ensure compliance with institutional examination standards.
                </p>
              </div>

              <div className="student-hero__fid-card">
                <span className="student-hero__fid-label">Institutional FID</span>
                <div className="student-hero__fid-value">
                  <span>{displayFid}</span>
                  {student.studentFid && (
                    <button
                      className="student-hero__fid-copy"
                      type="button"
                      onClick={() => void handleCopyFid(student.studentFid as string)}
                      aria-label={
                        copyStatus === 'copied'
                          ? 'Institutional FID copied to clipboard'
                          : copyStatus === 'error'
                            ? 'Failed to copy institutional FID'
                            : 'Copy institutional FID to clipboard'
                      }
                    >
                      {copyStatus === 'copied'
                        ? 'Copied ✓'
                        : copyStatus === 'error'
                          ? 'Copy failed'
                          : 'Copy'}
                    </button>
                  )}
                </div>
                <span
                  className="student-hero__fid-note"
                  role="status"
                  aria-live="polite"
                >
                  {copyFeedback || 'Official student identifier for all assessment records.'}
                </span>
              </div>
            </section>

            <section className="student-metrics-grid" aria-label="Student overview metrics">
              <div className="student-metric-card">
                <span className="student-metric-card__label">Institutional FID</span>
                <span className="student-metric-card__value">{displayFid}</span>
                <span className="student-metric-card__subtext">Official Record</span>
              </div>

              <div className="student-metric-card">
                <span className="student-metric-card__label">Account Status</span>
                <span className="student-metric-card__value">
                  <span className="student-status-badge student-status-badge--active">
                    Verified {roleLabel}
                  </span>
                </span>
                <span className="student-metric-card__subtext">Authenticated Session</span>
              </div>

              <div className="student-metric-card">
                <span className="student-metric-card__label">Active Exams</span>
                <span className="student-metric-card__value">0</span>
                <span className="student-metric-card__subtext">None in session</span>
              </div>

              <div className="student-metric-card">
                <span className="student-metric-card__label">Completed Exams</span>
                <span className="student-metric-card__value">0</span>
                <span className="student-metric-card__subtext">No historical records</span>
              </div>
            </section>

            <section
              className="student-section-panel"
              aria-labelledby="student-active-exams-heading"
            >
              <div className="student-section-panel__header">
                <div>
                  <h2 id="student-active-exams-heading">Active &amp; Upcoming Examinations</h2>
                  <p>Examinations currently in progress or scheduled for your enrolled courses.</p>
                </div>
              </div>
              <ContentState
                kind="empty"
                title="No active examinations scheduled"
                message="You have no scheduled exams at this time. Once instructors publish assessments for your courses, your examination timetable, duration, and access links will appear here."
              />
            </section>

            <section
              className="student-section-panel"
              aria-labelledby="student-results-heading"
            >
              <div className="student-section-panel__header">
                <div>
                  <h2 id="student-results-heading">Examination History &amp; Official Results</h2>
                  <p>View your graded submissions and official performance reports.</p>
                </div>
              </div>
              <ContentState
                kind="empty"
                title="No examination records found"
                message="Your completed examination submissions and published grades will be accessible in this archive after grading cycles are finalized by faculty."
              />
            </section>

            <section
              className="student-section-panel"
              aria-labelledby="student-guidelines-heading"
            >
              <div className="student-section-panel__header">
                <div>
                  <h2 id="student-guidelines-heading">Examination Guidelines &amp; Regulations</h2>
                  <p>Standard operating procedures for Ginir Polytechnic digital examinations.</p>
                </div>
              </div>
              <div className="student-guidelines-grid">
                <div className="student-guideline-card">
                  <h3 className="student-guideline-card__title">
                    <span aria-hidden="true">📋</span> Institutional Identity
                  </h3>
                  <p>
                    Ensure your assigned Institutional FID matches your official polytechnic
                    registration. Your FID is recorded on all submitted answer sheets.
                  </p>
                </div>

                <div className="student-guideline-card">
                  <h3 className="student-guideline-card__title">
                    <span aria-hidden="true">⏱️</span> Assessment Timers
                  </h3>
                  <p>
                    All exams are time-monitored. When a timed assessment begins, the countdown
                    timer continues uninterrupted. Answers should be saved periodically.
                  </p>
                </div>

                <div className="student-guideline-card">
                  <h3 className="student-guideline-card__title">
                    <span aria-hidden="true">🛡️</span> Academic Integrity
                  </h3>
                  <p>
                    Assessments are conducted under the polytechnic examination honor code.
                    Browser tab switching, unauthorized material, or proxy taking is strictly prohibited.
                  </p>
                </div>

                <div className="student-guideline-card">
                  <h3 className="student-guideline-card__title">
                    <span aria-hidden="true">📞</span> Academic Registry Support
                  </h3>
                  <p>
                    If an expected examination does not appear or if you experience connectivity
                    disruptions, immediately notify your course coordinator or system administrator.
                  </p>
                </div>
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
