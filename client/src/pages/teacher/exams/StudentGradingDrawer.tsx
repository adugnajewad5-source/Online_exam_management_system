import { useState, useEffect, useRef } from 'react';
import axios from 'axios';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  type ApiSuccess,
  type GradeSessionAnswersDto,
  type TeacherGradingSessionDetailDto,
} from '@exam-system/shared';
import { apiClient } from '../../../lib/axios';
import {
  calculateSessionGradingSummary,
  formatScore,
  isSubjectiveQuestion,
  validateSubjectiveGradeInput,
} from './teacherGrading.utils';

interface StudentGradingDrawerProps {
  isOpen: boolean;
  sessionId: string | null;
  examTitle: string;
  isReadOnly?: boolean;
  onClose: () => void;
  onGradeSaved: () => void;
}

interface QuestionFormState {
  marksAwarded: string;
  feedback: string;
  expectedGradedVersion: number;
}

export function StudentGradingDrawer({
  isOpen,
  sessionId,
  examTitle,
  isReadOnly = false,
  onClose,
  onGradeSaved,
}: StudentGradingDrawerProps) {
  const queryClient = useQueryClient();
  const [formState, setFormState] = useState<Record<string, QuestionFormState>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const successTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (successTimerRef.current) {
        clearTimeout(successTimerRef.current);
        successTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!isOpen && successTimerRef.current) {
      clearTimeout(successTimerRef.current);
      successTimerRef.current = null;
      setSuccessMessage(null);
    }
  }, [isOpen]);

  // Keyboard accessibility: Escape to close drawer
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Query session grading detail
  const sessionQuery = useQuery({
    queryKey: ['teacher', 'grading-session', sessionId],
    queryFn: async () => {
      if (!sessionId) return null;
      const { data } = await apiClient.get<ApiSuccess<TeacherGradingSessionDetailDto>>(
        `/exams/grading/sessions/${sessionId}`,
      );
      return data.data;
    },
    enabled: isOpen && Boolean(sessionId),
  });

  const session = sessionQuery.data;

  // Initialize or reset form state whenever session data loads or changes
  useEffect(() => {
    if (session?.questions) {
      const nextState: Record<string, QuestionFormState> = {};
      for (const q of session.questions) {
        if (isSubjectiveQuestion(q.type)) {
          nextState[q.questionId] = {
            marksAwarded: q.marksAwarded != null ? String(q.marksAwarded) : '',
            feedback: q.feedback ?? '',
            expectedGradedVersion: q.gradedVersion ?? 0,
          };
        }
      }
      setFormState(nextState);
      setFieldErrors({});
      setServerError(null);
    }
  }, [session]);

  const saveMutation = useMutation({
    mutationFn: async (payload: GradeSessionAnswersDto) => {
      if (!sessionId) throw new Error('No sitting session selected');
      const { data } = await apiClient.patch<ApiSuccess<Record<string, unknown>>>(
        `/exams/grading/sessions/${sessionId}`,
        payload,
      );
      return data.data;
    },
    onSuccess: () => {
      if (!isMountedRef.current) return;
      setSuccessMessage('Grades updated successfully.');
      setServerError(null);
      void queryClient.invalidateQueries({ queryKey: ['teacher', 'grading-session', sessionId] });
      void queryClient.invalidateQueries({ queryKey: ['teacher', 'grading-roster'] });
      onGradeSaved();
      if (successTimerRef.current) {
        clearTimeout(successTimerRef.current);
      }
      successTimerRef.current = setTimeout(() => {
        if (isMountedRef.current) {
          setSuccessMessage(null);
        }
        successTimerRef.current = null;
      }, 4000);
    },
    onError: (err: unknown) => {
      if (!isMountedRef.current) return;
      const status = axios.isAxiosError(err) ? err.response?.status : undefined;
      const errData = axios.isAxiosError(err)
        ? (err.response?.data as { error?: { message?: string }; message?: string } | undefined)
        : undefined;
      const message =
        errData?.error?.message ||
        errData?.message ||
        (err instanceof Error ? err.message : undefined) ||
        'Failed to save grades. Please try again.';

      if (status === 409) {
        setServerError(
          `Conflict: ${message} The grading records have been reloaded with the latest server data.`,
        );
        void queryClient.invalidateQueries({ queryKey: ['teacher', 'grading-session', sessionId] });
      } else {
        setServerError(message);
      }
    },
  });

  if (!isOpen) return null;

  const summary = session?.questions ? calculateSessionGradingSummary(session.questions) : null;

  const handleInputChange = (questionId: string, field: 'marksAwarded' | 'feedback', val: string) => {
    setFormState((prev) => ({
      ...prev,
      [questionId]: {
        ...(prev[questionId] ?? { marksAwarded: '', feedback: '', expectedGradedVersion: 0 }),
        [field]: val,
      },
    }));

    if (fieldErrors[questionId]) {
      setFieldErrors((prev) => {
        const copy = { ...prev };
        delete copy[questionId];
        return copy;
      });
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!session || isReadOnly) return;

    const subjectiveQuestions = session.questions.filter((q) => isSubjectiveQuestion(q.type));
    const errors: Record<string, string> = {};
    const gradesPayload: GradeSessionAnswersDto['grades'] = [];

    for (const q of subjectiveQuestions) {
      const item = formState[q.questionId];
      if (!item || item.marksAwarded === '') {
        errors[q.questionId] = 'Score is required for grading.';
        continue;
      }

      const validation = validateSubjectiveGradeInput(item.marksAwarded, q.points, item.feedback);
      if (!validation.isValid) {
        errors[q.questionId] = validation.error || 'Invalid score.';
        continue;
      }

      gradesPayload.push({
        questionId: q.questionId,
        marksAwarded: validation.numericMarks!,
        expectedGradedVersion: item.expectedGradedVersion,
        ...(item.feedback.trim() ? { feedback: item.feedback.trim() } : {}),
      });
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setServerError('Please correct the validation errors before saving.');
      return;
    }

    if (gradesPayload.length === 0) {
      setServerError('No subjective questions available to grade.');
      return;
    }

    saveMutation.mutate({ grades: gradesPayload });
  };

  return (
    <div
      className="fixed inset-0 z-50 overflow-hidden bg-black/40 backdrop-blur-xs flex justify-end transition-opacity"
      role="dialog"
      aria-modal="true"
      aria-labelledby="student-grading-drawer-title"
    >
      <div className="w-full max-w-2xl bg-white h-full shadow-2xl flex flex-col overflow-hidden animate-in slide-in-from-right duration-200">
        {/* Drawer Header */}
        <div className="px-6 py-4 border-b border-gray-200 bg-gray-50 flex items-center justify-between">
          <div>
            <h2 id="student-grading-drawer-title" className="text-lg font-bold text-gray-900">
              {session ? session.studentName : 'Student Sitting'}
            </h2>
            <div className="flex items-center gap-3 text-xs text-gray-500 mt-1">
              <span>FID: <strong className="font-semibold text-gray-700">{session?.studentFid ?? '—'}</strong></span>
              <span>•</span>
              <span>Exam: {examTitle}</span>
              {session?.hasIntegrityErrors && (
                <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-rose-100 text-rose-800">
                  ⚠️ Review Flagged
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 p-2 rounded-lg hover:bg-gray-100 transition-colors"
            aria-label="Close grading drawer"
          >
            ✕
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {sessionQuery.isLoading && (
            <div className="flex flex-col items-center justify-center py-16 text-gray-500">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600 mb-3" />
              <p className="text-sm">Loading student sitting answers...</p>
            </div>
          )}

          {sessionQuery.isError && (
            <div className="rounded-md bg-rose-50 p-4 border border-rose-200 text-rose-800 text-sm">
              <p className="font-semibold">Failed to load sitting session</p>
              <p className="mt-1">
                {sessionQuery.error instanceof Error
                  ? sessionQuery.error.message
                  : 'An error occurred.'}
              </p>
            </div>
          )}

          {session && (
            <>
              {/* Summary Metrics Bar */}
              {summary && (
                <div className="grid grid-cols-4 gap-3 p-3 bg-indigo-50/60 rounded-lg border border-indigo-100 text-center">
                  <div>
                    <span className="block text-xs text-indigo-700 font-medium">Awarded Score</span>
                    <strong className="text-sm font-bold text-indigo-950">
                      {formatScore(summary.totalAwardedMarks, summary.totalMaxMarks)}
                    </strong>
                  </div>
                  <div>
                    <span className="block text-xs text-indigo-700 font-medium">Objective</span>
                    <strong className="text-sm font-bold text-indigo-950">
                      {summary.objectiveCount} Items
                    </strong>
                  </div>
                  <div>
                    <span className="block text-xs text-indigo-700 font-medium">Subjective</span>
                    <strong className="text-sm font-bold text-indigo-950">
                      {summary.subjectiveCount} Items
                    </strong>
                  </div>
                  <div>
                    <span className="block text-xs text-indigo-700 font-medium">Pending</span>
                    <strong className={`text-sm font-bold ${summary.pendingSubjectiveCount > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                      {summary.pendingSubjectiveCount} Questions
                    </strong>
                  </div>
                </div>
              )}

              {/* Browser Activity Telemetry Section (Stage 8 — Task 5) */}
              <div className="p-3.5 bg-slate-50 rounded-lg border border-slate-200">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-slate-800">
                      👁️ Browser Activity Telemetry:
                    </span>
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-bold ${
                        (session.activityCount ?? 0) > 0
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {session.activityCount ?? 0} event{(session.activityCount ?? 0) === 1 ? '' : 's'} recorded
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-500 italic">
                    For human review only (not proof of misconduct)
                  </span>
                </div>

                {session.activityLogs && session.activityLogs.length > 0 ? (
                  <div className="mt-2.5 max-h-40 overflow-y-auto border border-slate-200 rounded bg-white text-xs">
                    <table className="min-w-full divide-y divide-slate-100">
                      <thead className="bg-slate-50 text-[11px] text-slate-500 font-semibold text-left">
                        <tr>
                          <th className="px-2.5 py-1.5">Event</th>
                          <th className="px-2.5 py-1.5">Timestamp</th>
                          <th className="px-2.5 py-1.5">Details</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-slate-700">
                        {session.activityLogs.map((log, idx) => (
                          <tr key={idx} className="hover:bg-slate-50/50">
                            <td className="px-2.5 py-1 font-mono font-semibold text-indigo-700">
                              {log.event}
                            </td>
                            <td className="px-2.5 py-1 text-slate-500 whitespace-nowrap">
                              {new Date(log.timestamp).toLocaleTimeString(undefined, {
                                hour: '2-digit',
                                minute: '2-digit',
                                second: '2-digit',
                              })}
                            </td>
                            <td className="px-2.5 py-1 text-slate-600">
                              {log.details || '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="mt-1 text-xs text-slate-500">
                    No tab switches or window focus losses detected during this examination attempt.
                  </p>
                )}
              </div>

              {/* Status alerts */}
              {serverError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-md text-rose-800 text-sm">
                  {serverError}
                </div>
              )}
              {successMessage && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-emerald-800 text-sm">
                  {successMessage}
                </div>
              )}

              {/* Questions List */}
              <form id="drawer-grading-form" onSubmit={handleSave} className="space-y-6">
                {session.questions.map((q, idx) => {
                  const state = formState[q.questionId] ?? {
                    marksAwarded: '',
                    feedback: '',
                    expectedGradedVersion: 0,
                  };
                  const err = fieldErrors[q.questionId];

                  const isSubj = isSubjectiveQuestion(q.type);
                  const isGraded = q.marksAwarded != null && !Number.isNaN(q.marksAwarded);

                  return (
                    <div
                      key={q.questionId}
                      className={`p-4 rounded-lg border ${
                        isSubj
                          ? isGraded
                            ? 'border-emerald-200 bg-white'
                            : 'border-amber-200 bg-amber-50/30'
                          : 'border-gray-200 bg-gray-50/50'
                      }`}
                    >
                      {/* Question Header */}
                      <div className="flex items-start justify-between mb-2">
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-gray-200 text-xs font-bold text-gray-700">
                            {idx + 1}
                          </span>
                          <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                            {q.type.replace('_', ' ')} • {q.points} pt{q.points === 1 ? '' : 's'}
                          </span>
                        </div>
                        <div>
                          {isSubj ? (
                            <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                              isGraded
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}>
                              {isGraded ? 'Graded (v' + (q.gradedVersion ?? 0) + ')' : 'Pending Grade'}
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-blue-100 text-blue-800">
                              Auto-Graded
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Prompt */}
                      <p className="text-sm font-medium text-gray-900 mb-3 whitespace-pre-wrap">
                        {q.prompt}
                      </p>

                      {/* Student's Submitted Answer */}
                      <div className="mb-3">
                        <label className="block text-xs font-semibold text-gray-600 mb-1">
                          Student's Response:
                        </label>
                        <div className="p-3 bg-gray-100 rounded border border-gray-200 text-sm text-gray-800 font-mono whitespace-pre-wrap break-words min-h-[44px]">
                          {q.studentAnswer != null && q.studentAnswer !== ''
                            ? typeof q.studentAnswer === 'string'
                              ? q.studentAnswer
                              : JSON.stringify(q.studentAnswer)
                            : <em className="text-gray-400 not-italic">No answer submitted (blank)</em>}
                        </div>
                      </div>

                      {/* Rubric / Model Answer (Subjective) */}
                      {isSubj && (q.correctAnswer || q.explanation) && (
                        <div className="mb-3 p-3 bg-blue-50/70 border border-blue-100 rounded text-xs text-blue-900 space-y-1">
                          {q.correctAnswer != null && (
                            <div>
                              <strong>Model Solution:</strong>{' '}
                              {typeof q.correctAnswer === 'string'
                                ? q.correctAnswer
                                : JSON.stringify(q.correctAnswer)}
                            </div>
                          )}
                          {q.explanation && (
                            <div>
                              <strong>Grading Rubric / Notes:</strong> {q.explanation}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Objective Score Display */}
                      {!isSubj && (
                        <div className="flex items-center justify-between text-xs text-gray-600 pt-2 border-t border-gray-200">
                          <span>
                            Evaluation: <strong>{q.marksAwarded === q.points ? 'Full Credit' : q.marksAwarded ? 'Partial Credit' : 'No Credit'}</strong>
                          </span>
                          <span className="font-bold text-gray-900">
                            {formatScore(q.marksAwarded, q.points)}
                          </span>
                        </div>
                      )}

                      {/* Subjective Grading Form Inputs */}
                      {isSubj && (
                        <div className="pt-3 border-t border-gray-200 space-y-3">
                          <div>
                            <label
                              htmlFor={`marks-${q.questionId}`}
                              className="block text-xs font-medium text-gray-700 mb-1"
                            >
                              Awarded Marks (0 to {q.points}):
                            </label>
                            <input
                              type="number"
                              id={`marks-${q.questionId}`}
                              step="0.25"
                              min="0"
                              max={q.points}
                              disabled={isReadOnly || saveMutation.isPending}
                              value={state.marksAwarded}
                              onChange={(e) =>
                                handleInputChange(q.questionId, 'marksAwarded', e.target.value)
                              }
                              className={`w-32 px-3 py-1.5 text-sm rounded border ${
                                err ? 'border-rose-500 bg-rose-50' : 'border-gray-300'
                              } focus:ring-2 focus:ring-indigo-500 focus:outline-hidden`}
                              placeholder={`0 - ${q.points}`}
                            />
                            {err && <p className="text-xs text-rose-600 mt-1">{err}</p>}
                          </div>

                          <div>
                            <label
                              htmlFor={`feedback-${q.questionId}`}
                              className="block text-xs font-medium text-gray-700 mb-1"
                            >
                              Instructor Feedback (Optional):
                            </label>
                            <textarea
                              id={`feedback-${q.questionId}`}
                              rows={2}
                              disabled={isReadOnly || saveMutation.isPending}
                              value={state.feedback}
                              onChange={(e) =>
                                handleInputChange(q.questionId, 'feedback', e.target.value)
                              }
                              className="w-full px-3 py-2 text-xs rounded border border-gray-300 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                              placeholder="Constructive feedback visible to the student upon publication..."
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </form>
            </>
          )}
        </div>

        {/* Drawer Footer */}
        <div className="px-6 py-4 border-t border-gray-200 bg-gray-50 flex items-center justify-between">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50"
          >
            Close
          </button>

          {!isReadOnly && session && (
            <button
              type="submit"
              form="drawer-grading-form"
              disabled={saveMutation.isPending}
              className="px-5 py-2 text-sm font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 disabled:opacity-50 transition-colors flex items-center gap-2"
            >
              {saveMutation.isPending ? (
                <>
                  <span className="animate-spin rounded-full h-4 w-4 border-b-2 border-white" />
                  Saving...
                </>
              ) : (
                'Save Grades'
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
