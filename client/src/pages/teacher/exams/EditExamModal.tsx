import { useState, useEffect, useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ExamStatus,
  ExamType,
  ShowCorrectAnswers,
  type ExamDto,
  type UpdateExamDto,
  type ApiSuccess,
} from '@exam-system/shared';
import { apiClient } from '../../../lib/axios';
import {
  getExamErrorMessage,
  validateExamInput,
  type ExamFormErrors,
} from './teacherExams.utils';

interface EditExamModalProps {
  isOpen: boolean;
  exam: ExamDto | null;
  onClose: () => void;
  onSuccess: (updatedExam: Partial<ExamDto>) => void;
}

export function EditExamModal({
  isOpen,
  exam,
  onClose,
  onSuccess,
}: EditExamModalProps) {
  const queryClient = useQueryClient();
  const titleInputRef = useRef<HTMLInputElement>(null);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [instructions, setInstructions] = useState('');
  const [type, setType] = useState<ExamType>(ExamType.QUIZ);
  const [durationMinutes, setDurationMinutes] = useState<number | string>(60);
  const [passingMarks, setPassingMarks] = useState<number | string>('');
  const [availableFrom, setAvailableFrom] = useState('');
  const [availableTo, setAvailableTo] = useState('');
  const [showCorrectAnswers, setShowCorrectAnswers] = useState<ShowCorrectAnswers>(
    ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED,
  );
  const [shuffleQuestions, setShuffleQuestions] = useState(false);

  const [errors, setErrors] = useState<ExamFormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);

  const isDraft = exam?.status === ExamStatus.DRAFT;

  // Prepopulate form when opened with exam data
  useEffect(() => {
    if (isOpen && exam) {
      setTitle(exam.title);
      setDescription(exam.description ?? '');
      setInstructions(exam.instructions ?? '');
      setType(exam.type);
      setDurationMinutes(exam.durationMinutes);
      setPassingMarks(exam.passingMarks !== undefined ? exam.passingMarks : '');

      const toLocalIso = (isoStr?: string) => {
        if (!isoStr) return '';
        const d = new Date(isoStr);
        if (Number.isNaN(d.getTime())) return '';
        const offset = d.getTimezoneOffset() * 60000;
        return new Date(d.getTime() - offset).toISOString().slice(0, 16);
      };

      setAvailableFrom(toLocalIso(exam.availableFrom));
      setAvailableTo(toLocalIso(exam.availableTo));
      setShowCorrectAnswers(exam.showCorrectAnswers);
      setShuffleQuestions(exam.shuffleQuestions);
      setErrors({});
      setServerError(null);

      setTimeout(() => {
        titleInputRef.current?.focus();
      }, 50);
    }
  }, [isOpen, exam]);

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

  const updateMutation = useMutation({
    mutationFn: async (payload: UpdateExamDto) => {
      if (!exam) throw new Error('No examination selected');
      const { data } = await apiClient.patch<ApiSuccess<Partial<ExamDto>>>(
        `/exams/${exam.id}`,
        payload,
      );
      return data.data;
    },
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ['teacher', 'exams'] });
      if (exam) {
        void queryClient.invalidateQueries({ queryKey: ['teacher', 'exams', exam.id] });
      }
      onSuccess(updated);
      onClose();
    },
    onError: (err) => {
      setServerError(
        getExamErrorMessage(
          err,
          'Failed to update examination details. Only draft examinations can be edited.',
        ),
      );
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isDraft) return;
    setServerError(null);

    const fromDate = availableFrom ? new Date(availableFrom).toISOString() : '';
    const toDate = availableTo ? new Date(availableTo).toISOString() : '';

    const validation = validateExamInput({
      title,
      type,
      durationMinutes,
      passingMarks: passingMarks === '' ? undefined : passingMarks,
      availableFrom: fromDate,
      availableTo: toDate,
      isCreate: false,
    });

    if (!validation.isValid) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});
    updateMutation.mutate({
      title: title.trim(),
      description: description.trim() || undefined,
      instructions: instructions.trim() || undefined,
      type,
      durationMinutes: Number(durationMinutes),
      passingMarks: passingMarks === '' ? undefined : Number(passingMarks),
      availableFrom: fromDate,
      availableTo: toDate,
      showCorrectAnswers,
      shuffleQuestions,
    });
  };

  if (!isOpen || !exam) return null;

  return (
    <div
      className="teacher-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-exam-title"
    >
      <div className="teacher-modal teacher-modal--lg">
        <div className="teacher-modal__header">
          <div>
            <span className="teacher-modal__eyebrow">
              {exam.course?.code ?? 'Course'} · Section {exam.class?.sectionCode ?? 'A'}
            </span>
            <h2 id="edit-exam-title" className="teacher-modal__title">
              Edit Examination Settings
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

        <form onSubmit={handleSubmit} noValidate>
          <div className="teacher-modal__body">
            {serverError && (
              <div className="teacher-alert-banner" role="alert">
                {serverError}
              </div>
            )}

            {!isDraft ? (
              <div className="teacher-alert-banner" role="alert">
                This examination is currently in <strong>{exam.status}</strong> status.
                Only draft examinations can have their scheduling dates, instructions, or delivery parameters modified.
              </div>
            ) : (
              <div className="teacher-form-grid">
                {/* Exam Title */}
                <div className="teacher-form-group">
                  <label htmlFor="edit-exam-title-input" className="teacher-form-label">
                    Assessment Title <span className="teacher-req">*</span>
                  </label>
                  <input
                    ref={titleInputRef}
                    id="edit-exam-title-input"
                    type="text"
                    className={`teacher-form-input ${errors.title ? 'teacher-form-input--error' : ''}`}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    maxLength={150}
                    disabled={!isDraft}
                  />
                  {errors.title && (
                    <span className="teacher-form-error" role="alert">
                      {errors.title}
                    </span>
                  )}
                </div>

                {/* Assessment Type & Duration */}
                <div className="teacher-form-row">
                  <div className="teacher-form-group teacher-form-group--half">
                    <label htmlFor="edit-exam-type" className="teacher-form-label">
                      Assessment Type <span className="teacher-req">*</span>
                    </label>
                    <select
                      id="edit-exam-type"
                      className="teacher-form-input"
                      value={type}
                      onChange={(e) => setType(e.target.value as ExamType)}
                      disabled={!isDraft}
                    >
                      <option value={ExamType.QUIZ}>Quiz</option>
                      <option value={ExamType.MIDTERM}>Midterm Exam</option>
                      <option value={ExamType.FINAL}>Final Exam</option>
                      <option value={ExamType.PRACTICE}>Practice Assessment</option>
                    </select>
                  </div>

                  <div className="teacher-form-group teacher-form-group--half">
                    <label htmlFor="edit-exam-duration" className="teacher-form-label">
                      Duration (Minutes) <span className="teacher-req">*</span>
                    </label>
                    <input
                      id="edit-exam-duration"
                      type="number"
                      min={5}
                      max={360}
                      className={`teacher-form-input ${errors.durationMinutes ? 'teacher-form-input--error' : ''}`}
                      value={durationMinutes}
                      onChange={(e) => setDurationMinutes(e.target.value)}
                      disabled={!isDraft}
                    />
                    {errors.durationMinutes && (
                      <span className="teacher-form-error" role="alert">
                        {errors.durationMinutes}
                      </span>
                    )}
                    <small className="teacher-form-hint">Between 5 and 360 minutes.</small>
                  </div>
                </div>

                {/* Passing Marks */}
                <div className="teacher-form-group">
                  <label htmlFor="edit-exam-passing" className="teacher-form-label">
                    Passing Marks <small className="teacher-form-optional">(Optional)</small>
                  </label>
                  <input
                    id="edit-exam-passing"
                    type="number"
                    min={0}
                    step="0.5"
                    className={`teacher-form-input ${errors.passingMarks ? 'teacher-form-input--error' : ''}`}
                    placeholder="e.g. 50"
                    value={passingMarks}
                    onChange={(e) => setPassingMarks(e.target.value)}
                    disabled={!isDraft}
                  />
                  {errors.passingMarks && (
                    <span className="teacher-form-error" role="alert">
                      {errors.passingMarks}
                    </span>
                  )}
                  <small className="teacher-form-hint">
                    Current total marks: <strong>{exam.totalMarks}</strong> ({exam.questionCount ?? 0} questions)
                  </small>
                </div>

                {/* Availability Window */}
                <div className="teacher-form-row">
                  <div className="teacher-form-group teacher-form-group--half">
                    <label htmlFor="edit-exam-from" className="teacher-form-label">
                      Available From (Start) <span className="teacher-req">*</span>
                    </label>
                    <input
                      id="edit-exam-from"
                      type="datetime-local"
                      className={`teacher-form-input ${errors.availableFrom ? 'teacher-form-input--error' : ''}`}
                      value={availableFrom}
                      onChange={(e) => setAvailableFrom(e.target.value)}
                      disabled={!isDraft}
                    />
                    {errors.availableFrom && (
                      <span className="teacher-form-error" role="alert">
                        {errors.availableFrom}
                      </span>
                    )}
                  </div>

                  <div className="teacher-form-group teacher-form-group--half">
                    <label htmlFor="edit-exam-to" className="teacher-form-label">
                      Available To (Deadline) <span className="teacher-req">*</span>
                    </label>
                    <input
                      id="edit-exam-to"
                      type="datetime-local"
                      className={`teacher-form-input ${errors.availableTo ? 'teacher-form-input--error' : ''}`}
                      value={availableTo}
                      onChange={(e) => setAvailableTo(e.target.value)}
                      disabled={!isDraft}
                    />
                    {errors.availableTo && (
                      <span className="teacher-form-error" role="alert">
                        {errors.availableTo}
                      </span>
                    )}
                  </div>
                </div>

                {/* Delivery & Review Settings */}
                <div className="teacher-form-row">
                  <div className="teacher-form-group teacher-form-group--half">
                    <label htmlFor="edit-exam-answers" className="teacher-form-label">
                      Show Correct Answers Policy
                    </label>
                    <select
                      id="edit-exam-answers"
                      className="teacher-form-input"
                      value={showCorrectAnswers}
                      onChange={(e) =>
                        setShowCorrectAnswers(e.target.value as ShowCorrectAnswers)
                      }
                      disabled={!isDraft}
                    >
                      <option value={ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED}>
                        After Results Published (Recommended)
                      </option>
                      <option value={ShowCorrectAnswers.AFTER_SUBMISSION}>
                        Immediately After Submission
                      </option>
                      <option value={ShowCorrectAnswers.NEVER}>Never Show Key</option>
                    </select>
                  </div>

                  <div className="teacher-form-group teacher-form-group--half teacher-form-group--checkbox">
                    <label className="teacher-checkbox-label">
                      <input
                        type="checkbox"
                        checked={shuffleQuestions}
                        onChange={(e) => setShuffleQuestions(e.target.checked)}
                        disabled={!isDraft}
                      />
                      <span>Shuffle Question Order for Students</span>
                    </label>
                    <small className="teacher-form-hint">
                      Randomizes question sequences per student sitting.
                    </small>
                  </div>
                </div>

                {/* Description & Instructions */}
                <div className="teacher-form-group">
                  <label htmlFor="edit-exam-desc" className="teacher-form-label">
                    Syllabus / Scope Description <small className="teacher-form-optional">(Optional)</small>
                  </label>
                  <textarea
                    id="edit-exam-desc"
                    className="teacher-form-textarea"
                    rows={2}
                    placeholder="Brief description of chapters or modules assessed…"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    maxLength={2000}
                    disabled={!isDraft}
                  />
                </div>

                <div className="teacher-form-group">
                  <label htmlFor="edit-exam-instr" className="teacher-form-label">
                    Student Instructions <small className="teacher-form-optional">(Optional)</small>
                  </label>
                  <textarea
                    id="edit-exam-instr"
                    className="teacher-form-textarea"
                    rows={2}
                    placeholder="Special instructions (e.g. materials permitted, submission protocol)…"
                    value={instructions}
                    onChange={(e) => setInstructions(e.target.value)}
                    maxLength={5000}
                    disabled={!isDraft}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="teacher-modal__footer">
            <span className="teacher-modal__footer-meta">
              Editing examination · Status: <strong>{exam.status}</strong>
            </span>
            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                type="button"
                className="teacher-btn-secondary"
                onClick={onClose}
                disabled={updateMutation.isPending}
              >
                Close
              </button>
              {isDraft && (
                <button
                  type="submit"
                  className="teacher-btn-primary"
                  disabled={updateMutation.isPending}
                >
                  {updateMutation.isPending ? 'Saving…' : 'Save Changes'}
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

