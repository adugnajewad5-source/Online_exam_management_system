import React, { useCallback, useId } from 'react';
import {
  QuestionType,
  type StudentQuestionDto,
} from '@exam-system/shared';
import {
  calculateWordCount,
  formatPointsLabel,
  getDifficultyLabel,
  isQuestionAnswered,
  SHORT_ANSWER_MAX_LENGTH,
  ESSAY_MAX_LENGTH,
} from './QuestionRenderer.utils';
import './ExamComponents.css';

export interface QuestionRendererProps {
  /** The question entity to render. */
  question: StudentQuestionDto;
  /** 1-based question number (e.g. 1 for first question). */
  questionNumber: number;
  /** Total number of questions in examination. */
  totalQuestions: number;
  /** Current effective answer value (prioritizing local draft over server answer). */
  value: unknown;
  /** Whether this question is flagged for review. */
  isFlagged: boolean;
  /** True when examination inputs must be frozen (e.g. expired, submitted, or uncalibrated). */
  isDisabled?: boolean;
  /** Callback fired when the student edits their answer. */
  onAnswerChange: (value: unknown, isImmediate?: boolean) => void;
  /** Callback fired when the student clears their answer. */
  onClearAnswer: () => void;
  /** Callback fired when the student toggles the review flag. */
  onToggleFlag: () => void;
  /** Navigate to previous question. */
  onPrevious?: () => void;
  /** Navigate to next question. */
  onNext?: () => void;
  /** True if previous question exists. */
  hasPrevious?: boolean;
  /** True if next question exists. */
  hasNext?: boolean;
}

export const QuestionRenderer: React.FC<QuestionRendererProps> = ({
  question,
  questionNumber,
  totalQuestions,
  value,
  isFlagged,
  isDisabled = false,
  onAnswerChange,
  onClearAnswer,
  onToggleFlag,
  onPrevious,
  onNext,
  hasPrevious = false,
  hasNext = false,
}) => {
  const radioGroupId = useId();
  const answered = isQuestionAnswered(question.type, value);

  // ── Handlers ──────────────────────────────────────────────────────────────
  const handleMcqSingleSelect = useCallback(
    (optionId: string) => {
      if (isDisabled) return;
      onAnswerChange(optionId, true);
    },
    [isDisabled, onAnswerChange],
  );

  const handleMcqMultiToggle = useCallback(
    (optionId: string) => {
      if (isDisabled) return;
      const currentList: string[] = Array.isArray(value) ? [...(value as string[])] : [];
      const index = currentList.indexOf(optionId);
      if (index >= 0) {
        currentList.splice(index, 1);
      } else {
        currentList.push(optionId);
      }
      onAnswerChange(currentList, true);
    },
    [isDisabled, onAnswerChange, value],
  );

  const handleTrueFalseSelect = useCallback(
    (boolVal: boolean) => {
      if (isDisabled) return;
      onAnswerChange(boolVal, true);
    },
    [isDisabled, onAnswerChange],
  );

  const handleTextChange = useCallback(
    (newText: string) => {
      if (isDisabled) return;
      onAnswerChange(newText, false);
    },
    [isDisabled, onAnswerChange],
  );

  // ── Render Input Controls ─────────────────────────────────────────────────
  const renderQuestionInput = () => {
    switch (question.type) {
      case QuestionType.MCQ_SINGLE: {
        const selectedId = typeof value === 'string' ? value : null;
        const options = question.options ?? [];

        return (
          <fieldset className="exam-renderer__fieldset">
            <legend className="sr-only">Choose one option for Question {questionNumber}</legend>
            <div className="exam-renderer__options" role="radiogroup">
              {options.map((opt) => {
                const isSelected = selectedId === opt.id;
                const inputId = `${radioGroupId}-${opt.id}`;
                return (
                  <label
                    key={opt.id}
                    htmlFor={inputId}
                    className={`exam-renderer__option ${
                      isSelected ? 'exam-renderer__option--selected' : ''
                    } ${isDisabled ? 'exam-renderer__option--disabled' : ''}`}
                  >
                    <input
                      id={inputId}
                      type="radio"
                      name={`mcq-${question.id}`}
                      value={opt.id}
                      checked={isSelected}
                      disabled={isDisabled}
                      onChange={() => handleMcqSingleSelect(opt.id)}
                      className="exam-renderer__option-input"
                    />
                    <span className="exam-renderer__option-text">{opt.text}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        );
      }

      case QuestionType.MCQ_MULTI: {
        const selectedIds = Array.isArray(value) ? (value as string[]) : [];
        const options = question.options ?? [];

        return (
          <fieldset className="exam-renderer__fieldset">
            <legend className="sr-only">
              Choose all applicable options for Question {questionNumber}
            </legend>
            <div className="exam-renderer__options" role="group">
              {options.map((opt) => {
                const isSelected = selectedIds.includes(opt.id);
                const inputId = `${radioGroupId}-${opt.id}`;
                return (
                  <label
                    key={opt.id}
                    htmlFor={inputId}
                    className={`exam-renderer__option ${
                      isSelected ? 'exam-renderer__option--selected' : ''
                    } ${isDisabled ? 'exam-renderer__option--disabled' : ''}`}
                  >
                    <input
                      id={inputId}
                      type="checkbox"
                      name={`mcq-multi-${question.id}`}
                      value={opt.id}
                      checked={isSelected}
                      disabled={isDisabled}
                      onChange={() => handleMcqMultiToggle(opt.id)}
                      className="exam-renderer__option-input"
                    />
                    <span className="exam-renderer__option-text">{opt.text}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        );
      }

      case QuestionType.TRUE_FALSE: {
        const boolValue = typeof value === 'boolean' ? value : null;
        const trueInputId = `${radioGroupId}-true`;
        const falseInputId = `${radioGroupId}-false`;

        return (
          <fieldset className="exam-renderer__fieldset">
            <legend className="sr-only">Select True or False for Question {questionNumber}</legend>
            <div className="exam-renderer__segmented" role="radiogroup">
              <label
                htmlFor={trueInputId}
                className={`exam-renderer__segmented-option ${
                  boolValue === true ? 'exam-renderer__segmented-option--selected' : ''
                } ${isDisabled ? 'exam-renderer__option--disabled' : ''}`}
              >
                <input
                  id={trueInputId}
                  type="radio"
                  name={`tf-${question.id}`}
                  value="true"
                  checked={boolValue === true}
                  disabled={isDisabled}
                  onChange={() => handleTrueFalseSelect(true)}
                  className="exam-renderer__option-input"
                />
                <span>True</span>
              </label>

              <label
                htmlFor={falseInputId}
                className={`exam-renderer__segmented-option ${
                  boolValue === false ? 'exam-renderer__segmented-option--selected' : ''
                } ${isDisabled ? 'exam-renderer__option--disabled' : ''}`}
              >
                <input
                  id={falseInputId}
                  type="radio"
                  name={`tf-${question.id}`}
                  value="false"
                  checked={boolValue === false}
                  disabled={isDisabled}
                  onChange={() => handleTrueFalseSelect(false)}
                  className="exam-renderer__option-input"
                />
                <span>False</span>
              </label>
            </div>
          </fieldset>
        );
      }

      case QuestionType.SHORT_ANSWER: {
        const textValue = typeof value === 'string' ? value : '';
        const charCount = textValue.length;
        const isNearLimit = charCount >= SHORT_ANSWER_MAX_LENGTH * 0.9;
        const isAtLimit = charCount >= SHORT_ANSWER_MAX_LENGTH;
        const inputId = `${radioGroupId}-short`;

        return (
          <div className="exam-renderer__input-group">
            <label htmlFor={inputId} className="sr-only">
              Your short answer for Question {questionNumber}
            </label>
            <input
              id={inputId}
              type="text"
              value={textValue}
              disabled={isDisabled}
              maxLength={SHORT_ANSWER_MAX_LENGTH}
              onChange={(e) => handleTextChange(e.target.value)}
              placeholder="Type your answer here…"
              className="exam-renderer__text-input"
            />
            <div className="exam-renderer__counters" aria-live="polite">
              <span
                className={`exam-renderer__counter ${
                  isAtLimit
                    ? 'exam-renderer__counter--at-limit'
                    : isNearLimit
                    ? 'exam-renderer__counter--near-limit'
                    : ''
                }`}
              >
                {charCount.toLocaleString()} / {SHORT_ANSWER_MAX_LENGTH.toLocaleString()} characters
              </span>
            </div>
          </div>
        );
      }

      case QuestionType.ESSAY: {
        const essayValue = typeof value === 'string' ? value : '';
        const charCount = essayValue.length;
        const wordCount = calculateWordCount(essayValue);
        const isNearLimit = charCount >= ESSAY_MAX_LENGTH * 0.95;
        const isAtLimit = charCount >= ESSAY_MAX_LENGTH;
        const textareaId = `${radioGroupId}-essay`;

        return (
          <div className="exam-renderer__input-group">
            <label htmlFor={textareaId} className="sr-only">
              Your essay response for Question {questionNumber}
            </label>
            <textarea
              id={textareaId}
              rows={8}
              value={essayValue}
              disabled={isDisabled}
              maxLength={ESSAY_MAX_LENGTH}
              onChange={(e) => handleTextChange(e.target.value)}
              placeholder="Write your essay response here…"
              className="exam-renderer__textarea"
            />
            <div className="exam-renderer__counters" aria-live="polite">
              <span>{wordCount.toLocaleString()} words</span>
              <span>•</span>
              <span
                className={`exam-renderer__counter ${
                  isAtLimit
                    ? 'exam-renderer__counter--at-limit'
                    : isNearLimit
                    ? 'exam-renderer__counter--near-limit'
                    : ''
                }`}
              >
                {charCount.toLocaleString()} / {ESSAY_MAX_LENGTH.toLocaleString()} characters
              </span>
            </div>
          </div>
        );
      }

      default:
        return <div>Unsupported question type.</div>;
    }
  };

  const difficultyClass = `exam-renderer__badge--${question.difficulty}`;

  return (
    <article
      className={`exam-renderer ${isDisabled ? 'exam-renderer--disabled' : ''}`}
      aria-labelledby={`q-title-${question.id}`}
    >
      {/* ── Header ── */}
      <header className="exam-renderer__header">
        <div className="exam-renderer__meta">
          <div className="exam-renderer__meta-left">
            <span id={`q-title-${question.id}`} className="exam-renderer__qnum">
              Question {questionNumber} of {totalQuestions}
            </span>
            <span className={`exam-renderer__badge ${difficultyClass}`}>
              {getDifficultyLabel(question.difficulty)}
            </span>
          </div>
          <span className="exam-renderer__points">{formatPointsLabel(question.points)}</span>
        </div>

        <div className="exam-renderer__prompt">{question.prompt}</div>

        {question.image && question.image.url && (
          <div className="exam-renderer__image-wrap" data-testid="question-image-container">
            <img
              src={question.image.url}
              alt={question.image.altText || `Diagram for Question ${questionNumber}`}
              className="exam-renderer__image"
              loading="lazy"
              data-testid="question-diagram-image"
            />
            {question.image.altText && (
              <span className="exam-renderer__image-caption">
                {question.image.altText}
              </span>
            )}
          </div>
        )}
      </header>

      {/* ── Body / Inputs ── */}
      <div className="exam-renderer__body">{renderQuestionInput()}</div>

      {/* ── Actions Footer ── */}
      <footer className="exam-renderer__actions">
        <div className="exam-renderer__actions-left">
          <button
            type="button"
            onClick={onClearAnswer}
            disabled={isDisabled || !answered}
            className="exam-btn exam-btn--clear"
            aria-label={`Clear answer for Question ${questionNumber}`}
          >
            Clear Answer
          </button>

          <button
            type="button"
            onClick={onToggleFlag}
            disabled={isDisabled}
            aria-pressed={isFlagged}
            className={`exam-btn ${
              isFlagged ? 'exam-btn--flagged' : 'exam-btn--flag'
            }`}
          >
            <span aria-hidden="true">{isFlagged ? '★' : '☆'}</span>
            <span>{isFlagged ? 'Flagged for Review' : 'Flag for Review'}</span>
          </button>
        </div>

        <div className="exam-renderer__actions-right">
          <button
            type="button"
            onClick={onPrevious}
            disabled={isDisabled || !hasPrevious}
            className="exam-btn exam-btn--secondary"
            aria-label="Go to previous question"
          >
            ← Previous
          </button>

          <button
            type="button"
            onClick={onNext}
            disabled={isDisabled || !hasNext}
            className="exam-btn exam-btn--primary"
            aria-label="Go to next question"
          >
            Next →
          </button>
        </div>
      </footer>
    </article>
  );
};

