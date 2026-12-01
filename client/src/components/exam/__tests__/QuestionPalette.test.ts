import React from 'react';
import ReactDOMServer from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  QuestionType,
  QuestionDifficulty,
  type StudentQuestionDto,
  type ExamSessionAnswerDto,
} from '@exam-system/shared';
import {
  deriveQuestionStatus,
  isQuestionFlagged,
  calculatePaletteMetrics,
} from '../QuestionPalette.utils';
import { QuestionPalette, type QuestionPaletteProps } from '../QuestionPalette';

describe('QuestionPalette utilities', () => {
  const dummyServerAnswers: Record<string, ExamSessionAnswerDto> = {
    'q-1': {
      questionId: 'q-1',
      value: 'opt-a',
      savedAt: '2026-11-04T10:00:00.000Z',
      version: 1,
      flaggedForReview: false,
    },
    'q-2': {
      questionId: 'q-2',
      value: null,
      savedAt: '2026-11-04T10:00:00.000Z',
      version: 1,
      flaggedForReview: true,
    },
  };

  describe('deriveQuestionStatus', () => {
    it('returns "active" when question is current', () => {
      const status = deriveQuestionStatus(
        'q-1',
        QuestionType.MCQ_SINGLE,
        true, // isCurrent
        {},
        dummyServerAnswers,
      );
      expect(status).toBe('active');
    });

    it('returns "answered" when question is not current but has confirmed server answer', () => {
      const status = deriveQuestionStatus(
        'q-1',
        QuestionType.MCQ_SINGLE,
        false, // not current
        {},
        dummyServerAnswers,
      );
      expect(status).toBe('answered');
    });

    it('returns "answered" when question has local draft answer', () => {
      const localEdits = { 'q-3': 'Calculus III' };
      const status = deriveQuestionStatus(
        'q-3',
        QuestionType.SHORT_ANSWER,
        false,
        localEdits,
        {},
      );
      expect(status).toBe('answered');
    });

    it('returns "unanswered" when question has null, empty or no answer', () => {
      const status = deriveQuestionStatus(
        'q-2',
        QuestionType.MCQ_SINGLE,
        false,
        {},
        dummyServerAnswers,
      );
      expect(status).toBe('unanswered');
    });
  });

  describe('isQuestionFlagged', () => {
    it('prioritizes localFlags Set if provided', () => {
      const localFlags = new Set(['q-1']);
      expect(isQuestionFlagged('q-1', localFlags, dummyServerAnswers)).toBe(true);
      expect(isQuestionFlagged('q-2', localFlags, dummyServerAnswers)).toBe(false);
    });

    it('falls back to server answer flaggedForReview when localFlags is undefined', () => {
      expect(isQuestionFlagged('q-2', undefined, dummyServerAnswers)).toBe(true);
      expect(isQuestionFlagged('q-1', undefined, dummyServerAnswers)).toBe(false);
    });
  });

  describe('calculatePaletteMetrics', () => {
    const questions: StudentQuestionDto[] = [
      { id: 'q-1', order: 1, type: QuestionType.MCQ_SINGLE, prompt: 'Q1', points: 1, difficulty: QuestionDifficulty.EASY },
      { id: 'q-2', order: 2, type: QuestionType.MCQ_MULTI, prompt: 'Q2', points: 1, difficulty: QuestionDifficulty.EASY },
      { id: 'q-3', order: 3, type: QuestionType.TRUE_FALSE, prompt: 'Q3', points: 1, difficulty: QuestionDifficulty.EASY },
      { id: 'q-4', order: 4, type: QuestionType.SHORT_ANSWER, prompt: 'Q4', points: 1, difficulty: QuestionDifficulty.EASY },
    ];

    it('calculates total, answered, unanswered, and flagged metrics correctly', () => {
      const localEdits = {
        'q-1': 'opt-1', // answered
      };
      const serverAnswers: Record<string, ExamSessionAnswerDto> = {
        'q-2': { questionId: 'q-2', value: ['opt-a'], savedAt: '', version: 1 }, // answered
        'q-3': { questionId: 'q-3', value: null, savedAt: '', version: 1, flaggedForReview: true }, // unanswered, flagged
      };
      const localFlags = new Set(['q-1', 'q-3']); // q-1 and q-3 flagged

      const metrics = calculatePaletteMetrics(questions, localEdits, serverAnswers, localFlags);

      expect(metrics.total).toBe(4);
      expect(metrics.answered).toBe(2); // q-1 (local) and q-2 (server)
      expect(metrics.unanswered).toBe(2); // q-3 and q-4
      expect(metrics.flagged).toBe(2); // q-1 and q-3
    });
  });
});

describe('QuestionPalette Component SSR rendering', () => {
  const sampleQuestions: StudentQuestionDto[] = [
    { id: 'q-1', order: 1, type: QuestionType.MCQ_SINGLE, prompt: 'Prompt 1', points: 2, difficulty: QuestionDifficulty.EASY },
    { id: 'q-2', order: 2, type: QuestionType.MCQ_MULTI, prompt: 'Prompt 2', points: 2, difficulty: QuestionDifficulty.MEDIUM },
    { id: 'q-3', order: 3, type: QuestionType.TRUE_FALSE, prompt: 'Prompt 3', points: 2, difficulty: QuestionDifficulty.HARD },
  ];

  const defaultProps: QuestionPaletteProps = {
    questions: sampleQuestions,
    currentIndex: 0,
    localEdits: { 'q-2': ['opt-1'] },
    serverAnswers: {
      'q-1': { questionId: 'q-1', value: 'opt-a', savedAt: '', version: 1 },
    },
    localFlags: new Set(['q-3']),
    onSelectQuestion: vi.fn(),
    isDisabled: false,
  };

  it('renders summary metric cards with accurate counts', () => {
    const html = ReactDOMServer.renderToString(
      React.createElement(QuestionPalette, defaultProps),
    );

    expect(html).toContain('Question Overview');
    expect(html).toContain('Total');
    expect(html).toContain('Answered');
    expect(html).toContain('Unanswered');
    expect(html).toContain('Flagged');

    // Total: 3
    expect(html).toContain('exam-palette__metric-val--total">3');
    // Answered: 2 (q-1 server, q-2 local)
    expect(html).toContain('exam-palette__metric-val--answered">2');
    // Unanswered: 1 (q-3)
    expect(html).toContain('exam-palette__metric-val--unanswered">1');
    // Flagged: 1 (q-3)
    expect(html).toContain('exam-palette__metric-val--flagged">1');
  });

  it('renders button grid with active, answered, and flagged classes', () => {
    const html = ReactDOMServer.renderToString(
      React.createElement(QuestionPalette, defaultProps),
    );

    // Question 1 is active (currentIndex = 0)
    expect(html).toContain('exam-palette__btn--active');
    expect(html).toContain('aria-current="page"');

    // Question 2 is answered
    expect(html).toContain('exam-palette__btn--answered');

    // Question 3 is flagged and unanswered
    expect(html).toContain('exam-palette__btn--unanswered');
    expect(html).toContain('exam-palette__btn--flagged');
    expect(html).toContain('exam-palette__flag-dot');
  });

  it('disables all question buttons when isDisabled is true', () => {
    const html = ReactDOMServer.renderToString(
      React.createElement(QuestionPalette, {
        ...defaultProps,
        isDisabled: true,
      }),
    );

    const matches = html.match(/disabled=""/g);
    expect(matches).not.toBeNull();
    expect(matches!.length).toBe(sampleQuestions.length);
  });
});

describe('QuestionPalette Component SSR prop snapshot reactivity', () => {
  // NOTE ON TEST NATURE & SCOPE:
  // Because the Vitest test runner executes in a Node.js environment without a live browser DOM or JSDOM,
  // these tests assert deterministic SSR HTML rendering across successive prop snapshots
  // (simulating the memoized snapshots passed by ExamSittingPage as state updates occur).
  // These are NOT browser DOM event/user interaction tests.
  const questions: StudentQuestionDto[] = [
    {
      id: 'q-1',
      order: 1,
      type: QuestionType.MCQ_SINGLE,
      prompt: 'Question 1',
      points: 2,
      difficulty: QuestionDifficulty.EASY,
    },
    {
      id: 'q-2',
      order: 2,
      type: QuestionType.SHORT_ANSWER,
      prompt: 'Question 2',
      points: 3,
      difficulty: QuestionDifficulty.MEDIUM,
    },
    {
      id: 'q-3',
      order: 3,
      type: QuestionType.TRUE_FALSE,
      prompt: 'Question 3',
      points: 1,
      difficulty: QuestionDifficulty.HARD,
    },
  ];

  it('renders updated HTML summary metrics and button status classes across sequential answer and flag prop changes', () => {
    // ── Snapshot 0: Initial clean state ──────────────────────────────────────
    let localEdits: Record<string, unknown> = {};
    let localFlags = new Set<string>();
    let serverAnswers: Record<string, ExamSessionAnswerDto> = {};

    let html = ReactDOMServer.renderToString(
      React.createElement(QuestionPalette, {
        questions,
        currentIndex: 0,
        localEdits,
        serverAnswers,
        localFlags,
        onSelectQuestion: vi.fn(),
      }),
    );

    expect(html).toContain('exam-palette__metric-val--total">3');
    expect(html).toContain('exam-palette__metric-val--answered">0');
    expect(html).toContain('exam-palette__metric-val--unanswered">3');
    expect(html).toContain('exam-palette__metric-val--flagged">0');
    // Button 1 is active & unanswered
    expect(html).toContain('exam-palette__btn--active');
    expect(html).toContain('exam-palette__btn--unanswered');

    // ── Snapshot 1: Student answers Question 1 and navigates to Question 2 ──
    localEdits = { 'q-1': 'opt-a' };
    html = ReactDOMServer.renderToString(
      React.createElement(QuestionPalette, {
        questions,
        currentIndex: 1,
        localEdits,
        serverAnswers,
        localFlags,
        onSelectQuestion: vi.fn(),
      }),
    );

    expect(html).toContain('exam-palette__metric-val--answered">1');
    expect(html).toContain('exam-palette__metric-val--unanswered">2');
    expect(html).toContain('exam-palette__metric-val--flagged">0');
    expect(html).toContain('exam-palette__btn--answered');
    expect(html).toContain('exam-palette__btn--active');

    // ── Snapshot 2: Student flags Question 2 for review ──────────────────────
    localFlags = new Set(['q-2']);
    html = ReactDOMServer.renderToString(
      React.createElement(QuestionPalette, {
        questions,
        currentIndex: 1,
        localEdits,
        serverAnswers,
        localFlags,
        onSelectQuestion: vi.fn(),
      }),
    );

    expect(html).toContain('exam-palette__metric-val--answered">1');
    expect(html).toContain('exam-palette__metric-val--unanswered">2');
    expect(html).toContain('exam-palette__metric-val--flagged">1');
    expect(html).toContain('exam-palette__btn--answered');
    expect(html).toContain('exam-palette__btn--flagged');
    expect(html).toContain('exam-palette__flag-dot');

    // ── Snapshot 3: Student flags Question 1 as well ────────────────────────
    localFlags = new Set(['q-1', 'q-2']);
    html = ReactDOMServer.renderToString(
      React.createElement(QuestionPalette, {
        questions,
        currentIndex: 1,
        localEdits,
        serverAnswers,
        localFlags,
        onSelectQuestion: vi.fn(),
      }),
    );

    expect(html).toContain('exam-palette__metric-val--answered">1');
    expect(html).toContain('exam-palette__metric-val--unanswered">2');
    expect(html).toContain('exam-palette__metric-val--flagged">2');
    expect(html).toContain('exam-palette__btn--answered');
    expect(html).toContain('exam-palette__btn--flagged');

    // ── Snapshot 4: Student clears answer on Question 1 ─────────────────────
    localEdits = { 'q-1': null };
    html = ReactDOMServer.renderToString(
      React.createElement(QuestionPalette, {
        questions,
        currentIndex: 1,
        localEdits,
        serverAnswers,
        localFlags,
        onSelectQuestion: vi.fn(),
      }),
    );

    expect(html).toContain('exam-palette__metric-val--answered">0');
    expect(html).toContain('exam-palette__metric-val--unanswered">3');
    expect(html).toContain('exam-palette__metric-val--flagged">2');
    expect(html).not.toContain('exam-palette__btn--answered');
    expect(html).toContain('exam-palette__btn--unanswered');

    // ── Snapshot 5: Server confirms answer on Question 2 via background sync ─
    serverAnswers = {
      'q-2': {
        questionId: 'q-2',
        value: 'Confirmed Text',
        savedAt: '2026-11-04T10:05:00.000Z',
        version: 1,
        flaggedForReview: true,
      },
    };
    html = ReactDOMServer.renderToString(
      React.createElement(QuestionPalette, {
        questions,
        currentIndex: 0,
        localEdits,
        serverAnswers,
        localFlags,
        onSelectQuestion: vi.fn(),
      }),
    );

    expect(html).toContain('exam-palette__metric-val--answered">1');
    expect(html).toContain('exam-palette__metric-val--unanswered">2');
    expect(html).toContain('exam-palette__metric-val--flagged">2');
    expect(html).toContain('exam-palette__btn--answered');
  });
});


