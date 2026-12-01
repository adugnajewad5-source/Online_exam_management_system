import React, { useState, useEffect, useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  QuestionDifficulty,
  QuestionType,
  type ApiSuccess,
  type CreateQuestionBankItemDto,
  type QuestionBankItemDto,
  type QuestionBankOptionDto,
  type QuestionImageDto,
  type UpdateQuestionBankItemDto,
} from '@exam-system/shared';
import { apiClient } from '../../../lib/axios';
import { QuestionImageUploader } from '../../../components/questionBank/QuestionImageUploader';
import {
  formatTagsDisplay,
  parseOCCErrorMessage,
  parseTagsInput,
  validateQuestionBankItemInput,
  type OCCConflictResult,
  type QuestionBankFormErrors,
} from './teacherQuestionBank.utils';

interface CourseOption {
  id: string;
  code: string;
  title: string;
}

interface QuestionBankEditorModalProps {
  isOpen: boolean;
  item: QuestionBankItemDto | null; // null for Create, item for Edit
  courseId: string;
  availableCourses?: CourseOption[];
  onClose: () => void;
  onSuccess: (savedItem: QuestionBankItemDto, isEdit: boolean) => void;
}

export function QuestionBankEditorModal({
  isOpen,
  item,
  courseId,
  availableCourses = [],
  onClose,
  onSuccess,
}: QuestionBankEditorModalProps) {
  const queryClient = useQueryClient();
  const promptInputRef = useRef<HTMLTextAreaElement>(null);
  const isEdit = Boolean(item);

  // Form Fields
  const [selectedCourseId, setSelectedCourseId] = useState(item?.courseId ?? courseId);
  const [type, setType] = useState<QuestionType>(item?.type ?? QuestionType.MCQ_SINGLE);
  const [prompt, setPrompt] = useState(item?.prompt ?? '');
  const [defaultPoints, setDefaultPoints] = useState<number | string>(item?.defaultPoints ?? 1);
  const [difficulty, setDifficulty] = useState<QuestionDifficulty>(
    item?.difficulty ?? QuestionDifficulty.MEDIUM,
  );
  const [explanation, setExplanation] = useState(item?.explanation ?? '');
  const [rawTags, setRawTags] = useState(item ? formatTagsDisplay(item.tags) : '');
  const [image, setImage] = useState<QuestionImageDto | null | undefined>(item?.image ?? undefined);

  // Options for MCQ types
  const [options, setOptions] = useState<QuestionBankOptionDto[]>(
    item?.options && item.options.length > 0
      ? item.options.map((o) => ({ id: o.id, text: o.text }))
      : [
          { id: 'opt-1', text: '' },
          { id: 'opt-2', text: '' },
          { id: 'opt-3', text: '' },
          { id: 'opt-4', text: '' },
        ],
  );

  // Answer states
  const [selectedSingleAnswer, setSelectedSingleAnswer] = useState<string>(
    item && item.type === QuestionType.MCQ_SINGLE && typeof item.correctAnswer === 'string'
      ? item.correctAnswer
      : 'opt-1',
  );
  const [selectedMultiAnswers, setSelectedMultiAnswers] = useState<string[]>(
    item && item.type === QuestionType.MCQ_MULTI && Array.isArray(item.correctAnswer)
      ? (item.correctAnswer as string[])
      : ['opt-1'],
  );
  const [selectedBoolAnswer, setSelectedBoolAnswer] = useState<boolean>(
    item && item.type === QuestionType.TRUE_FALSE && typeof item.correctAnswer === 'boolean'
      ? item.correctAnswer
      : true,
  );
  const [textAnswer, setTextAnswer] = useState<string>(
    item && item.type === QuestionType.SHORT_ANSWER && typeof item.correctAnswer === 'string'
      ? item.correctAnswer
      : '',
  );
  const [essayRubric, setEssayRubric] = useState<string>(
    item && item.type === QuestionType.ESSAY && typeof item.correctAnswer === 'string'
      ? item.correctAnswer
      : '',
  );

  // OCC and Error states
  const [currentVersion, setCurrentVersion] = useState<number>(item?.version ?? 1);
  const [occConflict, setOccConflict] = useState<OCCConflictResult | null>(null);
  const [formErrors, setFormErrors] = useState<QuestionBankFormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);

  // Keyboard accessibility: Escape to close
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Initialize or reset form state when modal opens or item changes
  useEffect(() => {
    if (!isOpen) return;

    setFormErrors({});
    setServerError(null);
    setOccConflict(null);

    if (item) {
      // Edit mode: populate from existing item
      setSelectedCourseId(item.courseId);
      setType(item.type);
      setPrompt(item.prompt);
      setDefaultPoints(item.defaultPoints ?? 1);
      setDifficulty(item.difficulty ?? QuestionDifficulty.MEDIUM);
      setExplanation(item.explanation ?? '');
      setRawTags(formatTagsDisplay(item.tags));
      setCurrentVersion(item.version);
      setImage(item.image ?? undefined);

      if (item.options && item.options.length > 0) {
        setOptions(item.options.map((o) => ({ id: o.id, text: o.text })));
      } else {
        setOptions([
          { id: 'opt-1', text: '' },
          { id: 'opt-2', text: '' },
        ]);
      }

      if (item.type === QuestionType.MCQ_SINGLE) {
        setSelectedSingleAnswer(
          typeof item.correctAnswer === 'string' ? item.correctAnswer : 'opt-1',
        );
      } else if (item.type === QuestionType.MCQ_MULTI) {
        setSelectedMultiAnswers(
          Array.isArray(item.correctAnswer) ? (item.correctAnswer as string[]) : [],
        );
      } else if (item.type === QuestionType.TRUE_FALSE) {
        setSelectedBoolAnswer(
          typeof item.correctAnswer === 'boolean' ? item.correctAnswer : true,
        );
      } else if (item.type === QuestionType.SHORT_ANSWER) {
        setTextAnswer(typeof item.correctAnswer === 'string' ? item.correctAnswer : '');
      } else if (item.type === QuestionType.ESSAY) {
        setEssayRubric(typeof item.correctAnswer === 'string' ? item.correctAnswer : '');
      }
    } else {
      // Create mode: set defaults
      setSelectedCourseId(courseId);
      setType(QuestionType.MCQ_SINGLE);
      setPrompt('');
      setDefaultPoints(1);
      setDifficulty(QuestionDifficulty.MEDIUM);
      setExplanation('');
      setRawTags('');
      setCurrentVersion(1);
      setImage(undefined);
      setOptions([
        { id: 'opt-1', text: '' },
        { id: 'opt-2', text: '' },
        { id: 'opt-3', text: '' },
        { id: 'opt-4', text: '' },
      ]);
      setSelectedSingleAnswer('opt-1');
      setSelectedMultiAnswers(['opt-1']);
      setSelectedBoolAnswer(true);
      setTextAnswer('');
      setEssayRubric('');
    }

    setTimeout(() => {
      promptInputRef.current?.focus();
    }, 100);
  }, [isOpen, item, courseId]);

  // Option handlers for MCQ types
  const handleAddOption = () => {
    const nextId = `opt-${Date.now()}-${options.length + 1}`;
    setOptions((prev) => [...prev, { id: nextId, text: '' }]);
  };

  const handleRemoveOption = (index: number) => {
    if (options.length <= 2) return;
    const removed = options[index];
    setOptions((prev) => prev.filter((_, idx) => idx !== index));

    if (removed && selectedSingleAnswer === removed.id) {
      const remaining = options.filter((_, idx) => idx !== index);
      if (remaining[0]) setSelectedSingleAnswer(remaining[0].id);
    }

    if (removed && selectedMultiAnswers.includes(removed.id)) {
      setSelectedMultiAnswers((prev) => prev.filter((id) => id !== removed.id));
    }
  };

  const handleOptionTextChange = (index: number, text: string) => {
    setOptions((prev) =>
      prev.map((opt, idx) => (idx === index ? { ...opt, text } : opt)),
    );
  };

  const toggleMultiAnswer = (optionId: string) => {
    setSelectedMultiAnswers((prev) =>
      prev.includes(optionId) ? prev.filter((id) => id !== optionId) : [...prev, optionId],
    );
  };

  // Resolve correctAnswer payload based on question type
  const resolveCorrectAnswer = () => {
    switch (type) {
      case QuestionType.MCQ_SINGLE:
        return selectedSingleAnswer;
      case QuestionType.MCQ_MULTI:
        return selectedMultiAnswers;
      case QuestionType.TRUE_FALSE:
        return selectedBoolAnswer;
      case QuestionType.SHORT_ANSWER:
        return textAnswer.trim();
      case QuestionType.ESSAY:
        return essayRubric.trim();
      default:
        return null;
    }
  };

  // Create Mutation
  const createMutation = useMutation({
    mutationFn: async (payload: CreateQuestionBankItemDto) => {
      const { data } = await apiClient.post<ApiSuccess<QuestionBankItemDto>>(
        '/question-bank',
        payload,
      );
      return data.data;
    },
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: ['teacher', 'question-bank'] });
      onSuccess(saved, false);
      onClose();
    },
    onError: (err: unknown) => {
      const conflict = parseOCCErrorMessage(err);
      if (conflict.isConflict) {
        setOccConflict(conflict);
      } else {
        setServerError(conflict.message || 'Failed to create question bank item.');
      }
    },
  });

  // Update Mutation (with OCC)
  const updateMutation = useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: UpdateQuestionBankItemDto }) => {
      const { data } = await apiClient.patch<ApiSuccess<QuestionBankItemDto>>(
        `/question-bank/${id}`,
        payload,
      );
      return data.data;
    },
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: ['teacher', 'question-bank'] });
      onSuccess(saved, true);
      onClose();
    },
    onError: (err: unknown) => {
      const conflict = parseOCCErrorMessage(err);
      if (conflict.isConflict) {
        setOccConflict(conflict);
        if (conflict.serverVersion) {
          // Increment version so the teacher can re-submit their draft without losing form inputs
          setCurrentVersion(conflict.serverVersion);
        }
      } else {
        setServerError(conflict.message || 'Failed to update question bank item.');
      }
    },
  });

  const isSubmitting = createMutation.isPending || updateMutation.isPending;

  // Form submission handler
  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setServerError(null);
    setOccConflict(null);

    const parsedTags = parseTagsInput(rawTags);
    const resolvedAnswer = resolveCorrectAnswer();
    const optionsPayload =
      type === QuestionType.MCQ_SINGLE || type === QuestionType.MCQ_MULTI ? options : undefined;

    const validation = validateQuestionBankItemInput({
      courseId: selectedCourseId,
      type,
      prompt,
      options: optionsPayload,
      correctAnswer: resolvedAnswer,
      defaultPoints,
      difficulty,
      explanation,
      tags: parsedTags,
      isCreate: !isEdit,
    });

    if (!validation.isValid) {
      setFormErrors(validation.errors);
      return;
    }

    setFormErrors({});
    const pointsNum = Number(defaultPoints);

    if (isEdit && item) {
      const updatePayload: UpdateQuestionBankItemDto = {
        version: currentVersion,
        type,
        prompt: prompt.trim(),
        options: optionsPayload,
        correctAnswer: resolvedAnswer,
        explanation: explanation.trim() ? explanation.trim() : undefined,
        defaultPoints: pointsNum,
        difficulty,
        tags: parsedTags,
        image: image === null ? null : (image ? image : undefined),
      };

      updateMutation.mutate({ id: item.id, payload: updatePayload });
    } else {
      const createPayload: CreateQuestionBankItemDto = {
        courseId: selectedCourseId,
        type,
        prompt: prompt.trim(),
        options: optionsPayload,
        correctAnswer: resolvedAnswer,
        explanation: explanation.trim() ? explanation.trim() : undefined,
        defaultPoints: pointsNum,
        difficulty,
        tags: parsedTags,
        image: image ? image : undefined,
      };

      createMutation.mutate(createPayload);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="teacher-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qb-editor-modal-title"
    >
      <div className="teacher-modal teacher-modal--wide">
        <div className="teacher-modal__header">
          <div>
            <span className="teacher-modal__eyebrow">
              {isEdit ? 'Faculty Question Bank · Edit Item' : 'Faculty Question Bank · New Item'}
            </span>
            <h2 id="qb-editor-modal-title" className="teacher-modal__title">
              {isEdit ? `Edit Question (v${currentVersion})` : 'Author Reusable Question'}
            </h2>
          </div>
          <button
            type="button"
            className="teacher-modal__close-btn"
            onClick={onClose}
            aria-label="Close modal"
          >
            ✕
          </button>
        </div>

        <div className="teacher-modal__body">
          {occConflict && (
            <div className="teacher-alert-banner teacher-alert-banner--warning" role="alert">
              <strong>⚠️ Concurrency Conflict:</strong> {occConflict.message}
              <p style={{ marginTop: '4px', fontSize: '13px' }}>
                Your unsaved changes have been preserved. Please review your modifications and click
                Save Changes to apply them to version {currentVersion}.
              </p>
            </div>
          )}

          {serverError && (
            <div className="teacher-alert-banner" role="alert">
              {serverError}
            </div>
          )}

          <form onSubmit={handleSave} noValidate>
            <div className="teacher-form-grid">
              {/* Course Selector (for create mode with multiple courses) */}
              {!isEdit && availableCourses.length > 1 && (
                <div className="teacher-form-group">
                  <label htmlFor="qb-course-select" className="teacher-form-label">
                    Target Course Offering <span className="teacher-req">*</span>
                  </label>
                  <select
                    id="qb-course-select"
                    className={`teacher-form-input ${formErrors.courseId ? 'teacher-form-input--error' : ''}`}
                    value={selectedCourseId}
                    onChange={(e) => setSelectedCourseId(e.target.value)}
                  >
                    {availableCourses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} · {c.title}
                      </option>
                    ))}
                  </select>
                  {formErrors.courseId && (
                    <span className="teacher-form-error" role="alert">
                      {formErrors.courseId}
                    </span>
                  )}
                </div>
              )}

              {/* Type, Points, Difficulty Row */}
              <div className="teacher-form-row">
                <div className="teacher-form-group teacher-form-group--third">
                  <label htmlFor="qb-type-select" className="teacher-form-label">
                    Question Type <span className="teacher-req">*</span>
                  </label>
                  <select
                    id="qb-type-select"
                    className="teacher-form-input"
                    value={type}
                    onChange={(e) => setType(e.target.value as QuestionType)}
                  >
                    <option value={QuestionType.MCQ_SINGLE}>Single Choice (MCQ)</option>
                    <option value={QuestionType.MCQ_MULTI}>Multiple Select (MCQ)</option>
                    <option value={QuestionType.TRUE_FALSE}>True / False</option>
                    <option value={QuestionType.SHORT_ANSWER}>Short Answer</option>
                    <option value={QuestionType.ESSAY}>Essay / Rubric</option>
                  </select>
                </div>

                <div className="teacher-form-group teacher-form-group--third">
                  <label htmlFor="qb-points-input" className="teacher-form-label">
                    Default Points <span className="teacher-req">*</span>
                  </label>
                  <input
                    id="qb-points-input"
                    type="number"
                    min={0.5}
                    max={100}
                    step={0.5}
                    className={`teacher-form-input ${formErrors.points ? 'teacher-form-input--error' : ''}`}
                    value={defaultPoints}
                    onChange={(e) => setDefaultPoints(e.target.value)}
                  />
                  {formErrors.points && (
                    <span className="teacher-form-error" role="alert">
                      {formErrors.points}
                    </span>
                  )}
                </div>

                <div className="teacher-form-group teacher-form-group--third">
                  <label htmlFor="qb-difficulty-select" className="teacher-form-label">
                    Difficulty Level
                  </label>
                  <select
                    id="qb-difficulty-select"
                    className="teacher-form-input"
                    value={difficulty}
                    onChange={(e) => setDifficulty(e.target.value as QuestionDifficulty)}
                  >
                    <option value={QuestionDifficulty.EASY}>Easy</option>
                    <option value={QuestionDifficulty.MEDIUM}>Medium</option>
                    <option value={QuestionDifficulty.HARD}>Hard</option>
                  </select>
                </div>
              </div>

              {/* Question Prompt */}
              <div className="teacher-form-group">
                <label htmlFor="qb-prompt-input" className="teacher-form-label">
                  Question Prompt / Problem Description <span className="teacher-req">*</span>
                </label>
                <textarea
                  ref={promptInputRef}
                  id="qb-prompt-input"
                  rows={3}
                  className={`teacher-form-textarea ${formErrors.prompt ? 'teacher-form-input--error' : ''}`}
                  placeholder="Enter the problem statement or question prompt…"
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  maxLength={10000}
                />
                {formErrors.prompt && (
                  <span className="teacher-form-error" role="alert">
                    {formErrors.prompt}
                  </span>
                )}
              </div>

              {/* Question Image / Diagram Attachment */}
              <QuestionImageUploader
                courseId={selectedCourseId}
                image={image}
                questionBankItemId={item?.id}
                onChange={setImage}
                disabled={isSubmitting}
              />

              {/* ── Type 1: MCQ Single Choice ──────────────────────────────── */}
              {type === QuestionType.MCQ_SINGLE && (
                <div className="teacher-options-builder">
                  <div className="teacher-options-builder__header">
                    <strong>Answer Options (Select the correct option)</strong>
                    <button
                      type="button"
                      className="teacher-btn-action"
                      onClick={handleAddOption}
                    >
                      + Add Option
                    </button>
                  </div>
                  {formErrors.options && (
                    <div className="teacher-form-error" role="alert">
                      {formErrors.options}
                    </div>
                  )}
                  {formErrors.correctAnswer && (
                    <div className="teacher-form-error" role="alert">
                      {formErrors.correctAnswer}
                    </div>
                  )}

                  <div className="teacher-options-list">
                    {options.map((opt, idx) => {
                      const letter = String.fromCharCode(65 + idx);
                      const isCorrect = selectedSingleAnswer === opt.id;
                      return (
                        <div
                          key={opt.id}
                          className={`teacher-option-row ${isCorrect ? 'teacher-option-row--selected' : ''}`}
                        >
                          <label className="teacher-option-selector">
                            <input
                              type="radio"
                              name="qb-single-answer"
                              checked={isCorrect}
                              onChange={() => setSelectedSingleAnswer(opt.id)}
                            />
                            <span className="teacher-option-letter">{letter}</span>
                          </label>
                          <input
                            type="text"
                            className="teacher-form-input teacher-option-input"
                            placeholder={`Option ${letter} text…`}
                            value={opt.text}
                            onChange={(e) => handleOptionTextChange(idx, e.target.value)}
                          />
                          {options.length > 2 && (
                            <button
                              type="button"
                              className="teacher-btn-remove-option"
                              onClick={() => handleRemoveOption(idx)}
                              title="Delete option"
                            >
                              ✕
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* ── Type 2: MCQ Multiple Select ────────────────────────────── */}
              {type === QuestionType.MCQ_MULTI && (
                <div className="teacher-options-builder">
                  <div className="teacher-options-builder__header">
                    <strong>Answer Options (Check all correct choices)</strong>
                    <button
                      type="button"
                      className="teacher-btn-action"
                      onClick={handleAddOption}
                    >
                      + Add Option
                    </button>
                  </div>
                  {formErrors.options && (
                    <div className="teacher-form-error" role="alert">
                      {formErrors.options}
                    </div>
                  )}
                  {formErrors.correctAnswer && (
                    <div className="teacher-form-error" role="alert">
                      {formErrors.correctAnswer}
                    </div>
                  )}

                  <div className="teacher-options-list">
                    {options.map((opt, idx) => {
                      const letter = String.fromCharCode(65 + idx);
                      const isChecked = selectedMultiAnswers.includes(opt.id);
                      return (
                        <div
                          key={opt.id}
                          className={`teacher-option-row ${isChecked ? 'teacher-option-row--selected' : ''}`}
                        >
                          <label className="teacher-option-selector">
                            <input
                              type="checkbox"
                              name="qb-multi-answer"
                              checked={isChecked}
                              onChange={() => toggleMultiAnswer(opt.id)}
                            />
                            <span className="teacher-option-letter">{letter}</span>
                          </label>
                          <input
                            type="text"
                            className="teacher-form-input teacher-option-input"
                            placeholder={`Option ${letter} text…`}
                            value={opt.text}
                            onChange={(e) => handleOptionTextChange(idx, e.target.value)}
                          />
                          {options.length > 2 && (
                            <button
                              type="button"
                              className="teacher-btn-remove-option"
                              onClick={() => handleRemoveOption(idx)}
                              title="Delete option"
                            >
                              ✕
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* ── Type 3: True / False ───────────────────────────────────── */}
              {type === QuestionType.TRUE_FALSE && (
                <div className="teacher-form-group">
                  <label className="teacher-form-label">
                    Correct Answer Designation <span className="teacher-req">*</span>
                  </label>
                  <div className="teacher-tf-selector">
                    <label
                      className={`teacher-tf-btn ${selectedBoolAnswer === true ? 'teacher-tf-btn--selected' : ''}`}
                    >
                      <input
                        type="radio"
                        name="qb-tf-answer"
                        checked={selectedBoolAnswer === true}
                        onChange={() => setSelectedBoolAnswer(true)}
                      />
                      <span>✓ True</span>
                    </label>
                    <label
                      className={`teacher-tf-btn ${selectedBoolAnswer === false ? 'teacher-tf-btn--selected' : ''}`}
                    >
                      <input
                        type="radio"
                        name="qb-tf-answer"
                        checked={selectedBoolAnswer === false}
                        onChange={() => setSelectedBoolAnswer(false)}
                      />
                      <span>✗ False</span>
                    </label>
                  </div>
                </div>
              )}

              {/* ── Type 4: Short Answer ───────────────────────────────────── */}
              {type === QuestionType.SHORT_ANSWER && (
                <div className="teacher-form-group">
                  <label htmlFor="qb-short-answer" className="teacher-form-label">
                    Expected Keyword / Exact Answer Key <span className="teacher-req">*</span>
                  </label>
                  <input
                    id="qb-short-answer"
                    type="text"
                    className={`teacher-form-input ${formErrors.correctAnswer ? 'teacher-form-input--error' : ''}`}
                    placeholder="Enter the expected keyword or exact short answer phrase…"
                    value={textAnswer}
                    onChange={(e) => setTextAnswer(e.target.value)}
                  />
                  {formErrors.correctAnswer && (
                    <span className="teacher-form-error" role="alert">
                      {formErrors.correctAnswer}
                    </span>
                  )}
                  <small className="teacher-form-hint">
                    Student submissions will be verified against this answer key.
                  </small>
                </div>
              )}

              {/* ── Type 5: Essay / Rubric ─────────────────────────────────── */}
              {type === QuestionType.ESSAY && (
                <div className="teacher-form-group">
                  <label htmlFor="qb-essay-rubric" className="teacher-form-label">
                    Grading Guide &amp; Scoring Rubric <span className="teacher-req">*</span>
                  </label>
                  <textarea
                    id="qb-essay-rubric"
                    rows={4}
                    className={`teacher-form-textarea ${formErrors.correctAnswer ? 'teacher-form-input--error' : ''}`}
                    placeholder="Detail the scoring rubric, key points required, and point distribution for grading faculty…"
                    value={essayRubric}
                    onChange={(e) => setEssayRubric(e.target.value)}
                  />
                  {formErrors.correctAnswer && (
                    <span className="teacher-form-error" role="alert">
                      {formErrors.correctAnswer}
                    </span>
                  )}
                  <small className="teacher-form-hint">
                    Confidential evaluation rubric for faculty review during manual grading.
                  </small>
                </div>
              )}

              {/* Explanation / Solution Rationale */}
              <div className="teacher-form-group">
                <label htmlFor="qb-explanation" className="teacher-form-label">
                  Solution Rationale &amp; Explanatory Notes (Confidential)
                </label>
                <textarea
                  id="qb-explanation"
                  rows={2}
                  className="teacher-form-textarea"
                  placeholder="Optional explanatory notes for faculty reference…"
                  value={explanation}
                  onChange={(e) => setExplanation(e.target.value)}
                  maxLength={5000}
                />
              </div>

              {/* Tags Management */}
              <div className="teacher-form-group">
                <label htmlFor="qb-tags-input" className="teacher-form-label">
                  Categorization Tags (Comma-separated)
                </label>
                <input
                  id="qb-tags-input"
                  type="text"
                  className={`teacher-form-input ${formErrors.tags ? 'teacher-form-input--error' : ''}`}
                  placeholder="e.g. algorithms, trees, midterm, graph-theory"
                  value={rawTags}
                  onChange={(e) => setRawTags(e.target.value)}
                />
                {formErrors.tags && (
                  <span className="teacher-form-error" role="alert">
                    {formErrors.tags}
                  </span>
                )}
                <small className="teacher-form-hint">
                  Tags help categorize questions for search and fast assembly of future examination papers.
                </small>
              </div>
            </div>

            <div className="teacher-modal__footer" style={{ marginTop: '24px' }}>
              <button
                type="button"
                className="teacher-btn-secondary"
                onClick={onClose}
                disabled={isSubmitting}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="teacher-btn-primary"
                disabled={isSubmitting}
              >
                {isSubmitting
                  ? isEdit
                    ? 'Saving Changes…'
                    : 'Creating Question…'
                  : isEdit
                    ? 'Save Changes'
                    : 'Create Question'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
