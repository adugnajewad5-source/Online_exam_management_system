import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ExamStatus,
  QuestionDifficulty,
  QuestionType,
  type ApiSuccess,
  type QuestionDto,
  type QuestionOptionDto,
  type CreateQuestionDto,
  type UpdateQuestionDto,
  type ExamDto,
} from '@exam-system/shared';
import { apiClient } from '../../../lib/axios';
import { ContentState } from '../../../components/ui/ContentState';
import {
  getExamErrorMessage,
  getExamStatusBadgeClass,
  getExamStatusLabel,
  getQuestionDifficultyBadge,
  getQuestionTypeLabel,
  validateQuestionInput,
  isQuestionAlreadyLinked,
  type ExamDetailDto,
  type QuestionFormErrors,
} from './teacherExams.utils';
import { ImportQuestionBankModal } from './ImportQuestionBankModal';
import { ExportQuestionModal } from './ExportQuestionModal';

interface QuestionManagerModalProps {
  isOpen: boolean;
  exam: ExamDto | null;
  onClose: () => void;
}

export function QuestionManagerModal({
  isOpen,
  exam,
  onClose,
}: QuestionManagerModalProps) {
  const queryClient = useQueryClient();
  const examId = exam?.id;

  // Question Editor state
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingQuestion, setEditingQuestion] = useState<QuestionDto | null>(null);

  // Question Bank Import/Export modal states
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [selectedQuestionForExport, setSelectedQuestionForExport] = useState<QuestionDto | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const showSuccess = (msg: string) => {
    setSuccessMessage(msg);
    setTimeout(() => {
      setSuccessMessage((curr) => (curr === msg ? null : curr));
    }, 6000);
  };

  // Form fields
  const [type, setType] = useState<QuestionType>(QuestionType.MCQ_SINGLE);
  const [prompt, setPrompt] = useState('');
  const [points, setPoints] = useState<number | string>(1);
  const [difficulty, setDifficulty] = useState<QuestionDifficulty>(QuestionDifficulty.MEDIUM);
  const [explanation, setExplanation] = useState('');

  // Options state for MCQs
  const [options, setOptions] = useState<QuestionOptionDto[]>([
    { id: 'opt-1', text: '' },
    { id: 'opt-2', text: '' },
    { id: 'opt-3', text: '' },
    { id: 'opt-4', text: '' },
  ]);

  // Answer states
  const [selectedSingleAnswer, setSelectedSingleAnswer] = useState<string>('opt-1');
  const [selectedMultiAnswers, setSelectedMultiAnswers] = useState<string[]>(['opt-1']);
  const [selectedBoolAnswer, setSelectedBoolAnswer] = useState<boolean>(true);
  const [textAnswer, setTextAnswer] = useState<string>('');
  const [essayRubric, setEssayRubric] = useState<string>('');

  const [formErrors, setFormErrors] = useState<QuestionFormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);

  // Fetch full exam details with questions
  const examDetailQuery = useQuery({
    queryKey: ['teacher', 'exams', examId],
    queryFn: async () => {
      if (!examId) return null;
      const { data } = await apiClient.get<ApiSuccess<ExamDetailDto>>(
        `/exams/${examId}`,
      );
      return data.data;
    },
    enabled: Boolean(isOpen && examId),
  });

  const detailedExam = examDetailQuery.data;
  const questions: QuestionDto[] = detailedExam?.questions ?? [];
  const currentTotalMarks = detailedExam?.totalMarks ?? exam?.totalMarks ?? 0;
  const isDraft = (detailedExam?.status ?? exam?.status) === ExamStatus.DRAFT;

  // Keyboard accessibility: Escape to close
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        if (isEditorOpen) {
          setIsEditorOpen(false);
          setEditingQuestion(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isEditorOpen, onClose]);

  // Reset editor when modal is opened
  useEffect(() => {
    if (isOpen) {
      setIsEditorOpen(false);
      setEditingQuestion(null);
      setIsImportModalOpen(false);
      setSelectedQuestionForExport(null);
      setServerError(null);
      setSuccessMessage(null);
    }
  }, [isOpen, examId]);

  // Open editor in Create mode
  const handleOpenCreate = () => {
    setEditingQuestion(null);
    setType(QuestionType.MCQ_SINGLE);
    setPrompt('');
    setPoints(1);
    setDifficulty(QuestionDifficulty.MEDIUM);
    setExplanation('');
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
    setFormErrors({});
    setServerError(null);
    setIsEditorOpen(true);
  };

  // Open editor in Edit mode
  const handleOpenEdit = (q: QuestionDto) => {
    setEditingQuestion(q);
    setType(q.type);
    setPrompt(q.prompt);
    setPoints(q.points);
    setDifficulty(q.difficulty);
    setExplanation(q.explanation ?? '');

    if (q.options && q.options.length > 0) {
      setOptions(q.options.map((o) => ({ id: o.id, text: o.text })));
    } else {
      setOptions([
        { id: 'opt-1', text: '' },
        { id: 'opt-2', text: '' },
      ]);
    }

    if (q.type === QuestionType.MCQ_SINGLE) {
      setSelectedSingleAnswer(typeof q.correctAnswer === 'string' ? q.correctAnswer : 'opt-1');
    } else if (q.type === QuestionType.MCQ_MULTI) {
      setSelectedMultiAnswers(Array.isArray(q.correctAnswer) ? (q.correctAnswer as string[]) : []);
    } else if (q.type === QuestionType.TRUE_FALSE) {
      setSelectedBoolAnswer(typeof q.correctAnswer === 'boolean' ? q.correctAnswer : true);
    } else if (q.type === QuestionType.SHORT_ANSWER) {
      setTextAnswer(typeof q.correctAnswer === 'string' ? q.correctAnswer : '');
    } else if (q.type === QuestionType.ESSAY) {
      setEssayRubric(typeof q.correctAnswer === 'string' ? q.correctAnswer : '');
    }

    setFormErrors({});
    setServerError(null);
    setIsEditorOpen(true);
  };

  // Add question mutation
  const addQuestionMutation = useMutation({
    mutationFn: async (payload: CreateQuestionDto) => {
      if (!examId) throw new Error('No examination selected');
      const { data } = await apiClient.post<ApiSuccess<QuestionDto>>(
        `/exams/${examId}/questions`,
        payload,
      );
      return data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['teacher', 'exams', examId] });
      void queryClient.invalidateQueries({ queryKey: ['teacher', 'exams'] });
      setIsEditorOpen(false);
      setEditingQuestion(null);
    },
    onError: (err) => {
      setServerError(getExamErrorMessage(err, 'Failed to add question to examination.'));
    },
  });

  // Edit question mutation (submits full validated state)
  const editQuestionMutation = useMutation({
    mutationFn: async (payload: UpdateQuestionDto) => {
      if (!examId || !editingQuestion) throw new Error('No question selected');
      const { data } = await apiClient.patch<ApiSuccess<QuestionDto>>(
        `/exams/${examId}/questions/${editingQuestion.id}`,
        payload,
      );
      return data.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['teacher', 'exams', examId] });
      void queryClient.invalidateQueries({ queryKey: ['teacher', 'exams'] });
      setIsEditorOpen(false);
      setEditingQuestion(null);
    },
    onError: (err) => {
      setServerError(getExamErrorMessage(err, 'Failed to update question.'));
    },
  });

  // Delete question mutation
  const deleteQuestionMutation = useMutation({
    mutationFn: async (questionId: string) => {
      if (!examId) throw new Error('No examination selected');
      await apiClient.delete(`/exams/${examId}/questions/${questionId}`);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['teacher', 'exams', examId] });
      void queryClient.invalidateQueries({ queryKey: ['teacher', 'exams'] });
    },
    onError: (err) => {
      setServerError(getExamErrorMessage(err, 'Failed to delete question.'));
    },
  });

  // Option modification helpers
  const handleAddOption = () => {
    const nextNum = options.length + 1;
    const newId = `opt-${Date.now().toString(36)}-${nextNum}`;
    setOptions([...options, { id: newId, text: '' }]);
  };

  const handleRemoveOption = (index: number) => {
    if (options.length <= 2) return;
    const removedId = options[index]?.id;
    const updated = options.filter((_, i) => i !== index);
    setOptions(updated);

    // If removed option was selected answer, reset to first remaining
    if (selectedSingleAnswer === removedId && updated[0]) {
      setSelectedSingleAnswer(updated[0].id);
    }
    if (selectedMultiAnswers.includes(removedId ?? '')) {
      setSelectedMultiAnswers(selectedMultiAnswers.filter((id) => id !== removedId));
    }
  };

  const handleOptionTextChange = (index: number, text: string) => {
    const updated = [...options];
    if (updated[index]) {
      updated[index] = { ...updated[index], text };
      setOptions(updated);
    }
  };

  const handleToggleMultiAnswer = (optionId: string) => {
    if (selectedMultiAnswers.includes(optionId)) {
      setSelectedMultiAnswers(selectedMultiAnswers.filter((id) => id !== optionId));
    } else {
      setSelectedMultiAnswers([...selectedMultiAnswers, optionId]);
    }
  };

  // Submit question form
  const handleSaveQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isDraft) return;
    setServerError(null);

    let resolvedCorrectAnswer: unknown = null;
    let resolvedOptions: QuestionOptionDto[] | undefined = undefined;

    if (type === QuestionType.MCQ_SINGLE) {
      resolvedOptions = options.map((o) => ({ id: o.id, text: o.text.trim() }));
      resolvedCorrectAnswer = selectedSingleAnswer;
    } else if (type === QuestionType.MCQ_MULTI) {
      resolvedOptions = options.map((o) => ({ id: o.id, text: o.text.trim() }));
      resolvedCorrectAnswer = selectedMultiAnswers;
    } else if (type === QuestionType.TRUE_FALSE) {
      resolvedCorrectAnswer = selectedBoolAnswer;
    } else if (type === QuestionType.SHORT_ANSWER) {
      resolvedCorrectAnswer = textAnswer.trim();
    } else if (type === QuestionType.ESSAY) {
      resolvedCorrectAnswer = essayRubric.trim();
    }

    const validation = validateQuestionInput({
      type,
      prompt: prompt.trim(),
      options: resolvedOptions,
      correctAnswer: resolvedCorrectAnswer,
      points: Number(points),
      difficulty,
      explanation: explanation.trim() || undefined,
    });

    if (!validation.isValid) {
      setFormErrors(validation.errors);
      return;
    }

    setFormErrors({});

    if (editingQuestion) {
      editQuestionMutation.mutate({
        type,
        prompt: prompt.trim(),
        options: resolvedOptions,
        correctAnswer: resolvedCorrectAnswer,
        points: Number(points),
        difficulty,
        explanation: explanation.trim() || undefined,
      });
    } else {
      addQuestionMutation.mutate({
        type,
        prompt: prompt.trim(),
        options: resolvedOptions,
        correctAnswer: resolvedCorrectAnswer,
        points: Number(points),
        difficulty,
        explanation: explanation.trim() || undefined,
      });
    }
  };

  if (!isOpen || !exam) return null;

  return (
    <div
      className="teacher-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="question-manager-title"
    >
      <div className="teacher-modal teacher-modal--lg teacher-modal--question-manager">
        {/* Modal Header */}
        <div className="teacher-modal__header">
          <div>
            <div className="teacher-modal__eyebrow">
              {exam.course?.code ?? 'Course'} · Section {exam.class?.sectionCode ?? 'A'} · {exam.title}
            </div>
            <h2 id="question-manager-title" className="teacher-modal__title">
              Assessment Question Bank
            </h2>
          </div>
          <button
            type="button"
            className="teacher-modal__close-btn"
            onClick={onClose}
            aria-label="Close question manager"
          >
            ✕
          </button>
        </div>

        {/* Modal Body */}
        <div className="teacher-modal__body">
          {/* Exam Summary Banner */}
          <div className="teacher-exam-summary-bar">
            <div className="teacher-exam-summary-bar__item">
              <span>Status</span>
              <span className={getExamStatusBadgeClass(detailedExam?.status ?? exam.status)}>
                <span className="status-dot" aria-hidden="true" />
                {getExamStatusLabel(detailedExam?.status ?? exam.status)}
              </span>
            </div>
            <div className="teacher-exam-summary-bar__item">
              <span>Questions</span>
              <strong>{questions.length} item{questions.length === 1 ? '' : 's'}</strong>
            </div>
            <div className="teacher-exam-summary-bar__item">
              <span>Total Marks</span>
              <strong>{currentTotalMarks} marks</strong>
            </div>
            <div className="teacher-exam-summary-bar__item">
              <span>Passing Marks</span>
              <strong>{exam.passingMarks ? `${exam.passingMarks} marks` : 'None specified'}</strong>
            </div>
          </div>

          {successMessage && (
            <div className="teacher-success-banner" role="status" style={{ marginBottom: 16 }}>
              <span>✓</span> {successMessage}
            </div>
          )}

          {serverError && (
            <div className="teacher-alert-banner" role="alert">
              {serverError}
            </div>
          )}

          {!isDraft && (
            <div className="teacher-alert-banner" role="alert" style={{ background: '#f8fafc', borderColor: '#cbd5e1', color: '#334155' }}>
              🔒 <strong>Question Bank Locked:</strong> This examination is currently in <code>{detailedExam?.status ?? exam.status}</code> status. Questions cannot be added, modified, or deleted once an examination has been scheduled.
            </div>
          )}

          {/* Question Editor Section (Add / Edit) */}
          {isEditorOpen ? (
            <div className="teacher-question-editor-card">
              <div className="teacher-question-editor-card__header">
                <h3>
                  {editingQuestion
                    ? `Edit Question #${editingQuestion.order}`
                    : `Add Question #${questions.length + 1}`}
                </h3>
                <button
                  type="button"
                  className="teacher-btn-secondary"
                  onClick={() => setIsEditorOpen(false)}
                >
                  Cancel
                </button>
              </div>

              <form onSubmit={handleSaveQuestion} noValidate>
                <div className="teacher-form-grid">
                  {/* Type, Points, Difficulty */}
                  <div className="teacher-form-row">
                    <div className="teacher-form-group teacher-form-group--third">
                      <label htmlFor="q-type" className="teacher-form-label">
                        Question Type <span className="teacher-req">*</span>
                      </label>
                      <select
                        id="q-type"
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
                      <label htmlFor="q-points" className="teacher-form-label">
                        Allocated Points <span className="teacher-req">*</span>
                      </label>
                      <input
                        id="q-points"
                        type="number"
                        min={0.5}
                        step="0.5"
                        className={`teacher-form-input ${formErrors.points ? 'teacher-form-input--error' : ''}`}
                        value={points}
                        onChange={(e) => setPoints(e.target.value)}
                      />
                      {formErrors.points && (
                        <span className="teacher-form-error" role="alert">
                          {formErrors.points}
                        </span>
                      )}
                    </div>

                    <div className="teacher-form-group teacher-form-group--third">
                      <label htmlFor="q-difficulty" className="teacher-form-label">
                        Difficulty Level
                      </label>
                      <select
                        id="q-difficulty"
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
                    <label htmlFor="q-prompt" className="teacher-form-label">
                      Question Prompt / Problem Description <span className="teacher-req">*</span>
                    </label>
                    <textarea
                      id="q-prompt"
                      className={`teacher-form-textarea ${formErrors.prompt ? 'teacher-form-input--error' : ''}`}
                      rows={3}
                      placeholder="Type the question prompt here…"
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value)}
                    />
                    {formErrors.prompt && (
                      <span className="teacher-form-error" role="alert">
                        {formErrors.prompt}
                      </span>
                    )}
                  </div>

                  {/* ── Type 1: MCQ Single Choice ────────────────────────────── */}
                  {type === QuestionType.MCQ_SINGLE && (
                    <div className="teacher-options-builder">
                      <div className="teacher-options-builder__header">
                        <strong>Answer Options (Select the correct choice)</strong>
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
                                  name="mcq-single-answer"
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

                  {/* ── Type 2: MCQ Multi Select ─────────────────────────────── */}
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
                          const isCorrect = selectedMultiAnswers.includes(opt.id);
                          return (
                            <div
                              key={opt.id}
                              className={`teacher-option-row ${isCorrect ? 'teacher-option-row--selected' : ''}`}
                            >
                              <label className="teacher-option-selector">
                                <input
                                  type="checkbox"
                                  checked={isCorrect}
                                  onChange={() => handleToggleMultiAnswer(opt.id)}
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

                  {/* ── Type 3: True / False ─────────────────────────────────── */}
                  {type === QuestionType.TRUE_FALSE && (
                    <div className="teacher-tf-builder">
                      <label className="teacher-form-label">
                        Designate Correct Statement Truth Value <span className="teacher-req">*</span>
                      </label>
                      <div className="teacher-tf-toggle-group">
                        <label className={`teacher-tf-card ${selectedBoolAnswer === true ? 'teacher-tf-card--selected' : ''}`}>
                          <input
                            type="radio"
                            name="tf-answer"
                            checked={selectedBoolAnswer === true}
                            onChange={() => setSelectedBoolAnswer(true)}
                          />
                          <div>
                            <strong>True</strong>
                            <small>Statement is accurate</small>
                          </div>
                        </label>
                        <label className={`teacher-tf-card ${selectedBoolAnswer === false ? 'teacher-tf-card--selected' : ''}`}>
                          <input
                            type="radio"
                            name="tf-answer"
                            checked={selectedBoolAnswer === false}
                            onChange={() => setSelectedBoolAnswer(false)}
                          />
                          <div>
                            <strong>False</strong>
                            <small>Statement is inaccurate</small>
                          </div>
                        </label>
                      </div>
                    </div>
                  )}

                  {/* ── Type 4: Short Answer ─────────────────────────────────── */}
                  {type === QuestionType.SHORT_ANSWER && (
                    <div className="teacher-form-group">
                      <label htmlFor="q-short-answer" className="teacher-form-label">
                        Expected Answer / Grading Keyword Key <span className="teacher-req">*</span>
                      </label>
                      <input
                        id="q-short-answer"
                        type="text"
                        className={`teacher-form-input ${formErrors.correctAnswer ? 'teacher-form-input--error' : ''}`}
                        placeholder="e.g. Polymorphism"
                        value={textAnswer}
                        onChange={(e) => setTextAnswer(e.target.value)}
                      />
                      {formErrors.correctAnswer && (
                        <span className="teacher-form-error" role="alert">
                          {formErrors.correctAnswer}
                        </span>
                      )}
                      <small className="teacher-form-hint">
                        Faculty grading key used for reference or automatic matching.
                      </small>
                    </div>
                  )}

                  {/* ── Type 5: Essay / Rubric ───────────────────────────────── */}
                  {type === QuestionType.ESSAY && (
                    <div className="teacher-form-group">
                      <label htmlFor="q-essay-rubric" className="teacher-form-label">
                        Evaluation Rubric &amp; Grading Guide <span className="teacher-req">*</span>
                      </label>
                      <textarea
                        id="q-essay-rubric"
                        className={`teacher-form-textarea ${formErrors.correctAnswer ? 'teacher-form-input--error' : ''}`}
                        rows={3}
                        placeholder="Key assessment criteria, concepts required for full marks, reference guidelines…"
                        value={essayRubric}
                        onChange={(e) => setEssayRubric(e.target.value)}
                      />
                      {formErrors.correctAnswer && (
                        <span className="teacher-form-error" role="alert">
                          {formErrors.correctAnswer}
                        </span>
                      )}
                      <small className="teacher-form-hint">
                        Guidelines used by evaluators when reviewing student essay submissions.
                      </small>
                    </div>
                  )}

                  {/* Rationale / Explanation */}
                  <div className="teacher-form-group">
                    <label htmlFor="q-explanation" className="teacher-form-label">
                      Answer Rationale &amp; Student Feedback <small className="teacher-form-optional">(Optional)</small>
                    </label>
                    <textarea
                      id="q-explanation"
                      className="teacher-form-textarea"
                      rows={2}
                      placeholder="Explanation displayed to students once answer keys are officially released…"
                      value={explanation}
                      onChange={(e) => setExplanation(e.target.value)}
                    />
                  </div>
                </div>

                <div className="teacher-question-editor-card__footer">
                  <button
                    type="button"
                    className="teacher-btn-secondary"
                    onClick={() => setIsEditorOpen(false)}
                    disabled={addQuestionMutation.isPending || editQuestionMutation.isPending}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="teacher-btn-primary"
                    disabled={addQuestionMutation.isPending || editQuestionMutation.isPending}
                  >
                    {addQuestionMutation.isPending || editQuestionMutation.isPending
                      ? 'Saving Question…'
                      : editingQuestion
                        ? 'Update Question'
                        : 'Save Question to Bank'}
                  </button>
                </div>
              </form>
            </div>
          ) : (
            <div className="teacher-questions-toolbar">
              <strong>Assessment Questions ({questions.length} item{questions.length === 1 ? '' : 's'})</strong>
              {isDraft && (
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="teacher-btn-secondary"
                    onClick={() => setIsImportModalOpen(true)}
                    aria-label="Import questions from Question Bank"
                  >
                    📥 Import from Bank
                  </button>
                  <button
                    type="button"
                    className="teacher-btn-primary"
                    onClick={handleOpenCreate}
                  >
                    + Add Question
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Question List */}
          {examDetailQuery.isPending && (
            <ContentState
              kind="loading"
              title="Loading examination questions"
              message="Retrieving questions, allocated points, and answer keys."
            />
          )}

          {examDetailQuery.isError && (
            <ContentState
              kind="error"
              title="Could not load questions"
              message={getExamErrorMessage(examDetailQuery.error, 'Unable to retrieve questions.')}
              onRetry={() => void examDetailQuery.refetch()}
              actionLabel="Retry"
            />
          )}

          {examDetailQuery.isSuccess && questions.length === 0 && !isEditorOpen && (
            <ContentState
              kind="empty"
              title="No questions in this assessment yet"
              message="Build your examination by adding questions across any of the five supported question formats: Single Choice MCQ, Multiple Select MCQ, True/False, Short Answer, or Essay with Rubric."
            />
          )}

          {examDetailQuery.isSuccess && questions.length > 0 && (
            <div className="teacher-question-list" role="list" aria-label="Assessment questions">
              {questions.map((q) => {
                const diffBadge = getQuestionDifficultyBadge(q.difficulty);
                const isLinked = isQuestionAlreadyLinked(q);

                return (
                  <article key={q.id} className="teacher-question-card" role="listitem">
                    <div className="teacher-question-card__header">
                      <div className="teacher-question-card__meta">
                        <span className="teacher-question-number">Question #{q.order}</span>
                        <span className="teacher-question-type-badge">
                          {getQuestionTypeLabel(q.type)}
                        </span>
                        <span className={`teacher-difficulty-badge ${diffBadge.className}`}>
                          {diffBadge.label}
                        </span>
                        <span className="teacher-points-badge">{q.points} pt{q.points === 1 ? '' : 's'}</span>
                        {isLinked && (
                          <span className="teacher-bank-linked-badge" title="Linked to Question Bank">
                            🏛️ In Question Bank
                          </span>
                        )}
                      </div>

                      <div className="teacher-question-card__actions">
                        {!isLinked && (
                          <button
                            type="button"
                            className="teacher-btn-action"
                            onClick={() => setSelectedQuestionForExport(q)}
                            disabled={deleteQuestionMutation.isPending}
                            aria-label={`Export Question ${q.order} to Question Bank`}
                          >
                            📤 Export
                          </button>
                        )}
                        {isDraft && (
                          <>
                            <button
                              type="button"
                              className="teacher-btn-action"
                              onClick={() => handleOpenEdit(q)}
                              disabled={deleteQuestionMutation.isPending}
                              aria-label={`Edit Question ${q.order}`}
                            >
                              ✏️ Edit
                            </button>
                            <button
                              type="button"
                              className="teacher-btn-action teacher-btn-action--danger"
                              onClick={() => deleteQuestionMutation.mutate(q.id)}
                              disabled={deleteQuestionMutation.isPending}
                              aria-label={`Delete Question ${q.order}`}
                            >
                              🗑️ Delete
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="teacher-question-card__prompt">
                      <p>{q.prompt}</p>
                      {q.image && q.image.url && (
                        <div style={{ marginTop: '8px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <img
                            src={q.image.url}
                            alt={q.image.altText || 'Question diagram'}
                            style={{
                              maxWidth: '120px',
                              maxHeight: '70px',
                              objectFit: 'contain',
                              borderRadius: '4px',
                              border: '1px solid #cbd5e1',
                            }}
                          />
                          <span style={{ fontSize: '0.75rem', color: '#64748b' }}>
                            {q.image.filename || 'Diagram attached'}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Question Answer Summary (Faculty view) */}
                    {q.options && q.options.length > 0 && (
                      <div className="teacher-question-card__options">
                        <small className="teacher-options-summary-label">Options &amp; Key:</small>
                        <div className="teacher-options-summary-grid">
                          {q.options.map((opt, i) => {
                            const letter = String.fromCharCode(65 + i);
                            const isCorrect =
                              q.type === QuestionType.MCQ_SINGLE
                                ? q.correctAnswer === opt.id
                                : Array.isArray(q.correctAnswer)
                                  ? q.correctAnswer.includes(opt.id)
                                  : false;
                            return (
                              <div
                                key={opt.id}
                                className={`teacher-option-summary-item ${isCorrect ? 'teacher-option-summary-item--correct' : ''}`}
                              >
                                <strong>{letter}.</strong> {opt.text}
                                {isCorrect && <span className="teacher-correct-tag">✓ Key</span>}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {q.type === QuestionType.TRUE_FALSE && (
                      <div className="teacher-question-card__key-preview">
                        <strong>Correct Answer:</strong>{' '}
                        <span className="teacher-correct-tag">
                          {q.correctAnswer === true ? 'True' : 'False'}
                        </span>
                      </div>
                    )}

                    {q.type === QuestionType.SHORT_ANSWER && (
                      <div className="teacher-question-card__key-preview">
                        <strong>Expected Key:</strong>{' '}
                        <code>{String(q.correctAnswer)}</code>
                      </div>
                    )}

                    {q.type === QuestionType.ESSAY && (
                      <div className="teacher-question-card__key-preview">
                        <strong>Evaluation Rubric:</strong>
                        <p className="teacher-rubric-text">{String(q.correctAnswer)}</p>
                      </div>
                    )}

                    {q.explanation && (
                      <div className="teacher-question-card__explanation">
                        <small>Feedback &amp; Rationale:</small>
                        <p>{q.explanation}</p>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="teacher-modal__footer">
          <span className="teacher-modal__footer-meta">
            {questions.length} question{questions.length === 1 ? '' : 's'} · Total Marks:{' '}
            <strong>{currentTotalMarks}</strong>
          </span>
          <button
            type="button"
            className="teacher-btn-secondary"
            onClick={onClose}
          >
            Close Question Manager
          </button>
        </div>
      </div>

      {/* Question Bank Import Modal */}
      <ImportQuestionBankModal
        isOpen={isImportModalOpen}
        exam={detailedExam ?? exam}
        existingQuestions={questions}
        onClose={() => setIsImportModalOpen(false)}
        onSuccess={(importedCount, addedPoints) => {
          showSuccess(
            `Successfully imported ${importedCount} question${
              importedCount === 1 ? '' : 's'
            } (+${addedPoints} marks) from Question Bank.`,
          );
        }}
      />

      {/* Question Bank Export Modal */}
      <ExportQuestionModal
        isOpen={Boolean(selectedQuestionForExport)}
        exam={detailedExam ?? exam}
        question={selectedQuestionForExport}
        onClose={() => setSelectedQuestionForExport(null)}
        onSuccess={() => {
          showSuccess(
            `Question #${selectedQuestionForExport?.order ?? ''} exported to Question Bank successfully.`,
          );
        }}
      />
    </div>
  );
}

