/**
 * Audit Zod Validation Schemas.
 * Enforces strict runtime validation for action details and public API DTOs.
 * Enforces minimum-data privacy: zero IP, zero User-Agent, zero emails, zero passwords, zero FIDs.
 */
import { z } from 'zod';
import { AuditAction, AuditCategory, actionCategoryMap } from '@exam-system/shared';

const objectIdRegex = /^[a-fA-F0-9]{24}$/;

// ── Auth Action Details Schemas ──────────────────────────────────────────────

export const loginSuccessDetailsSchema = z
  .object({
    userId: z.string().regex(objectIdRegex, 'Invalid userId format'),
    role: z.string().min(1).max(30),
    sessionTokenId: z.string().min(1).max(128),
  })
  .strict();

export const loginFailureDetailsSchema = z
  .object({
    reason: z.string().min(1).max(200),
  })
  .strict();

export const logoutDetailsSchema = z
  .object({
    userId: z.string().regex(objectIdRegex, 'Invalid userId format'),
  })
  .strict();

export const tokenRefreshDetailsSchema = z
  .object({
    userId: z.string().regex(objectIdRegex, 'Invalid userId format'),
  })
  .strict();

export const passwordChangedDetailsSchema = z
  .object({
    userId: z.string().regex(objectIdRegex, 'Invalid userId format'),
    role: z.string().min(1).max(30).optional(),
  })
  .strict();

export const passwordResetRequestedDetailsSchema = z
  .object({
    targetUserId: z.string().regex(objectIdRegex, 'Invalid targetUserId format'),
    targetRole: z.string().min(1).max(30),
    initiatedBy: z.enum(['admin', 'self']),
    adminId: z.string().regex(objectIdRegex, 'Invalid adminId format').optional(),
  })
  .strict();

export const passwordResetCompletedDetailsSchema = z
  .object({
    userId: z.string().regex(objectIdRegex, 'Invalid userId format'),
    role: z.string().min(1).max(30),
    initiatedBy: z.enum(['admin', 'self']),
  })
  .strict();

export const studentRegisterDetailsSchema = z
  .object({
    userId: z.string().regex(objectIdRegex, 'Invalid userId format'),
  })
  .strict();

export const studentRegisterFailedDetailsSchema = z
  .object({
    reason: z.string().min(1).max(200),
  })
  .strict();

// ── Security / Rate Limiting Details Schemas ─────────────────────────────────

export const rateLimitBurstSummaryDetailsSchema = z
  .object({
    limiter: z.enum(['AUTH_IP', 'AUTH_ACCOUNT', 'REGISTRATION', 'GENERAL']),
    suppressedCount: z.number().int().min(1).max(10_000_000),
    windowSeconds: z.number().int().min(1).max(86_400),
    firstSuppressedAt: z.string().datetime(),
    lastSuppressedAt: z.string().datetime(),
  })
  .strict();

export const rateLimitAuthAccountExceededDetailsSchema = z
  .object({
    limiter: z.string().min(1).max(50),
    windowSeconds: z.number().int().min(1).max(86_400),
  })
  .strict();

export const securityRateLimitExceededDetailsSchema = z
  .object({
    limiter: z.string().min(1).max(50),
    windowSeconds: z.number().int().min(1).max(86_400),
  })
  .strict();

export const securityGlobalBurstSummaryDetailsSchema = z
  .object({
    suppressedCount: z.number().int().min(1).max(10_000_000),
    windowSeconds: z.number().int().min(1).max(86_400),
    breakdown: z
      .object({
        authIpSuppressed: z.number().int().min(0),
        authAccountSuppressed: z.number().int().min(0),
        registrationSuppressed: z.number().int().min(0),
        generalSuppressed: z.number().int().min(0),
        criticalBypassed: z.number().int().min(0),
      })
      .strict(),
    firstSuppressedAt: z.string().datetime(),
    lastSuppressedAt: z.string().datetime(),
  })
  .strict();

// ── User Management Details Schemas ──────────────────────────────────────────

export const teacherAccountCreatedDetailsSchema = z
  .object({
    teacherId: z.string().regex(objectIdRegex, 'Invalid teacherId format'),
  })
  .strict();

export const teacherStatusChangedDetailsSchema = z
  .object({
    teacherId: z.string().regex(objectIdRegex, 'Invalid teacherId format'),
    previousStatus: z.string().min(1).max(30),
    newStatus: z.string().min(1).max(30),
  })
  .strict();

export const studentRegistrationPortalUpdatedDetailsSchema = z
  .object({
    isOpen: z.boolean(),
    previousIsOpen: z.boolean(),
    adminId: z.string().regex(objectIdRegex, 'Invalid adminId format'),
  })
  .strict();

export const studentApplicationApprovedDetailsSchema = z
  .object({
    studentId: z.string().regex(objectIdRegex, 'Invalid studentId format'),
    decision: z.literal('APPROVED'),
  })
  .strict();

export const studentApplicationRejectedDetailsSchema = z
  .object({
    studentId: z.string().regex(objectIdRegex, 'Invalid studentId format'),
    decision: z.literal('REJECTED'),
  })
  .strict();

export const profilePhotoUpdatedDetailsSchema = z
  .object({
    userId: z.string().regex(objectIdRegex, 'Invalid userId format'),
    publicId: z.string().min(1).max(255).optional(),
    format: z.string().min(1).max(20).optional(),
    sizeBytes: z.number().int().nonnegative().optional(),
  })
  .strict();

export const profilePhotoRemovedDetailsSchema = z
  .object({
    userId: z.string().regex(objectIdRegex, 'Invalid userId format'),
  })
  .strict();

// ── Academic Hierarchy Details Schemas ───────────────────────────────────────

export const academicTermCreatedDetailsSchema = z
  .object({
    termId: z.string().regex(objectIdRegex, 'Invalid termId format'),
    code: z.string().min(1).max(50),
    isCurrent: z.boolean(),
  })
  .strict();

export const academicTermUpdatedDetailsSchema = z
  .object({
    termId: z.string().regex(objectIdRegex, 'Invalid termId format'),
    code: z.string().min(1).max(50),
    isCurrent: z.boolean().optional(),
    status: z.string().min(1).max(30).optional(),
  })
  .strict();

export const academicTermDeletedDetailsSchema = z
  .object({
    termId: z.string().regex(objectIdRegex, 'Invalid termId format'),
    code: z.string().min(1).max(50),
  })
  .strict();

export const studentEnrolledDetailsSchema = z
  .object({
    classId: z.string().regex(objectIdRegex, 'Invalid classId format'),
    studentId: z.string().regex(objectIdRegex, 'Invalid studentId format'),
    termId: z.string().regex(objectIdRegex, 'Invalid termId format'),
  })
  .strict();

export const studentEnrollmentStatusChangedDetailsSchema = z
  .object({
    classId: z.string().regex(objectIdRegex, 'Invalid classId format'),
    studentId: z.string().regex(objectIdRegex, 'Invalid studentId format'),
    previousStatus: z.string().min(1).max(30),
    newStatus: z.string().min(1).max(30),
    reason: z.string().max(500).optional(),
  })
  .strict();

export const courseCreatedDetailsSchema = z
  .object({
    courseId: z.string().regex(objectIdRegex, 'Invalid courseId format'),
    code: z.string().min(1).max(50),
    department: z.string().min(1).max(100),
  })
  .strict();

export const courseUpdatedDetailsSchema = z
  .object({
    courseId: z.string().regex(objectIdRegex, 'Invalid courseId format'),
    code: z.string().min(1).max(50),
  })
  .strict();

export const courseDeletedDetailsSchema = z
  .object({
    courseId: z.string().regex(objectIdRegex, 'Invalid courseId format'),
    code: z.string().min(1).max(50),
  })
  .strict();

export const classCreatedDetailsSchema = z
  .object({
    classId: z.string().regex(objectIdRegex, 'Invalid classId format'),
    courseId: z.string().regex(objectIdRegex, 'Invalid courseId format'),
    termId: z.string().regex(objectIdRegex, 'Invalid termId format'),
  })
  .strict();

export const classReplacedDetailsSchema = z
  .object({
    classId: z.string().regex(objectIdRegex, 'Invalid classId format'),
    courseId: z.string().regex(objectIdRegex, 'Invalid courseId format'),
  })
  .strict();

export const classUpdatedDetailsSchema = z
  .object({
    classId: z.string().regex(objectIdRegex, 'Invalid classId format'),
    courseId: z.string().regex(objectIdRegex, 'Invalid courseId format'),
  })
  .strict();

export const classDeletedDetailsSchema = z
  .object({
    classId: z.string().regex(objectIdRegex, 'Invalid classId format'),
  })
  .strict();

// ── Exam Lifecycle & Questions Details Schemas ───────────────────────────────

export const examCreatedDetailsSchema = z
  .object({
    examId: z.string().regex(objectIdRegex, 'Invalid examId format'),
    classId: z.string().regex(objectIdRegex, 'Invalid classId format'),
    courseId: z.string().regex(objectIdRegex, 'Invalid courseId format'),
  })
  .strict();

export const examUpdatedDetailsSchema = z
  .object({
    examId: z.string().regex(objectIdRegex, 'Invalid examId format'),
    title: z.string().min(1).max(200).optional(),
    durationMinutes: z.number().int().min(1).max(600).optional(),
  })
  .strict();

export const examDeletedDetailsSchema = z
  .object({
    examId: z.string().regex(objectIdRegex, 'Invalid examId format'),
    deletedQuestionsCount: z.number().int().min(0),
  })
  .strict();

export const examStatusChangedDetailsSchema = z
  .object({
    examId: z.string().regex(objectIdRegex, 'Invalid examId format'),
    previousStatus: z.string().min(1).max(30),
    newStatus: z.string().min(1).max(30),
    reason: z.string().max(500).optional(),
  })
  .strict();

export const examQuestionCreatedDetailsSchema = z
  .object({
    examId: z.string().regex(objectIdRegex, 'Invalid examId format'),
    questionId: z.string().regex(objectIdRegex, 'Invalid questionId format'),
    order: z.number().int().min(1),
    points: z.number().min(0),
    type: z.string().min(1).max(50),
  })
  .strict();

export const examQuestionUpdatedDetailsSchema = z
  .object({
    examId: z.string().regex(objectIdRegex, 'Invalid examId format'),
    questionId: z.string().regex(objectIdRegex, 'Invalid questionId format'),
    pointsDiff: z.number(),
    type: z.string().min(1).max(50).optional(),
  })
  .strict();

export const examQuestionDeletedDetailsSchema = z
  .object({
    examId: z.string().regex(objectIdRegex, 'Invalid examId format'),
    questionId: z.string().regex(objectIdRegex, 'Invalid questionId format'),
    points: z.number().min(0),
  })
  .strict();

export const examQuestionsImportedFromBankDetailsSchema = z
  .object({
    examId: z.string().regex(objectIdRegex, 'Invalid examId format'),
    importedCount: z.number().int().min(1),
    totalMarksAdded: z.number().min(0),
  })
  .strict();

export const questionExportedToBankDetailsSchema = z
  .object({
    examId: z.string().regex(objectIdRegex, 'Invalid examId format'),
    questionId: z.string().regex(objectIdRegex, 'Invalid questionId format'),
    bankItemId: z.string().regex(objectIdRegex, 'Invalid bankItemId format'),
  })
  .strict();

// ── Sessions & Grading Details Schemas ───────────────────────────────────────

export const examSessionStartedDetailsSchema = z
  .object({
    examId: z.string().regex(objectIdRegex, 'Invalid examId format'),
    sessionId: z.string().regex(objectIdRegex, 'Invalid sessionId format'),
  })
  .strict();

export const examSessionForceClosedDetailsSchema = z
  .object({
    examId: z.string().regex(objectIdRegex, 'Invalid examId format'),
    autoSubmittedSessionCount: z.number().int().min(0),
    reason: z.string().min(1).max(500),
    actorAdminId: z.string().regex(objectIdRegex, 'Invalid actorAdminId format'),
  })
  .strict();

export const examSessionSubmittedDetailsSchema = z
  .object({
    examId: z.string().regex(objectIdRegex, 'Invalid examId format'),
    sessionId: z.string().regex(objectIdRegex, 'Invalid sessionId format'),
    answeredCount: z.number().int().min(0),
    totalQuestions: z.number().int().min(0),
    submissionType: z.string().min(1).max(50),
  })
  .strict();

export const examGradingSubmittedDetailsSchema = z
  .object({
    examId: z.string().regex(objectIdRegex, 'Invalid examId format'),
    gradedSessionsCount: z.number().int().min(0),
    finalizedAt: z.string().datetime(),
  })
  .strict();

export const examResultsPublishedDetailsSchema = z
  .object({
    examId: z.string().regex(objectIdRegex, 'Invalid examId format'),
    publishedAt: z.string().datetime(),
  })
  .strict();

// ── Question Bank Details Schemas ────────────────────────────────────────────

export const qbItemCreatedDetailsSchema = z
  .object({
    bankItemId: z.string().regex(objectIdRegex, 'Invalid bankItemId format'),
    courseId: z.string().regex(objectIdRegex, 'Invalid courseId format'),
    type: z.string().min(1).max(50),
  })
  .strict();

export const qbItemUpdatedDetailsSchema = z
  .object({
    bankItemId: z.string().regex(objectIdRegex, 'Invalid bankItemId format'),
    courseId: z.string().regex(objectIdRegex, 'Invalid courseId format'),
    version: z.number().int().min(1),
  })
  .strict();

export const qbItemArchivedDetailsSchema = z
  .object({
    bankItemId: z.string().regex(objectIdRegex, 'Invalid bankItemId format'),
    courseId: z.string().regex(objectIdRegex, 'Invalid courseId format'),
    usageCount: z.number().int().min(0),
  })
  .strict();

export const qbItemDeletedDetailsSchema = z
  .object({
    bankItemId: z.string().regex(objectIdRegex, 'Invalid bankItemId format'),
    courseId: z.string().regex(objectIdRegex, 'Invalid courseId format'),
  })
  .strict();

// ── Action to Schema Registry Map (All 44 Actions) ───────────────────────────

export const auditActionSchemas: Record<AuditAction, z.ZodTypeAny> = {
  // Auth
  LOGIN_SUCCESS: loginSuccessDetailsSchema,
  LOGIN_FAILURE: loginFailureDetailsSchema,
  LOGOUT: logoutDetailsSchema,
  TOKEN_REFRESH: tokenRefreshDetailsSchema,
  PASSWORD_CHANGED: passwordChangedDetailsSchema,
  PASSWORD_RESET_REQUESTED: passwordResetRequestedDetailsSchema,
  PASSWORD_RESET_COMPLETED: passwordResetCompletedDetailsSchema,
  STUDENT_REGISTER: studentRegisterDetailsSchema,
  STUDENT_REGISTER_FAILED: studentRegisterFailedDetailsSchema,

  // Security
  RATE_LIMIT_BURST_SUMMARY: rateLimitBurstSummaryDetailsSchema,
  RATE_LIMIT_AUTH_ACCOUNT_EXCEEDED: rateLimitAuthAccountExceededDetailsSchema,
  SECURITY_RATE_LIMIT_EXCEEDED: securityRateLimitExceededDetailsSchema,
  SECURITY_GLOBAL_BURST_SUMMARY: securityGlobalBurstSummaryDetailsSchema,

  // User
  TEACHER_ACCOUNT_CREATED: teacherAccountCreatedDetailsSchema,
  TEACHER_STATUS_CHANGED: teacherStatusChangedDetailsSchema,
  STUDENT_REGISTRATION_PORTAL_UPDATED: studentRegistrationPortalUpdatedDetailsSchema,
  STUDENT_APPLICATION_APPROVED: studentApplicationApprovedDetailsSchema,
  STUDENT_APPLICATION_REJECTED: studentApplicationRejectedDetailsSchema,
  PROFILE_PHOTO_UPDATED: profilePhotoUpdatedDetailsSchema,
  PROFILE_PHOTO_REMOVED: profilePhotoRemovedDetailsSchema,

  // Academic
  ACADEMIC_TERM_CREATED: academicTermCreatedDetailsSchema,
  ACADEMIC_TERM_UPDATED: academicTermUpdatedDetailsSchema,
  ACADEMIC_TERM_DELETED: academicTermDeletedDetailsSchema,
  STUDENT_ENROLLED: studentEnrolledDetailsSchema,
  STUDENT_ENROLLMENT_STATUS_CHANGED: studentEnrollmentStatusChangedDetailsSchema,
  COURSE_CREATED: courseCreatedDetailsSchema,
  COURSE_UPDATED: courseUpdatedDetailsSchema,
  COURSE_DELETED: courseDeletedDetailsSchema,
  CLASS_CREATED: classCreatedDetailsSchema,
  CLASS_REPLACED: classReplacedDetailsSchema,
  CLASS_UPDATED: classUpdatedDetailsSchema,
  CLASS_DELETED: classDeletedDetailsSchema,

  // Exam
  EXAM_CREATED: examCreatedDetailsSchema,
  EXAM_UPDATED: examUpdatedDetailsSchema,
  EXAM_DELETED: examDeletedDetailsSchema,
  EXAM_STATUS_CHANGED: examStatusChangedDetailsSchema,
  EXAM_QUESTION_CREATED: examQuestionCreatedDetailsSchema,
  EXAM_QUESTION_UPDATED: examQuestionUpdatedDetailsSchema,
  EXAM_QUESTION_DELETED: examQuestionDeletedDetailsSchema,
  EXAM_QUESTIONS_IMPORTED_FROM_BANK: examQuestionsImportedFromBankDetailsSchema,
  QUESTION_EXPORTED_TO_BANK: questionExportedToBankDetailsSchema,

  // Session
  EXAM_SESSION_STARTED: examSessionStartedDetailsSchema,
  EXAM_SESSION_FORCE_CLOSED: examSessionForceClosedDetailsSchema,
  EXAM_SESSION_SUBMITTED: examSessionSubmittedDetailsSchema,

  // Grading
  EXAM_GRADING_SUBMITTED: examGradingSubmittedDetailsSchema,
  EXAM_RESULTS_PUBLISHED: examResultsPublishedDetailsSchema,

  // Question Bank
  QB_ITEM_CREATED: qbItemCreatedDetailsSchema,
  QB_ITEM_UPDATED: qbItemUpdatedDetailsSchema,
  QB_ITEM_ARCHIVED: qbItemArchivedDetailsSchema,
  QB_ITEM_DELETED: qbItemDeletedDetailsSchema,
};

// ── Complete Top-Level Public DTO Validator ─────────────────────────────────

const allActions = Object.values(AuditAction) as [string, ...string[]];
const allCategories = Object.values(AuditCategory) as [string, ...string[]];

export const publicAuditLogDtoSchema = z
  .object({
    id: z.string().regex(objectIdRegex, 'Invalid audit log ID format'),
    action: z.enum(allActions),
    category: z.enum(allCategories),
    actor: z
      .object({
        type: z.enum(['AUTHENTICATED', 'ANONYMOUS', 'SYSTEM']),
        id: z.string().regex(objectIdRegex, 'Invalid actor ID format').optional(),
        role: z.string().min(1).max(30),
      })
      .strict(),
    target: z
      .object({
        type: z.string().min(1).max(30),
        id: z.string().regex(objectIdRegex, 'Invalid target ID format'),
      })
      .strict()
      .optional(),
    details: z.record(z.unknown()),
    createdAt: z.string().datetime(),
  })
  .strict()
  .refine(
    (data) => {
      const expectedCategory = actionCategoryMap[data.action as AuditAction];
      return expectedCategory === data.category;
    },
    {
      message: 'Action does not match Category',
      path: ['category'],
    },
  );
