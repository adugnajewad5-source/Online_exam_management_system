/**
 * Centralized Audit Logging Shared Types and Contracts.
 * Pure TypeScript interfaces, enums, and constants.
 * ZERO runtime dependencies (no Zod).
 */

export const AuditCategory = {
  AUTH: 'AUTH',
  SECURITY: 'SECURITY',
  USER: 'USER',
  ACADEMIC: 'ACADEMIC',
  EXAM: 'EXAM',
  SESSION: 'SESSION',
  GRADING: 'GRADING',
  QUESTION_BANK: 'QUESTION_BANK',
  SYSTEM: 'SYSTEM',
} as const;

export type AuditCategory = (typeof AuditCategory)[keyof typeof AuditCategory];

export const AuditAction = {
  // ── Scope A: Active Instrumented Actions (30) ──────────────────────────────
  // Tier 1: Critical Transactional Business Mutations (21)
  STUDENT_REGISTER: 'STUDENT_REGISTER',
  TEACHER_ACCOUNT_CREATED: 'TEACHER_ACCOUNT_CREATED',
  TEACHER_STATUS_CHANGED: 'TEACHER_STATUS_CHANGED',
  STUDENT_REGISTRATION_PORTAL_UPDATED: 'STUDENT_REGISTRATION_PORTAL_UPDATED',
  STUDENT_APPLICATION_APPROVED: 'STUDENT_APPLICATION_APPROVED',
  STUDENT_APPLICATION_REJECTED: 'STUDENT_APPLICATION_REJECTED',
  ACADEMIC_TERM_CREATED: 'ACADEMIC_TERM_CREATED',
  ACADEMIC_TERM_UPDATED: 'ACADEMIC_TERM_UPDATED',
  STUDENT_ENROLLED: 'STUDENT_ENROLLED',
  STUDENT_ENROLLMENT_STATUS_CHANGED: 'STUDENT_ENROLLMENT_STATUS_CHANGED',
  EXAM_DELETED: 'EXAM_DELETED',
  EXAM_STATUS_CHANGED: 'EXAM_STATUS_CHANGED',
  EXAM_QUESTION_CREATED: 'EXAM_QUESTION_CREATED',
  EXAM_QUESTION_UPDATED: 'EXAM_QUESTION_UPDATED',
  EXAM_QUESTION_DELETED: 'EXAM_QUESTION_DELETED',
  EXAM_QUESTIONS_IMPORTED_FROM_BANK: 'EXAM_QUESTIONS_IMPORTED_FROM_BANK',
  QUESTION_EXPORTED_TO_BANK: 'QUESTION_EXPORTED_TO_BANK',
  EXAM_SESSION_STARTED: 'EXAM_SESSION_STARTED',
  EXAM_SESSION_FORCE_CLOSED: 'EXAM_SESSION_FORCE_CLOSED',
  EXAM_SESSION_SUBMITTED: 'EXAM_SESSION_SUBMITTED',
  EXAM_GRADING_SUBMITTED: 'EXAM_GRADING_SUBMITTED',
  EXAM_RESULTS_PUBLISHED: 'EXAM_RESULTS_PUBLISHED',

  // Tier 2: Independent Security / DoS Actions (4)
  RATE_LIMIT_BURST_SUMMARY: 'RATE_LIMIT_BURST_SUMMARY',
  RATE_LIMIT_AUTH_ACCOUNT_EXCEEDED: 'RATE_LIMIT_AUTH_ACCOUNT_EXCEEDED',
  SECURITY_RATE_LIMIT_EXCEEDED: 'SECURITY_RATE_LIMIT_EXCEEDED',
  SECURITY_GLOBAL_BURST_SUMMARY: 'SECURITY_GLOBAL_BURST_SUMMARY',

  // Tier 3: Best-Effort Authentication Telemetry Actions (5)
  LOGIN_SUCCESS: 'LOGIN_SUCCESS',
  LOGIN_FAILURE: 'LOGIN_FAILURE',
  LOGOUT: 'LOGOUT',
  TOKEN_REFRESH: 'TOKEN_REFRESH',
  PASSWORD_CHANGED: 'PASSWORD_CHANGED',
  PASSWORD_RESET_REQUESTED: 'PASSWORD_RESET_REQUESTED',
  PASSWORD_RESET_COMPLETED: 'PASSWORD_RESET_COMPLETED',
  PROFILE_PHOTO_UPDATED: 'PROFILE_PHOTO_UPDATED',
  PROFILE_PHOTO_REMOVED: 'PROFILE_PHOTO_REMOVED',
  STUDENT_REGISTER_FAILED: 'STUDENT_REGISTER_FAILED',

  // ── Scope B: Governance-Gated Actions (14, Handlers Untouched) ──────────────
  // Tier 4: Nontransactional Business Scaffolding Mutations
  ACADEMIC_TERM_DELETED: 'ACADEMIC_TERM_DELETED',
  COURSE_CREATED: 'COURSE_CREATED',
  COURSE_UPDATED: 'COURSE_UPDATED',
  COURSE_DELETED: 'COURSE_DELETED',
  CLASS_CREATED: 'CLASS_CREATED',
  CLASS_REPLACED: 'CLASS_REPLACED',
  CLASS_UPDATED: 'CLASS_UPDATED',
  CLASS_DELETED: 'CLASS_DELETED',
  EXAM_CREATED: 'EXAM_CREATED',
  EXAM_UPDATED: 'EXAM_UPDATED',
  QB_ITEM_CREATED: 'QB_ITEM_CREATED',
  QB_ITEM_UPDATED: 'QB_ITEM_UPDATED',
  QB_ITEM_ARCHIVED: 'QB_ITEM_ARCHIVED',
  QB_ITEM_DELETED: 'QB_ITEM_DELETED',
} as const;

export type AuditAction = (typeof AuditAction)[keyof typeof AuditAction];

export interface ActionCategoryMap {
  // Auth
  LOGIN_SUCCESS: 'AUTH';
  LOGIN_FAILURE: 'AUTH';
  LOGOUT: 'AUTH';
  TOKEN_REFRESH: 'AUTH';
  PASSWORD_CHANGED: 'AUTH';
  PASSWORD_RESET_REQUESTED: 'AUTH';
  PASSWORD_RESET_COMPLETED: 'AUTH';
  STUDENT_REGISTER: 'AUTH';
  STUDENT_REGISTER_FAILED: 'AUTH';

  // Security
  RATE_LIMIT_BURST_SUMMARY: 'SECURITY';
  RATE_LIMIT_AUTH_ACCOUNT_EXCEEDED: 'SECURITY';
  SECURITY_RATE_LIMIT_EXCEEDED: 'SECURITY';
  SECURITY_GLOBAL_BURST_SUMMARY: 'SECURITY';

  // User
  TEACHER_ACCOUNT_CREATED: 'USER';
  TEACHER_STATUS_CHANGED: 'USER';
  STUDENT_APPLICATION_APPROVED: 'USER';
  STUDENT_APPLICATION_REJECTED: 'USER';
  PROFILE_PHOTO_UPDATED: 'USER';
  PROFILE_PHOTO_REMOVED: 'USER';

  // System
  STUDENT_REGISTRATION_PORTAL_UPDATED: 'SYSTEM';

  // Academic
  ACADEMIC_TERM_CREATED: 'ACADEMIC';
  ACADEMIC_TERM_UPDATED: 'ACADEMIC';
  ACADEMIC_TERM_DELETED: 'ACADEMIC';
  STUDENT_ENROLLED: 'ACADEMIC';
  STUDENT_ENROLLMENT_STATUS_CHANGED: 'ACADEMIC';
  COURSE_CREATED: 'ACADEMIC';
  COURSE_UPDATED: 'ACADEMIC';
  COURSE_DELETED: 'ACADEMIC';
  CLASS_CREATED: 'ACADEMIC';
  CLASS_REPLACED: 'ACADEMIC';
  CLASS_UPDATED: 'ACADEMIC';
  CLASS_DELETED: 'ACADEMIC';

  // Exam
  EXAM_CREATED: 'EXAM';
  EXAM_UPDATED: 'EXAM';
  EXAM_DELETED: 'EXAM';
  EXAM_STATUS_CHANGED: 'EXAM';
  EXAM_QUESTION_CREATED: 'EXAM';
  EXAM_QUESTION_UPDATED: 'EXAM';
  EXAM_QUESTION_DELETED: 'EXAM';
  EXAM_QUESTIONS_IMPORTED_FROM_BANK: 'EXAM';
  QUESTION_EXPORTED_TO_BANK: 'EXAM';

  // Session
  EXAM_SESSION_STARTED: 'SESSION';
  EXAM_SESSION_FORCE_CLOSED: 'SESSION';
  EXAM_SESSION_SUBMITTED: 'SESSION';

  // Grading
  EXAM_GRADING_SUBMITTED: 'GRADING';
  EXAM_RESULTS_PUBLISHED: 'GRADING';

  // Question Bank
  QB_ITEM_CREATED: 'QUESTION_BANK';
  QB_ITEM_UPDATED: 'QUESTION_BANK';
  QB_ITEM_ARCHIVED: 'QUESTION_BANK';
  QB_ITEM_DELETED: 'QUESTION_BANK';
}

export const actionCategoryMap: Record<AuditAction, AuditCategory> = {
  LOGIN_SUCCESS: AuditCategory.AUTH,
  LOGIN_FAILURE: AuditCategory.AUTH,
  LOGOUT: AuditCategory.AUTH,
  TOKEN_REFRESH: AuditCategory.AUTH,
  PASSWORD_CHANGED: AuditCategory.AUTH,
  PASSWORD_RESET_REQUESTED: AuditCategory.AUTH,
  PASSWORD_RESET_COMPLETED: AuditCategory.AUTH,
  STUDENT_REGISTER: AuditCategory.AUTH,
  STUDENT_REGISTER_FAILED: AuditCategory.AUTH,

  RATE_LIMIT_BURST_SUMMARY: AuditCategory.SECURITY,
  RATE_LIMIT_AUTH_ACCOUNT_EXCEEDED: AuditCategory.SECURITY,
  SECURITY_RATE_LIMIT_EXCEEDED: AuditCategory.SECURITY,
  SECURITY_GLOBAL_BURST_SUMMARY: AuditCategory.SECURITY,

  TEACHER_ACCOUNT_CREATED: AuditCategory.USER,
  TEACHER_STATUS_CHANGED: AuditCategory.USER,
  STUDENT_REGISTRATION_PORTAL_UPDATED: AuditCategory.SYSTEM,
  STUDENT_APPLICATION_APPROVED: AuditCategory.USER,
  STUDENT_APPLICATION_REJECTED: AuditCategory.USER,
  PROFILE_PHOTO_UPDATED: AuditCategory.USER,
  PROFILE_PHOTO_REMOVED: AuditCategory.USER,

  ACADEMIC_TERM_CREATED: AuditCategory.ACADEMIC,
  ACADEMIC_TERM_UPDATED: AuditCategory.ACADEMIC,
  ACADEMIC_TERM_DELETED: AuditCategory.ACADEMIC,
  STUDENT_ENROLLED: AuditCategory.ACADEMIC,
  STUDENT_ENROLLMENT_STATUS_CHANGED: AuditCategory.ACADEMIC,
  COURSE_CREATED: AuditCategory.ACADEMIC,
  COURSE_UPDATED: AuditCategory.ACADEMIC,
  COURSE_DELETED: AuditCategory.ACADEMIC,
  CLASS_CREATED: AuditCategory.ACADEMIC,
  CLASS_REPLACED: AuditCategory.ACADEMIC,
  CLASS_UPDATED: AuditCategory.ACADEMIC,
  CLASS_DELETED: AuditCategory.ACADEMIC,

  EXAM_CREATED: AuditCategory.EXAM,
  EXAM_UPDATED: AuditCategory.EXAM,
  EXAM_DELETED: AuditCategory.EXAM,
  EXAM_STATUS_CHANGED: AuditCategory.EXAM,
  EXAM_QUESTION_CREATED: AuditCategory.EXAM,
  EXAM_QUESTION_UPDATED: AuditCategory.EXAM,
  EXAM_QUESTION_DELETED: AuditCategory.EXAM,
  EXAM_QUESTIONS_IMPORTED_FROM_BANK: AuditCategory.EXAM,
  QUESTION_EXPORTED_TO_BANK: AuditCategory.EXAM,

  EXAM_SESSION_STARTED: AuditCategory.SESSION,
  EXAM_SESSION_FORCE_CLOSED: AuditCategory.SESSION,
  EXAM_SESSION_SUBMITTED: AuditCategory.SESSION,

  EXAM_GRADING_SUBMITTED: AuditCategory.GRADING,
  EXAM_RESULTS_PUBLISHED: AuditCategory.GRADING,

  QB_ITEM_CREATED: AuditCategory.QUESTION_BANK,
  QB_ITEM_UPDATED: AuditCategory.QUESTION_BANK,
  QB_ITEM_ARCHIVED: AuditCategory.QUESTION_BANK,
  QB_ITEM_DELETED: AuditCategory.QUESTION_BANK,
};

export interface AuditActor {
  type: 'AUTHENTICATED' | 'ANONYMOUS' | 'SYSTEM';
  id?: string | undefined;
  role: string;
}

export interface AuditTarget {
  type: string;
  id: string;
}

/**
 * Strict Minimum-Data Action Details Map.
 * Completely free of IP addresses, user agents, emails, full names, student FIDs, and credentials.
 */
export interface ActionDetailsMap {
  // Auth
  LOGIN_SUCCESS: { userId: string; role: string; sessionTokenId: string };
  LOGIN_FAILURE: { reason: string };
  LOGOUT: { userId: string };
  TOKEN_REFRESH: { userId: string };
  PASSWORD_CHANGED: { userId: string; role?: string };
  PASSWORD_RESET_REQUESTED: {
    targetUserId: string;
    targetRole: string;
    initiatedBy: 'admin' | 'self';
    adminId?: string | undefined;
  };
  PASSWORD_RESET_COMPLETED: {
    userId: string;
    role: string;
    initiatedBy: 'admin' | 'self';
  };
  STUDENT_REGISTER: { userId: string };
  STUDENT_REGISTER_FAILED: { reason: string };

  // Security
  RATE_LIMIT_BURST_SUMMARY: {
    limiter: 'AUTH_IP' | 'AUTH_ACCOUNT' | 'REGISTRATION' | 'GENERAL';
    suppressedCount: number;
    windowSeconds: number;
    firstSuppressedAt: string;
    lastSuppressedAt: string;
  };
  RATE_LIMIT_AUTH_ACCOUNT_EXCEEDED: { limiter: string; windowSeconds: number };
  SECURITY_RATE_LIMIT_EXCEEDED: { limiter: string; windowSeconds: number };
  SECURITY_GLOBAL_BURST_SUMMARY: {
    suppressedCount: number;
    windowSeconds: number;
    breakdown: {
      authIpSuppressed: number;
      authAccountSuppressed: number;
      registrationSuppressed: number;
      generalSuppressed: number;
      criticalBypassed: number;
    };
    firstSuppressedAt: string;
    lastSuppressedAt: string;
  };

  // User
  TEACHER_ACCOUNT_CREATED: { teacherId: string };
  TEACHER_STATUS_CHANGED: { teacherId: string; previousStatus: string; newStatus: string };
  STUDENT_REGISTRATION_PORTAL_UPDATED: {
    isOpen: boolean;
    previousIsOpen: boolean;
    adminId: string;
  };
  STUDENT_APPLICATION_APPROVED: { studentId: string; decision: 'APPROVED' };
  STUDENT_APPLICATION_REJECTED: { studentId: string; decision: 'REJECTED' };
  PROFILE_PHOTO_UPDATED: {
    userId: string;
    publicId?: string | undefined;
    format?: string | undefined;
    sizeBytes?: number | undefined;
  };
  PROFILE_PHOTO_REMOVED: { userId: string };

  // Academic
  ACADEMIC_TERM_CREATED: { termId: string; code: string; isCurrent: boolean };
  ACADEMIC_TERM_UPDATED: { termId: string; code: string; isCurrent?: boolean; status?: string };
  ACADEMIC_TERM_DELETED: { termId: string; code: string };
  STUDENT_ENROLLED: { classId: string; studentId: string; termId: string };
  STUDENT_ENROLLMENT_STATUS_CHANGED: {
    classId: string;
    studentId: string;
    previousStatus: string;
    newStatus: string;
    reason?: string;
  };
  COURSE_CREATED: { courseId: string; code: string; department: string };
  COURSE_UPDATED: { courseId: string; code: string };
  COURSE_DELETED: { courseId: string; code: string };
  CLASS_CREATED: { classId: string; courseId: string; termId: string };
  CLASS_REPLACED: { classId: string; courseId: string };
  CLASS_UPDATED: { classId: string; courseId: string };
  CLASS_DELETED: { classId: string };

  // Exam
  EXAM_CREATED: { examId: string; classId: string; courseId: string };
  EXAM_UPDATED: { examId: string; title?: string; durationMinutes?: number };
  EXAM_DELETED: { examId: string; deletedQuestionsCount: number };
  EXAM_STATUS_CHANGED: {
    examId: string;
    previousStatus: string;
    newStatus: string;
    reason?: string;
  };
  EXAM_QUESTION_CREATED: {
    examId: string;
    questionId: string;
    order: number;
    points: number;
    type: string;
  };
  EXAM_QUESTION_UPDATED: {
    examId: string;
    questionId: string;
    pointsDiff: number;
    type?: string;
  };
  EXAM_QUESTION_DELETED: { examId: string; questionId: string; points: number };
  EXAM_QUESTIONS_IMPORTED_FROM_BANK: {
    examId: string;
    importedCount: number;
    totalMarksAdded: number;
  };
  QUESTION_EXPORTED_TO_BANK: {
    examId: string;
    questionId: string;
    bankItemId: string;
  };

  // Session
  EXAM_SESSION_STARTED: { examId: string; sessionId: string };
  EXAM_SESSION_FORCE_CLOSED: {
    examId: string;
    autoSubmittedSessionCount: number;
    reason: string;
    actorAdminId: string;
  };
  EXAM_SESSION_SUBMITTED: {
    examId: string;
    sessionId: string;
    answeredCount: number;
    totalQuestions: number;
    submissionType: string;
  };

  // Grading
  EXAM_GRADING_SUBMITTED: {
    examId: string;
    gradedSessionsCount: number;
    finalizedAt: string;
  };
  EXAM_RESULTS_PUBLISHED: { examId: string; publishedAt: string };

  // Question Bank
  QB_ITEM_CREATED: { bankItemId: string; courseId: string; type: string };
  QB_ITEM_UPDATED: { bankItemId: string; courseId: string; version: number };
  QB_ITEM_ARCHIVED: { bankItemId: string; courseId: string; usageCount: number };
  QB_ITEM_DELETED: { bankItemId: string; courseId: string };
}

/**
 * Public DTO returned by the query API to the Admin UI.
 * Strongly typed action-discriminated union.
 */
export type PublicAuditLogDto = {
  [K in AuditAction]: {
    id: string;
    action: K;
    category: ActionCategoryMap[K];
    actor: AuditActor;
    target?: AuditTarget | undefined;
    details: ActionDetailsMap[K];
    createdAt: string;
  };
}[AuditAction];
