import React, { useMemo } from 'react';
import {
  type StudentQuestionDto,
  type ExamSessionAnswerDto,
} from '@exam-system/shared';
import {
  calculatePaletteMetrics,
  deriveQuestionStatus,
  isQuestionFlagged,
} from './QuestionPalette.utils';
import './ExamComponents.css';

export interface QuestionPaletteProps {
  /** Array of all questions in the sitting examination. */
  questions: StudentQuestionDto[];
  /** 0-based index of the currently active question. */
  currentIndex: number;
  /** Uncommitted in-memory local answer drafts. */
  localEdits: Record<string, unknown>;
  /** Confirmed server answers. */
  serverAnswers: Record<string, ExamSessionAnswerDto>;
  /** Question IDs flagged for review locally. */
  localFlags: Set<string>;
  /** Callback fired when student clicks a question number button to jump directly. */
  onSelectQuestion: (index: number) => void;
  /** True when navigation is disabled (e.g. during submission). */
  isDisabled?: boolean;
}

export const QuestionPalette: React.FC<QuestionPaletteProps> = ({
  questions,
  currentIndex,
  localEdits,
  serverAnswers,
  localFlags,
  onSelectQuestion,
  isDisabled = false,
}) => {
  const metrics = useMemo(() => {
    return calculatePaletteMetrics(questions, localEdits, serverAnswers, localFlags);
  }, [questions, localEdits, serverAnswers, localFlags]);

  return (
    <nav className="exam-palette" aria-label="Question Overview and Navigation">
      <h2 className="exam-palette__title">Question Overview</h2>

      {/* ── Summary Metrics ── */}
      <div className="exam-palette__metrics" aria-label="Examination progress summary">
        <div className="exam-palette__metric-card">
          <span className="exam-palette__metric-val exam-palette__metric-val--total">
            {metrics.total}
          </span>
          <span className="exam-palette__metric-lbl">Total</span>
        </div>

        <div className="exam-palette__metric-card">
          <span className="exam-palette__metric-val exam-palette__metric-val--answered">
            {metrics.answered}
          </span>
          <span className="exam-palette__metric-lbl">Answered</span>
        </div>

        <div className="exam-palette__metric-card">
          <span className="exam-palette__metric-val exam-palette__metric-val--unanswered">
            {metrics.unanswered}
          </span>
          <span className="exam-palette__metric-lbl">Unanswered</span>
        </div>

        <div className="exam-palette__metric-card">
          <span className="exam-palette__metric-val exam-palette__metric-val--flagged">
            {metrics.flagged}
          </span>
          <span className="exam-palette__metric-lbl">Flagged</span>
        </div>
      </div>

      {/* ── Button Grid ── */}
      <div className="exam-palette__grid" role="list">
        {questions.map((question, idx) => {
          const isCurrent = idx === currentIndex;
          const status = deriveQuestionStatus(
            question.id,
            question.type,
            isCurrent,
            localEdits,
            serverAnswers,
          );
          const flagged = isQuestionFlagged(question.id, localFlags, serverAnswers);

          const statusClass = `exam-palette__btn--${status}`;
          const flagClass = flagged ? 'exam-palette__btn--flagged' : '';
          const questionNum = idx + 1;

          const label = `Question ${questionNum}: ${
            isCurrent ? 'Current question, ' : ''
          }${status}${flagged ? ', flagged for review' : ''}`;

          return (
            <div key={question.id} role="listitem">
              <button
                type="button"
                onClick={() => onSelectQuestion(idx)}
                disabled={isDisabled}
                aria-label={label}
                aria-current={isCurrent ? 'page' : undefined}
                className={`exam-palette__btn ${statusClass} ${flagClass}`}
              >
                <span>{questionNum}</span>
                {flagged && (
                  <span
                    className="exam-palette__flag-dot"
                    aria-hidden="true"
                    title="Flagged for review"
                  />
                )}
              </button>
            </div>
          );
        })}
      </div>

      {/* ── Legend ── */}
      <div className="exam-palette__legend" aria-hidden="true">
        <div className="exam-palette__legend-item">
          <span className="exam-palette__legend-swatch exam-palette__legend-swatch--current" />
          <span>Current</span>
        </div>
        <div className="exam-palette__legend-item">
          <span className="exam-palette__legend-swatch exam-palette__legend-swatch--answered" />
          <span>Answered</span>
        </div>
        <div className="exam-palette__legend-item">
          <span className="exam-palette__legend-swatch exam-palette__legend-swatch--unanswered" />
          <span>Unanswered</span>
        </div>
        <div className="exam-palette__legend-item">
          <span className="exam-palette__legend-swatch exam-palette__legend-swatch--flagged" />
          <span>Flagged</span>
        </div>
      </div>
    </nav>
  );
};

