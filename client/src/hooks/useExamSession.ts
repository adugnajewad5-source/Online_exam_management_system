import { useState, useCallback, useRef, useEffect } from 'react';
import {
  SessionStatus,
  type ApiSuccess,
  type ExamActivityEventType,
  type ExamSessionAnswerDto,
  type ExamSessionSyncResponseDto,
  type RecordActivityResponseDto,
  type StudentQuestionDto,
  type StudentSessionDetailsDto,
  type SubmitExamSessionResponseDto,
} from '@exam-system/shared';
import { apiClient } from '../lib/axios';

export type SessionLifecycleStatus =
  | 'idle'
  | 'loading'
  | 'active'
  | 'submitting'
  | 'submitted'
  | 'expired'
  | 'unconfirmed_submission'
  | 'error';

/**
 * Resolves the display lifecycle state based on server status and in-flight flags.
 * Prevents premature transition to 'submitted' until backend confirms.
 */
export function resolveSessionLifecycleStatus(
  serverStatus: SessionStatus | undefined,
  isSubmitting: boolean,
  isUnconfirmed: boolean,
): SessionLifecycleStatus {
  if (isSubmitting) return 'submitting';
  if (isUnconfirmed) return 'unconfirmed_submission';
  if (!serverStatus) return 'idle';

  switch (serverStatus) {
    case SessionStatus.ACTIVE:
      return 'active';
    case SessionStatus.SUBMITTED:
      return 'submitted';
    case SessionStatus.EXPIRED:
      return 'expired';
    default:
      return 'idle';
  }
}

/**
 * Evaluates whether a background sync response indicates a state change.
 */
export function hasSessionStateChanged(
  currentStatus: SessionStatus | undefined,
  currentAnsweredCount: number | undefined,
  syncData: ExamSessionSyncResponseDto,
): boolean {
  if (currentStatus !== syncData.status) return true;
  if (currentAnsweredCount !== undefined && currentAnsweredCount !== syncData.answeredCount) {
    return true;
  }
  return false;
}

export interface UseExamSessionOptions {
  /** Optional callback fired when session transitions to EXPIRED. */
  onExpired?: (() => void) | undefined;
  /** Optional callback fired when session is confirmed SUBMITTED. */
  onSubmitted?: ((result: SubmitExamSessionResponseDto) => void) | undefined;
}

export interface UseExamSessionResult {
  /** Session metadata: id, examId, status, startedAt, expiresAt, serverTime, answeredCount, etc. */
  session: StudentSessionDetailsDto['session'] | null;
  /** Question definitions (strictly stripped of answers/explanations). */
  questions: StudentQuestionDto[];
  /** Confirmed server answers mapped by questionId. */
  answers: Record<string, ExamSessionAnswerDto>;
  /** Overall lifecycle status of the examination attempt. */
  status: SessionLifecycleStatus;
  /** Server-confirmed result payload upon successful submission. */
  submissionResult: SubmitExamSessionResponseDto | null;
  /** True when a submission HTTP request is actively in-flight. */
  isSubmitting: boolean;
  /**
   * Mandatory Safeguard 3:
   * True if submission was attempted but network failed before confirmation was received.
   */
  submissionUnconfirmed: boolean;
  /** Error message, if any operation failed. */
  errorMessage: string | null;
  /** Start a new sitting or resume an existing active sitting. */
  startOrResumeSession: () => Promise<StudentSessionDetailsDto>;
  /** Fetch full authoritative session details via GET /api/exams/:id/my-session. */
  fetchSession: () => Promise<StudentSessionDetailsDto>;
  /** Perform lightweight synchronization via GET /api/exams/:id/my-session/sync. */
  syncSession: () => Promise<ExamSessionSyncResponseDto>;
  /**
   * Submit examination answers for final grading.
   * Will never report 'submitted' unless the backend transaction confirms it.
   */
  submitSession: (finalAnswers?: Record<string, unknown>) => Promise<SubmitExamSessionResponseDto | null>;
  /** Record privacy-conscious browser activity telemetry event. */
  recordActivity: (eventType: ExamActivityEventType, details?: string) => Promise<void>;
  /** Clear transient errors. */
  clearError: () => void;
}

/**
 * Headless hook managing examination session lifecycle operations.
 * Communicates with Stage 3F.2 backend endpoints and enforces submission confirmation integrity.
 */
export function useExamSession(
  examId: string,
  options: UseExamSessionOptions = {},
): UseExamSessionResult {
  const [session, setSession] = useState<StudentSessionDetailsDto['session'] | null>(null);
  const [questions, setQuestions] = useState<StudentQuestionDto[]>([]);
  const [answers, setAnswers] = useState<Record<string, ExamSessionAnswerDto>>({});
  const [status, setStatus] = useState<SessionLifecycleStatus>('idle');
  const [submissionResult, setSubmissionResult] = useState<SubmitExamSessionResponseDto | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submissionUnconfirmed, setSubmissionUnconfirmed] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const optionsRef = useRef(options);
  optionsRef.current = options;
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const clearError = useCallback(() => {
    setErrorMessage(null);
  }, []);

  const startOrResumeSession = useCallback(async (): Promise<StudentSessionDetailsDto> => {
    setStatus('loading');
    setErrorMessage(null);
    try {
      const response = await apiClient.post<ApiSuccess<StudentSessionDetailsDto>>(
        `/exams/${examId}/start-session`,
      );
      const data = response.data.data;

      setSession(data.session);
      setQuestions(data.questions);
      setAnswers(data.answers);

      const resolvedStatus = resolveSessionLifecycleStatus(data.session.status, false, false);
      setStatus(resolvedStatus);

      if (data.session.status === SessionStatus.EXPIRED) {
        optionsRef.current.onExpired?.();
      }

      return data;
    } catch (err: unknown) {
      setStatus('error');
      const axiosErr = err as { response?: { data?: { error?: { message?: string }; message?: string } } };
      const msg =
        axiosErr.response?.data?.error?.message ??
        axiosErr.response?.data?.message ??
        'Failed to start or resume examination session';
      setErrorMessage(msg);
      throw err;
    }
  }, [examId]);

  const fetchSession = useCallback(async (): Promise<StudentSessionDetailsDto> => {
    try {
      const response = await apiClient.get<ApiSuccess<StudentSessionDetailsDto>>(
        `/exams/${examId}/my-session`,
      );
      const data = response.data.data;

      setSession(data.session);
      setQuestions(data.questions);
      setAnswers(data.answers);

      if (!isSubmitting) {
        const resolved = resolveSessionLifecycleStatus(data.session.status, false, false);
        setStatus(resolved);
        if (data.session.status === SessionStatus.SUBMITTED) {
          setSubmissionUnconfirmed(false);
        }
      }

      if (data.session.status === SessionStatus.EXPIRED) {
        optionsRef.current.onExpired?.();
      }

      return data;
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { error?: { message?: string }; message?: string } } };
      const msg =
        axiosErr.response?.data?.error?.message ??
        axiosErr.response?.data?.message ??
        'Failed to retrieve examination session';
      setErrorMessage(msg);
      throw err;
    }
  }, [examId, isSubmitting]);

  const syncSession = useCallback(async (): Promise<ExamSessionSyncResponseDto> => {
    try {
      const response = await apiClient.get<ApiSuccess<ExamSessionSyncResponseDto>>(
        `/exams/${examId}/my-session/sync`,
      );
      const syncData = response.data.data;

      if (!isMountedRef.current) {
        return syncData;
      }

      setSession((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          status: syncData.status,
          expiresAt: syncData.expiresAt,
          serverTime: syncData.serverTime,
          answeredCount: syncData.answeredCount,
          ...(syncData.submissionType ? { submissionType: syncData.submissionType } : {}),
        };
      });

      if (syncData.status === SessionStatus.EXPIRED) {
        setStatus('expired');
        optionsRef.current.onExpired?.();
      } else if (syncData.status === SessionStatus.SUBMITTED) {
        setStatus('submitted');
        setSubmissionUnconfirmed(false);
        setErrorMessage(null);
      }

      return syncData;
    } catch (err: unknown) {
      if (isMountedRef.current) {
        const axiosErr = err as {
          response?: {
            status?: number;
            data?: { error?: { message?: string }; message?: string };
          };
        };
        const statusCode = axiosErr?.response?.status;
        const serverMsg =
          axiosErr?.response?.data?.error?.message ?? axiosErr?.response?.data?.message;

        if (statusCode === 403 && serverMsg?.toLowerCase().includes('expired')) {
          setStatus('expired');
          setErrorMessage(serverMsg);
          optionsRef.current.onExpired?.();
        } else if (
          serverMsg &&
          (statusCode === 401 || statusCode === 403 || statusCode === 404)
        ) {
          setErrorMessage(serverMsg);
        }
      }

      return Promise.reject(err);
    }
  }, [examId]);

  const submitSession = useCallback(
    async (finalAnswers?: Record<string, unknown>): Promise<SubmitExamSessionResponseDto | null> => {
      setIsSubmitting(true);
      setStatus('submitting');
      setErrorMessage(null);
      setSubmissionUnconfirmed(false);

      try {
        const response = await apiClient.post<ApiSuccess<SubmitExamSessionResponseDto>>(
          `/exams/${examId}/my-session/submit`,
          finalAnswers ? { finalAnswers } : {},
        );

        const result = response.data.data;
        setSubmissionResult(result);
        setIsSubmitting(false);
        setSubmissionUnconfirmed(false);
        setStatus('submitted');

        setSession((prev) => {
          if (!prev) return null;
          return {
            ...prev,
            status: result.status,
            submittedAt: result.submittedAt,
            submissionType: result.submissionType,
            answeredCount: result.answeredCount,
          };
        });

        optionsRef.current.onSubmitted?.(result);
        return result;
      } catch (err: unknown) {
        setIsSubmitting(false);

        // Mandatory Safeguard 3: Do NOT claim submission succeeded
        // Set unconfirmed submission state and initiate server status verification
        setSubmissionUnconfirmed(true);
        setStatus('unconfirmed_submission');
        setErrorMessage(
          'Submission request was dispatched, but network confirmation could not be verified by the server. Checking session status…',
        );

        // Attempt verification via sync to see if the submission committed on the backend
        try {
          const syncResponse = await apiClient.get<ApiSuccess<ExamSessionSyncResponseDto>>(
            `/exams/${examId}/my-session/sync`,
          );
          if (syncResponse.data.data.status === SessionStatus.SUBMITTED) {
            // Backend confirms submission committed!
            setSubmissionUnconfirmed(false);
            setStatus('submitted');
            setErrorMessage(null);
            setSession((prev) => (prev ? { ...prev, status: SessionStatus.SUBMITTED } : null));
          } else {
            setErrorMessage(
              'Your examination has not been confirmed as submitted by the server. Please check your internet connection and click Submit again.',
            );
          }
        } catch {
          // Keep unconfirmed pending state
          setErrorMessage(
            'Unable to reach the examination server to verify submission. Your answers are buffered. Please check your network connection and click Submit again.',
          );
        }

        return null;
      }
    },
    [examId],
  );

  const recordActivity = useCallback(
    async (eventType: ExamActivityEventType, details?: string): Promise<void> => {
      if (!examId || status !== 'active') return;
      try {
        await apiClient.post<ApiSuccess<RecordActivityResponseDto>>(
          `/exams/${examId}/my-session/activity`,
          {
            eventType,
            clientTimestamp: new Date().toISOString(),
            details,
          },
        );
      } catch {
        // Best-effort telemetry: network glitches or minor errors must never disrupt the exam attempt
      }
    },
    [examId, status],
  );

  return {
    session,
    questions,
    answers,
    status,
    submissionResult,
    isSubmitting,
    submissionUnconfirmed,
    errorMessage,
    startOrResumeSession,
    fetchSession,
    syncSession,
    submitSession,
    recordActivity,
    clearError,
  };
}

