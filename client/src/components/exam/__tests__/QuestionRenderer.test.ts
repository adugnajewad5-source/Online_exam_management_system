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
  getQuestionAnswerValue,
  getClearedAnswerValue,
  isQuestionAnswered,
  calculateWordCount,
  validateInputBounds,
  formatPointsLabel,
  getDifficultyLabel,
  SHORT_ANSWER_MAX_LENGTH,
  ESSAY_MAX_LENGTH,
} from '../QuestionRenderer.utils';
import { QuestionRenderer, type QuestionRendererProps } from '../QuestionRenderer';

describe('QuestionRenderer utilities', () => {
  describe('getQuestionAnswerValue', () => {
    const serverAnswers: Record<string, ExamSessionAnswerDto> = {
      'q-1': {
        questionId: 'q-1',
        value: 'server-val',
        savedAt: '2026-11-04T10:00:00.000Z',
        version: 1,
      },
      'q-2': {
        questionId: 'q-2',
        value: ['opt-1'],
        savedAt: '2026-11-04T10:00:00.000Z',
        version: 2,
      },
    };

    it('prioritizes uncommitted local drafts over server answers', () => {
      const localEdits = { 'q-1': 'local-draft-val' };
      expect(getQuestionAnswerValue('q-1', localEdits, serverAnswers)).toBe('local-draft-val');
    });

    it('falls back to server answer when no local draft exists', () => {
      const localEdits = {};
      expect(getQuestionAnswerValue('q-1', localEdits, serverAnswers)).toBe('server-val');
      expect(getQuestionAnswerValue('q-2', localEdits, serverAnswers)).toEqual(['opt-1']);
    });

    it('returns undefined when question has neither local draft nor server answer', () => {
      expect(getQuestionAnswerValue('q-3', {}, serverAnswers)).toBeUndefined();
    });

    it('preserves empty string or null in local edits without falling back to server answer', () => {
      const localEdits = { 'q-1': '', 'q-2': null };
      expect(getQuestionAnswerValue('q-1', localEdits, serverAnswers)).toBe('');
      expect(getQuestionAnswerValue('q-2', localEdits, serverAnswers)).toBeNull();
    });
  });

  describe('getClearedAnswerValue', () => {
    it('returns canonical clearing representation for each question type', () => {
      expect(getClearedAnswerValue(QuestionType.MCQ_SINGLE)).toBeNull();
      expect(getClearedAnswerValue(QuestionType.MCQ_MULTI)).toEqual([]);
      expect(getClearedAnswerValue(QuestionType.TRUE_FALSE)).toBeNull();
      expect(getClearedAnswerValue(QuestionType.SHORT_ANSWER)).toBe('');
      expect(getClearedAnswerValue(QuestionType.ESSAY)).toBe('');
    });
  });

  describe('isQuestionAnswered', () => {
    it('evaluates MCQ_SINGLE correctly', () => {
      expect(isQuestionAnswered(QuestionType.MCQ_SINGLE, 'opt-1')).toBe(true);
      expect(isQuestionAnswered(QuestionType.MCQ_SINGLE, '')).toBe(false);
      expect(isQuestionAnswered(QuestionType.MCQ_SINGLE, '   ')).toBe(false);
      expect(isQuestionAnswered(QuestionType.MCQ_SINGLE, null)).toBe(false);
      expect(isQuestionAnswered(QuestionType.MCQ_SINGLE, undefined)).toBe(false);
    });

    it('evaluates MCQ_MULTI correctly', () => {
      expect(isQuestionAnswered(QuestionType.MCQ_MULTI, ['opt-1'])).toBe(true);
      expect(isQuestionAnswered(QuestionType.MCQ_MULTI, ['opt-1', 'opt-2'])).toBe(true);
      expect(isQuestionAnswered(QuestionType.MCQ_MULTI, [])).toBe(false);
      expect(isQuestionAnswered(QuestionType.MCQ_MULTI, null)).toBe(false);
      expect(isQuestionAnswered(QuestionType.MCQ_MULTI, undefined)).toBe(false);
    });

    it('evaluates TRUE_FALSE correctly', () => {
      expect(isQuestionAnswered(QuestionType.TRUE_FALSE, true)).toBe(true);
      expect(isQuestionAnswered(QuestionType.TRUE_FALSE, false)).toBe(true);
      expect(isQuestionAnswered(QuestionType.TRUE_FALSE, null)).toBe(false);
      expect(isQuestionAnswered(QuestionType.TRUE_FALSE, undefined)).toBe(false);
      expect(isQuestionAnswered(QuestionType.TRUE_FALSE, 'true')).toBe(false);
    });

    it('evaluates SHORT_ANSWER correctly', () => {
      expect(isQuestionAnswered(QuestionType.SHORT_ANSWER, 'Calculus')).toBe(true);
      expect(isQuestionAnswered(QuestionType.SHORT_ANSWER, '')).toBe(false);
      expect(isQuestionAnswered(QuestionType.SHORT_ANSWER, '   ')).toBe(false);
      expect(isQuestionAnswered(QuestionType.SHORT_ANSWER, null)).toBe(false);
    });

    it('evaluates ESSAY correctly', () => {
      expect(isQuestionAnswered(QuestionType.ESSAY, 'Comprehensive analysis.')).toBe(true);
      expect(isQuestionAnswered(QuestionType.ESSAY, '')).toBe(false);
      expect(isQuestionAnswered(QuestionType.ESSAY, '\n\t  ')).toBe(false);
      expect(isQuestionAnswered(QuestionType.ESSAY, null)).toBe(false);
    });
  });

  describe('calculateWordCount', () => {
    it('accurately counts whitespace-separated words', () => {
      expect(calculateWordCount('')).toBe(0);
      expect(calculateWordCount('   ')).toBe(0);
      expect(calculateWordCount(null)).toBe(0);
      expect(calculateWordCount('Hello world')).toBe(2);
      expect(calculateWordCount('   Multiple   spaces   between \n lines   ')).toBe(4);
      expect(calculateWordCount('Ginir Polytechnic Department of Computer Engineering')).toBe(6);
    });
  });

  describe('validateInputBounds', () => {
    it('validates SHORT_ANSWER boundary (1,000 chars)', () => {
      const validText = 'a'.repeat(SHORT_ANSWER_MAX_LENGTH);
      expect(validateInputBounds(QuestionType.SHORT_ANSWER, validText)).toEqual({ isValid: true });

      const invalidText = 'a'.repeat(SHORT_ANSWER_MAX_LENGTH + 1);
      const res = validateInputBounds(QuestionType.SHORT_ANSWER, invalidText);
      expect(res.isValid).toBe(false);
      expect(res.error).toContain('1,000 characters');
    });

    it('validates ESSAY boundary (50,000 chars)', () => {
      const validEssay = 'a'.repeat(ESSAY_MAX_LENGTH);
      expect(validateInputBounds(QuestionType.ESSAY, validEssay)).toEqual({ isValid: true });

      const invalidEssay = 'a'.repeat(ESSAY_MAX_LENGTH + 1);
      const res = validateInputBounds(QuestionType.ESSAY, invalidEssay);
      expect(res.isValid).toBe(false);
      expect(res.error).toContain('50,000 characters');
    });
  });

  describe('formatPointsLabel and getDifficultyLabel', () => {
    it('formats singular and plural points correctly', () => {
      expect(formatPointsLabel(1)).toBe('1 pt');
      expect(formatPointsLabel(5)).toBe('5 pts');
      expect(formatPointsLabel(0)).toBe('0 pts');
    });

    it('maps difficulty enum to human labels', () => {
      expect(getDifficultyLabel(QuestionDifficulty.EASY)).toBe('Easy');
      expect(getDifficultyLabel(QuestionDifficulty.MEDIUM)).toBe('Medium');
      expect(getDifficultyLabel(QuestionDifficulty.HARD)).toBe('Hard');
    });
  });
});

describe('QuestionRenderer Component SSR rendering', () => {
  const baseMcqSingle: StudentQuestionDto = {
    id: 'q-mcq-1',
    order: 1,
    type: QuestionType.MCQ_SINGLE,
    prompt: 'What is the primary power source for rural micro-grids?',
    options: [
      { id: 'opt-a', text: 'Solar PV Arrays' },
      { id: 'opt-b', text: 'Diesel Generators' },
      { id: 'opt-c', text: 'Wind Turbines' },
    ],
    points: 3,
    difficulty: QuestionDifficulty.MEDIUM,
  };

  const defaultProps: QuestionRendererProps = {
    question: baseMcqSingle,
    questionNumber: 1,
    totalQuestions: 10,
    value: null,
    isFlagged: false,
    isDisabled: false,
    onAnswerChange: vi.fn(),
    onClearAnswer: vi.fn(),
    onToggleFlag: vi.fn(),
    onPrevious: vi.fn(),
    onNext: vi.fn(),
    hasPrevious: false,
    hasNext: true,
  };

  function cleanSsrHtml(html: string): string {
    return html.replace(/<!--.*?-->/g, '');
  }

  it('renders MCQ_SINGLE question with radio inputs and prompt text', () => {
    const html = ReactDOMServer.renderToString(
      React.createElement(QuestionRenderer, {
        ...defaultProps,
        value: 'opt-a',
      }),
    );
    const cleanHtml = cleanSsrHtml(html);

    expect(cleanHtml).toContain('Question 1 of 10');
    expect(cleanHtml).toContain('What is the primary power source for rural micro-grids?');
    expect(cleanHtml).toContain('Solar PV Arrays');
    expect(cleanHtml).toContain('Diesel Generators');
    expect(cleanHtml).toContain('Wind Turbines');
    expect(cleanHtml).toContain('3 pts');
    expect(cleanHtml).toContain('Medium');
    expect(cleanHtml).toContain('value="opt-a"');
    expect(cleanHtml).toContain('checked=""');
  });

  it('renders MCQ_MULTI question with multiple checked checkboxes', () => {
    const multiQuestion: StudentQuestionDto = {
      id: 'q-multi-1',
      order: 2,
      type: QuestionType.MCQ_MULTI,
      prompt: 'Select all renewable energy storage technologies:',
      options: [
        { id: 'opt-1', text: 'Lithium-iron batteries' },
        { id: 'opt-2', text: 'Pumped hydro storage' },
        { id: 'opt-3', text: 'Coal bunkers' },
      ],
      points: 4,
      difficulty: QuestionDifficulty.HARD,
    };

    const html = ReactDOMServer.renderToString(
      React.createElement(QuestionRenderer, {
        ...defaultProps,
        question: multiQuestion,
        questionNumber: 2,
        value: ['opt-1', 'opt-2'],
      }),
    );
    const cleanHtml = cleanSsrHtml(html);

    expect(cleanHtml).toContain('type="checkbox"');
    expect(cleanHtml).toContain('Lithium-iron batteries');
    expect(cleanHtml).toContain('Pumped hydro storage');
    expect(cleanHtml).toContain('4 pts');
    expect(cleanHtml).toContain('Hard');
  });

  it('renders TRUE_FALSE question with binary choices', () => {
    const tfQuestion: StudentQuestionDto = {
      id: 'q-tf-1',
      order: 3,
      type: QuestionType.TRUE_FALSE,
      prompt: 'Ohm’s law states that current is directly proportional to voltage.',
      points: 2,
      difficulty: QuestionDifficulty.EASY,
    };

    const html = ReactDOMServer.renderToString(
      React.createElement(QuestionRenderer, {
        ...defaultProps,
        question: tfQuestion,
        questionNumber: 3,
        value: true,
      }),
    );
    const cleanHtml = cleanSsrHtml(html);

    expect(cleanHtml).toContain('True');
    expect(cleanHtml).toContain('False');
    expect(cleanHtml).toContain('Easy');
    expect(cleanHtml).toContain('value="true"');
    expect(cleanHtml).toContain('checked=""');
  });

  it('renders SHORT_ANSWER input with character counter', () => {
    const shortQuestion: StudentQuestionDto = {
      id: 'q-short-1',
      order: 4,
      type: QuestionType.SHORT_ANSWER,
      prompt: 'State the SI unit of electrical resistance.',
      points: 1,
      difficulty: QuestionDifficulty.EASY,
    };

    const html = ReactDOMServer.renderToString(
      React.createElement(QuestionRenderer, {
        ...defaultProps,
        question: shortQuestion,
        questionNumber: 4,
        value: 'Ohm',
      }),
    );
    const cleanHtml = cleanSsrHtml(html);

    expect(cleanHtml).toContain('value="Ohm"');
    expect(cleanHtml).toContain('3 / 1,000 characters');
  });

  it('renders ESSAY textarea with word count and character count', () => {
    const essayQuestion: StudentQuestionDto = {
      id: 'q-essay-1',
      order: 5,
      type: QuestionType.ESSAY,
      prompt: 'Discuss the socio-economic impacts of electrification in the Bale zone.',
      points: 10,
      difficulty: QuestionDifficulty.HARD,
    };

    const html = ReactDOMServer.renderToString(
      React.createElement(QuestionRenderer, {
        ...defaultProps,
        question: essayQuestion,
        questionNumber: 5,
        value: 'Rural electrification significantly boosts local agricultural processing and schools.',
      }),
    );
    const cleanHtml = cleanSsrHtml(html);

    expect(cleanHtml).toContain('Rural electrification significantly boosts local agricultural processing and schools.');
    expect(cleanHtml).toContain('9 words');
    expect(cleanHtml).toContain('85 / 50,000 characters');
  });

  it('disables Clear Answer button when question is unanswered', () => {
    const html = ReactDOMServer.renderToString(
      React.createElement(QuestionRenderer, {
        ...defaultProps,
        value: null,
      }),
    );

    // Find the Clear Answer button tag
    const clearButtonMatch = html.match(/<button\b[^>]*\bclass="[^"]*exam-btn--clear[^"]*"[^>]*>/);
    expect(clearButtonMatch).not.toBeNull();
    expect(clearButtonMatch![0]).toContain('disabled=""');
  });

  it('enables Clear Answer button when question is answered', () => {
    const html = ReactDOMServer.renderToString(
      React.createElement(QuestionRenderer, {
        ...defaultProps,
        value: 'opt-a',
      }),
    );

    expect(html).toContain('Clear Answer');
    const clearButtonMatch = html.match(/<button\b[^>]*\bclass="[^"]*exam-btn--clear[^"]*"[^>]*>/);
    expect(clearButtonMatch).not.toBeNull();
    expect(clearButtonMatch![0]).not.toContain('disabled=""');
  });

  it('renders flagged state with aria-pressed="true"', () => {
    const html = ReactDOMServer.renderToString(
      React.createElement(QuestionRenderer, {
        ...defaultProps,
        isFlagged: true,
      }),
    );

    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('Flagged for Review');
    expect(html).toContain('exam-btn--flagged');
  });

  it('disables all inputs when isDisabled is true', () => {
    const html = ReactDOMServer.renderToString(
      React.createElement(QuestionRenderer, {
        ...defaultProps,
        value: 'opt-a',
        isDisabled: true,
        hasNext: true,
        hasPrevious: true,
      }),
    );

    expect(html).toContain('exam-renderer--disabled');
    // Radio is disabled
    expect(html).toMatch(/<input[^>]*type="radio"[^>]*disabled=""/);

    // Navigation buttons are disabled
    const nextBtnMatch = html.match(/<button\b[^>]*\baria-label="Go to next question"[^>]*>/);
    expect(nextBtnMatch).not.toBeNull();
    expect(nextBtnMatch![0]).toContain('disabled=""');

    const prevBtnMatch = html.match(/<button\b[^>]*\baria-label="Go to previous question"[^>]*>/);
    expect(prevBtnMatch).not.toBeNull();
    expect(prevBtnMatch![0]).toContain('disabled=""');
  });
});
