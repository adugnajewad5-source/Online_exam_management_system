import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import ReactDOMServer from 'react-dom/server';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { QuestionType, SessionStatus } from '@exam-system/shared';
import ExamSittingPage from '../ExamSittingPage';

// Clean SSR HTML helper to strip React comments
function cleanHtml(html: string): string {
  return html.replace(/<!--.*?-->/g, '');
}

// ── Mock Hooks ─────────────────────────────────────────────────────────────

const mockUseExamSession = vi.fn();
const mockUseAutosave = vi.fn();
const mockUseMonotonicTimer = vi.fn();

vi.mock('../../../hooks/useExamSession', () => ({
  useExamSession: (...args: unknown[]) => mockUseExamSession(...args),
}));

vi.mock('../../../hooks/useAutosave', () => ({
  useAutosave: (...args: unknown[]) => mockUseAutosave(...args),
  reconcileAnswerState: vi.fn((server, local, incoming) => ({
    reconciledServerAnswers: { ...server, ...incoming },
    preservedLocalEdits: { ...local },
    reconciledVersions: {},
  })),
}));

vi.mock('../../../hooks/useMonotonicTimer', () => ({
  useMonotonicTimer: (...args: unknown[]) => mockUseMonotonicTimer(...args),
}));

vi.mock('../../../lib/axios', () => ({
  apiClient: {
    get: vi.fn().mockResolvedValue({
      data: {
        data: {
          user: {
            id: 'stu-1',
            name: 'Abebe Bikila',
            email: 'abebe@ginir.edu.et',
            role: 'student',
            studentFid: 'GP-2026-0042',
          },
        },
      },
    }),
    post: vi.fn().mockResolvedValue({ data: { data: {} } }),
  },
}));

describe('ExamSittingPage Component', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    vi.clearAllMocks();
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
      },
    });

    // Seed student profile in query cache so profileQuery is immediately resolved during SSR
    queryClient.setQueryData(['auth', 'me'], {
      id: 'stu-1',
      name: 'Abebe Bikila',
      email: 'abebe@ginir.edu.et',
      role: 'student',
      studentFid: 'GP-2026-0042',
    });

    // Default mock hook returns
    mockUseAutosave.mockReturnValue({
      serverAnswers: {},
      localEdits: {},
      localFlags: new Set<string>(),
      status: 'saved',
      answeredCount: 0,
      lastSavedAt: '2026-11-04T10:00:00Z',
      hasUnsavedChanges: false,
      conflictQuestionIds: [],
      errorMessage: null,
      setAnswer: vi.fn(),
      toggleFlag: vi.fn(),
      flushNow: vi.fn().mockResolvedValue(undefined),
      reconcileWithServer: vi.fn(),
    });

    mockUseMonotonicTimer.mockReturnValue({
      formatted: '00:55:00',
      remainingMs: 3300000,
      isExpired: false,
      isWarning: false,
      isUrgent: false,
      isCalibrated: true,
      hours: 0,
      minutes: 55,
      seconds: 0,
      isRunning: true,
      calibration: null,
      recalibrate: vi.fn(),
    });
  });

  function renderWithProviders(examId = 'exam-123') {
    return cleanHtml(
      ReactDOMServer.renderToString(
        React.createElement(
          QueryClientProvider,
          { client: queryClient },
          React.createElement(
            MemoryRouter,
            { initialEntries: [`/student/exams/${examId}`] },
            React.createElement(
              Routes,
              null,
              React.createElement(Route, {
                path: '/student/exams/:examId',
                element: React.createElement(ExamSittingPage),
              }),
            ),
          ),
        ),
      ),
    );
  }

  it('renders loading state when session is loading', () => {
    mockUseExamSession.mockReturnValue({
      session: null,
      questions: [],
      answers: {},
      status: 'loading',
      isSubmitting: false,
      submissionUnconfirmed: false,
      errorMessage: null,
      startOrResumeSession: vi.fn(),
      fetchSession: vi.fn(),
      syncSession: vi.fn(),
      submitSession: vi.fn(),
    });

    const html = renderWithProviders();
    expect(html).toContain('Loading Examination Session');
    expect(html).toContain('Please wait while your examination questions and credentials are verified');
  });

  it('renders error screen when session initialization fails', () => {
    mockUseExamSession.mockReturnValue({
      session: null,
      questions: [],
      answers: {},
      status: 'error',
      isSubmitting: false,
      submissionUnconfirmed: false,
      errorMessage: 'Examination window is closed or not available',
      startOrResumeSession: vi.fn(),
      fetchSession: vi.fn(),
      syncSession: vi.fn(),
      submitSession: vi.fn(),
    });

    const html = renderWithProviders();
    expect(html).toContain('Unable to Load Examination');
    expect(html).toContain('Examination window is closed or not available');
    expect(html).toContain('Retry Loading');
  });

  it('renders submitted screen when session status is submitted', () => {
    mockUseExamSession.mockReturnValue({
      session: {
        id: 'sess-1',
        examId: 'exam-123',
        status: SessionStatus.SUBMITTED,
        startedAt: '2026-11-04T09:00:00Z',
        expiresAt: '2026-11-04T10:00:00Z',
        submittedAt: '2026-11-04T09:45:00Z',
        answeredCount: 5,
        totalQuestions: 5,
        serverTime: '2026-11-04T09:45:01Z',
      },
      questions: [
        { id: 'q1', order: 1, type: QuestionType.MCQ_SINGLE, prompt: 'Q1', points: 2, difficulty: 'MEDIUM' },
      ],
      answers: {},
      status: 'submitted',
      isSubmitting: false,
      submissionUnconfirmed: false,
      errorMessage: null,
      startOrResumeSession: vi.fn(),
      fetchSession: vi.fn(),
      syncSession: vi.fn(),
      submitSession: vi.fn(),
    });

    const html = renderWithProviders();
    expect(html).toContain('Examination Submitted');
    expect(html).toContain('Your examination session has been officially recorded and sealed by the server.');
    expect(html).toContain('Return to Student Portal');
    expect(html).toContain('GP-2026-0042');
  });

  it('renders expired screen when session status is expired', () => {
    mockUseExamSession.mockReturnValue({
      session: {
        id: 'sess-1',
        examId: 'exam-123',
        status: SessionStatus.EXPIRED,
        startedAt: '2026-11-04T09:00:00Z',
        expiresAt: '2026-11-04T10:00:00Z',
        answeredCount: 3,
        totalQuestions: 5,
        serverTime: '2026-11-04T10:00:01Z',
      },
      questions: [],
      answers: {},
      status: 'expired',
      isSubmitting: false,
      submissionUnconfirmed: false,
      errorMessage: null,
      startOrResumeSession: vi.fn(),
      fetchSession: vi.fn(),
      syncSession: vi.fn(),
      submitSession: vi.fn(),
    });

    const html = renderWithProviders();
    expect(html).toContain('Examination Session Expired');
    expect(html).toContain('The allocated duration for this examination has concluded');
    expect(html).toContain('Return to Student Portal');
  });

  it('renders main sitting interface with questions, palette, timer, and action buttons', () => {
    mockUseExamSession.mockReturnValue({
      session: {
        id: 'sess-1',
        examId: 'exam-123',
        status: SessionStatus.ACTIVE,
        startedAt: '2026-11-04T09:00:00Z',
        expiresAt: '2026-11-04T10:00:00Z',
        answeredCount: 0,
        totalQuestions: 2,
        serverTime: '2026-11-04T09:05:00Z',
      },
      questions: [
        {
          id: 'q1',
          order: 1,
          type: QuestionType.MCQ_SINGLE,
          prompt: 'What is the capital of Ethiopia?',
          options: [
            { id: 'opt_1', text: 'Addis Ababa' },
            { id: 'opt_2', text: 'Dire Dawa' },
          ],
          points: 5,
          difficulty: 'EASY',
        },
        {
          id: 'q2',
          order: 2,
          type: QuestionType.SHORT_ANSWER,
          prompt: 'Define polymorphism in object-oriented programming.',
          points: 10,
          difficulty: 'MEDIUM',
        },
      ],
      answers: {},
      status: 'active',
      isSubmitting: false,
      submissionUnconfirmed: false,
      errorMessage: null,
      startOrResumeSession: vi.fn(),
      fetchSession: vi.fn(),
      syncSession: vi.fn(),
      submitSession: vi.fn(),
    });

    const html = renderWithProviders();

    // Institutional branding & Candidate metadata
    expect(html).toContain('GINIR POLYTECHNIC');
    expect(html).toContain('Online Examination Sitting Interface');
    expect(html).toContain('Abebe Bikila');
    expect(html).toContain('GP-2026-0042');

    // Timer display
    expect(html).toContain('00:55:00');

    // Question content
    expect(html).toContain('What is the capital of Ethiopia?');
    expect(html).toContain('Addis Ababa');
    expect(html).toContain('Dire Dawa');

    // Navigation and palette buttons
    expect(html).toContain('Question Navigator');
    expect(html).toContain('Submit Examination');
    expect(html).toContain('Flag for Review');
    expect(html).toContain('Next →');
  });

  it('renders unconfirmed submission banner when submissionUnconfirmed is true', () => {
    mockUseExamSession.mockReturnValue({
      session: {
        id: 'sess-1',
        examId: 'exam-123',
        status: SessionStatus.ACTIVE,
        startedAt: '2026-11-04T09:00:00Z',
        expiresAt: '2026-11-04T10:00:00Z',
        answeredCount: 1,
        totalQuestions: 1,
        serverTime: '2026-11-04T09:59:00Z',
      },
      questions: [
        { id: 'q1', order: 1, type: QuestionType.MCQ_SINGLE, prompt: 'Q1', points: 5, difficulty: 'EASY' },
      ],
      answers: {},
      status: 'unconfirmed_submission',
      isSubmitting: false,
      submissionUnconfirmed: true,
      errorMessage: 'Network timeout while verifying submission.',
      startOrResumeSession: vi.fn(),
      fetchSession: vi.fn(),
      syncSession: vi.fn(),
      submitSession: vi.fn(),
    });

    const html = renderWithProviders();
    expect(html).toContain('Submission Status Pending Verification');
    expect(html).toContain('Verify Submission Status');
  });

  it('handles rejected syncSession promises cleanly without unhandled rejections', async () => {
    const syncRejection = new Error('Network unavailable');
    const syncSessionMock = vi.fn().mockRejectedValue(syncRejection);

    mockUseExamSession.mockReturnValue({
      session: {
        id: 'sess-1',
        examId: 'exam-123',
        status: SessionStatus.ACTIVE,
        startedAt: '2026-11-04T09:00:00Z',
        expiresAt: '2026-11-04T10:00:00Z',
        answeredCount: 1,
        totalQuestions: 1,
        serverTime: '2026-11-04T09:30:00Z',
      },
      questions: [
        { id: 'q1', order: 1, type: QuestionType.MCQ_SINGLE, prompt: 'Q1', points: 5, difficulty: 'EASY' },
      ],
      answers: {},
      status: 'active',
      isSubmitting: false,
      submissionUnconfirmed: false,
      errorMessage: null,
      startOrResumeSession: vi.fn(),
      fetchSession: vi.fn(),
      syncSession: syncSessionMock,
      submitSession: vi.fn(),
    });

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);

    try {
      renderWithProviders();

      const timerOptions = mockUseMonotonicTimer.mock.calls[0]?.[0] as
        | { onSyncNeeded?: () => void }
        | undefined;
      const autosaveOptions = mockUseAutosave.mock.calls[0]?.[0] as
        | { onSessionExpired?: () => void }
        | undefined;

      timerOptions?.onSyncNeeded?.();
      autosaveOptions?.onSessionExpired?.();

      await new Promise((resolve) => setTimeout(resolve, 25));

      expect(syncSessionMock).toHaveBeenCalledTimes(2);
      expect(unhandled).toHaveLength(0);
    } finally {
      process.off('unhandledRejection', onUnhandled);
      warnSpy.mockRestore();
    }
  });
});
