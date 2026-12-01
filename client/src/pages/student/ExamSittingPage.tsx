import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  SessionStatus,
  type ApiSuccess,
  type ProfilePhotoDto,
} from '@exam-system/shared';
import { apiClient } from '../../lib/axios';
import { useAuthStore } from '../../store/authStore';
import { UserAvatar } from '../../components/auth/UserAvatar';
import { useExamSession } from '../../hooks/useExamSession';
import { useAutosave } from '../../hooks/useAutosave';
import { useMonotonicTimer } from '../../hooks/useMonotonicTimer';
import { QuestionRenderer } from '../../components/exam/QuestionRenderer';
import { QuestionPalette } from '../../components/exam/QuestionPalette';
import { AutosaveIndicator } from '../../components/exam/AutosaveIndicator';
import {
  getCanonicalEmptyAnswer,
  isAnswerProvided,
  getEffectiveAnswerValue,
  determinePaletteStatus,
  formatStudentFid,
  executeSubmissionWorkflow,
  executeSessionStartupRecovery,
} from './examSitting.utils';
import './ExamSittingPage.css';

interface CurrentStudentProfile {
  id: string;
  name: string;
  email: string;
  role: string;
  studentFid?: string | null;
  profilePhoto?: ProfilePhotoDto;
}

export default function ExamSittingPage() {
  const { examId = '' } = useParams<{ examId: string }>();
  const navigate = useNavigate();
  const authUser = useAuthStore((state) => state.user);
  const updateProfilePhoto = useAuthStore((state) => state.updateProfilePhoto);

  // ── Submission & Synchronization Locks ─────────────────────────────────────
  const isSubmittingRef = useRef<boolean>(false);
  const [isSubmittingPhase, setIsSubmittingPhase] = useState<boolean>(false);
  const [showSubmitModal, setShowSubmitModal] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [flagSyncError, setFlagSyncError] = useState<string | null>(null);

  // Synchronous refs for uncommitted state
  const localDraftsRef = useRef<Record<string, unknown>>({});
  const intendedFlagsRef = useRef<Set<string>>(new Set());
  const pendingFlagTargetsRef = useRef<Map<string, boolean>>(new Map());

  // Active question navigation
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState<number>(0);

  // ── 1. Authenticated Student Profile ────────────────────────────────────────
  const profileQuery = useQuery({
    queryKey: authUser?.id ? ['auth', 'me', authUser.id] : ['auth', 'me'],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<{ user: CurrentStudentProfile }>>(
        '/auth/me',
      );
      return data.data.user;
    },
  });

  useEffect(() => {
    const remoteUser = profileQuery.data;
    if (!remoteUser || !authUser?.id || remoteUser.id !== authUser.id) {
      return;
    }
    const localPhotoUrl = authUser.profilePhoto?.url ?? null;
    const remotePhotoUrl = remoteUser.profilePhoto?.url ?? null;
    const localUploadedAt = authUser.profilePhoto?.uploadedAt ?? null;
    const remoteUploadedAt = remoteUser.profilePhoto?.uploadedAt ?? null;
    if (localPhotoUrl !== remotePhotoUrl || localUploadedAt !== remoteUploadedAt) {
      updateProfilePhoto(remoteUser.profilePhoto, authUser.id);
    }
  }, [
    authUser?.id,
    authUser?.profilePhoto?.uploadedAt,
    authUser?.profilePhoto?.url,
    profileQuery.data,
    updateProfilePhoto,
  ]);

  // ── 2. Session Lifecycle Hook ───────────────────────────────────────────────
  const examSession = useExamSession(examId, {
    onExpired: () => {
      // Transition handled reactively by examSession.status === 'expired'
    },
    onSubmitted: (result) => {
      if (result && result.status === SessionStatus.SUBMITTED) {
        localDraftsRef.current = {};
      }
    },
  });

  // Unified startup-and-recovery workflow used by both mount effect and Retry button
  const handleStartOrResumeSession = useCallback(async () => {
    try {
      await examSession.startOrResumeSession();
    } catch (err: unknown) {
      const recovery = await executeSessionStartupRecovery({
        err,
        fetchSession: examSession.fetchSession,
      });
      if (recovery.recovered) {
        return; // Successfully restored terminal session view
      }
      // Genuine startup errors (404, not enrolled, window closed, network failure)
      // remain handled by examSession.status === 'error'
    }
  }, [examSession.startOrResumeSession, examSession.fetchSession]);

  // Start or resume session on mount
  useEffect(() => {
    if (examId && examSession.status === 'idle') {
      void handleStartOrResumeSession();
    }
  }, [examId, examSession.status, handleStartOrResumeSession]);

  const session = examSession.session;
  const questions = examSession.questions;

  // Initialize intendedFlagsRef from server answers once session loads
  const hasHydratedFlagsRef = useRef(false);
  useEffect(() => {
    if (session && !hasHydratedFlagsRef.current) {
      hasHydratedFlagsRef.current = true;
      const initialFlags = new Set<string>();
      for (const [qid, ans] of Object.entries(examSession.answers)) {
        if (ans.flaggedForReview) {
          initialFlags.add(qid);
        }
      }
      intendedFlagsRef.current = initialFlags;
    }
  }, [session, examSession.answers]);

  // ── Browser Activity Telemetry Detection (Stage 8 — Task 5) ───────────────
  const recordActivity = examSession.recordActivity;
  useEffect(() => {
    if (examSession.status !== 'active') return;

    let lastEventTime = 0;
    let lastEventType: string | null = null;

    const handleEvent = (type: 'TAB_HIDDEN' | 'WINDOW_BLUR' | 'WINDOW_FOCUS', details?: string) => {
      const now = Date.now();
      // Debounce duplicate events within 500ms
      if (lastEventType === type && now - lastEventTime < 500) {
        return;
      }
      lastEventTime = now;
      lastEventType = type;

      void recordActivity(type, details);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        handleEvent('TAB_HIDDEN', 'Browser tab switched to background');
      }
    };

    const handleBlur = () => {
      handleEvent('WINDOW_BLUR', 'Examination window lost focus');
    };

    const handleFocus = () => {
      handleEvent('WINDOW_FOCUS', 'Examination window regained focus');
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('focus', handleFocus);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('focus', handleFocus);
    };
  }, [examSession.status, recordActivity]);

  // Safely invoke syncSession so background polling, expiry sync, and manual verification never trigger unhandled rejections
  const examSessionRef = useRef(examSession);
  examSessionRef.current = examSession;

  const handleSyncSession = useCallback(
    async (source: 'background' | 'expiry' | 'manual') => {
      try {
        const syncResult = await Promise.resolve(examSessionRef.current.syncSession());
        if (source === 'manual' && syncResult && syncResult.status !== SessionStatus.SUBMITTED) {
          setSubmitError(
            syncResult.status === SessionStatus.EXPIRED
              ? 'This examination session has already expired.'
              : 'Your submission has not been confirmed by the server yet. Please click Submit again.',
          );
        }
      } catch (err: unknown) {
        const axiosErr = err as {
          response?: {
            status?: number;
            data?: { error?: { message?: string }; message?: string };
          };
          message?: string;
        };
        const statusCode = axiosErr?.response?.status;
        const msg =
          axiosErr?.response?.data?.error?.message ??
          axiosErr?.response?.data?.message ??
          (err instanceof Error ? err.message : undefined);

        if (source === 'manual') {
          setSubmitError(
            msg ??
              'Could not reach the examination server to verify submission status. Please check your connection and try again.',
          );
        } else if (statusCode === 401 || statusCode === 403 || statusCode === 404) {
          setSubmitError(msg ?? 'Examination session synchronization was rejected by the server.');
        } else {
          console.warn('Background exam session sync failed:', err);
        }
      }
    },
    [],
  );

  // ── 3. Autosave Hook ───────────────────────────────────────────────────────
  const autosave = useAutosave({
    examId,
    initialAnswers: examSession.answers,
    initialAnsweredCount: session?.answeredCount ?? 0,
    debounceMs: 1500,
    onSessionExpired: () => {
      void handleSyncSession('expiry');
    },
    onReconcileNeeded: async () => {
      try {
        const refreshed = await examSessionRef.current.fetchSession();
        autosaveRef.current.reconcileWithServer(refreshed.answers, refreshed.session.answeredCount);
      } catch {
        // Offline reconciliation failure
      }
    },
  });

  // Synchronized refs to avoid stale closures in async handlers
  const autosaveRef = useRef(autosave);
  autosaveRef.current = autosave;

  // ── 4. Monotonic Timer Hook ────────────────────────────────────────────────
  const timer = useMonotonicTimer({
    serverTime: session?.serverTime,
    expiresAt: session?.expiresAt,
    onExpire: () => {
      // Auto-submit when time expires; guarded against concurrent submission
      void executeSubmission();
    },
    onSyncNeeded: () => {
      void handleSyncSession('background');
    },
  });

  // ── 5. Flag Queue Synchronization Effect ───────────────────────────────────
  // Transfers intended review flag into useAutosave queue once React commit completes
  useEffect(() => {
    if (pendingFlagTargetsRef.current.size === 0) return;

    for (const [qid, targetFlag] of Array.from(pendingFlagTargetsRef.current.entries())) {
      const targetQuestion = questions.find((q) => q.id === qid);
      if (!targetQuestion) {
        // Keep in pending map; never guess type or delete silently
        setFlagSyncError(`Question "${qid}" was not found in the session questions.`);
        continue;
      }

      if (autosave.localFlags.has(qid) === targetFlag) {
        const effectiveValue = getEffectiveAnswerValue(
          qid,
          localDraftsRef.current,
          autosave.serverAnswers,
          targetQuestion.type,
        );

        autosave.setAnswer(qid, effectiveValue, true);
        pendingFlagTargetsRef.current.delete(qid);
        setFlagSyncError(null);
      }
    }
  }, [autosave.localFlags, autosave.setAnswer, autosave.serverAnswers, questions]);

  // ── 6. User Interaction Handlers ───────────────────────────────────────────
  const isSessionEnded =
    examSession.status === 'submitted' ||
    examSession.status === 'expired' ||
    session?.status === SessionStatus.SUBMITTED ||
    session?.status === SessionStatus.EXPIRED;

  const isControlsDisabled =
    isSubmittingPhase || isSubmittingRef.current || isSessionEnded || examSession.isSubmitting;

  const handleAnswerChange = useCallback(
    (questionId: string, value: unknown, isImmediate = false) => {
      if (isSubmittingRef.current || isSessionEnded) return;
      localDraftsRef.current[questionId] = value;
      autosave.setAnswer(questionId, value, isImmediate);
    },
    [autosave, isSessionEnded],
  );

  const handleClearAnswer = useCallback(
    (questionId: string) => {
      if (isSubmittingRef.current || isSessionEnded) return;
      const question = questions.find((q) => q.id === questionId);
      if (!question) return;

      const emptyVal = getCanonicalEmptyAnswer(question.type);
      localDraftsRef.current[questionId] = emptyVal;
      autosave.setAnswer(questionId, emptyVal, true);
    },
    [autosave, questions, isSessionEnded],
  );

  const handleToggleFlag = useCallback(
    (questionId: string) => {
      if (isSubmittingRef.current || isSessionEnded) return;
      const question = questions.find((q) => q.id === questionId);
      if (!question) {
        setFlagSyncError(`Question "${questionId}" is not part of this examination session.`);
        return;
      }

      const nextTarget = !intendedFlagsRef.current.has(questionId);
      if (nextTarget) {
        intendedFlagsRef.current.add(questionId);
      } else {
        intendedFlagsRef.current.delete(questionId);
      }

      pendingFlagTargetsRef.current.set(questionId, nextTarget);
      autosave.toggleFlag(questionId);
    },
    [autosave, questions, isSessionEnded],
  );

  // ── 7. Submission Coordinator ──────────────────────────────────────────────
  const executeSubmission = async () => {
    await executeSubmissionWorkflow({
      pendingFlagTargetsRef,
      autosaveRef,
      examSessionRef,
      localDraftsRef,
      intendedFlagsRef,
      isSubmittingRef,
      questions,
      setIsSubmittingPhase,
      setSubmitError,
      setShowSubmitModal,
    });
  };

  // ── 8. Browser Navigation Guard (beforeunload) ─────────────────────────────
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      const hasUnsavedDrafts = Object.keys(localDraftsRef.current).length > 0;
      const isDirty =
        autosave.hasUnsavedChanges ||
        hasUnsavedDrafts ||
        pendingFlagTargetsRef.current.size > 0;

      if (isDirty && !isSessionEnded) {
        e.preventDefault();
        e.returnValue = '';
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [autosave.hasUnsavedChanges, isSessionEnded]);

  // ── 9. Derived Palette & Metrics Data ──────────────────────────────────────
  const paletteItems = useMemo(() => {
    return questions.map((q) => {
      const val = getEffectiveAnswerValue(
        q.id,
        localDraftsRef.current,
        autosave.serverAnswers,
        q.type,
      );
      const isAnswered = isAnswerProvided(val, q.type);
      const isFlagged = intendedFlagsRef.current.has(q.id);

      return {
        id: q.id,
        order: q.order,
        status: determinePaletteStatus(isFlagged, isAnswered),
      };
    });
  }, [questions, autosave.serverAnswers, autosave.localEdits, autosave.localFlags]);

  // Derived reactive snapshots for immediate QuestionPalette metrics updates
  const paletteLocalEdits = useMemo(
    () => ({ ...localDraftsRef.current }),
    [autosave.localEdits, autosave.serverAnswers],
  );

  const paletteLocalFlags = useMemo(
    () => new Set(intendedFlagsRef.current),
    [autosave.localFlags, autosave.serverAnswers],
  );

  const currentQuestion = questions[currentQuestionIndex];

  const currentAnswerValue = currentQuestion
    ? getEffectiveAnswerValue(
        currentQuestion.id,
        localDraftsRef.current,
        autosave.serverAnswers,
        currentQuestion.type,
      )
    : null;

  const currentQuestionIsFlagged = currentQuestion
    ? intendedFlagsRef.current.has(currentQuestion.id)
    : false;

  const answeredCount = paletteItems.filter(
    (p) => p.status === 'answered' || p.status === 'answered_flagged',
  ).length;

  const flaggedCount = paletteItems.filter(
    (p) => p.status === 'flagged' || p.status === 'answered_flagged',
  ).length;

  const unansweredCount = questions.length - answeredCount;

  // ── Screen State Renders ───────────────────────────────────────────────────

  // Loading State
  if (examSession.status === 'loading' || profileQuery.isPending) {
    return (
      <div className="exam-screen-center" role="status" aria-live="polite">
        <div className="exam-card-center">
          <h2>Loading Examination Session</h2>
          <p>Please wait while your examination questions and credentials are verified…</p>
        </div>
      </div>
    );
  }

  // Session Initialization Error
  if (examSession.status === 'error' && !session) {
    return (
      <div className="exam-screen-center" role="alert">
        <div className="exam-card-center">
          <div className="exam-card-center__icon exam-card-center__icon--error">✕</div>
          <h2>Unable to Load Examination</h2>
          <p>{examSession.errorMessage ?? 'An error occurred while starting your examination.'}</p>
          <button
            className="exam-btn exam-btn--primary"
            type="button"
            onClick={() => void handleStartOrResumeSession()}
          >
            Retry Loading
          </button>
        </div>
      </div>
    );
  }

  // Session Submitted Completed View
  if (examSession.status === 'submitted' || session?.status === SessionStatus.SUBMITTED) {
    return (
      <div className="exam-screen-center">
        <div className="exam-card-center">
          <div className="exam-card-center__icon exam-card-center__icon--success">✓</div>
          <h2>Examination Submitted</h2>
          <p>Your examination session has been officially recorded and sealed by the server.</p>

          <table className="exam-meta-table">
            <tbody>
              <tr>
                <td>Candidate Name:</td>
                <td>{profileQuery.data?.name ?? '—'}</td>
              </tr>
              <tr>
                <td>Institutional FID:</td>
                <td>{formatStudentFid(profileQuery.data?.studentFid)}</td>
              </tr>
              <tr>
                <td>Submitted At:</td>
                <td>
                  {session?.submittedAt
                    ? new Date(session.submittedAt).toLocaleTimeString()
                    : new Date().toLocaleTimeString()}
                </td>
              </tr>
              <tr>
                <td>Questions Answered:</td>
                <td>
                  {session?.answeredCount ?? answeredCount} of {questions.length}
                </td>
              </tr>
            </tbody>
          </table>

          <button
            className="exam-btn exam-btn--primary"
            type="button"
            onClick={() => navigate('/student')}
          >
            Return to Student Portal
          </button>
        </div>
      </div>
    );
  }

  // Session Expired View
  if (examSession.status === 'expired' || session?.status === SessionStatus.EXPIRED) {
    return (
      <div className="exam-screen-center">
        <div className="exam-card-center">
          <div className="exam-card-center__icon exam-card-center__icon--expired">⏱</div>
          <h2>Examination Session Expired</h2>
          <p>
            The allocated duration for this examination has concluded. Any answers successfully
            persisted by the examination server have been sealed.
          </p>
          <button
            className="exam-btn exam-btn--secondary"
            type="button"
            onClick={() => navigate('/student')}
          >
            Return to Student Portal
          </button>
        </div>
      </div>
    );
  }

  // ── Main Examination Sitting Interface ─────────────────────────────────────
  return (
    <div className="exam-sitting-portal">
      {/* Institutional Top Bar */}
      <header className="exam-sitting-topbar">
        <div className="exam-sitting-brand">
          <div className="exam-sitting-brand__mark" aria-hidden="true">
            G
          </div>
          <div className="exam-sitting-brand__info">
            <strong>GINIR POLYTECHNIC</strong>
            <small>Online Examination Sitting Interface</small>
          </div>
        </div>

        <div className="exam-sitting-topbar__meta">
          <div className="exam-student-badge">
            <UserAvatar
              photoUrl={profileQuery.data?.profilePhoto?.url ?? authUser?.profilePhoto?.url}
              name={profileQuery.data?.name ?? authUser?.name}
              fallbackInitial="S"
              size="md"
              shape="circle"
              decorative
              className="exam-student-badge__avatar"
            />
            <div className="exam-student-badge__meta">
              <span className="exam-student-badge__name">
                {profileQuery.data?.name ?? authUser?.name ?? 'Student Candidate'}
              </span>
              <span className="exam-student-badge__fid">
                {formatStudentFid(profileQuery.data?.studentFid ?? authUser?.studentFid)}
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* Sub Bar: Timer & Autosave Status */}
      <div className="exam-sitting-subbar">
        <div
          className={`exam-sitting-timer ${
            timer.isUrgent
              ? 'exam-sitting-timer--critical'
              : timer.isWarning
                ? 'exam-sitting-timer--warning'
                : ''
          }`}
          aria-label="Remaining Examination Time"
        >
          <span aria-hidden="true">⏱</span>
          <span>{timer.formatted}</span>
        </div>

        <AutosaveIndicator
          status={autosave.status}
          hasUnsavedChanges={
            autosave.hasUnsavedChanges ||
            Object.keys(localDraftsRef.current).length > 0 ||
            pendingFlagTargetsRef.current.size > 0
          }
          lastSavedAt={autosave.lastSavedAt}
          isSubmitting={isSubmittingPhase || examSession.isSubmitting}
          submissionUnconfirmed={examSession.submissionUnconfirmed}
          isSessionEnded={isSessionEnded}
          errorMessage={autosave.errorMessage}
        />
      </div>

      {/* Main Body */}
      <main className="exam-sitting-body">
        {/* Left Column: Palette Navigation */}
        <aside className="exam-sitting-sidebar" aria-label="Question Navigator">
          <QuestionPalette
            questions={questions}
            currentIndex={currentQuestionIndex}
            localEdits={paletteLocalEdits}
            serverAnswers={autosave.serverAnswers}
            localFlags={paletteLocalFlags}
            onSelectQuestion={(idx) => setCurrentQuestionIndex(idx)}
            isDisabled={isControlsDisabled}
          />
        </aside>

        {/* Center Column: Question Rendering & Actions */}
        <section className="exam-sitting-main">
          {/* Submission and Flag Error Banners */}
          {submitError && (
            <div className="exam-banner-alert exam-banner-alert--error" role="alert">
              <strong>Submission Error:</strong> {submitError}
            </div>
          )}

          {flagSyncError && (
            <div className="exam-banner-alert exam-banner-alert--warning" role="alert">
              <strong>Notice:</strong> {flagSyncError}
            </div>
          )}

          {examSession.submissionUnconfirmed && (
            <div className="exam-banner-alert exam-banner-alert--warning" role="alert">
              <div>
                <strong>Submission Status Pending Verification:</strong>
                <p style={{ margin: '0.25rem 0 0.5rem' }}>
                  {examSession.errorMessage ??
                    'Your submission was sent, but the server confirmation could not be verified due to a network disruption.'}
                </p>
                <button
                  className="exam-btn exam-btn--secondary"
                  type="button"
                  onClick={() => void handleSyncSession('manual')}
                >
                  Verify Submission Status
                </button>
              </div>
            </div>
          )}

          {/* Active Question Renderer */}
          {currentQuestion ? (
            <div className="exam-sitting-card">
              <QuestionRenderer
                question={currentQuestion}
                questionNumber={currentQuestionIndex + 1}
                totalQuestions={questions.length}
                value={currentAnswerValue}
                isFlagged={currentQuestionIsFlagged}
                isDisabled={isControlsDisabled}
                onAnswerChange={(val, isImmediate) =>
                  handleAnswerChange(currentQuestion.id, val, isImmediate)
                }
                onClearAnswer={() => handleClearAnswer(currentQuestion.id)}
                onToggleFlag={() => handleToggleFlag(currentQuestion.id)}
                hasPrevious={currentQuestionIndex > 0}
                hasNext={currentQuestionIndex < questions.length - 1}
                onPrevious={() => setCurrentQuestionIndex((prev) => Math.max(0, prev - 1))}
                onNext={() =>
                  setCurrentQuestionIndex((prev) => Math.min(questions.length - 1, prev + 1))
                }
              />
            </div>
          ) : (
            <div className="exam-sitting-card">
              <p>No questions are currently loaded for this examination session.</p>
            </div>
          )}

          {/* Bottom Submission Action Bar */}
          <div className="exam-sitting-nav-actions" style={{ justifyContent: 'flex-end' }}>
            <button
              className="exam-btn exam-btn--primary"
              type="button"
              onClick={() => setShowSubmitModal(true)}
              disabled={isControlsDisabled}
            >
              Submit Examination
            </button>
          </div>
        </section>
      </main>

      {/* Submission Confirmation Modal */}
      {showSubmitModal && (
        <div className="exam-modal-overlay" role="dialog" aria-modal="true">
          <div className="exam-modal">
            <div className="exam-modal__header">
              <h3>Confirm Examination Submission</h3>
            </div>

            <div className="exam-modal__body">
              <p>
                Are you sure you want to finalize and submit your examination? Once submitted, your
                answers will be permanently sealed and you cannot return to modify them.
              </p>

              <div className="exam-summary-grid">
                <div className="exam-summary-stat">
                  <span className="exam-summary-stat__val">{answeredCount}</span>
                  <span className="exam-summary-stat__label">Answered</span>
                </div>
                <div className="exam-summary-stat">
                  <span className="exam-summary-stat__val">{unansweredCount}</span>
                  <span className="exam-summary-stat__label">Unanswered</span>
                </div>
                <div className="exam-summary-stat">
                  <span className="exam-summary-stat__val">{flaggedCount}</span>
                  <span className="exam-summary-stat__label">Flagged</span>
                </div>
              </div>

              {unansweredCount > 0 && (
                <div className="exam-banner-alert exam-banner-alert--warning">
                  You have {unansweredCount} unanswered question{unansweredCount > 1 ? 's' : ''}.
                  Unanswered questions receive zero marks.
                </div>
              )}
            </div>

            <div className="exam-modal__footer">
              <button
                className="exam-btn exam-btn--secondary"
                type="button"
                onClick={() => setShowSubmitModal(false)}
                disabled={isSubmittingPhase}
              >
                Cancel &amp; Continue
              </button>

              <button
                className="exam-btn exam-btn--danger"
                type="button"
                onClick={() => void executeSubmission()}
                disabled={isSubmittingPhase}
              >
                {isSubmittingPhase ? 'Submitting…' : 'Yes, Submit Examination'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
