import { useState, useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type ExamDto, type ApiSuccess } from '@exam-system/shared';
import { apiClient } from '../../../lib/axios';
import {
  checkExamSchedulingReadiness,
  formatExamDate,
  getExamErrorMessage,
} from './teacherExams.utils';

interface ScheduleExamModalProps {
  isOpen: boolean;
  exam: ExamDto | null;
  onClose: () => void;
  onSuccess: (scheduledExam: Partial<ExamDto>) => void;
}

export function ScheduleExamModal({
  isOpen,
  exam,
  onClose,
  onSuccess,
}: ScheduleExamModalProps) {
  const queryClient = useQueryClient();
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

  useEffect(() => {
    if (isOpen) {
      setServerError(null);
    }
  }, [isOpen]);

  const scheduleMutation = useMutation({
    mutationFn: async () => {
      if (!exam) throw new Error('No examination selected');
      const { data } = await apiClient.patch<ApiSuccess<Partial<ExamDto>>>(
        `/exams/${exam.id}/schedule`,
      );
      return data.data;
    },
    onSuccess: (scheduled) => {
      void queryClient.invalidateQueries({ queryKey: ['teacher', 'exams'] });
      if (exam) {
        void queryClient.invalidateQueries({ queryKey: ['teacher', 'exams', exam.id] });
      }
      onSuccess(scheduled);
      onClose();
    },
    onError: (err) => {
      setServerError(
        getExamErrorMessage(
          err,
          'Failed to schedule examination. Verify all readiness criteria are met.',
        ),
      );
    },
  });

  if (!isOpen || !exam) return null;

  const readiness = checkExamSchedulingReadiness(exam);
  const { checks, isReady } = readiness;

  return (
    <div
      className="teacher-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="schedule-exam-title"
    >
      <div className="teacher-modal">
        <div className="teacher-modal__header">
          <div>
            <span className="teacher-modal__eyebrow">
              {exam.course?.code ?? 'Course'} · Section {exam.class?.sectionCode ?? 'A'}
            </span>
            <h2 id="schedule-exam-title" className="teacher-modal__title">
              Schedule Examination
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
          {serverError && (
            <div className="teacher-alert-banner" role="alert">
              {serverError}
            </div>
          )}

          <div className="teacher-schedule-notice">
            <h3 className="teacher-schedule-notice__title">{exam.title}</h3>
            <p className="teacher-schedule-notice__desc">
              Scheduling this examination releases it to the official academic timetable for enrolled students.
            </p>
          </div>

          <h4 className="teacher-checklist-heading">Pre-Scheduling Readiness Checklist</h4>
          <ul className="teacher-checklist" aria-label="Pre-scheduling validation checklist">
            <li className={`teacher-checklist-item ${checks.isDraft ? 'teacher-checklist-item--pass' : 'teacher-checklist-item--fail'}`}>
              <span className="teacher-checklist-icon" aria-hidden="true">
                {checks.isDraft ? '✓' : '✗'}
              </span>
              <div>
                <strong>Draft Examination Status</strong>
                <p>
                  Current status: <code>{exam.status}</code> {checks.isDraft ? '(Eligible for scheduling)' : '(Must be in draft status)'}
                </p>
              </div>
            </li>

            <li className={`teacher-checklist-item ${checks.hasQuestions ? 'teacher-checklist-item--pass' : 'teacher-checklist-item--fail'}`}>
              <span className="teacher-checklist-icon" aria-hidden="true">
                {checks.hasQuestions ? '✓' : '✗'}
              </span>
              <div>
                <strong>Question Bank Population</strong>
                <p>
                  {exam.questionCount ?? 0} question{exam.questionCount === 1 ? '' : 's'} added {checks.hasQuestions ? '(Requirement met)' : '(At least 1 question required)'}
                </p>
              </div>
            </li>

            <li className={`teacher-checklist-item ${checks.hasMarks ? 'teacher-checklist-item--pass' : 'teacher-checklist-item--fail'}`}>
              <span className="teacher-checklist-icon" aria-hidden="true">
                {checks.hasMarks ? '✓' : '✗'}
              </span>
              <div>
                <strong>Total Allocated Marks</strong>
                <p>
                  {exam.totalMarks} total mark{exam.totalMarks === 1 ? '' : 's'} allocated {checks.hasMarks ? '(Requirement met)' : '(Must be greater than 0)'}
                </p>
              </div>
            </li>

            <li className={`teacher-checklist-item ${checks.isFutureDeadline ? 'teacher-checklist-item--pass' : 'teacher-checklist-item--fail'}`}>
              <span className="teacher-checklist-icon" aria-hidden="true">
                {checks.isFutureDeadline ? '✓' : '✗'}
              </span>
              <div>
                <strong>Future Availability Window</strong>
                <p>
                  Closes: {formatExamDate(exam.availableTo)} {checks.isFutureDeadline ? '(Valid future deadline)' : '(Closing date has already passed)'}
                </p>
              </div>
            </li>
          </ul>

          <div className="teacher-warning-card">
            <strong>⚠️ Important Assessment Integrity Lock:</strong>
            <p>
              Once an assessment is scheduled, all questions, point allocations, and core examination settings are locked from direct editing to preserve exam integrity.
            </p>
          </div>
        </div>

        <div className="teacher-modal__footer">
          <span className="teacher-modal__footer-meta">
            Target status: <strong>Scheduled</strong>
          </span>
          <div style={{ display: 'flex', gap: '10px' }}>
            <button
              type="button"
              className="teacher-btn-secondary"
              onClick={onClose}
              disabled={scheduleMutation.isPending}
            >
              Cancel
            </button>
            <button
              type="button"
              className="teacher-btn-primary"
              onClick={() => scheduleMutation.mutate()}
              disabled={!isReady || scheduleMutation.isPending}
            >
              {scheduleMutation.isPending ? 'Scheduling…' : 'Confirm & Schedule Examination'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
