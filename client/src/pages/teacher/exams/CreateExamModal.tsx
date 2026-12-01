import { useState, useEffect, useRef, useMemo } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ExamType,
  ShowCorrectAnswers,
  type ClassDto,
  type CreateExamDto,
  type ExamDto,
  type ApiSuccess,
} from '@exam-system/shared';
import { apiClient } from '../../../lib/axios';
import {
  getExamErrorMessage,
  validateExamInput,
  type ExamFormErrors,
} from './teacherExams.utils';

interface CreateExamModalProps {
  isOpen: boolean;
  assignedClasses: ClassDto[];
  onClose: () => void;
  onSuccess: (exam: ExamDto) => void;
}

export function CreateExamModal({
  isOpen,
  assignedClasses,
  onClose,
  onSuccess,
}: CreateExamModalProps) {
  const queryClient = useQueryClient();
  const titleInputRef = useRef<HTMLInputElement>(null);

  // Active class sections only
  const activeClasses = useMemo(
    () => assignedClasses.filter((c) => c.status === 'active'),
    [assignedClasses],
  );

  const [classId, setClassId] = useState('');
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

  // Reset form when opened
  useEffect(() => {
    if (isOpen) {
      setClassId(activeClasses[0]?.id ?? '');
      setTitle('');
      setDescription('');
      setInstructions('');
      setType(ExamType.QUIZ);
      setDurationMinutes(60);
      setPassingMarks('');

      // Default start time: tomorrow at 09:00 local time
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      tomorrow.setHours(9, 0, 0, 0);
      const toLocalIso = (d: Date) => {
        const offset = d.getTimezoneOffset() * 60000;
        return new Date(d.getTime() - offset).toISOString().slice(0, 16);
      };

      const defaultStart = toLocalIso(tomorrow);
      const tomorrowEnd = new Date(tomorrow);
      tomorrowEnd.setHours(17, 0, 0, 0);
      const defaultEnd = toLocalIso(tomorrowEnd);

      setAvailableFrom(defaultStart);
      setAvailableTo(defaultEnd);
      setShowCorrectAnswers(ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED);
      setShuffleQuestions(false);
      setErrors({});
      setServerError(null);

      setTimeout(() => {
        titleInputRef.current?.focus();
      }, 50);
    }
  }, [isOpen, activeClasses]);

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

  const createMutation = useMutation({
    mutationFn: async (payload: CreateExamDto) => {
      const { data } = await apiClient.post<ApiSuccess<ExamDto>>('/exams', payload);
      return data.data;
    },
    onSuccess: (createdExam) => {
      void queryClient.invalidateQueries({ queryKey: ['teacher', 'exams'] });
      onSuccess(createdExam);
      onClose();
    },
    onError: (err) => {
      setServerError(getExamErrorMessage(err, 'Failed to create examination draft.'));
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setServerError(null);

    const fromDate = availableFrom ? new Date(availableFrom).toISOString() : '';
    const toDate = availableTo ? new Date(availableTo).toISOString() : '';

    const validation = validateExamInput({
      classId,
      title,
      type,
      durationMinutes,
      passingMarks: passingMarks === '' ? undefined : passingMarks,
      availableFrom: fromDate,
      availableTo: toDate,
      isCreate: true,
    });

    if (!validation.isValid) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});
    createMutation.mutate({
      classId,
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

  if (!isOpen) return null;

  return (
    <div
      className="teacher-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-exam-title"
    >
      <div className="teacher-modal teacher-modal--lg">
        <div className="teacher-modal__header">
          <div>
            <span className="teacher-modal__eyebrow">Faculty Examination Workspace</span>
            <h2 id="create-exam-title" className="teacher-modal__title">
              Create New Examination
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

            {activeClasses.length === 0 ? (
              <div className="teacher-alert-banner" role="alert">
                You do not currently have any active class sections assigned. Please consult with the academic administrator before drafting an examination.
              </div>
            ) : (
              <div className="teacher-form-grid">
                {/* Class Section Selector */}
                <div className="teacher-form-group">
                  <label htmlFor="create-exam-class" className="teacher-form-label">
                    Assigned Class Section <span className="teacher-req">*</span>
                  </label>
                  <select
                    id="create-exam-class"
                    className={`teacher-form-input ${errors.classId ? 'teacher-form-input--error' : ''}`}
                    value={classId}
                    onChange={(e) => setClassId(e.target.value)}
                  >
                    {activeClasses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.course?.code ?? 'Course'} · Section {c.sectionCode} ({c.course?.title ?? 'Class'}) — {c.term?.name ?? c.term?.code ?? 'Active Term'}
                      </option>
                    ))}
                  </select>
                  {errors.classId && (
                    <span className="teacher-form-error" role="alert">
                      {errors.classId}
                    </span>
                  )}
                  <small className="teacher-form-hint">
                    Course code, department, and academic term will be tied directly to this section.
                  </small>
                </div>

                {/* Exam Title */}
                <div className="teacher-form-group">
                  <label htmlFor="create-exam-title-input" className="teacher-form-label">
                    Assessment Title <span className="teacher-req">*</span>
                  </label>
                  <input
                    ref={titleInputRef}
                    id="create-exam-title-input"
                    type="text"
                    className={`teacher-form-input ${errors.title ? 'teacher-form-input--error' : ''}`}
                    placeholder="e.g. Midterm Examination: Database Systems"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    maxLength={150}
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
                    <label htmlFor="create-exam-type" className="teacher-form-label">
                      Assessment Type <span className="teacher-req">*</span>
                    </label>
                    <select
                      id="create-exam-type"
                      className="teacher-form-input"
                      value={type}
                      onChange={(e) => setType(e.target.value as ExamType)}
                    >
                      <option value={ExamType.QUIZ}>Quiz</option>
                      <option value={ExamType.MIDTERM}>Midterm Exam</option>
                      <option value={ExamType.FINAL}>Final Exam</option>
                      <option value={ExamType.PRACTICE}>Practice Assessment</option>
                    </select>
                  </div>

                  <div className="teacher-form-group teacher-form-group--half">
                    <label htmlFor="create-exam-duration" className="teacher-form-label">
                      Duration (Minutes) <span className="teacher-req">*</span>
                    </label>
                    <input
                      id="create-exam-duration"
                      type="number"
                      min={5}
                      max={360}
                      className={`teacher-form-input ${errors.durationMinutes ? 'teacher-form-input--error' : ''}`}
                      value={durationMinutes}
                      onChange={(e) => setDurationMinutes(e.target.value)}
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
                  <label htmlFor="create-exam-passing" className="teacher-form-label">
                    Passing Marks <small className="teacher-form-optional">(Optional)</small>
                  </label>
                  <input
                    id="create-exam-passing"
                    type="number"
                    min={0}
                    step="0.5"
                    className={`teacher-form-input ${errors.passingMarks ? 'teacher-form-input--error' : ''}`}
                    placeholder="e.g. 50"
                    value={passingMarks}
                    onChange={(e) => setPassingMarks(e.target.value)}
                  />
                  {errors.passingMarks && (
                    <span className="teacher-form-error" role="alert">
                      {errors.passingMarks}
                    </span>
                  )}
                  <small className="teacher-form-hint">
                    Total marks are calculated automatically as questions are added.
                  </small>
                </div>

                {/* Availability Window */}
                <div className="teacher-form-row">
                  <div className="teacher-form-group teacher-form-group--half">
                    <label htmlFor="create-exam-from" className="teacher-form-label">
                      Available From (Start) <span className="teacher-req">*</span>
                    </label>
                    <input
                      id="create-exam-from"
                      type="datetime-local"
                      className={`teacher-form-input ${errors.availableFrom ? 'teacher-form-input--error' : ''}`}
                      value={availableFrom}
                      onChange={(e) => setAvailableFrom(e.target.value)}
                    />
                    {errors.availableFrom && (
                      <span className="teacher-form-error" role="alert">
                        {errors.availableFrom}
                      </span>
                    )}
                  </div>

                  <div className="teacher-form-group teacher-form-group--half">
                    <label htmlFor="create-exam-to" className="teacher-form-label">
                      Available To (Deadline) <span className="teacher-req">*</span>
                    </label>
                    <input
                      id="create-exam-to"
                      type="datetime-local"
                      className={`teacher-form-input ${errors.availableTo ? 'teacher-form-input--error' : ''}`}
                      value={availableTo}
                      onChange={(e) => setAvailableTo(e.target.value)}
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
                    <label htmlFor="create-exam-answers" className="teacher-form-label">
                      Show Correct Answers Policy
                    </label>
                    <select
                      id="create-exam-answers"
                      className="teacher-form-input"
                      value={showCorrectAnswers}
                      onChange={(e) =>
                        setShowCorrectAnswers(e.target.value as ShowCorrectAnswers)
                      }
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
                  <label htmlFor="create-exam-desc" className="teacher-form-label">
                    Syllabus / Scope Description <small className="teacher-form-optional">(Optional)</small>
                  </label>
                  <textarea
                    id="create-exam-desc"
                    className="teacher-form-textarea"
                    rows={2}
                    placeholder="Brief description of chapters or modules assessed…"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    maxLength={2000}
                  />
                </div>

                <div className="teacher-form-group">
                  <label htmlFor="create-exam-instr" className="teacher-form-label">
                    Student Instructions <small className="teacher-form-optional">(Optional)</small>
                  </label>
                  <textarea
                    id="create-exam-instr"
                    className="teacher-form-textarea"
                    rows={2}
                    placeholder="Special instructions (e.g. materials permitted, submission protocol)…"
                    value={instructions}
                    onChange={(e) => setInstructions(e.target.value)}
                    maxLength={5000}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="teacher-modal__footer">
            <span className="teacher-modal__footer-meta">
              Created in <strong>Draft</strong> status · Questions can be added next
            </span>
            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                type="button"
                className="teacher-btn-secondary"
                onClick={onClose}
                disabled={createMutation.isPending}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="teacher-btn-primary"
                disabled={createMutation.isPending || activeClasses.length === 0}
              >
                {createMutation.isPending ? 'Creating Draft…' : 'Create Draft Examination'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
