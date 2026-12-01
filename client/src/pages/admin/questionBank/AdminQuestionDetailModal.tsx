import { useEffect } from 'react';
import {
  QuestionDifficulty,
  QuestionType,
  type QuestionBankItemDto,
} from '@exam-system/shared';
import {
  formatQuestionAuditInfo,
  getAdminQuestionStatusBadgeClass,
  getAdminQuestionStatusLabel,
} from './adminQuestionBank.utils';

interface AdminQuestionDetailModalProps {
  isOpen: boolean;
  item: QuestionBankItemDto | null;
  onClose: () => void;
}

function getQuestionTypeDisplay(type: QuestionType | string): string {
  switch (type) {
    case QuestionType.MCQ_SINGLE:
      return 'Single Choice (MCQ)';
    case QuestionType.MCQ_MULTI:
      return 'Multiple Choice';
    case QuestionType.TRUE_FALSE:
      return 'True / False';
    case QuestionType.SHORT_ANSWER:
      return 'Short Answer';
    case QuestionType.ESSAY:
      return 'Essay';
    default:
      return String(type);
  }
}

function getQuestionDifficultyBadgeClass(diff: QuestionDifficulty | string): string {
  switch (diff) {
    case QuestionDifficulty.EASY:
      return 'admin-badge admin-badge--easy';
    case QuestionDifficulty.MEDIUM:
      return 'admin-badge admin-badge--medium';
    case QuestionDifficulty.HARD:
      return 'admin-badge admin-badge--hard';
    default:
      return 'admin-badge';
  }
}

function formattedDateTime(value?: string): string {
  if (!value) return 'Unknown';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Invalid date'
    : new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(date);
}

export function AdminQuestionDetailModal({
  isOpen,
  item,
  onClose,
}: AdminQuestionDetailModalProps) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !item) {
    return null;
  }

  const auditInfo = formatQuestionAuditInfo(item);
  const statusBadgeClass = getAdminQuestionStatusBadgeClass(item.status);
  const statusLabel = getAdminQuestionStatusLabel(item.status);
  const difficultyBadgeClass = getQuestionDifficultyBadgeClass(item.difficulty);
  const typeDisplay = getQuestionTypeDisplay(item.type);

  const isMCQSingle = item.type === QuestionType.MCQ_SINGLE;
  const isMCQMulti = item.type === QuestionType.MCQ_MULTI;
  const isTrueFalse = item.type === QuestionType.TRUE_FALSE;
  const isShortAnswer = item.type === QuestionType.SHORT_ANSWER;
  const isEssay = item.type === QuestionType.ESSAY;

  const isCorrectMCQOption = (optId: string, optText: string): boolean => {
    if (isMCQSingle) {
      return String(item.correctAnswer) === optId || item.correctAnswer === optText;
    }
    if (isMCQMulti && Array.isArray(item.correctAnswer)) {
      return (
        item.correctAnswer.includes(optId) ||
        item.correctAnswer.includes(optText)
      );
    }
    return false;
  };

  const isTrueCorrect =
    String(item.correctAnswer).toLowerCase() === 'true' ||
    item.correctAnswer === true;
  const isFalseCorrect =
    String(item.correctAnswer).toLowerCase() === 'false' ||
    item.correctAnswer === false;

  return (
    <div
      className="admin-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-question-detail-title"
    >
      <div className="admin-modal admin-modal--wide">
        <div className="admin-modal__header">
          <div>
            <span
              style={{
                display: 'block',
                fontSize: '11px',
                fontWeight: 600,
                color: '#64748b',
                textTransform: 'uppercase',
                letterSpacing: '.05em',
                marginBottom: '2px',
              }}
            >
              {item.courseCode ? `${item.courseCode} — ${item.courseTitle ?? ''}` : 'Question Bank Oversight'}
            </span>
            <h2 id="admin-question-detail-title" className="admin-modal__title">
              Question Details &amp; Provenance
            </h2>
          </div>
          <button
            type="button"
            className="admin-modal__close"
            onClick={onClose}
            aria-label="Close question details"
          >
            ✕
          </button>
        </div>

        <div className="admin-modal__body">
          <div className="admin-qb-detail-grid">
            <div className="admin-qb-detail-item">
              <strong>Question Type</strong>
              <span>{typeDisplay}</span>
            </div>
            <div className="admin-qb-detail-item">
              <strong>Difficulty</strong>
              <span>
                <span className={difficultyBadgeClass}>
                  {item.difficulty.toUpperCase()}
                </span>
              </span>
            </div>
            <div className="admin-qb-detail-item">
              <strong>Status</strong>
              <span>
                <span className={statusBadgeClass}>{statusLabel}</span>
              </span>
            </div>
            <div className="admin-qb-detail-item">
              <strong>Default Points</strong>
              <span>{item.defaultPoints} pt{item.defaultPoints === 1 ? '' : 's'}</span>
            </div>
          </div>

          <div className="admin-qb-detail-section">
            <h4>Question Prompt</h4>
            <div className="admin-qb-detail-prompt">{item.prompt}</div>
          </div>

          {(isMCQSingle || isMCQMulti) && item.options && item.options.length > 0 && (
            <div className="admin-qb-detail-section">
              <h4>Options &amp; Correct Answer</h4>
              {item.options.map((opt) => {
                const isCorrect = isCorrectMCQOption(opt.id, opt.text);
                return (
                  <div
                    key={opt.id}
                    className={`admin-qb-option-card ${
                      isCorrect ? 'admin-qb-option-card--correct' : ''
                    }`}
                  >
                    <span>{opt.text}</span>
                    {isCorrect && <span>✓ Correct Answer</span>}
                  </div>
                );
              })}
            </div>
          )}

          {isTrueFalse && (
            <div className="admin-qb-detail-section">
              <h4>Expected Answer</h4>
              <div
                className={`admin-qb-option-card ${
                  isTrueCorrect ? 'admin-qb-option-card--correct' : ''
                }`}
              >
                <span>True</span>
                {isTrueCorrect && <span>✓ Correct Answer</span>}
              </div>
              <div
                className={`admin-qb-option-card ${
                  isFalseCorrect ? 'admin-qb-option-card--correct' : ''
                }`}
              >
                <span>False</span>
                {isFalseCorrect && <span>✓ Correct Answer</span>}
              </div>
            </div>
          )}

          {isShortAnswer && (
            <div className="admin-qb-detail-section">
              <h4>Accepted Answer Keys</h4>
              {Array.isArray(item.correctAnswer) ? (
                item.correctAnswer.map((ans, idx) => (
                  <div
                    key={idx}
                    className="admin-qb-option-card admin-qb-option-card--correct"
                  >
                    <span>{String(ans)}</span>
                    <span>✓ Key {idx + 1}</span>
                  </div>
                ))
              ) : (
                <div className="admin-qb-option-card admin-qb-option-card--correct">
                  <span>{String(item.correctAnswer)}</span>
                  <span>✓ Accepted Key</span>
                </div>
              )}
            </div>
          )}

          {isEssay && (
            <div className="admin-qb-detail-section">
              <h4>Evaluation Rubric &amp; Answer Guidelines</h4>
              <div className="admin-qb-detail-prompt">
                {String(item.correctAnswer ?? item.explanation ?? 'No rubric specified')}
              </div>
            </div>
          )}

          {item.explanation && (
            <div className="admin-qb-detail-section">
              <h4>Explanation</h4>
              <div
                style={{
                  fontSize: '13px',
                  color: '#475569',
                  lineHeight: '1.5',
                  padding: '10px 14px',
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  borderRadius: '8px',
                }}
              >
                {item.explanation}
              </div>
            </div>
          )}

          {item.tags && item.tags.length > 0 && (
            <div className="admin-qb-detail-section">
              <h4>Tags</h4>
              <div>
                {item.tags.map((tag) => (
                  <span key={tag} className="admin-qb-tag">
                    #{tag}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="admin-qb-audit-card">
            <h4>Institutional Audit Provenance</h4>
            <div className="admin-qb-audit-grid">
              <div className="admin-qb-detail-item">
                <strong>Faculty Author</strong>
                <span>{auditInfo.authorDisplay}</span>
              </div>
              <div className="admin-qb-detail-item">
                <strong>Last Modified</strong>
                <span>{auditInfo.modifierDisplay}</span>
              </div>
              <div className="admin-qb-detail-item">
                <strong>Version</strong>
                <span>{auditInfo.versionDisplay}</span>
              </div>
              <div className="admin-qb-detail-item">
                <strong>Historical Usage</strong>
                <span>{auditInfo.usageDisplay}</span>
              </div>
              <div className="admin-qb-detail-item">
                <strong>Created At</strong>
                <span>{formattedDateTime(item.createdAt)}</span>
              </div>
              <div className="admin-qb-detail-item">
                <strong>Updated At</strong>
                <span>{formattedDateTime(item.updatedAt)}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="admin-modal__footer">
          <button
            type="button"
            className="admin-btn-secondary"
            onClick={onClose}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

