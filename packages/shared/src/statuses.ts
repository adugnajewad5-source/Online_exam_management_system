/**
 * Application and entity status enumerations.
 * Stored in the DB; referenced by both client and server.
 */

export const ApplicationStatus = {
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
} as const;
export type ApplicationStatus = (typeof ApplicationStatus)[keyof typeof ApplicationStatus];

export const UserStatus = {
  ACTIVE: 'active',
  LOCKED: 'locked',
  DEACTIVATED: 'deactivated',
} as const;
export type UserStatus = (typeof UserStatus)[keyof typeof UserStatus];

export const ExamStatus = {
  DRAFT: 'draft',
  SCHEDULED: 'scheduled',
  ACTIVE: 'active',
  CLOSED: 'closed',
  GRADING_COMPLETE: 'grading_complete',
  PUBLISHED: 'published',
} as const;
export type ExamStatus = (typeof ExamStatus)[keyof typeof ExamStatus];

export const ExamType = {
  QUIZ: 'quiz',
  MIDTERM: 'midterm',
  FINAL: 'final',
  PRACTICE: 'practice',
} as const;
export type ExamType = (typeof ExamType)[keyof typeof ExamType];

export const SessionStatus = {
  ACTIVE: 'active',
  SUBMITTED: 'submitted',
  EXPIRED: 'expired',
} as const;
export type SessionStatus = (typeof SessionStatus)[keyof typeof SessionStatus];

export const SubmissionStatus = {
  SUBMITTED: 'submitted',
  GRADING_IN_PROGRESS: 'grading_in_progress',
  GRADED: 'graded',
  PUBLISHED: 'published',
} as const;
export type SubmissionStatus = (typeof SubmissionStatus)[keyof typeof SubmissionStatus];

export const AnswerStatus = {
  PENDING: 'pending',
  GRADED: 'graded',
} as const;
export type AnswerStatus = (typeof AnswerStatus)[keyof typeof AnswerStatus];

export const QuestionType = {
  MCQ_SINGLE: 'MCQ_SINGLE',
  MCQ_MULTI: 'MCQ_MULTI',
  TRUE_FALSE: 'TRUE_FALSE',
  SHORT_ANSWER: 'SHORT_ANSWER',
  ESSAY: 'ESSAY',
} as const;
export type QuestionType = (typeof QuestionType)[keyof typeof QuestionType];

export const QuestionDifficulty = {
  EASY: 'easy',
  MEDIUM: 'medium',
  HARD: 'hard',
} as const;
export type QuestionDifficulty = (typeof QuestionDifficulty)[keyof typeof QuestionDifficulty];

export const ShowCorrectAnswers = {
  NEVER: 'NEVER',
  AFTER_SUBMISSION: 'AFTER_SUBMISSION',
  AFTER_RESULTS_PUBLISHED: 'AFTER_RESULTS_PUBLISHED',
} as const;
export type ShowCorrectAnswers = (typeof ShowCorrectAnswers)[keyof typeof ShowCorrectAnswers];

export const SubmissionType = {
  MANUAL: 'manual',
  AUTO_TIMER: 'auto_timer',
  AUTO_DEADLINE: 'auto_deadline',
  ADMIN_FORCE_SUBMIT: 'admin_force_submit',
} as const;
export type SubmissionType = (typeof SubmissionType)[keyof typeof SubmissionType];

export const PublicationMode = {
  IMMEDIATE: 'immediate',
  SCHEDULED: 'scheduled',
  MANUAL_HOLD: 'manual_hold',
} as const;
export type PublicationMode = (typeof PublicationMode)[keyof typeof PublicationMode];

export const NotificationType = {
  // Student notifications
  STUDENT_APPLICATION_APPROVED: 'STUDENT_APPLICATION_APPROVED',
  STUDENT_APPLICATION_REJECTED: 'STUDENT_APPLICATION_REJECTED',
  STUDENT_ENROLLED: 'STUDENT_ENROLLED',
  STUDENT_ENROLLMENT_DROPPED: 'STUDENT_ENROLLMENT_DROPPED',
  EXAM_AVAILABLE: 'EXAM_AVAILABLE',
  EXAM_SUBMISSION_CONFIRMED: 'EXAM_SUBMISSION_CONFIRMED',
  EXAM_RESULTS_PUBLISHED: 'EXAM_RESULTS_PUBLISHED',

  // Teacher notifications
  FACULTY_STUDENT_ENROLLED: 'FACULTY_STUDENT_ENROLLED',
  FACULTY_GRADING_DUE: 'FACULTY_GRADING_DUE',
  FACULTY_RESULTS_PUBLISHED: 'FACULTY_RESULTS_PUBLISHED',

  // Admin notifications
  ADMIN_NEW_APPLICATION: 'ADMIN_NEW_APPLICATION',
  ADMIN_GRADING_SUBMITTED: 'ADMIN_GRADING_SUBMITTED',

  // System
  SYSTEM_ANNOUNCEMENT: 'SYSTEM_ANNOUNCEMENT',
  PASSWORD_CHANGED: 'PASSWORD_CHANGED',

  // Legacy aliases
  ACCOUNT_APPROVED: 'STUDENT_APPLICATION_APPROVED',
  ACCOUNT_REJECTED: 'STUDENT_APPLICATION_REJECTED',
  EXAM_ACTIVE: 'EXAM_AVAILABLE',
  GRADING_COMPLETE: 'FACULTY_GRADING_DUE',
  RESULT_PUBLISHED: 'EXAM_RESULTS_PUBLISHED',
} as const;
export type NotificationType = (typeof NotificationType)[keyof typeof NotificationType];

export const AcademicStatus = {
  ACTIVE: 'active',
  ARCHIVED: 'archived',
} as const;
export type AcademicStatus = (typeof AcademicStatus)[keyof typeof AcademicStatus];

export const EnrollmentStatus = {
  ENROLLED: 'enrolled',
  WITHDRAWN: 'withdrawn',
  COMPLETED: 'completed',
} as const;
export type EnrollmentStatus = (typeof EnrollmentStatus)[keyof typeof EnrollmentStatus];
