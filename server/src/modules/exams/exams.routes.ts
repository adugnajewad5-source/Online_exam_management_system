import { Router, Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import {
  AcademicStatus,
  ApplicationStatus,
  EnrollmentStatus,
  ExamStatus,
  ExamType,
  QuestionDifficulty,
  QuestionType,
  SessionStatus,
  ShowCorrectAnswers,
  SubmissionType,
  UserRole,
  UserStatus,
  MAX_BATCH_SAVE_ANSWERS,
  type BatchSaveAnswersDto,
  type BatchSaveAnswersItemDto,
  type BatchSaveAnswersResponseDto,
  type BatchSaveAnswersResultItemDto,
  type BatchSaveStatus,
  type ExamSessionAnswerDto,
  type ExamSessionSyncResponseDto,
  type StudentExamSummaryDto,
  type StudentQuestionDto,
  type StudentSessionDetailsDto,
  type StudentSittingStatus,
  type SubmitExamSessionResponseDto,
  type ExamGradingRosterResponseDto,
  type GradingRosterItemDto,
  type TeacherGradingSessionDetailDto,
  type TeacherGradingQuestionItemDto,
  type GradeSessionAnswersResponseDto,
  type SubmitGradingResponseDto,
  type GradeQuestionDto,
  type GradeSessionAnswersDto,
  type StudentExamResultSummaryDto,
  type StudentExamResultsResponseDto,
  type StudentExamResultDto,
  type StudentQuestionResultItemDto,
  QuestionBankItemStatus,
  AuditAction,
  AuditCategory,
  NotificationType,
} from '@exam-system/shared';
import {
  conflict,
  forbidden,
  notFound,
  unauthorized,
  unprocessable,
} from '../../middleware/errorHandler';
import { authenticateToken, requireRole } from '../auth/auth.middleware';
import { recordAuditEvent } from '../audit/audit.service';
import {
  sendCriticalNotification,
  sendCriticalBulkNotifications,
} from '../notifications/notifications.service';
import { AcademicTerm } from '../academic/academicTerm.model';
import { Class } from '../academic/class.model';
import { Course } from '../academic/course.model';
import { Enrollment } from '../academic/enrollment.model';
import { User } from '../auth/user.model';
import { Exam, type ExamDocument, type ExamStatusHistoryRecord } from './exam.model';
import { Question, type QuestionDocument } from './question.model';
import { QuestionBankItem } from '../questionBank/questionBank.model';
import { ExamSession, type ExamSessionDocument, type ExamSessionAnswer } from './examSession.model';
import {
  computeEffectiveDeadline,
  calculateSessionAnsweredCount,
  checkAndExpireSessionInTransaction,
} from './examExpiry.service';
import {
  calculateExamSessionTotals,
  evaluateSessionAnswers,
  verifyExamAuthoritativePoints,
} from './autoGrading.service';
import { buildExamGradebookCsv, type GradebookRowData } from './csvUtils';
import { generateResultSlipPdf, calculateLetterGrade } from './pdfGenerator';
import { computeExamAnalytics } from './examAnalytics.service';
import { getStudentCumulativeAcademicHistory } from '../academic/academicHistory.service';

const router = Router();

function asyncRoute(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<void>,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    void handler(req, res, next).catch(next);
  };
}

function shuffleArray<T>(array: T[]): T[] {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const temp = result[i]!;
    result[i] = result[j]!;
    result[j] = temp;
  }
  return result;
}

async function getAuthoritativeMongoNow(
  filterCollection: mongoose.Model<any>,
  documentId: mongoose.Types.ObjectId,
  clientSession?: mongoose.ClientSession,
): Promise<Date> {
  const pipeline = [
    { $match: { _id: documentId } },
    { $project: { _id: 0, now: '$$NOW' } },
  ];
  const query = filterCollection.aggregate<{ now: Date }>(pipeline);
  if (clientSession) {
    query.session(clientSession);
  }
  const result = await query.exec();
  if (!result || result.length === 0 || !result[0] || !(result[0].now instanceof Date)) {
    throw new Error('Failed to retrieve authoritative MongoDB cluster timestamp ($$NOW)');
  }
  return result[0].now;
}

function validateSubmittedAnswerValue(
  question: QuestionDocument,
  value: unknown,
): { isValid: boolean; error?: string } {
  const validOptionIds = new Set<string>();
  if (question.options && Array.isArray(question.options)) {
    for (const opt of question.options) {
      if (opt && typeof opt.id === 'string') {
        validOptionIds.add(opt.id);
      }
    }
  }

  switch (question.type) {
    case QuestionType.MCQ_SINGLE: {
      if (value === null) {
        return { isValid: true };
      }
      if (typeof value !== 'string') {
        return { isValid: false, error: 'MCQ_SINGLE answer must be an option id string or null' };
      }
      if (value.length > 100) {
        return { isValid: false, error: 'Option id exceeds maximum length of 100 characters' };
      }
      if (!validOptionIds.has(value)) {
        return { isValid: false, error: 'Selected option does not belong to this question' };
      }
      return { isValid: true };
    }

    case QuestionType.MCQ_MULTI: {
      if (Array.isArray(value) && value.length === 0) {
        return { isValid: true };
      }
      if (!Array.isArray(value)) {
        return { isValid: false, error: 'MCQ_MULTI answer must be an array of option id strings or []' };
      }
      if (value.length > validOptionIds.size) {
        return { isValid: false, error: 'Too many options selected' };
      }
      const seen = new Set<string>();
      for (const item of value) {
        if (typeof item !== 'string' || item.length > 100) {
          return { isValid: false, error: 'All option ids must be strings <= 100 characters' };
        }
        if (seen.has(item)) {
          return { isValid: false, error: 'Duplicate option selections are not permitted' };
        }
        seen.add(item);
        if (!validOptionIds.has(item)) {
          return { isValid: false, error: `Option id '${item}' does not belong to this question` };
        }
      }
      return { isValid: true };
    }

    case QuestionType.TRUE_FALSE: {
      if (value === null) {
        return { isValid: true };
      }
      if (typeof value !== 'boolean') {
        return { isValid: false, error: 'TRUE_FALSE answer must be a boolean (true/false) or null' };
      }
      return { isValid: true };
    }

    case QuestionType.SHORT_ANSWER: {
      if (value === '') {
        return { isValid: true };
      }
      if (typeof value !== 'string') {
        return { isValid: false, error: 'SHORT_ANSWER answer must be a string or ""' };
      }
      if (value.length > 1000) {
        return { isValid: false, error: 'SHORT_ANSWER answer exceeds maximum length of 1,000 characters' };
      }
      return { isValid: true };
    }

    case QuestionType.ESSAY: {
      if (value === '') {
        return { isValid: true };
      }
      if (typeof value !== 'string') {
        return { isValid: false, error: 'ESSAY answer must be a string or ""' };
      }
      if (value.length > 50000) {
        return { isValid: false, error: 'ESSAY answer exceeds maximum length of 50,000 characters' };
      }
      return { isValid: true };
    }

    default:
      return { isValid: false, error: 'Unsupported question type' };
  }
}

function serializeSessionAnswers(
  answers?:
    | Map<
        string,
        {
          questionId: string;
          value: unknown;
          savedAt: Date;
          version?: number;
          flaggedForReview?: boolean;
        }
      >
    | Record<
        string,
        {
          questionId: string;
          value: unknown;
          savedAt: Date;
          version?: number;
          flaggedForReview?: boolean;
        }
      >,
): Record<string, ExamSessionAnswerDto> {
  const result: Record<string, ExamSessionAnswerDto> = {};
  if (!answers) return result;

  if (
    answers instanceof Map ||
    typeof (answers as unknown as { entries?: unknown }).entries === 'function'
  ) {
    for (const [qId, ans] of (
      answers as unknown as Map<
        string,
        {
          questionId: string;
          value: unknown;
          savedAt: Date;
          version?: number;
          flaggedForReview?: boolean;
        }
      >
    ).entries()) {
      if (!ans) continue;
      result[qId] = {
        questionId: ans.questionId || qId,
        value: ans.value,
        savedAt:
          ans.savedAt instanceof Date
            ? ans.savedAt.toISOString()
            : new Date(ans.savedAt).toISOString(),
        version: ans.version ?? 1,
        flaggedForReview: ans.flaggedForReview ?? false,
      };
    }
  } else if (typeof answers === 'object') {
    for (const [qId, ans] of Object.entries(answers)) {
      if (!ans) continue;
      result[qId] = {
        questionId: ans.questionId || qId,
        value: ans.value,
        savedAt:
          ans.savedAt instanceof Date
            ? ans.savedAt.toISOString()
            : new Date(ans.savedAt).toISOString(),
        version: ans.version ?? 1,
        flaggedForReview: ans.flaggedForReview ?? false,
      };
    }
  }
  return result;
}

function sortQuestionsByOrder(
  questions: Array<{
    _id: mongoose.Types.ObjectId;
    id?: string;
    order: number;
    type: QuestionType;
    prompt: string;
    options?: Array<{ id: string; text: string }>;
    points: number;
    difficulty: QuestionDifficulty;
    image?: {
      url: string;
      altText?: string | undefined;
      width?: number | undefined;
      height?: number | undefined;
    } | undefined;
  }>,
  orderIds?: string[],
): StudentQuestionDto[] {
  const questionMap = new Map(questions.map((q) => [q._id.toString(), q]));
  const ordered: StudentQuestionDto[] = [];
  if (orderIds && orderIds.length > 0) {
    for (const id of orderIds) {
      const q = questionMap.get(id);
      if (q) {
        ordered.push({
          id: q.id || q._id.toString(),
          order: q.order,
          type: q.type,
          prompt: q.prompt,
          options: q.options ? q.options.map((o) => ({ id: o.id, text: o.text })) : undefined,
          points: q.points,
          difficulty: q.difficulty,
          image: q.image
            ? {
                url: q.image.url,
                altText: q.image.altText,
                width: q.image.width,
                height: q.image.height,
              }
            : undefined,
        });
        questionMap.delete(id);
      }
    }
  }
  for (const q of questionMap.values()) {
    ordered.push({
      id: q.id || q._id.toString(),
      order: q.order,
      type: q.type,
      prompt: q.prompt,
      options: q.options ? q.options.map((o) => ({ id: o.id, text: o.text })) : undefined,
      points: q.points,
      difficulty: q.difficulty,
      image: q.image
        ? {
            url: q.image.url,
            altText: q.image.altText,
            width: q.image.width,
            height: q.image.height,
          }
        : undefined,
    });
  }
  return ordered;
}

// ── Validation Schemas ─────────────────────────────────────────────────────────

const optionSchema = z.object({
  id: z.string().trim().min(1, 'Option ID is required'),
  text: z.string().trim().min(1, 'Option text is required'),
});

const createQuestionSchema = z
  .object({
    order: z.number().int().positive().optional(),
    type: z.enum([
      QuestionType.MCQ_SINGLE,
      QuestionType.MCQ_MULTI,
      QuestionType.TRUE_FALSE,
      QuestionType.SHORT_ANSWER,
      QuestionType.ESSAY,
    ]),
    prompt: z.string().trim().min(1, 'Question prompt is required').max(10000),
    options: z.array(optionSchema).optional(),
    correctAnswer: z.unknown(),
    explanation: z.string().trim().max(5000).optional(),
    points: z.number().positive('Points must be greater than zero').default(1),
    difficulty: z
      .enum([QuestionDifficulty.EASY, QuestionDifficulty.MEDIUM, QuestionDifficulty.HARD])
      .default(QuestionDifficulty.MEDIUM),
  })
  .superRefine((data, ctx) => {
    // 1. MCQ Single validation
    if (data.type === QuestionType.MCQ_SINGLE) {
      if (!data.options || data.options.length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Single-choice MCQ must have at least 2 options',
          path: ['options'],
        });
        return;
      }
      const optionIds = new Set(data.options.map((o) => o.id));
      if (typeof data.correctAnswer !== 'string' || !optionIds.has(data.correctAnswer)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Correct answer must match a valid option ID',
          path: ['correctAnswer'],
        });
      }
    }

    // 2. MCQ Multi validation
    if (data.type === QuestionType.MCQ_MULTI) {
      if (!data.options || data.options.length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Multiple-choice MCQ must have at least 2 options',
          path: ['options'],
        });
        return;
      }
      const optionIds = new Set(data.options.map((o) => o.id));
      if (
        !Array.isArray(data.correctAnswer) ||
        data.correctAnswer.length === 0 ||
        !data.correctAnswer.every((id) => typeof id === 'string' && optionIds.has(id))
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Correct answer must be an array of matching option IDs',
          path: ['correctAnswer'],
        });
      }
    }

    // 3. True / False validation
    if (data.type === QuestionType.TRUE_FALSE) {
      if (typeof data.correctAnswer !== 'boolean') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'True/False correct answer must be a boolean (true or false)',
          path: ['correctAnswer'],
        });
      }
    }

    // 4. Short Answer validation
    if (data.type === QuestionType.SHORT_ANSWER) {
      if (typeof data.correctAnswer !== 'string' || !data.correctAnswer.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Short answer must provide a non-empty text answer or keyword key',
          path: ['correctAnswer'],
        });
      }
    }

    // 5. Essay validation
    if (data.type === QuestionType.ESSAY) {
      if (data.correctAnswer === undefined || data.correctAnswer === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Essay must provide an evaluation guide or rubric in correctAnswer',
          path: ['correctAnswer'],
        });
      }
    }
  });

const updateQuestionSchema = z
  .object({
    order: z.number().int().positive().optional(),
    type: z
      .enum([
        QuestionType.MCQ_SINGLE,
        QuestionType.MCQ_MULTI,
        QuestionType.TRUE_FALSE,
        QuestionType.SHORT_ANSWER,
        QuestionType.ESSAY,
      ])
      .optional(),
    prompt: z.string().trim().min(1).max(10000).optional(),
    options: z.array(optionSchema).optional(),
    correctAnswer: z.unknown().optional(),
    explanation: z.string().trim().max(5000).optional(),
    points: z.number().positive().optional(),
    difficulty: z
      .enum([QuestionDifficulty.EASY, QuestionDifficulty.MEDIUM, QuestionDifficulty.HARD])
      .optional(),
  });

const importBankQuestionsSchema = z.object({
  bankItemIds: z
    .array(
      z.string().refine((id) => mongoose.isValidObjectId(id), {
        message: 'Invalid bank item ID format',
      }),
    )
    .min(1, 'At least one Question Bank item ID must be provided')
    .max(50, 'Cannot import more than 50 Question Bank items at once')
    .refine((ids) => new Set(ids).size === ids.length, {
      message: 'Duplicate bank item IDs detected in import request',
    }),
});

const exportQuestionToBankSchema = z.object({
  tags: z.array(z.string().trim().max(50)).optional().default([]),
});

const createExamSchema = z
  .object({
    classId: z.string().refine((val) => mongoose.isValidObjectId(val), {
      message: 'Invalid class section ID format',
    }),
    title: z.string().trim().min(1, 'Title is required').max(150),
    description: z.string().trim().max(2000).optional(),
    instructions: z.string().trim().max(5000).optional(),
    type: z.enum([ExamType.QUIZ, ExamType.MIDTERM, ExamType.FINAL, ExamType.PRACTICE]),
    durationMinutes: z.number().int().min(5, 'Minimum duration is 5 minutes').max(360),
    passingMarks: z.number().min(0).optional(),
    availableFrom: z.string().datetime({ message: 'availableFrom must be a valid ISO date string' }),
    availableTo: z.string().datetime({ message: 'availableTo must be a valid ISO date string' }),
    showCorrectAnswers: z
      .enum([
        ShowCorrectAnswers.NEVER,
        ShowCorrectAnswers.AFTER_SUBMISSION,
        ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED,
      ])
      .default(ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED),
    shuffleQuestions: z.boolean().default(false),
  })
  .refine(
    (data) => new Date(data.availableTo) > new Date(data.availableFrom),
    {
      message: 'availableTo date must be after availableFrom date',
      path: ['availableTo'],
    },
  );

const updateExamSchema = z
  .object({
    title: z.string().trim().min(1).max(150).optional(),
    description: z.string().trim().max(2000).optional(),
    instructions: z.string().trim().max(5000).optional(),
    type: z.enum([ExamType.QUIZ, ExamType.MIDTERM, ExamType.FINAL, ExamType.PRACTICE]).optional(),
    durationMinutes: z.number().int().min(5).max(360).optional(),
    passingMarks: z.number().min(0).optional(),
    availableFrom: z.string().datetime().optional(),
    availableTo: z.string().datetime().optional(),
    showCorrectAnswers: z
      .enum([
        ShowCorrectAnswers.NEVER,
        ShowCorrectAnswers.AFTER_SUBMISSION,
        ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED,
      ])
      .optional(),
    shuffleQuestions: z.boolean().optional(),
  })
  .refine(
    (data) => {
      if (data.availableFrom && data.availableTo) {
        return new Date(data.availableTo) > new Date(data.availableFrom);
      }
      return true;
    },
    {
      message: 'availableTo date must be after availableFrom date',
      path: ['availableTo'],
    },
  );

const adminUpdateExamStatusSchema = z.object({
  status: z.enum([
    ExamStatus.DRAFT,
    ExamStatus.SCHEDULED,
    ExamStatus.ACTIVE,
    ExamStatus.CLOSED,
    ExamStatus.PUBLISHED,
  ]),
  expectedCurrentStatus: z.enum([
    ExamStatus.DRAFT,
    ExamStatus.SCHEDULED,
    ExamStatus.ACTIVE,
    ExamStatus.CLOSED,
    ExamStatus.GRADING_COMPLETE,
    ExamStatus.PUBLISHED,
  ]),
  reason: z
    .string()
    .trim()
    .min(10, 'A meaningful reason of at least 10 characters is required for administrative status overrides')
    .max(1000, 'Reason cannot exceed 1000 characters'),
});

// ── Teacher Examination Endpoints ─────────────────────────────────────────────

router.get(
  '/my-assigned',
  authenticateToken,
  requireRole(UserRole.TEACHER),
  asyncRoute(async (req, res) => {
    if (!req.user || !mongoose.isValidObjectId(req.user.id)) {
      throw unauthorized('Teacher account session is invalid');
    }

    const teacherId = new mongoose.Types.ObjectId(req.user.id);

    const exams = await Exam.find({ teacherId })
      .populate<{
        classId: {
          _id: mongoose.Types.ObjectId;
          sectionCode: string;
          capacity: number;
          enrolledCount: number;
        } | null;
      }>('classId', 'sectionCode capacity enrolledCount')
      .populate<{
        courseId: {
          _id: mongoose.Types.ObjectId;
          code: string;
          title: string;
          department: string;
        } | null;
      }>('courseId', 'code title department')
      .populate<{
        termId: {
          _id: mongoose.Types.ObjectId;
          code: string;
          name: string;
          isCurrent: boolean;
        } | null;
      }>('termId', 'code name isCurrent')
      .sort({ createdAt: -1 });

    const examIds = exams.map((e) => e._id);
    const questionCounts = await Question.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
      { $match: { examId: { $in: examIds } } },
      { $group: { _id: '$examId', count: { $sum: 1 } } },
    ]);
    const countMap = new Map<string, number>(
      questionCounts.map((q) => [q._id.toString(), q.count]),
    );

    res.json({
      success: true,
      data: {
        items: exams.map((item) => ({
          id: item.id,
          classId: item.classId ? item.classId._id.toString() : '',
          courseId: item.courseId ? item.courseId._id.toString() : '',
          termId: item.termId ? item.termId._id.toString() : '',
          teacherId: item.teacherId.toString(),
          title: item.title,
          description: item.description,
          instructions: item.instructions,
          type: item.type,
          durationMinutes: item.durationMinutes,
          totalMarks: item.totalMarks,
          passingMarks: item.passingMarks,
          availableFrom: item.availableFrom.toISOString(),
          availableTo: item.availableTo.toISOString(),
          status: item.status,
          showCorrectAnswers: item.showCorrectAnswers,
          shuffleQuestions: item.shuffleQuestions,
          questionCount: countMap.get(item.id) ?? 0,
          class: item.classId
            ? {
                id: item.classId._id.toString(),
                sectionCode: item.classId.sectionCode,
                capacity: item.classId.capacity,
                enrolledCount: item.classId.enrolledCount,
              }
            : undefined,
          course: item.courseId
            ? {
                id: item.courseId._id.toString(),
                code: item.courseId.code,
                title: item.courseId.title,
                department: item.courseId.department,
              }
            : undefined,
          term: item.termId
            ? {
                id: item.termId._id.toString(),
                code: item.termId.code,
                name: item.termId.name,
                isCurrent: item.termId.isCurrent,
              }
            : undefined,
          createdAt: item.createdAt.toISOString(),
          updatedAt: item.updatedAt.toISOString(),
        })),
      },
    });
  }),
);

router.post(
  '/',
  authenticateToken,
  requireRole(UserRole.TEACHER),
  asyncRoute(async (req, res) => {
    if (!req.user || !mongoose.isValidObjectId(req.user.id)) {
      throw unauthorized('Teacher account session is invalid');
    }

    const input = createExamSchema.parse(req.body);

    // 1. Verify class section exists and is active
    const classSection = await Class.findById(input.classId);
    if (!classSection) {
      throw notFound('Class section');
    }

    if (classSection.status !== AcademicStatus.ACTIVE) {
      throw unprocessable('Cannot create an examination for an inactive or archived class section');
    }

    // 2. Strict teacher ownership check
    if (classSection.teacherId.toString() !== req.user.id) {
      throw forbidden('You are not authorized to create examinations for this class section');
    }

    // 3. Strict parent term active verification
    const term = await AcademicTerm.findById(classSection.termId);
    if (!term || term.status === AcademicStatus.ARCHIVED) {
      throw unprocessable('Cannot create an examination for a class under an archived academic term');
    }

    // 4. Create exam in draft status with referential consistency copied directly from class
    const exam = await Exam.create({
      classId: classSection._id,
      courseId: classSection.courseId,
      termId: classSection.termId,
      teacherId: new mongoose.Types.ObjectId(req.user.id),
      title: input.title,
      description: input.description,
      instructions: input.instructions,
      type: input.type,
      durationMinutes: input.durationMinutes,
      totalMarks: 0,
      passingMarks: input.passingMarks,
      availableFrom: new Date(input.availableFrom),
      availableTo: new Date(input.availableTo),
      status: ExamStatus.DRAFT,
      showCorrectAnswers: input.showCorrectAnswers,
      shuffleQuestions: input.shuffleQuestions,
    });

    res.status(201).json({
      success: true,
      data: {
        id: exam.id,
        classId: exam.classId.toString(),
        courseId: exam.courseId.toString(),
        termId: exam.termId.toString(),
        teacherId: exam.teacherId.toString(),
        title: exam.title,
        description: exam.description,
        instructions: exam.instructions,
        type: exam.type,
        durationMinutes: exam.durationMinutes,
        totalMarks: exam.totalMarks,
        passingMarks: exam.passingMarks,
        availableFrom: exam.availableFrom.toISOString(),
        availableTo: exam.availableTo.toISOString(),
        status: exam.status,
        showCorrectAnswers: exam.showCorrectAnswers,
        shuffleQuestions: exam.shuffleQuestions,
        createdAt: exam.createdAt.toISOString(),
        updatedAt: exam.updatedAt.toISOString(),
      },
      message: 'Examination draft created successfully',
    });
  }),
);

// ── Admin Examination Directory Oversight Endpoint ───────────────────────────

router.get(
  '/admin/oversight',
  authenticateToken,
  requireRole(UserRole.ADMIN),
  asyncRoute(async (req, res) => {
    // 1. Pagination parameters
    const page = Math.max(1, parseInt(req.query.page as string, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string, 10) || 20));
    const skip = (page - 1) * limit;

    // 2. Query filters
    const filter: mongoose.FilterQuery<ExamDocument> = {};

    const statusParam = req.query.status as string | undefined;
    if (statusParam && Object.values(ExamStatus).includes(statusParam as ExamStatus)) {
      filter.status = statusParam as ExamStatus;
    }

    const typeParam = req.query.type as string | undefined;
    if (typeParam && Object.values(ExamType).includes(typeParam as ExamType)) {
      filter.type = typeParam as ExamType;
    }

    const termParam = req.query.termId || req.query.term;
    if (termParam && typeof termParam === 'string' && mongoose.isValidObjectId(termParam)) {
      filter.termId = new mongoose.Types.ObjectId(termParam);
    }

    const courseParam = req.query.courseId || req.query.course;
    if (courseParam && typeof courseParam === 'string' && mongoose.isValidObjectId(courseParam)) {
      filter.courseId = new mongoose.Types.ObjectId(courseParam);
    }

    const teacherParam = req.query.teacherId || req.query.teacher;
    if (teacherParam && typeof teacherParam === 'string' && mongoose.isValidObjectId(teacherParam)) {
      filter.teacherId = new mongoose.Types.ObjectId(teacherParam);
    }

    const searchParam = (req.query.search as string | undefined)?.trim();
    if (searchParam) {
      const searchRegex = new RegExp(searchParam.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

      const [matchedCourses, matchedTeachers, matchedClasses] = await Promise.all([
        Course.find({
          $or: [{ code: searchRegex }, { title: searchRegex }, { department: searchRegex }],
        }).select('_id'),
        User.find({
          role: UserRole.TEACHER,
          $or: [{ name: searchRegex }, { email: searchRegex }],
        }).select('_id'),
        Class.find({
          sectionCode: searchRegex,
        }).select('_id'),
      ]);

      const courseIds = matchedCourses.map((c) => c._id);
      const teacherIds = matchedTeachers.map((t) => t._id);
      const classIds = matchedClasses.map((cl) => cl._id);

      filter.$or = [
        { title: searchRegex },
        { description: searchRegex },
        { courseId: { $in: courseIds } },
        { teacherId: { $in: teacherIds } },
        { classId: { $in: classIds } },
      ];
    }

    // 3. Document count & pagination
    const total = await Exam.countDocuments(filter);
    const totalPages = Math.ceil(total / limit) || 1;

    // 4. Fetch populated examinations
    const exams = await Exam.find(filter)
      .populate<{
        classId: {
          _id: mongoose.Types.ObjectId;
          sectionCode: string;
          capacity: number;
          enrolledCount: number;
        } | null;
      }>('classId', 'sectionCode capacity enrolledCount')
      .populate<{
        courseId: {
          _id: mongoose.Types.ObjectId;
          code: string;
          title: string;
          department: string;
        } | null;
      }>('courseId', 'code title department')
      .populate<{
        termId: {
          _id: mongoose.Types.ObjectId;
          code: string;
          name: string;
          isCurrent: boolean;
        } | null;
      }>('termId', 'code name isCurrent')
      .populate<{
        teacherId: {
          _id: mongoose.Types.ObjectId;
          name: string;
          email: string;
        } | null;
      }>('teacherId', 'name email')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);

    // 5. Aggregate question counts and session statistics
    const examIds = exams.map((e) => e._id);

    const [questionCounts, sessionStatsList] = await Promise.all([
      Question.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
        { $match: { examId: { $in: examIds } } },
        { $group: { _id: '$examId', count: { $sum: 1 } } },
      ]),
      ExamSession.aggregate<{
        _id: mongoose.Types.ObjectId;
        totalSessions: number;
        activeSessions: number;
        submittedSessions: number;
        expiredSessions: number;
      }>([
        { $match: { examId: { $in: examIds } } },
        {
          $group: {
            _id: '$examId',
            totalSessions: { $sum: 1 },
            activeSessions: {
              $sum: { $cond: [{ $eq: ['$status', SessionStatus.ACTIVE] }, 1, 0] },
            },
            submittedSessions: {
              $sum: { $cond: [{ $eq: ['$status', SessionStatus.SUBMITTED] }, 1, 0] },
            },
            expiredSessions: {
              $sum: { $cond: [{ $eq: ['$status', SessionStatus.EXPIRED] }, 1, 0] },
            },
          },
        },
      ]),
    ]);

    const questionCountMap = new Map<string, number>(
      questionCounts.map((q) => [q._id.toString(), q.count]),
    );

    const sessionStatsMap = new Map<
      string,
      {
        totalSessions: number;
        activeSessions: number;
        submittedSessions: number;
        expiredSessions: number;
        gradedSessions: number;
      }
    >(
      sessionStatsList.map((s) => [
        s._id.toString(),
        {
          totalSessions: s.totalSessions,
          activeSessions: s.activeSessions,
          submittedSessions: s.submittedSessions,
          expiredSessions: s.expiredSessions,
          gradedSessions: s.submittedSessions,
        },
      ]),
    );

    // 6. Map to lightweight summary DTOs (omitting question arrays)
    const items = exams.map((item) => {
      const stats = sessionStatsMap.get(item.id) ?? {
        totalSessions: 0,
        activeSessions: 0,
        submittedSessions: 0,
        expiredSessions: 0,
        gradedSessions: 0,
      };

      return {
        id: item.id,
        classId: item.classId ? item.classId._id.toString() : '',
        courseId: item.courseId ? item.courseId._id.toString() : '',
        termId: item.termId ? item.termId._id.toString() : '',
        teacherId: item.teacherId ? item.teacherId._id.toString() : '',
        title: item.title,
        description: item.description,
        instructions: item.instructions,
        type: item.type,
        durationMinutes: item.durationMinutes,
        totalMarks: item.totalMarks,
        passingMarks: item.passingMarks,
        availableFrom: item.availableFrom.toISOString(),
        availableTo: item.availableTo.toISOString(),
        status: item.status,
        showCorrectAnswers: item.showCorrectAnswers,
        shuffleQuestions: item.shuffleQuestions,
        questionCount: questionCountMap.get(item.id) ?? 0,
        sessionStats: stats,
        class: item.classId
          ? {
              id: item.classId._id.toString(),
              sectionCode: item.classId.sectionCode,
              capacity: item.classId.capacity,
              enrolledCount: item.classId.enrolledCount,
            }
          : undefined,
        course: item.courseId
          ? {
              id: item.courseId._id.toString(),
              code: item.courseId.code,
              title: item.courseId.title,
              department: item.courseId.department,
            }
          : undefined,
        term: item.termId
          ? {
              id: item.termId._id.toString(),
              code: item.termId.code,
              name: item.termId.name,
              isCurrent: item.termId.isCurrent,
            }
          : undefined,
        teacher: item.teacherId
          ? {
              id: item.teacherId._id.toString(),
              name: item.teacherId.name,
              email: item.teacherId.email,
            }
          : undefined,
        createdAt: item.createdAt.toISOString(),
        updatedAt: item.updatedAt.toISOString(),
      };
    });

    res.json({
      success: true,
      data: {
        items,
        total,
        page,
        limit,
        totalPages,
      },
    });
  }),
);

// ── Student Examination Discovery ─────────────────────────────────────────────

router.get(
  '/student/my-exams',
  authenticateToken,
  requireRole(UserRole.STUDENT),
  asyncRoute(async (req, res) => {
    if (!req.user || !mongoose.isValidObjectId(req.user.id)) {
      throw unauthorized('Student account session is invalid');
    }

    const studentId = new mongoose.Types.ObjectId(req.user.id);
    const studentUser = await User.findById(studentId);
    if (
      !studentUser ||
      studentUser.role !== UserRole.STUDENT ||
      studentUser.status !== UserStatus.ACTIVE ||
      studentUser.applicationStatus !== ApplicationStatus.APPROVED
    ) {
      throw forbidden('Student account is not active or approved');
    }

    // Find all active enrollments for the student
    const enrollments = await Enrollment.find({
      studentId,
      status: EnrollmentStatus.ENROLLED,
    });

    if (enrollments.length === 0) {
      res.json({
        success: true,
        data: {
          items: [],
          total: 0,
        },
      });
      return;
    }

    const classIds = enrollments.map((e) => e.classId);

    // Find all non-draft exams for these class sections
    const exams = await Exam.find({
      classId: { $in: classIds },
      status: { $ne: ExamStatus.DRAFT },
    })
      .populate<{
        classId: {
          _id: mongoose.Types.ObjectId;
          sectionCode: string;
        } | null;
      }>('classId', 'sectionCode')
      .populate<{
        courseId: {
          _id: mongoose.Types.ObjectId;
          code: string;
          title: string;
          department?: string;
        } | null;
      }>('courseId', 'code title department')
      .populate<{
        termId: {
          _id: mongoose.Types.ObjectId;
          code: string;
          name: string;
        } | null;
      }>('termId', 'code name')
      .populate<{
        teacherId: {
          _id: mongoose.Types.ObjectId;
          name: string;
          email: string;
        } | null;
      }>('teacherId', 'name email')
      .sort({ availableFrom: 1, createdAt: -1 });

    if (exams.length === 0) {
      res.json({
        success: true,
        data: {
          items: [],
          total: 0,
        },
      });
      return;
    }

    const examIds = exams.map((e) => e._id);

    // Fetch student's sessions for these exams
    const sessions = await ExamSession.find({
      examId: { $in: examIds },
      studentId,
    });
    const sessionByExamId = new Map(sessions.map((s) => [s.examId.toString(), s]));

    // Fetch questions with metadata needed for questionCount and legacy answeredCount fallback
    const questions = await Question.find({ examId: { $in: examIds } })
      .select('_id examId type options');

    const questionsByExamId = new Map<
      string,
      Array<{
        _id: mongoose.Types.ObjectId;
        type: QuestionType;
        options?: Array<{ id: string; text?: string }>;
      }>
    >();
    for (const q of questions) {
      const eId = q.examId.toString();
      let qList = questionsByExamId.get(eId);
      if (!qList) {
        qList = [];
        questionsByExamId.set(eId, qList);
      }
      qList.push(q);
    }

    // Authoritative MongoDB cluster time for availability and expiry evaluations
    let mongoNow: Date;
    try {
      mongoNow = await getAuthoritativeMongoNow(User, studentId);
    } catch {
      throw forbidden('Failed to obtain authoritative database cluster time for student examination discovery');
    }

    const items: StudentExamSummaryDto[] = [];

    for (const exam of exams) {
      const session = sessionByExamId.get(exam._id.toString());
      const examQuestions = questionsByExamId.get(exam._id.toString()) || [];
      let sittingStatus: StudentSittingStatus = 'not_started';
      let sessionDto: StudentExamSummaryDto['session'] = undefined;

      if (session) {
        const { effectiveDeadline, submissionType } = computeEffectiveDeadline(
          session.startedAt,
          exam.durationMinutes,
          exam.availableTo,
        );

        let sessionStatus = session.status;
        let sessionSubmissionType = session.submissionType;
        let sessionSubmittedAt = session.submittedAt;

        // If session is active and database cluster time reached deadline,
        // execute atomic transition inside transaction
        if (sessionStatus === SessionStatus.ACTIVE && mongoNow >= effectiveDeadline) {
          const mongoSession = await mongoose.startSession();
          try {
            await mongoSession.withTransaction(async () => {
              // Reset mutable response state at the beginning of each transaction attempt
              sessionStatus = session.status;
              sessionSubmissionType = session.submissionType;
              sessionSubmittedAt = session.submittedAt;

              const expiryResult = await checkAndExpireSessionInTransaction(
                session._id,
                mongoSession,
              );
              if (
                expiryResult.outcome === 'expired_now' ||
                expiryResult.outcome === 'already_expired'
              ) {
                sessionStatus = SessionStatus.EXPIRED;
                sessionSubmissionType = expiryResult.submissionType ?? submissionType;
                sessionSubmittedAt = expiryResult.submittedAt ?? effectiveDeadline;
              } else if (expiryResult.outcome === 'already_submitted') {
                sessionStatus = SessionStatus.SUBMITTED;
                sessionSubmissionType = expiryResult.submissionType;
                sessionSubmittedAt = expiryResult.submittedAt;
              }
            });
          } finally {
            await mongoSession.endSession();
          }
        }

        if (sessionStatus === SessionStatus.SUBMITTED) {
          sittingStatus = 'submitted';
        } else if (sessionStatus === SessionStatus.EXPIRED) {
          sittingStatus = 'expired';
        } else {
          sittingStatus = 'active';
        }

        const answeredCount =
          typeof session.answeredCount === 'number'
            ? session.answeredCount
            : calculateSessionAnsweredCount(session.answers, examQuestions);

        sessionDto = {
          id: session.id,
          status: sessionStatus,
          startedAt: session.startedAt.toISOString(),
          expiresAt: effectiveDeadline.toISOString(),
          submittedAt: sessionSubmittedAt?.toISOString(),
          submissionType: sessionSubmissionType,
          answeredCount,
        };
      } else {
        if (mongoNow > exam.availableTo || exam.status === ExamStatus.CLOSED) {
          sittingStatus = 'missed';
        } else {
          sittingStatus = 'not_started';
        }
      }

      items.push({
        id: exam.id,
        classId: exam.classId?._id ? exam.classId._id.toString() : String(exam.classId),
        courseId: exam.courseId?._id ? exam.courseId._id.toString() : String(exam.courseId),
        termId: exam.termId?._id ? exam.termId._id.toString() : String(exam.termId),
        teacherId: exam.teacherId?._id ? exam.teacherId._id.toString() : String(exam.teacherId),
        title: exam.title,
        description: exam.description,
        instructions: exam.instructions,
        type: exam.type,
        durationMinutes: exam.durationMinutes,
        totalMarks: exam.totalMarks,
        passingMarks: exam.passingMarks,
        availableFrom: exam.availableFrom.toISOString(),
        availableTo: exam.availableTo.toISOString(),
        status: exam.status,
        course: exam.courseId
          ? {
              id: exam.courseId._id.toString(),
              code: exam.courseId.code,
              title: exam.courseId.title,
              department: exam.courseId.department,
            }
          : undefined,
        class: exam.classId
          ? {
              id: exam.classId._id.toString(),
              sectionCode: exam.classId.sectionCode,
            }
          : undefined,
        term: exam.termId
          ? {
              id: exam.termId._id.toString(),
              code: exam.termId.code,
              name: exam.termId.name,
            }
          : undefined,
        teacher: exam.teacherId
          ? {
              id: exam.teacherId._id.toString(),
              name: exam.teacherId.name,
              email: exam.teacherId.email,
            }
          : undefined,
        questionCount: examQuestions.length,
        sittingStatus,
        session: sessionDto,
      });
    }

    res.json({
      success: true,
      data: {
        items,
        total: items.length,
      },
    });
  }),
);

router.get(
  '/:id',
  authenticateToken,
  requireRole(UserRole.TEACHER, UserRole.ADMIN),
  asyncRoute(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw notFound('Examination');
    }

    const exam = await Exam.findById(req.params.id)
      .populate<{
        classId: {
          _id: mongoose.Types.ObjectId;
          sectionCode: string;
          capacity: number;
          enrolledCount: number;
        } | null;
      }>('classId', 'sectionCode capacity enrolledCount')
      .populate<{
        courseId: {
          _id: mongoose.Types.ObjectId;
          code: string;
          title: string;
          department: string;
        } | null;
      }>('courseId', 'code title department')
      .populate<{
        termId: {
          _id: mongoose.Types.ObjectId;
          code: string;
          name: string;
          isCurrent: boolean;
        } | null;
      }>('termId', 'code name isCurrent')
      .populate<{
        teacherId: {
          _id: mongoose.Types.ObjectId;
          name: string;
          email: string;
        } | null;
      }>('teacherId', 'name email');

    if (!exam) {
      throw notFound('Examination');
    }

    // Teacher can only view their own exams; Admin can view any
    if (req.user?.role === UserRole.TEACHER && exam.teacherId?._id.toString() !== req.user.id) {
      throw forbidden('You are not authorized to access this examination');
    }

    const questions = await Question.find({ examId: exam._id }).sort({ order: 1 });

    res.json({
      success: true,
      data: {
        id: exam.id,
        classId: exam.classId ? exam.classId._id.toString() : '',
        courseId: exam.courseId ? exam.courseId._id.toString() : '',
        termId: exam.termId ? exam.termId._id.toString() : '',
        teacherId: exam.teacherId ? exam.teacherId._id.toString() : '',
        title: exam.title,
        description: exam.description,
        instructions: exam.instructions,
        type: exam.type,
        durationMinutes: exam.durationMinutes,
        totalMarks: exam.totalMarks,
        passingMarks: exam.passingMarks,
        availableFrom: exam.availableFrom.toISOString(),
        availableTo: exam.availableTo.toISOString(),
        status: exam.status,
        showCorrectAnswers: exam.showCorrectAnswers,
        shuffleQuestions: exam.shuffleQuestions,
        class: exam.classId
          ? {
              id: exam.classId._id.toString(),
              sectionCode: exam.classId.sectionCode,
              capacity: exam.classId.capacity,
              enrolledCount: exam.classId.enrolledCount,
            }
          : undefined,
        course: exam.courseId
          ? {
              id: exam.courseId._id.toString(),
              code: exam.courseId.code,
              title: exam.courseId.title,
              department: exam.courseId.department,
            }
          : undefined,
        term: exam.termId
          ? {
              id: exam.termId._id.toString(),
              code: exam.termId.code,
              name: exam.termId.name,
              isCurrent: exam.termId.isCurrent,
            }
          : undefined,
        teacher: exam.teacherId
          ? {
              id: exam.teacherId._id.toString(),
              name: exam.teacherId.name,
              email: exam.teacherId.email,
            }
          : undefined,
        statusHistory: (exam.statusHistory ?? []).map((sh) => ({
          fromStatus: sh.fromStatus,
          toStatus: sh.toStatus,
          changedBy: sh.changedBy.toString(),
          changedAt: sh.changedAt.toISOString(),
          reason: sh.reason,
        })),
        questions: questions.map((q) => ({
          id: q.id,
          examId: q.examId.toString(),
          order: q.order,
          type: q.type,
          prompt: q.prompt,
          options: q.options,
          correctAnswer: q.correctAnswer, // Exposed only to Teacher/Admin
          explanation: q.explanation,
          points: q.points,
          difficulty: q.difficulty,
          createdAt: q.createdAt.toISOString(),
          updatedAt: q.updatedAt.toISOString(),
        })),
        createdAt: exam.createdAt.toISOString(),
        updatedAt: exam.updatedAt.toISOString(),
      },
    });
  }),
);

// ── Student Session Oversight API (Admin Only) ────────────────────────────────

router.get(
  '/:id/sessions',
  authenticateToken,
  requireRole(UserRole.ADMIN),
  asyncRoute(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw notFound('Examination');
    }

    const exam = await Exam.findById(req.params.id);
    if (!exam) {
      throw notFound('Examination');
    }

    const page = Math.max(1, parseInt(req.query.page as string, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string, 10) || 50));
    const skip = (page - 1) * limit;

    const sessionFilter: mongoose.FilterQuery<ExamSessionDocument> = { examId: exam._id };
    const statusParam = req.query.status as string | undefined;
    if (statusParam && Object.values(SessionStatus).includes(statusParam as SessionStatus)) {
      sessionFilter.status = statusParam as SessionStatus;
    }

    const [total, sessions, questions, sessionStatsList] = await Promise.all([
      ExamSession.countDocuments(sessionFilter),
      ExamSession.find(sessionFilter)
        .populate<{
          studentId: {
            _id: mongoose.Types.ObjectId;
            name: string;
            email: string;
            studentFid?: string;
          } | null;
        }>('studentId', 'name email studentFid')
        .sort({ startedAt: -1 })
        .skip(skip)
        .limit(limit),
      Question.find({ examId: exam._id }).select('_id type options'),
      ExamSession.aggregate<{
        _id: null;
        totalSessions: number;
        activeSessions: number;
        submittedSessions: number;
        expiredSessions: number;
      }>([
        { $match: { examId: exam._id } },
        {
          $group: {
            _id: null,
            totalSessions: { $sum: 1 },
            activeSessions: {
              $sum: { $cond: [{ $eq: ['$status', SessionStatus.ACTIVE] }, 1, 0] },
            },
            submittedSessions: {
              $sum: { $cond: [{ $eq: ['$status', SessionStatus.SUBMITTED] }, 1, 0] },
            },
            expiredSessions: {
              $sum: { $cond: [{ $eq: ['$status', SessionStatus.EXPIRED] }, 1, 0] },
            },
          },
        },
      ]),
    ]);

    const sessionStats = sessionStatsList[0] ?? {
      totalSessions: 0,
      activeSessions: 0,
      submittedSessions: 0,
      expiredSessions: 0,
    };

    const totalPages = Math.ceil(total / limit) || 1;
    const totalQuestions = questions.length;

    // Map sessions to administrative oversight items, strictly omitting student answers
    const items = sessions.map((s) => {
      const answeredCount =
        typeof s.answeredCount === 'number'
          ? s.answeredCount
          : calculateSessionAnsweredCount(s.answers, questions);

      return {
        id: s.id,
        examId: s.examId.toString(),
        studentId: s.studentId ? s.studentId._id.toString() : '',
        student: s.studentId
          ? {
              id: s.studentId._id.toString(),
              name: s.studentId.name,
              email: s.studentId.email,
              studentFid: s.studentId.studentFid,
            }
          : undefined,
        status: s.status,
        startedAt: s.startedAt.toISOString(),
        expiresAt: s.expiresAt.toISOString(),
        submittedAt: s.submittedAt?.toISOString(),
        submissionType: s.submissionType,
        answeredCount,
        totalQuestions,
        createdAt: s.createdAt.toISOString(),
        updatedAt: s.updatedAt.toISOString(),
      };
    });

    res.json({
      success: true,
      data: {
        examId: exam.id,
        examTitle: exam.title,
        items,
        total,
        page,
        limit,
        totalPages,
        sessionStats: {
          totalSessions: sessionStats.totalSessions,
          activeSessions: sessionStats.activeSessions,
          submittedSessions: sessionStats.submittedSessions,
          expiredSessions: sessionStats.expiredSessions,
          gradedSessions: sessionStats.submittedSessions,
        },
      },
    });
  }),
);

// ── Privacy-Safe Status Audit History API ─────────────────────────────────────

router.get(
  '/:id/audit-history',
  authenticateToken,
  requireRole(UserRole.ADMIN, UserRole.TEACHER),
  asyncRoute(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw notFound('Examination');
    }

    const exam = await Exam.findById(req.params.id)
      .select('title status teacherId statusHistory')
      .populate<{
        statusHistory: Array<{
          fromStatus: ExamStatus;
          toStatus: ExamStatus;
          changedBy: {
            _id: mongoose.Types.ObjectId;
            name: string;
            email: string;
            role: UserRole;
          } | null;
          changedAt: Date;
          reason: string;
        }>;
      }>('statusHistory.changedBy', 'name email role');

    if (!exam) {
      throw notFound('Examination');
    }

    // Teacher can only view audit history of their own assigned examinations
    if (req.user?.role === UserRole.TEACHER && exam.teacherId.toString() !== req.user.id) {
      throw forbidden('You are not authorized to view audit history for this examination');
    }

    const history = (exam.statusHistory ?? []).map((sh) => {
      const changedByDoc = sh.changedBy as {
        _id?: mongoose.Types.ObjectId;
        name?: string;
        email?: string;
      } | null;

      return {
        fromStatus: sh.fromStatus,
        toStatus: sh.toStatus,
        changedBy: changedByDoc?._id ? changedByDoc._id.toString() : String(sh.changedBy),
        changedByName: changedByDoc?.name,
        changedByEmail: changedByDoc?.email,
        changedAt: sh.changedAt.toISOString(),
        reason: sh.reason,
      };
    });

    res.json({
      success: true,
      data: {
        examId: exam.id,
        examTitle: exam.title,
        currentStatus: exam.status,
        history,
      },
    });
  }),
);

// ── Admin Status Override API (Transactional Emergency Close, Cancel, Activate, Return to Draft) ───

router.patch(
  '/:id/status',
  authenticateToken,
  requireRole(UserRole.ADMIN),
  asyncRoute(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw notFound('Examination');
    }

    const { status: targetStatus, expectedCurrentStatus, reason } =
      adminUpdateExamStatusSchema.parse(req.body);

    const isZeroStudentAudit =
      expectedCurrentStatus === ExamStatus.CLOSED &&
      targetStatus === ExamStatus.CLOSED &&
      reason.trim() === 'NO_STUDENT_ATTENDEES';

    if (targetStatus === expectedCurrentStatus && !isZeroStudentAudit) {
      throw unprocessable(`Target status '${targetStatus}' cannot be the same as current status.`);
    }

    // Permitted administrative transitions:
    // 1. ACTIVE -> CLOSED (Emergency Close)
    // 2. SCHEDULED -> CLOSED (Administrative Cancel)
    // 3. SCHEDULED -> ACTIVE (Early Activation)
    // 4. SCHEDULED -> DRAFT (Return to Draft)
    // 5. CLOSED -> CLOSED (Zero-Student Audit)
    // 6. GRADING_COMPLETE -> PUBLISHED (Publish Results)
    const isPermitted =
      isZeroStudentAudit ||
      (expectedCurrentStatus === ExamStatus.ACTIVE && targetStatus === ExamStatus.CLOSED) ||
      (expectedCurrentStatus === ExamStatus.SCHEDULED && targetStatus === ExamStatus.CLOSED) ||
      (expectedCurrentStatus === ExamStatus.SCHEDULED && targetStatus === ExamStatus.ACTIVE) ||
      (expectedCurrentStatus === ExamStatus.SCHEDULED && targetStatus === ExamStatus.DRAFT) ||
      (expectedCurrentStatus === ExamStatus.GRADING_COMPLETE && targetStatus === ExamStatus.PUBLISHED);

    if (!isPermitted) {
      throw conflict(
        `Transition from '${expectedCurrentStatus}' to '${targetStatus}' is not permitted.`
      );
    }

    const examId = new mongoose.Types.ObjectId(req.params.id);
    const now = new Date();
    const trimmedReason = reason.trim();

    const dbSession = await mongoose.startSession();
    try {
      let resultData: Record<string, unknown> | null = null;

      try {
        await dbSession.withTransaction(async () => {
          // 1. Mandatory OCC atomic match
          const exam = await Exam.findOne({
            _id: examId,
            status: expectedCurrentStatus,
          }).session(dbSession);

          if (!exam) {
            const existing = await Exam.findById(examId).select('status').session(dbSession);
            if (!existing) {
              throw notFound('Examination');
            }
            throw conflict(
              `Examination status was changed concurrently to '${existing.status}' (expected '${expectedCurrentStatus}'). Please refresh the workspace before making changes.`
            );
          }

          // 2. Transition-specific domain validations inside transaction
          // Case A: SCHEDULED -> DRAFT
          if (expectedCurrentStatus === ExamStatus.SCHEDULED && targetStatus === ExamStatus.DRAFT) {
            const sessionCount = await ExamSession.countDocuments({ examId: exam._id }).session(dbSession);
            if (sessionCount > 0) {
              throw conflict(
                `Cannot return examination to draft because ${sessionCount} student sitting session(s) exist (active, submitted, or expired). Questions cannot be reverted once sessions exist.`
              );
            }
          }

          // Case B: SCHEDULED -> CLOSED
          if (expectedCurrentStatus === ExamStatus.SCHEDULED && targetStatus === ExamStatus.CLOSED) {
            const activeSessionsCount = await ExamSession.countDocuments({
              examId: exam._id,
              status: SessionStatus.ACTIVE,
            }).session(dbSession);
            if (activeSessionsCount > 0) {
              throw conflict(
                `Cannot cancel examination because ${activeSessionsCount} active student sitting session(s) exist. Use emergency closure instead.`
              );
            }
          }

          // Case C: SCHEDULED -> ACTIVE (Early Activation)
          if (expectedCurrentStatus === ExamStatus.SCHEDULED && targetStatus === ExamStatus.ACTIVE) {
            const questionCount = await Question.countDocuments({ examId: exam._id }).session(dbSession);
            if (questionCount === 0) {
              throw unprocessable('Cannot activate an examination without questions. Add questions before activating.');
            }
            if (exam.totalMarks <= 0) {
              throw unprocessable('Cannot activate an examination with 0 total marks.');
            }
            if (exam.availableTo <= now) {
              throw unprocessable('Cannot activate an examination whose availability deadline has already passed.');
            }
            // Adjust availableFrom to now if it was set in the future
            if (now < exam.availableFrom) {
              exam.availableFrom = now;
            }
          }

          // Case D: ACTIVE -> CLOSED (Emergency Close)
          if (expectedCurrentStatus === ExamStatus.ACTIVE && targetStatus === ExamStatus.CLOSED) {
            // Auto-submit all ACTIVE student sessions in the same transaction with auto-grading
            const activeSessions = await ExamSession.find({
              examId: exam._id,
              status: SessionStatus.ACTIVE,
            }).session(dbSession);

            if (activeSessions.length > 0) {
              const questions = await Question.find({ examId: exam._id }).session(dbSession);

              for (const sessionDoc of activeSessions) {
                const evaluation = evaluateSessionAnswers(questions, sessionDoc.answers, now);
                for (const [key, evalAns] of evaluation.evaluatedAnswers.entries()) {
                  sessionDoc.answers.set(key, evalAns as any);
                }
                const answeredCount = calculateSessionAnsweredCount(sessionDoc.answers, questions);

                sessionDoc.status = SessionStatus.SUBMITTED;
                sessionDoc.submittedAt = now;
                sessionDoc.submissionType = SubmissionType.ADMIN_FORCE_SUBMIT;
                sessionDoc.answeredCount = answeredCount;
                sessionDoc.activityLogs.push({
                  event: 'SESSION_ADMIN_FORCE_SUBMITTED',
                  timestamp: now,
                  details: `Session auto-submitted due to emergency exam closure: ${trimmedReason}`,
                });

                await sessionDoc.save({ session: dbSession });
              }

              await recordAuditEvent({
                action: AuditAction.EXAM_SESSION_FORCE_CLOSED,
                category: AuditCategory.SESSION,
                actor: {
                  type: 'AUTHENTICATED',
                  id: req.user!.id,
                  role: req.user!.role,
                },
                target: { type: 'Exam', id: exam.id },
                details: {
                  examId: exam.id,
                  autoSubmittedSessionCount: activeSessions.length,
                  reason: trimmedReason,
                  actorAdminId: req.user!.id,
                },
                session: dbSession,
                critical: true,
              });
            }
          }

          // Case E: CLOSED -> CLOSED (Zero-Student Audit)
          if (isZeroStudentAudit) {
            const sessionCount = await ExamSession.countDocuments({ examId: exam._id }).session(dbSession);
            if (sessionCount > 0) {
              throw conflict(
                `Cannot record zero-student decision: ${sessionCount} student sitting session(s) exist (active, submitted, or expired).`
              );
            }
          }

          // Case F: GRADING_COMPLETE -> PUBLISHED (Publish Results)
          if (expectedCurrentStatus === ExamStatus.GRADING_COMPLETE && targetStatus === ExamStatus.PUBLISHED) {
            const allSessions = await ExamSession.find({ examId: exam._id }).session(dbSession);
            if (allSessions.length === 0) {
              throw conflict('Cannot publish examination with zero student sessions.');
            }

            const hasActive = allSessions.some((s) => s.status === SessionStatus.ACTIVE);
            if (hasActive) {
              throw conflict('Cannot publish examination while active student sitting sessions exist.');
            }

            const questions = await Question.find({ examId: exam._id }).session(dbSession);
            const pointsValidation = verifyExamAuthoritativePoints(exam.totalMarks, questions);
            if (!pointsValidation.isValid) {
              throw conflict(`Authoritative exam points validation failed: ${pointsValidation.error}`);
            }

            for (const sessionDoc of allSessions) {
              const totals = calculateExamSessionTotals(questions, sessionDoc.answers, exam.passingMarks);
              if (totals.hasIntegrityErrors) {
                throw conflict(
                  `Cannot publish examination: Student session '${sessionDoc.id}' contains integrity errors: ${totals.integrityErrors.join(', ')}`,
                );
              }
              if (!totals.isFullyGraded || totals.pendingQuestionsCount > 0) {
                throw conflict(
                  `Cannot publish examination: Student session '${sessionDoc.id}' has ${totals.pendingQuestionsCount} ungraded subjective question(s).`,
                );
              }
            }

            await recordAuditEvent({
              action: AuditAction.EXAM_RESULTS_PUBLISHED,
              category: AuditCategory.GRADING,
              actor: {
                type: 'AUTHENTICATED',
                id: req.user!.id,
                role: req.user!.role,
              },
              target: { type: 'Exam', id: exam.id },
              details: {
                examId: exam.id,
                publishedAt: now.toISOString(),
              },
              session: dbSession,
              critical: true,
            });
          }

          // 3. Update exam status and append audit history
          exam.status = targetStatus;
          if (!exam.statusHistory) {
            exam.statusHistory = [];
          }
          exam.statusHistory.push({
            fromStatus: expectedCurrentStatus,
            toStatus: targetStatus,
            changedBy: new mongoose.Types.ObjectId(req.user!.id),
            changedAt: now,
            reason: trimmedReason,
          });

          await exam.save({ session: dbSession });

          await recordAuditEvent({
            action: AuditAction.EXAM_STATUS_CHANGED,
            category: AuditCategory.EXAM,
            actor: {
              type: 'AUTHENTICATED',
              id: req.user!.id,
              role: req.user!.role,
            },
            target: { type: 'Exam', id: exam.id },
            details: {
              examId: exam.id,
              previousStatus: expectedCurrentStatus,
              newStatus: targetStatus,
              reason: trimmedReason,
            },
            session: dbSession,
            critical: true,
          });

          const statusHistLen = exam.statusHistory.length;

          if (targetStatus === ExamStatus.ACTIVE) {
            const activeEnrollments = await Enrollment.find({
              classId: exam.classId,
              status: EnrollmentStatus.ENROLLED,
            })
              .select('studentId')
              .session(dbSession);

            if (activeEnrollments.length > 0) {
              await sendCriticalBulkNotifications(
                activeEnrollments.map((e) => ({
                  recipientId: e.studentId,
                  type: NotificationType.EXAM_AVAILABLE,
                  title: 'Exam Now Available',
                  message: `The examination "${exam.title}" is now available.`,
                  link: '/student/exams',
                  idempotencyKey: `EXAM_AVAILABLE:${exam.id}:${statusHistLen}`,
                })),
                dbSession,
              );
            }
          } else if (targetStatus === ExamStatus.CLOSED) {
            if (exam.teacherId) {
              await sendCriticalNotification(
                {
                  recipientId: exam.teacherId,
                  type: NotificationType.FACULTY_GRADING_DUE,
                  title: 'Exam Closed - Grading Due',
                  message: `The examination "${exam.title}" has closed. Student submissions are ready for grading.`,
                  link: `/teacher/exams/${exam.id}/grading`,
                  idempotencyKey: `FACULTY_GRADING_DUE:${exam.id}:${statusHistLen}`,
                },
                dbSession,
              );
            }
          } else if (targetStatus === ExamStatus.PUBLISHED) {
            const studentSessions = await ExamSession.find({ examId: exam._id })
              .select('studentId')
              .session(dbSession);

            if (studentSessions.length > 0) {
              const uniqueStudentIds = Array.from(
                new Set(studentSessions.map((s) => s.studentId.toString())),
              );
              await sendCriticalBulkNotifications(
                uniqueStudentIds.map((sId) => ({
                  recipientId: sId,
                  type: NotificationType.EXAM_RESULTS_PUBLISHED,
                  title: 'Exam Results Published',
                  message: `Results for "${exam.title}" have been published.`,
                  link: `/student/exams/${exam.id}/results`,
                  idempotencyKey: `EXAM_RESULTS_PUBLISHED:${exam.id}:${statusHistLen}`,
                })),
                dbSession,
              );
            }

            if (exam.teacherId) {
              await sendCriticalNotification(
                {
                  recipientId: exam.teacherId,
                  type: NotificationType.FACULTY_RESULTS_PUBLISHED,
                  title: 'Results Published',
                  message: `Results for your examination "${exam.title}" are now published to students.`,
                  link: `/teacher/exams/${exam.id}/grading`,
                  idempotencyKey: `FACULTY_RESULTS_PUBLISHED:${exam.id}:${statusHistLen}`,
                },
                dbSession,
              );
            }
          }

          resultData = {
            id: exam.id,
            title: exam.title,
            previousStatus: expectedCurrentStatus,
            status: exam.status,
            availableFrom: exam.availableFrom.toISOString(),
            availableTo: exam.availableTo.toISOString(),
            reason: trimmedReason,
            changedAt: now.toISOString(),
          };
        });
      } catch (txError: unknown) {
        if (
          txError instanceof Error &&
          (('code' in txError && (txError as { code: unknown }).code === 112) ||
            ('errorLabels' in txError &&
              Array.isArray((txError as { errorLabels: unknown }).errorLabels) &&
              (txError as { errorLabels: string[] }).errorLabels.includes('TransientTransactionError')))
        ) {
          throw conflict('A concurrent status update conflict occurred. Please refresh the examination and retry.');
        }
        throw txError;
      }

      res.json({
        success: true,
        data: resultData,
        message: `Examination status successfully updated from '${expectedCurrentStatus}' to '${targetStatus}'.`,
      });
    } finally {
      await dbSession.endSession();
    }
  }),
);

router.patch(
  '/:id',
  authenticateToken,
  requireRole(UserRole.TEACHER),
  asyncRoute(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw notFound('Examination');
    }

    const input = updateExamSchema.parse(req.body);
    const exam = await Exam.findById(req.params.id);
    if (!exam) {
      throw notFound('Examination');
    }

    if (exam.teacherId.toString() !== req.user!.id) {
      throw forbidden('You are not authorized to modify this examination');
    }

    if (exam.status !== ExamStatus.DRAFT) {
      throw conflict(`Cannot modify examination details when status is '${exam.status}'. Only draft examinations can be edited.`);
    }

    if (input.title !== undefined) exam.title = input.title;
    if (input.description !== undefined) exam.description = input.description;
    if (input.instructions !== undefined) exam.instructions = input.instructions;
    if (input.type !== undefined) exam.type = input.type;
    if (input.durationMinutes !== undefined) exam.durationMinutes = input.durationMinutes;
    if (input.passingMarks !== undefined) exam.passingMarks = input.passingMarks;
    if (input.availableFrom !== undefined) exam.availableFrom = new Date(input.availableFrom);
    if (input.availableTo !== undefined) exam.availableTo = new Date(input.availableTo);
    if (input.showCorrectAnswers !== undefined) exam.showCorrectAnswers = input.showCorrectAnswers;
    if (input.shuffleQuestions !== undefined) exam.shuffleQuestions = input.shuffleQuestions;

    await exam.save();

    res.json({
      success: true,
      data: {
        id: exam.id,
        title: exam.title,
        status: exam.status,
        durationMinutes: exam.durationMinutes,
        totalMarks: exam.totalMarks,
        availableFrom: exam.availableFrom.toISOString(),
        availableTo: exam.availableTo.toISOString(),
        updatedAt: exam.updatedAt.toISOString(),
      },
      message: 'Examination updated successfully',
    });
  }),
);

router.delete(
  '/:id',
  authenticateToken,
  requireRole(UserRole.TEACHER, UserRole.ADMIN),
  asyncRoute(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw notFound('Examination');
    }

    const exam = await Exam.findById(req.params.id);
    if (!exam) {
      throw notFound('Examination');
    }

    if (req.user!.role === UserRole.TEACHER && exam.teacherId.toString() !== req.user!.id) {
      throw forbidden('You are not authorized to delete this examination');
    }

    if (exam.status !== ExamStatus.DRAFT) {
      throw conflict(`Cannot delete examination when status is '${exam.status}'. Only draft examinations can be deleted.`);
    }

    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const deleteResult = await Question.deleteMany({ examId: exam._id }, { session });
        await Exam.deleteOne({ _id: exam._id }, { session });

        await recordAuditEvent({
          action: AuditAction.EXAM_DELETED,
          category: AuditCategory.EXAM,
          actor: {
            type: 'AUTHENTICATED',
            id: req.user!.id,
            role: req.user!.role,
          },
          target: { type: 'Exam', id: exam.id },
          details: {
            examId: exam.id,
            deletedQuestionsCount: deleteResult.deletedCount ?? 0,
          },
          session,
          critical: true,
        });
      });

      res.json({
        success: true,
        message: 'Examination and its questions deleted successfully',
      });
    } finally {
      await session.endSession();
    }
  }),
);

// ── Question Management Endpoints (Teacher Only, Draft Status Only) ───────────

router.post(
  '/:id/questions',
  authenticateToken,
  requireRole(UserRole.TEACHER),
  asyncRoute(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw notFound('Examination');
    }

    const input = createQuestionSchema.parse(req.body);
    const exam = await Exam.findById(req.params.id);
    if (!exam) {
      throw notFound('Examination');
    }

    if (exam.teacherId.toString() !== req.user!.id) {
      throw forbidden('You are not authorized to add questions to this examination');
    }

    if (exam.status !== ExamStatus.DRAFT) {
      throw conflict(`Cannot add questions when examination status is '${exam.status}'. Only draft examinations can be edited.`);
    }

    const session = await mongoose.startSession();
    try {
      const createdQuestion = await session.withTransaction(async (): Promise<QuestionDocument> => {
        // If order is not specified, assign next sequential order
        let questionOrder = input.order;
        if (!questionOrder) {
          const highestOrderQuestion = await Question.findOne({ examId: exam._id })
            .sort({ order: -1 })
            .session(session);
          questionOrder = highestOrderQuestion ? highestOrderQuestion.order + 1 : 1;
        }

        const [newQuestion] = await Question.create(
          [
            {
              examId: exam._id,
              order: questionOrder,
              type: input.type,
              prompt: input.prompt,
              options: input.options,
              correctAnswer: input.correctAnswer,
              explanation: input.explanation,
              points: input.points,
              difficulty: input.difficulty,
            },
          ],
          { session },
        );

        if (!newQuestion) {
          throw conflict('Failed to create question');
        }

        // Atomically increment totalMarks on exam
        await Exam.updateOne(
          { _id: exam._id },
          { $inc: { totalMarks: newQuestion.points } },
          { session },
        );

        await recordAuditEvent({
          action: AuditAction.EXAM_QUESTION_CREATED,
          category: AuditCategory.EXAM,
          actor: {
            type: 'AUTHENTICATED',
            id: req.user!.id,
            role: req.user!.role,
          },
          target: { type: 'Question', id: newQuestion.id },
          details: {
            examId: exam.id,
            questionId: newQuestion.id,
            order: newQuestion.order,
            points: newQuestion.points,
            type: newQuestion.type,
          },
          session,
          critical: true,
        });

        return newQuestion;
      });

      res.status(201).json({
        success: true,
        data: {
          id: createdQuestion.id,
          examId: createdQuestion.examId.toString(),
          order: createdQuestion.order,
          type: createdQuestion.type,
          prompt: createdQuestion.prompt,
          options: createdQuestion.options,
          correctAnswer: createdQuestion.correctAnswer,
          explanation: createdQuestion.explanation,
          points: createdQuestion.points,
          difficulty: createdQuestion.difficulty,
          createdAt: createdQuestion.createdAt.toISOString(),
          updatedAt: createdQuestion.updatedAt.toISOString(),
        },
        message: 'Question added successfully',
      });
    } catch (error) {
      if (
        error instanceof Error &&
        'code' in error &&
        (error as { code: unknown }).code === 11000
      ) {
        throw conflict('A question with this order number already exists in this examination');
      }
      throw error;
    } finally {
      await session.endSession();
    }
  }),
);

router.patch(
  '/:id/questions/:qid',
  authenticateToken,
  requireRole(UserRole.TEACHER),
  asyncRoute(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id) || !mongoose.isValidObjectId(req.params.qid)) {
      throw notFound('Question');
    }

    const input = updateQuestionSchema.parse(req.body);
    const exam = await Exam.findById(req.params.id);
    if (!exam) {
      throw notFound('Examination');
    }

    if (exam.teacherId.toString() !== req.user!.id) {
      throw forbidden('You are not authorized to modify questions in this examination');
    }

    if (exam.status !== ExamStatus.DRAFT) {
      throw conflict(`Cannot modify questions when examination status is '${exam.status}'. Only draft examinations can be edited.`);
    }

    const question = await Question.findOne({ _id: req.params.qid, examId: exam._id });
    if (!question) {
      throw notFound('Question');
    }

    const targetType = input.type !== undefined ? input.type : question.type;
    const isTargetMCQ =
      targetType === QuestionType.MCQ_SINGLE || targetType === QuestionType.MCQ_MULTI;

    // Merged-state cross-validation: merge existing question data with submitted updates
    // and validate the complete resulting state before proceeding.
    // When changing to a non-MCQ type (TRUE_FALSE, SHORT_ANSWER, ESSAY), incompatible old options
    // must be removed rather than inherited.
    const existingOptions =
      isTargetMCQ && question.options
        ? question.options.map((o) => ({ id: o.id, text: o.text }))
        : undefined;

    const mergedData = {
      order: input.order !== undefined ? input.order : question.order,
      type: targetType,
      prompt: input.prompt !== undefined ? input.prompt : question.prompt,
      options: isTargetMCQ
        ? (input.options !== undefined ? input.options : existingOptions)
        : undefined,
      correctAnswer: input.correctAnswer !== undefined ? input.correctAnswer : question.correctAnswer,
      explanation: input.explanation !== undefined ? input.explanation : question.explanation,
      points: input.points !== undefined ? input.points : question.points,
      difficulty: input.difficulty !== undefined ? input.difficulty : question.difficulty,
    };

    const validatedMerged = createQuestionSchema.parse(mergedData);

    const session = await mongoose.startSession();
    try {
      const updatedQuestion = await session.withTransaction(async (): Promise<QuestionDocument> => {
        const pointsDiff = validatedMerged.points !== undefined ? validatedMerged.points - question.points : 0;

        if (validatedMerged.order !== undefined) question.order = validatedMerged.order;
        question.type = validatedMerged.type;
        question.prompt = validatedMerged.prompt;
        if (isTargetMCQ) {
          if (validatedMerged.options !== undefined) {
            question.options = validatedMerged.options;
          }
        } else {
          question.set('options', undefined);
        }
        question.correctAnswer = validatedMerged.correctAnswer;
        if (validatedMerged.explanation !== undefined) {
          question.explanation = validatedMerged.explanation;
        }
        question.points = validatedMerged.points;
        question.difficulty = validatedMerged.difficulty;

        await question.save({ session });

        if (pointsDiff !== 0) {
          await Exam.updateOne(
            { _id: exam._id },
            { $inc: { totalMarks: pointsDiff } },
            { session },
          );
        }

        await recordAuditEvent({
          action: AuditAction.EXAM_QUESTION_UPDATED,
          category: AuditCategory.EXAM,
          actor: {
            type: 'AUTHENTICATED',
            id: req.user!.id,
            role: req.user!.role,
          },
          target: { type: 'Question', id: question.id },
          details: {
            examId: exam.id,
            questionId: question.id,
            pointsDiff,
            type: question.type,
          },
          session,
          critical: true,
        });

        return question;
      });

      res.json({
        success: true,
        data: {
          id: updatedQuestion.id,
          order: updatedQuestion.order,
          type: updatedQuestion.type,
          prompt: updatedQuestion.prompt,
          options: updatedQuestion.options,
          correctAnswer: updatedQuestion.correctAnswer,
          explanation: updatedQuestion.explanation,
          points: updatedQuestion.points,
          difficulty: updatedQuestion.difficulty,
          updatedAt: updatedQuestion.updatedAt.toISOString(),
        },
        message: 'Question updated successfully',
      });
    } catch (error) {
      if (
        error instanceof Error &&
        'code' in error &&
        (error as { code: unknown }).code === 11000
      ) {
        throw conflict('A question with this order number already exists in this examination');
      }
      throw error;
    } finally {
      await session.endSession();
    }
  }),
);

router.delete(
  '/:id/questions/:qid',
  authenticateToken,
  requireRole(UserRole.TEACHER),
  asyncRoute(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id) || !mongoose.isValidObjectId(req.params.qid)) {
      throw notFound('Question');
    }

    const exam = await Exam.findById(req.params.id);
    if (!exam) {
      throw notFound('Examination');
    }

    if (exam.teacherId.toString() !== req.user!.id) {
      throw forbidden('You are not authorized to delete questions from this examination');
    }

    if (exam.status !== ExamStatus.DRAFT) {
      throw conflict(`Cannot delete questions when examination status is '${exam.status}'. Only draft examinations can be edited.`);
    }

    const question = await Question.findOne({ _id: req.params.qid, examId: exam._id });
    if (!question) {
      throw notFound('Question');
    }

    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        await Question.deleteOne({ _id: question._id }, { session });
        await Exam.updateOne(
          { _id: exam._id },
          { $inc: { totalMarks: -question.points } },
          { session },
        );

        await recordAuditEvent({
          action: AuditAction.EXAM_QUESTION_DELETED,
          category: AuditCategory.EXAM,
          actor: {
            type: 'AUTHENTICATED',
            id: req.user!.id,
            role: req.user!.role,
          },
          target: { type: 'Question', id: question.id },
          details: {
            examId: exam.id,
            questionId: question.id,
            points: question.points,
          },
          session,
          critical: true,
        });
      });

      res.json({
        success: true,
        message: 'Question deleted successfully',
      });
    } finally {
      await session.endSession();
    }
  }),
);

// ── Question Bank Import & Export Endpoints (Stage 5 Checkpoint 3) ────────────

router.post(
  '/:id/questions/import-bank',
  authenticateToken,
  requireRole(UserRole.TEACHER),
  asyncRoute(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw notFound('Examination');
    }

    const { bankItemIds } = importBankQuestionsSchema.parse(req.body);

    const exam = await Exam.findById(req.params.id);
    if (!exam) {
      throw notFound('Examination');
    }

    if (exam.teacherId.toString() !== req.user!.id) {
      throw forbidden('You are not authorized to import questions into this examination');
    }

    if (exam.status !== ExamStatus.DRAFT) {
      throw conflict(
        `Cannot import questions when examination status is '${exam.status}'. Only draft examinations can be edited.`,
      );
    }

    const isAssigned = await Class.exists({
      courseId: exam.courseId,
      teacherId: req.user!.id,
      status: AcademicStatus.ACTIVE,
    });
    if (!isAssigned && exam.teacherId.toString() !== req.user!.id) {
      throw forbidden('You are not authorized to import questions for this course');
    }

    const session = await mongoose.startSession();
    try {
      const createdQuestions = await session.withTransaction(async (): Promise<QuestionDocument[]> => {
        // 1. Retrieve bank items using the transaction session
        const bankItems = await QuestionBankItem.find({
          _id: { $in: bankItemIds },
          courseId: exam.courseId,
          status: QuestionBankItemStatus.ACTIVE,
        }).session(session);

        if (bankItems.length !== bankItemIds.length) {
          throw unprocessable(
            'One or more Question Bank items were not found, are not active, or do not belong to this course.',
          );
        }

        const totalImportedPoints = bankItems.reduce((sum, item) => sum + item.defaultPoints, 0);

        // 2. Conditional Exam DRAFT update as the first transactional write to serialize structural changes
        const lockResult = await Exam.updateOne(
          { _id: exam._id, status: ExamStatus.DRAFT },
          {
            $set: { updatedAt: new Date() },
            $inc: { totalMarks: totalImportedPoints },
          },
          { session },
        );

        if (lockResult.matchedCount !== 1) {
          throw conflict('Examination is no longer in DRAFT status and cannot be modified.');
        }

        // 3. Check for existing imports using examId and questionBankItemId
        const existingImports = await Question.find({
          examId: exam._id,
          questionBankItemId: { $in: bankItemIds },
        })
          .select('questionBankItemId')
          .session(session);

        if (existingImports.length > 0) {
          throw conflict(
            'One or more selected Question Bank items are already imported into this examination paper.',
          );
        }

        // 4. Preserve exact request order using a Map
        const itemMap = new Map<string, (typeof bankItems)[0]>();
        for (const item of bankItems) {
          itemMap.set(item._id.toString(), item);
        }
        const orderedBankItems = bankItemIds.map((id) => itemMap.get(id)!);

        // 5. Determine next contiguous sequential order after Exam write lock
        const highestOrderQuestion = await Question.findOne({ examId: exam._id })
          .sort({ order: -1 })
          .select('order')
          .session(session);
        let nextOrder = highestOrderQuestion ? highestOrderQuestion.order + 1 : 1;

        // 6. Create independent exam Question snapshots with questionBankItemId
        const newQuestionDocs = orderedBankItems.map((item) => ({
          examId: exam._id,
          order: nextOrder++,
          type: item.type,
          prompt: item.prompt,
          options: item.options ? item.options.map((o) => ({ id: o.id, text: o.text })) : undefined,
          correctAnswer: item.correctAnswer,
          explanation: item.explanation,
          points: item.defaultPoints,
          difficulty: item.difficulty,
          questionBankItemId: item._id,
          image: item.image
            ? {
                url: item.image.url,
                publicId: item.image.publicId,
                filename: item.image.filename,
                format: item.image.format,
                sizeBytes: item.image.sizeBytes,
                width: item.image.width,
                height: item.image.height,
                altText: item.image.altText,
              }
            : undefined,
        }));

        const insertedQuestions = await Question.create(newQuestionDocs, { session, ordered: true });

        // 7. Increment bank-item usageCount only for ACTIVE items and verify matched count
        const usageResult = await QuestionBankItem.updateMany(
          {
            _id: { $in: bankItemIds },
            status: QuestionBankItemStatus.ACTIVE,
          },
          { $inc: { usageCount: 1 } },
          { session },
        );

        if (usageResult.matchedCount !== bankItemIds.length) {
          throw conflict(
            'One or more Question Bank items were concurrently modified, deactivated, or deleted.',
          );
        }

        await recordAuditEvent({
          action: AuditAction.EXAM_QUESTIONS_IMPORTED_FROM_BANK,
          category: AuditCategory.EXAM,
          actor: {
            type: 'AUTHENTICATED',
            id: req.user!.id,
            role: req.user!.role,
          },
          target: { type: 'Exam', id: exam.id },
          details: {
            examId: exam.id,
            importedCount: insertedQuestions.length,
            totalMarksAdded: totalImportedPoints,
          },
          session,
          critical: true,
        });

        return insertedQuestions;
      });

      res.status(201).json({
        success: true,
        data: {
          importedCount: createdQuestions.length,
          questions: createdQuestions.map((q) => ({
            id: q.id,
            examId: q.examId.toString(),
            order: q.order,
            type: q.type,
            prompt: q.prompt,
            options: q.options,
            correctAnswer: q.correctAnswer,
            explanation: q.explanation,
            points: q.points,
            difficulty: q.difficulty,
            questionBankItemId: q.questionBankItemId ? q.questionBankItemId.toString() : undefined,
            image: q.image
              ? {
                  url: q.image.url,
                  publicId: q.image.publicId,
                  filename: q.image.filename,
                  format: q.image.format,
                  sizeBytes: q.image.sizeBytes,
                  width: q.image.width,
                  height: q.image.height,
                  altText: q.image.altText,
                }
              : undefined,
            createdAt: q.createdAt.toISOString(),
            updatedAt: q.updatedAt.toISOString(),
          })),
        },
        message: `Successfully imported ${createdQuestions.length} questions from Question Bank`,
      });
    } catch (error) {
      if (
        error instanceof Error &&
        'code' in error &&
        (error as { code: unknown }).code === 11000
      ) {
        const mongoError = error as { keyPattern?: Record<string, unknown>; message?: string };
        if (
          mongoError.keyPattern?.questionBankItemId ||
          mongoError.message?.includes('unique_exam_question_bank_item')
        ) {
          throw conflict(
            'One or more selected Question Bank items are already imported into this examination paper.',
          );
        }
        if (
          mongoError.keyPattern?.order ||
          mongoError.message?.includes('unique_exam_question_order')
        ) {
          throw conflict(
            'A question order collision occurred due to concurrent modifications. Please retry.',
          );
        }
        throw conflict('A concurrency conflict occurred while importing questions.');
      }
      throw error;
    } finally {
      await session.endSession();
    }
  }),
);

router.post(
  '/:id/questions/:qid/export-bank',
  authenticateToken,
  requireRole(UserRole.TEACHER),
  asyncRoute(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id) || !mongoose.isValidObjectId(req.params.qid)) {
      throw notFound('Question');
    }

    const input = exportQuestionToBankSchema.parse(req.body);

    const exam = await Exam.findById(req.params.id);
    if (!exam) {
      throw notFound('Examination');
    }

    if (exam.teacherId.toString() !== req.user!.id) {
      throw forbidden('You are not authorized to export questions from this examination');
    }

    const isAssigned = await Class.exists({
      courseId: exam.courseId,
      teacherId: req.user!.id,
      status: AcademicStatus.ACTIVE,
    });
    if (!isAssigned && exam.teacherId.toString() !== req.user!.id) {
      throw forbidden('You are not authorized to export questions for this course');
    }

    const session = await mongoose.startSession();
    try {
      const exportedItem = await session.withTransaction(async () => {
        // 1. Read source Question within the transaction
        const question = await Question.findOne({
          _id: req.params.qid,
          examId: exam._id,
        }).session(session);

        if (!question) {
          throw notFound('Question not found in this examination');
        }

        // 2. Reject an already-linked question (including dangling references)
        if (question.questionBankItemId) {
          throw conflict('This examination question is already linked to the Question Bank.');
        }

        // 3. Reject if QuestionBankItem already exists for same courseId and sourceQuestionId
        const existingExport = await QuestionBankItem.findOne({
          courseId: exam.courseId,
          sourceQuestionId: question._id,
        }).session(session);

        if (existingExport) {
          throw conflict(
            'This examination question has already been exported to the Question Bank for this course.',
          );
        }

        // 4. Create QuestionBankItem snapshot
        const createdBankItems = await QuestionBankItem.create(
          [
            {
              courseId: exam.courseId,
              authorTeacherId: new mongoose.Types.ObjectId(req.user!.id),
              type: question.type,
              prompt: question.prompt,
              options: question.options
                ? question.options.map((o) => ({ id: o.id, text: o.text }))
                : undefined,
              correctAnswer: question.correctAnswer,
              explanation: question.explanation,
              defaultPoints: question.points,
              difficulty: question.difficulty,
              tags: input.tags || [],
              status: QuestionBankItemStatus.ACTIVE,
              version: 1,
              usageCount: 1,
              sourceExamId: exam._id,
              sourceQuestionId: question._id,
              image: question.image
                ? {
                    url: question.image.url,
                    publicId: question.image.publicId,
                    filename: question.image.filename,
                    format: question.image.format,
                    sizeBytes: question.image.sizeBytes,
                    width: question.image.width,
                    height: question.image.height,
                    altText: question.image.altText,
                  }
                : undefined,
            },
          ],
          { session },
        );

        const createdBankItem = createdBankItems[0];
        if (!createdBankItem) {
          throw conflict('Failed to create Question Bank item');
        }

        // 5. Atomically back-link the source Question using conditional update
        const linkResult = await Question.updateOne(
          {
            _id: question._id,
            examId: exam._id,
            $or: [
              { questionBankItemId: { $exists: false } },
              { questionBankItemId: null },
            ],
          },
          { $set: { questionBankItemId: createdBankItem._id } },
          { session },
        );

        if (linkResult.matchedCount !== 1) {
          throw conflict(
            'The question was concurrently modified, deleted, or linked to the Question Bank. Export aborted.',
          );
        }

        await recordAuditEvent({
          action: AuditAction.QUESTION_EXPORTED_TO_BANK,
          category: AuditCategory.EXAM,
          actor: {
            type: 'AUTHENTICATED',
            id: req.user!.id,
            role: req.user!.role,
          },
          target: { type: 'Question', id: question.id },
          details: {
            examId: exam.id,
            questionId: question.id,
            bankItemId: createdBankItem.id,
          },
          session,
          critical: true,
        });

        return createdBankItem;
      });

      const course = await Course.findById(exam.courseId).select('code title');
      const author = await User.findById(req.user!.id).select('name');

      res.status(201).json({
        success: true,
        data: {
          id: exportedItem._id.toString(),
          courseId: exportedItem.courseId.toString(),
          courseCode: course?.code,
          courseTitle: course?.title,
          authorTeacherId: exportedItem.authorTeacherId.toString(),
          authorName: author?.name,
          lastModifiedBy: undefined,
          lastModifiedByName: undefined,
          type: exportedItem.type,
          prompt: exportedItem.prompt,
          options: exportedItem.options
            ? exportedItem.options.map((o) => ({ id: o.id, text: o.text }))
            : undefined,
          correctAnswer: exportedItem.correctAnswer,
          explanation: exportedItem.explanation,
          defaultPoints: exportedItem.defaultPoints,
          difficulty: exportedItem.difficulty,
          tags: exportedItem.tags || [],
          status: exportedItem.status,
          version: exportedItem.version,
          usageCount: exportedItem.usageCount,
          sourceExamId: exportedItem.sourceExamId ? exportedItem.sourceExamId.toString() : undefined,
          sourceQuestionId: exportedItem.sourceQuestionId
            ? exportedItem.sourceQuestionId.toString()
            : undefined,
          image: exportedItem.image
            ? {
                url: exportedItem.image.url,
                publicId: exportedItem.image.publicId,
                filename: exportedItem.image.filename,
                format: exportedItem.image.format,
                sizeBytes: exportedItem.image.sizeBytes,
                width: exportedItem.image.width,
                height: exportedItem.image.height,
                altText: exportedItem.image.altText,
              }
            : undefined,
          createdAt: exportedItem.createdAt.toISOString(),
          updatedAt: exportedItem.updatedAt.toISOString(),
        },
        message: 'Question exported to Question Bank successfully',
      });
    } catch (error) {
      if (
        error instanceof Error &&
        'code' in error &&
        (error as { code: unknown }).code === 11000
      ) {
        const mongoError = error as { keyPattern?: Record<string, unknown>; message?: string };
        if (
          mongoError.keyPattern?.sourceQuestionId ||
          mongoError.message?.includes('idx_course_source_question_unique')
        ) {
          throw conflict(
            'This examination question has already been exported to the Question Bank for this course.',
          );
        }
        throw conflict('A concurrency conflict occurred while exporting the question.');
      }
      throw error;
    } finally {
      await session.endSession();
    }
  }),
);

// ── Examination Scheduling Transition ─────────────────────────────────────────

router.patch(
  '/:id/schedule',
  authenticateToken,
  requireRole(UserRole.TEACHER),
  asyncRoute(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw notFound('Examination');
    }

    const exam = await Exam.findById(req.params.id);
    if (!exam) {
      throw notFound('Examination');
    }

    if (exam.teacherId.toString() !== req.user!.id) {
      throw forbidden('You are not authorized to schedule this examination');
    }

    if (exam.status !== ExamStatus.DRAFT) {
      throw conflict(`Cannot schedule examination when status is '${exam.status}'. Only draft examinations can be scheduled.`);
    }

    const questionCount = await Question.countDocuments({ examId: exam._id });
    if (questionCount === 0) {
      throw unprocessable('Cannot schedule an examination without questions. Add at least one question first.');
    }

    if (exam.totalMarks <= 0) {
      throw unprocessable('Cannot schedule an examination with 0 total marks.');
    }

    const now = new Date();
    if (exam.availableTo <= now) {
      throw unprocessable('Cannot schedule an examination whose availability window has already passed.');
    }

    exam.status = ExamStatus.SCHEDULED;
    if (!exam.statusHistory) {
      exam.statusHistory = [];
    }
    exam.statusHistory.push({
      fromStatus: ExamStatus.DRAFT,
      toStatus: ExamStatus.SCHEDULED,
      changedBy: new mongoose.Types.ObjectId(req.user!.id),
      changedAt: now,
      reason: 'Scheduled by assigned faculty',
    });
    await exam.save();

    res.json({
      success: true,
      data: {
        id: exam.id,
        title: exam.title,
        status: exam.status,
        questionCount,
        totalMarks: exam.totalMarks,
        availableFrom: exam.availableFrom.toISOString(),
        availableTo: exam.availableTo.toISOString(),
      },
      message: 'Examination scheduled successfully',
    });
  }),
);

// ── Teacher Manual Grading & Grading Completeness Endpoints (Stage 4 Checkpoint 3) ──

router.get(
  '/:id/grading-roster',
  authenticateToken,
  requireRole(UserRole.TEACHER, UserRole.ADMIN),
  asyncRoute(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw notFound('Examination');
    }

    const exam = await Exam.findById(req.params.id);
    if (!exam || exam.status === ExamStatus.DRAFT) {
      throw notFound('Examination');
    }

    if (
      req.user!.role === UserRole.TEACHER &&
      exam.teacherId.toString() !== req.user!.id
    ) {
      throw forbidden('You are not authorized to view grading records for this examination');
    }

    const questions = await Question.find({ examId: exam._id }).sort({ order: 1 });
    const objectiveQuestions = questions.filter(
      (q) =>
        q.type === QuestionType.MCQ_SINGLE ||
        q.type === QuestionType.MCQ_MULTI ||
        q.type === QuestionType.TRUE_FALSE,
    );
    const subjectiveQuestions = questions.filter(
      (q) =>
        q.type === QuestionType.SHORT_ANSWER ||
        q.type === QuestionType.ESSAY,
    );

    const sessions = await ExamSession.find({ examId: exam._id }).sort({ createdAt: 1 });
    const studentIds = sessions.map((s) => s.studentId);
    const students = await User.find({ _id: { $in: studentIds } }).select('name studentFid');
    const studentMap = new Map<string, { fid: string; name: string }>();
    for (const student of students) {
      studentMap.set(student._id.toString(), {
        fid: student.studentFid || student._id.toString(),
        name: student.name || 'Student',
      });
    }

    let gradedSessionsCount = 0;
    let pendingSessionsCount = 0;
    let anySessionHasIntegrityErrors = false;

    const items: GradingRosterItemDto[] = sessions.map((sessionDoc) => {
      const studentInfo = studentMap.get(sessionDoc.studentId.toString()) || {
        fid: sessionDoc.studentId.toString(),
        name: 'Student',
      };

      const totals = calculateExamSessionTotals(questions, sessionDoc.answers, exam.passingMarks);
      if (totals.hasIntegrityErrors) {
        anySessionHasIntegrityErrors = true;
      }

      let objectiveScore = 0;
      for (const objQ of objectiveQuestions) {
        const qId = objQ._id.toString();
        const ans = sessionDoc.answers.get(qId) || sessionDoc.answers.get(objQ.id);
        if (ans && typeof ans.marksAwarded === 'number' && Number.isFinite(ans.marksAwarded)) {
          objectiveScore += ans.marksAwarded;
        }
      }

      let pendingSubjectiveCount = 0;
      for (const subjQ of subjectiveQuestions) {
        const qId = subjQ._id.toString();
        const ans = sessionDoc.answers.get(qId) || sessionDoc.answers.get(subjQ.id);
        if (!ans || typeof ans.marksAwarded !== 'number' || ans.requiresFacultyReview) {
          pendingSubjectiveCount++;
        }
      }

      if (totals.isFullyGraded) {
        gradedSessionsCount++;
      } else {
        pendingSessionsCount++;
      }

      const browserActivityCount = (sessionDoc.activityLogs || []).filter(
        (l) => l.event === 'TAB_HIDDEN' || l.event === 'WINDOW_BLUR' || l.event === 'WINDOW_FOCUS',
      ).length;

      return {
        sessionId: sessionDoc.id,
        studentId: sessionDoc.studentId.toString(),
        studentFid: studentInfo.fid,
        studentName: studentInfo.name,
        sessionStatus: sessionDoc.status,
        submissionType: sessionDoc.submissionType,
        submittedAt: sessionDoc.submittedAt?.toISOString(),
        totalQuestions: questions.length,
        objectiveQuestionsCount: objectiveQuestions.length,
        subjectiveQuestionsCount: subjectiveQuestions.length,
        pendingSubjectiveCount,
        objectiveScore: Math.round(objectiveScore * 100) / 100,
        totalScore: totals.hasIntegrityErrors ? undefined : (totals.totalScore ?? undefined),
        isFullyGraded: totals.isFullyGraded,
        hasIntegrityErrors: totals.hasIntegrityErrors,
        activityCount: browserActivityCount,
      };
    });

    const isGradingComplete =
      sessions.length > 0 &&
      pendingSessionsCount === 0 &&
      !anySessionHasIntegrityErrors;

    const response: ExamGradingRosterResponseDto = {
      examId: exam.id,
      examTitle: exam.title,
      totalMarks: exam.totalMarks,
      passingMarks: exam.passingMarks ?? undefined,
      status: exam.status,
      totalSessions: sessions.length,
      gradedSessionsCount,
      pendingSessionsCount,
      isGradingComplete,
      hasIntegrityErrors: anySessionHasIntegrityErrors,
      items,
    };

    res.json({
      success: true,
      data: response,
    });
  }),
);

router.get(
  '/grading/sessions/:sessionId',
  authenticateToken,
  requireRole(UserRole.TEACHER, UserRole.ADMIN),
  asyncRoute(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.sessionId)) {
      throw notFound('ExamSession');
    }

    const sessionDoc = await ExamSession.findById(req.params.sessionId);
    if (!sessionDoc) {
      throw notFound('ExamSession');
    }

    const exam = await Exam.findById(sessionDoc.examId);
    if (!exam || exam.status === ExamStatus.DRAFT) {
      throw notFound('Examination');
    }

    if (
      req.user!.role === UserRole.TEACHER &&
      exam.teacherId.toString() !== req.user!.id
    ) {
      throw forbidden('You are not authorized to view grading records for this examination');
    }

    const student = await User.findById(sessionDoc.studentId).select('name studentFid');
    const studentFid = student?.studentFid || sessionDoc.studentId.toString();
    const studentName = student?.name || 'Student';

    const questions = await Question.find({ examId: exam._id });
    const questionMap = new Map<string, QuestionDocument>();
    for (const q of questions) {
      questionMap.set(q._id.toString(), q);
    }

    let sortedQuestions: QuestionDocument[] = [];
    if (sessionDoc.questionOrder && sessionDoc.questionOrder.length > 0) {
      for (const qId of sessionDoc.questionOrder) {
        const q = questionMap.get(qId);
        if (q) sortedQuestions.push(q);
      }
      for (const q of questions) {
        if (!sortedQuestions.includes(q)) sortedQuestions.push(q);
      }
    } else {
      sortedQuestions = [...questions].sort((a, b) => a.order - b.order);
    }

    const totals = calculateExamSessionTotals(questions, sessionDoc.answers, exam.passingMarks);

    const objectiveQuestions = questions.filter(
      (q) =>
        q.type === QuestionType.MCQ_SINGLE ||
        q.type === QuestionType.MCQ_MULTI ||
        q.type === QuestionType.TRUE_FALSE,
    );
    const subjectiveQuestions = questions.filter(
      (q) =>
        q.type === QuestionType.SHORT_ANSWER ||
        q.type === QuestionType.ESSAY,
    );

    let objectiveScore = 0;
    for (const objQ of objectiveQuestions) {
      const qId = objQ._id.toString();
      const ans = sessionDoc.answers.get(qId) || sessionDoc.answers.get(objQ.id);
      if (ans && typeof ans.marksAwarded === 'number' && Number.isFinite(ans.marksAwarded)) {
        objectiveScore += ans.marksAwarded;
      }
    }

    let pendingSubjectiveCount = 0;
    const questionItems: TeacherGradingQuestionItemDto[] = sortedQuestions.map((q) => {
      const qId = q._id.toString();
      const ans = sessionDoc.answers.get(qId) || sessionDoc.answers.get(q.id);

      const isSubj = q.type === QuestionType.SHORT_ANSWER || q.type === QuestionType.ESSAY;
      if (isSubj && (!ans || typeof ans.marksAwarded !== 'number' || ans.requiresFacultyReview)) {
        pendingSubjectiveCount++;
      }

      return {
        questionId: qId,
        order: q.order,
        type: q.type,
        prompt: q.prompt,
        points: q.points,
        options: q.options?.map((opt) => ({ id: opt.id, text: opt.text })),
        correctAnswer: q.correctAnswer,
        explanation: q.explanation,
        studentAnswer: ans?.value ?? null,
        savedAt: ans?.savedAt?.toISOString(),
        answerVersion: ans?.version,
        marksAwarded: ans?.marksAwarded,
        feedback: ans?.feedback,
        gradedBy: ans?.gradedBy ? ans.gradedBy.toString() : undefined,
        gradedAt: ans?.gradedAt?.toISOString(),
        gradedVersion: ans?.gradedVersion ?? 0,
        autoGraded: ans?.autoGraded,
        isCorrect: ans?.isCorrect,
        isUnanswered: ans?.isUnanswered,
        requiresFacultyReview: ans?.requiresFacultyReview,
        image: q.image
          ? {
              url: q.image.url,
              altText: q.image.altText,
              width: q.image.width,
              height: q.image.height,
            }
          : undefined,
      };
    });

    const responseData: TeacherGradingSessionDetailDto = {
      sessionId: sessionDoc.id,
      examId: exam.id,
      examTitle: exam.title,
      totalMarks: exam.totalMarks,
      passingMarks: exam.passingMarks ?? undefined,
      examStatus: exam.status,
      studentId: sessionDoc.studentId.toString(),
      studentFid,
      studentName,
      sessionStatus: sessionDoc.status,
      submissionType: sessionDoc.submissionType,
      startedAt: sessionDoc.startedAt.toISOString(),
      submittedAt: sessionDoc.submittedAt?.toISOString(),
      totalQuestions: questions.length,
      objectiveQuestionsCount: objectiveQuestions.length,
      subjectiveQuestionsCount: subjectiveQuestions.length,
      pendingSubjectiveCount,
      objectiveScore: Math.round(objectiveScore * 100) / 100,
      totalScore: totals.hasIntegrityErrors ? undefined : (totals.totalScore ?? undefined),
      isFullyGraded: totals.isFullyGraded,
      hasIntegrityErrors: totals.hasIntegrityErrors,
      activityCount: (sessionDoc.activityLogs || []).filter(
        (l) => l.event === 'TAB_HIDDEN' || l.event === 'WINDOW_BLUR' || l.event === 'WINDOW_FOCUS',
      ).length,
      activityLogs: (sessionDoc.activityLogs || []).map((l) => ({
        event: l.event,
        timestamp: l.timestamp.toISOString(),
        details: l.details,
      })),
      questions: questionItems,
    };

    res.json({
      success: true,
      data: responseData,
    });
  }),
);

const gradeQuestionItemSchema = z.object({
  questionId: z.string().trim().min(1, 'Question ID is required'),
  marksAwarded: z.number().min(0, 'Marks awarded cannot be negative'),
  feedback: z.string().trim().max(2000, 'Feedback cannot exceed 2000 characters').optional(),
  expectedGradedVersion: z.number().int().min(0, 'Expected graded version must be non-negative integer'),
});

const gradeSessionAnswersSchema = z.object({
  grades: z
    .array(gradeQuestionItemSchema)
    .min(1, 'At least one grade item is required')
    .max(100, 'Cannot grade more than 100 items in a single batch'),
});

router.patch(
  '/grading/sessions/:sessionId',
  authenticateToken,
  requireRole(UserRole.TEACHER),
  asyncRoute(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.sessionId)) {
      throw notFound('ExamSession');
    }

    const { grades } = gradeSessionAnswersSchema.parse(req.body);

    const qIds = grades.map((g) => g.questionId);
    if (new Set(qIds).size !== qIds.length) {
      throw unprocessable('Duplicate question IDs detected in grading submission batch.');
    }

    const teacherId = new mongoose.Types.ObjectId(req.user!.id);
    const sessionId = new mongoose.Types.ObjectId(req.params.sessionId);
    const now = new Date();

    const dbSession = await mongoose.startSession();
    try {
      let responsePayload: GradeSessionAnswersResponseDto | null = null;

      await dbSession.withTransaction(async () => {
        const sessionDoc = await ExamSession.findById(sessionId).session(dbSession);
        if (!sessionDoc) {
          throw notFound('ExamSession');
        }

        const exam = await Exam.findById(sessionDoc.examId).session(dbSession);
        if (!exam) {
          throw notFound('Examination');
        }

        if (exam.teacherId.toString() !== req.user!.id) {
          throw forbidden('You are not authorized to grade this examination session');
        }

        if (exam.status !== ExamStatus.CLOSED) {
          throw conflict(`Grading is only permitted when examination is CLOSED (current status: '${exam.status}').`);
        }

        if (
          sessionDoc.status !== SessionStatus.SUBMITTED &&
          sessionDoc.status !== SessionStatus.EXPIRED
        ) {
          throw conflict(`Only submitted or expired sessions can be manually graded (current status: '${sessionDoc.status}').`);
        }

        const questions = await Question.find({ examId: exam._id }).session(dbSession);
        const questionMap = new Map<string, QuestionDocument>();
        for (const q of questions) {
          questionMap.set(q._id.toString(), q);
        }

        for (const gradeItem of grades) {
          const q = questionMap.get(gradeItem.questionId);
          if (!q) {
            throw notFound(`Question '${gradeItem.questionId}'`);
          }

          if (
            q.type === QuestionType.MCQ_SINGLE ||
            q.type === QuestionType.MCQ_MULTI ||
            q.type === QuestionType.TRUE_FALSE
          ) {
            throw unprocessable(`Question '${gradeItem.questionId}' is an objective question (${q.type}) and cannot be manually graded.`);
          }

          if (
            typeof gradeItem.marksAwarded !== 'number' ||
            !Number.isFinite(gradeItem.marksAwarded) ||
            gradeItem.marksAwarded < 0 ||
            gradeItem.marksAwarded > q.points
          ) {
            throw unprocessable(
              `Marks awarded (${gradeItem.marksAwarded}) for question '${gradeItem.questionId}' must be between 0 and maximum points (${q.points}).`,
            );
          }

          const targetAnswer = sessionDoc.answers.get(gradeItem.questionId);
          const currentGradedVersion = targetAnswer?.gradedVersion ?? 0;

          if (currentGradedVersion !== gradeItem.expectedGradedVersion) {
            throw conflict(
              `Grading conflict: Answer for question '${gradeItem.questionId}' was modified concurrently (current version: ${currentGradedVersion}, expected: ${gradeItem.expectedGradedVersion}). Please refresh before retrying.`,
            );
          }
        }

        const updatedAnswersResult: GradeSessionAnswersResponseDto['updatedAnswers'] = [];

        for (const gradeItem of grades) {
          const existingAns = sessionDoc.answers.get(gradeItem.questionId);
          const currentGradedVersion = existingAns?.gradedVersion ?? 0;
          const trimmedFeedback = gradeItem.feedback?.trim();

          const updatedAnswer: ExamSessionAnswer = {
            questionId: gradeItem.questionId,
            value: existingAns?.value ?? null,
            savedAt: existingAns?.savedAt ?? now,
            version: existingAns?.version ?? 1,
            flaggedForReview: existingAns?.flaggedForReview ?? false,
            isUnanswered: existingAns?.isUnanswered ?? true,
            autoGraded: false,
            marksAwarded: Math.round(gradeItem.marksAwarded * 100) / 100,
            ...(trimmedFeedback ? { feedback: trimmedFeedback } : {}),
            gradedBy: teacherId,
            gradedAt: now,
            gradedVersion: currentGradedVersion + 1,
            requiresFacultyReview: false,
          };

          sessionDoc.answers.set(gradeItem.questionId, updatedAnswer);

          updatedAnswersResult.push({
            questionId: gradeItem.questionId,
            marksAwarded: updatedAnswer.marksAwarded!,
            feedback: updatedAnswer.feedback,
            gradedVersion: updatedAnswer.gradedVersion!,
            gradedAt: now.toISOString(),
          });
        }

        const totals = calculateExamSessionTotals(questions, sessionDoc.answers, exam.passingMarks);

        sessionDoc.activityLogs.push({
          event: 'ANSWER_GRADED_BY_TEACHER',
          timestamp: now,
          details: `Question(s) [${grades.map((g) => g.questionId).join(', ')}] graded by teacher ${teacherId.toString()}`,
        });

        await sessionDoc.save({ session: dbSession });

        responsePayload = {
          sessionId: sessionDoc.id,
          updatedAnswers: updatedAnswersResult,
          totalScore: totals.hasIntegrityErrors ? undefined : (totals.totalScore ?? undefined),
          isFullyGraded: totals.isFullyGraded,
          pendingSubjectiveCount: totals.pendingQuestionsCount,
        };
      });

      res.json({
        success: true,
        data: responsePayload,
        message: 'Grading updated successfully',
      });
    } finally {
      await dbSession.endSession();
    }
  }),
);

router.post(
  '/:id/submit-grading',
  authenticateToken,
  requireRole(UserRole.TEACHER),
  asyncRoute(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw notFound('Examination');
    }

    const examId = new mongoose.Types.ObjectId(req.params.id);
    const teacherId = new mongoose.Types.ObjectId(req.user!.id);
    const now = new Date();

    const dbSession = await mongoose.startSession();
    try {
      let responseData: SubmitGradingResponseDto | null = null;

      await dbSession.withTransaction(async () => {
        const exam = await Exam.findById(examId).session(dbSession);
        if (!exam) {
          throw notFound('Examination');
        }

        if (exam.teacherId.toString() !== req.user!.id) {
          throw forbidden('You are not authorized to submit grading for this examination');
        }

        if (exam.status !== ExamStatus.CLOSED) {
          throw conflict(`Cannot submit grading for examination with status '${exam.status}'. Examination must be CLOSED.`);
        }

        const allSessions = await ExamSession.find({ examId: exam._id }).session(dbSession);
        if (allSessions.length === 0) {
          throw conflict('Cannot submit grading for an examination with zero student sessions.');
        }

        const hasActive = allSessions.some((s) => s.status === SessionStatus.ACTIVE);
        if (hasActive) {
          throw conflict('Cannot submit grading while active student sitting sessions exist.');
        }

        const questions = await Question.find({ examId: exam._id }).session(dbSession);
        const pointsValidation = verifyExamAuthoritativePoints(exam.totalMarks, questions);
        if (!pointsValidation.isValid) {
          throw conflict(`Authoritative exam points validation failed: ${pointsValidation.error}`);
        }

        for (const sessionDoc of allSessions) {
          const totals = calculateExamSessionTotals(questions, sessionDoc.answers, exam.passingMarks);
          if (totals.hasIntegrityErrors) {
            throw conflict(
              `Cannot complete grading: Student session '${sessionDoc.id}' contains integrity errors: ${totals.integrityErrors.join(', ')}`,
            );
          }
          if (!totals.isFullyGraded || totals.pendingQuestionsCount > 0) {
            throw conflict(
              `Cannot complete grading: Student session '${sessionDoc.id}' has ${totals.pendingQuestionsCount} ungraded subjective question(s).`,
            );
          }
        }

        exam.status = ExamStatus.GRADING_COMPLETE;
        if (!exam.statusHistory) {
          exam.statusHistory = [];
        }
        exam.statusHistory.push({
          fromStatus: ExamStatus.CLOSED,
          toStatus: ExamStatus.GRADING_COMPLETE,
          changedBy: teacherId,
          changedAt: now,
          reason: 'Teacher completed manual grading and submitted assessment for publication',
        });

        await exam.save({ session: dbSession });

        await recordAuditEvent({
          action: AuditAction.EXAM_GRADING_SUBMITTED,
          category: AuditCategory.GRADING,
          actor: {
            type: 'AUTHENTICATED',
            id: req.user!.id,
            role: req.user!.role,
          },
          target: { type: 'Exam', id: exam.id },
          details: {
            examId: exam.id,
            gradedSessionsCount: allSessions.length,
            finalizedAt: now.toISOString(),
          },
          session: dbSession,
          critical: true,
        });

        const activeAdmins = await User.find({
          role: UserRole.ADMIN,
          status: UserStatus.ACTIVE,
        })
          .select('_id')
          .session(dbSession);

        if (activeAdmins.length > 0) {
          await sendCriticalBulkNotifications(
            activeAdmins.map((admin) => ({
              recipientId: admin._id,
              type: NotificationType.ADMIN_GRADING_SUBMITTED,
              title: 'Exam Grading Submitted',
              message: `Grading for "${exam.title}" has been completed and is awaiting results publication.`,
              link: '/admin/results',
              idempotencyKey: `ADMIN_GRADING_SUBMITTED:${exam.id}:${exam.statusHistory?.length ?? 1}`,
            })),
            dbSession,
          );
        }

        responseData = {
          examId: exam.id,
          status: ExamStatus.GRADING_COMPLETE,
          previousStatus: ExamStatus.CLOSED,
          gradedSessionsCount: allSessions.length,
          submittedBy: teacherId.toString(),
          submittedAt: now.toISOString(),
        };
      });

      res.json({
        success: true,
        data: responseData,
        message: 'Examination grading successfully completed and submitted for publication.',
      });
    } finally {
      await dbSession.endSession();
    }
  }),
);

// ── Student Session Creation & Sanity Check (Concurrence-Safe) ─────────────────

router.post(
  '/:id/start-session',
  authenticateToken,
  requireRole(UserRole.STUDENT),
  asyncRoute(async (req, res) => {
    if (!req.user || !mongoose.isValidObjectId(req.user.id)) {
      throw unauthorized('Student account session is invalid');
    }
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw notFound('Examination');
    }

    const studentId = new mongoose.Types.ObjectId(req.user.id);
    const studentUser = await User.findById(studentId);
    if (
      !studentUser ||
      studentUser.role !== UserRole.STUDENT ||
      studentUser.status !== UserStatus.ACTIVE ||
      studentUser.applicationStatus !== ApplicationStatus.APPROVED
    ) {
      throw forbidden('Student account is not active or approved');
    }

    const exam = await Exam.findById(req.params.id);
    if (!exam || exam.status === ExamStatus.DRAFT) {
      throw notFound('Examination');
    }

    // 1. Verify exam status is active or scheduled
    if (exam.status !== ExamStatus.SCHEDULED && exam.status !== ExamStatus.ACTIVE) {
      throw forbidden(`Examination is not currently open for sitting (status: '${exam.status}').`);
    }

    // 2. Verify active student enrollment in the exam's section
    const enrollment = await Enrollment.findOne({
      classId: exam.classId,
      studentId,
      status: EnrollmentStatus.ENROLLED,
    });
    if (!enrollment) {
      throw forbidden('You are not actively enrolled in the class section for this examination.');
    }

    // 3. Authoritative cluster timestamp and availability window check
    const mongoNow = await getAuthoritativeMongoNow(Exam, exam._id);
    if (exam.status === ExamStatus.SCHEDULED && mongoNow < exam.availableFrom) {
      throw forbidden('This examination has not opened yet.');
    }
    if (mongoNow > exam.availableTo) {
      throw forbidden('This examination availability window has closed.');
    }

    // 4. Concurrence-safe session retrieval or creation
    const existingSession = await ExamSession.findOne({
      examId: exam._id,
      studentId,
    });

    if (existingSession) {
      if (existingSession.status !== SessionStatus.ACTIVE) {
        throw forbidden(
          `This examination session has already been ${existingSession.status} and cannot be resumed.`,
        );
      }

      // Check authoritative expiry in transaction and commit EXPIRED transition if reached
      const mongoSession = await mongoose.startSession();
      let terminalExpired = false;
      try {
        await mongoSession.withTransaction(async () => {
          const expiryResult = await checkAndExpireSessionInTransaction(
            existingSession._id,
            mongoSession,
          );
          if (
            expiryResult.outcome === 'expired_now' ||
            expiryResult.outcome === 'already_expired'
          ) {
            terminalExpired = true;
          }
        });
      } finally {
        await mongoSession.endSession();
      }

      if (terminalExpired) {
        throw forbidden('This examination session has expired and cannot be resumed.');
      }

      // Re-joining an active sitting
      const rawQuestions = await Question.find({ examId: exam._id })
        .select('_id order type prompt options points difficulty')
        .sort({ order: 1 });

      const sortedQuestions = sortQuestionsByOrder(
        rawQuestions,
        existingSession.questionOrder,
      );
      const serializedAnswers = serializeSessionAnswers(existingSession.answers);
      const answeredCount = calculateSessionAnsweredCount(
        existingSession.answers,
        rawQuestions,
      );

      const { effectiveDeadline } = computeEffectiveDeadline(
        existingSession.startedAt,
        exam.durationMinutes,
        exam.availableTo,
      );

      res.json({
        success: true,
        data: {
          session: {
            id: existingSession.id,
            examId: exam._id.toString(),
            status: existingSession.status,
            startedAt: existingSession.startedAt.toISOString(),
            expiresAt: effectiveDeadline.toISOString(),
            submittedAt: existingSession.submittedAt?.toISOString(),
            submissionType: existingSession.submissionType,
            answeredCount,
            totalQuestions: rawQuestions.length,
            serverTime: mongoNow.toISOString(),
          },
          questions: sortedQuestions,
          answers: serializedAnswers,
        },
        message: 'Resumed existing examination session',
      });
      return;
    }

    // Server-authoritative timing calculation for brand new sitting
    const { effectiveDeadline } = computeEffectiveDeadline(
      mongoNow,
      exam.durationMinutes,
      exam.availableTo,
    );

    // Fetch questions to establish deterministic question ordering
    const rawQuestions = await Question.find({ examId: exam._id })
      .select('_id order type prompt options points difficulty')
      .sort({ order: 1 });

    const questionOrder = exam.shuffleQuestions
      ? shuffleArray(rawQuestions.map((q) => q._id.toString()))
      : rawQuestions.map((q) => q._id.toString());

    const startSittingDbSession = await mongoose.startSession();
    let newSession: ExamSessionDocument | null = null;
    try {
      await startSittingDbSession.withTransaction(async () => {
        // Authoritative conditional Exam write inside transaction
        const lockedExam = await Exam.findOneAndUpdate(
          {
            _id: exam._id,
            status: { $in: [ExamStatus.SCHEDULED, ExamStatus.ACTIVE] },
          },
          {
            $set: { updatedAt: new Date() },
          },
          {
            session: startSittingDbSession,
            new: true,
          },
        );

        if (!lockedExam) {
          throw forbidden('Examination is no longer open for sitting (it may have been closed or cancelled concurrently).');
        }

        const [created] = await ExamSession.create(
          [
            {
              examId: lockedExam._id,
              studentId,
              classId: lockedExam.classId,
              status: SessionStatus.ACTIVE,
              startedAt: mongoNow,
              expiresAt: effectiveDeadline,
              questionOrder,
              answeredCount: 0,
              activityLogs: [
                {
                  event: 'SESSION_STARTED',
                  timestamp: mongoNow,
                  details: 'Student initiated examination sitting',
                },
              ],
            },
          ],
          { session: startSittingDbSession },
        );

        if (!created) {
          throw conflict('Failed to create examination session');
        }

        newSession = created;

        await recordAuditEvent({
          action: AuditAction.EXAM_SESSION_STARTED,
          category: AuditCategory.SESSION,
          actor: {
            type: 'AUTHENTICATED',
            id: req.user!.id,
            role: req.user!.role,
          },
          target: { type: 'ExamSession', id: created.id },
          details: {
            examId: exam.id,
            sessionId: created.id,
          },
          session: startSittingDbSession,
          critical: true,
        });
      });

      const sortedQuestions = sortQuestionsByOrder(rawQuestions, questionOrder);

      res.status(201).json({
        success: true,
        data: {
          session: {
            id: newSession!.id,
            examId: exam._id.toString(),
            status: newSession!.status,
            startedAt: newSession!.startedAt.toISOString(),
            expiresAt: effectiveDeadline.toISOString(),
            submissionType: newSession!.submissionType,
            answeredCount: 0,
            totalQuestions: sortedQuestions.length,
            serverTime: mongoNow.toISOString(),
          },
          questions: sortedQuestions,
          answers: {},
        },
        message: 'Examination session started successfully',
      });
    } catch (error) {
      if (
        error instanceof Error &&
        'code' in error &&
        (error as { code: unknown }).code === 11000
      ) {
        // Race condition: another concurrent request created the session simultaneously
        const session = await ExamSession.findOne({
          examId: exam._id,
          studentId,
        });
        if (session) {
          if (session.status !== SessionStatus.ACTIVE) {
            throw forbidden(
              `This examination session has already been ${session.status} and cannot be resumed.`,
            );
          }

          const mongoSession = await mongoose.startSession();
          let terminalExpired = false;
          try {
            await mongoSession.withTransaction(async () => {
              const expiryResult = await checkAndExpireSessionInTransaction(
                session._id,
                mongoSession,
              );
              if (
                expiryResult.outcome === 'expired_now' ||
                expiryResult.outcome === 'already_expired'
              ) {
                terminalExpired = true;
              }
            });
          } finally {
            await mongoSession.endSession();
          }

          if (terminalExpired) {
            throw forbidden('This examination session has expired and cannot be resumed.');
          }

          const sortedQuestions = sortQuestionsByOrder(rawQuestions, session.questionOrder);
          const serializedAnswers = serializeSessionAnswers(session.answers);
          const answeredCount = calculateSessionAnsweredCount(session.answers, rawQuestions);

          const { effectiveDeadline: resumedDeadline } = computeEffectiveDeadline(
            session.startedAt,
            exam.durationMinutes,
            exam.availableTo,
          );

          res.json({
            success: true,
            data: {
              session: {
                id: session.id,
                examId: exam._id.toString(),
                status: session.status,
                startedAt: session.startedAt.toISOString(),
                expiresAt: resumedDeadline.toISOString(),
                submittedAt: session.submittedAt?.toISOString(),
                submissionType: session.submissionType,
                answeredCount,
                totalQuestions: rawQuestions.length,
                serverTime: mongoNow.toISOString(),
              },
              questions: sortedQuestions,
              answers: serializedAnswers,
            },
            message: 'Resumed existing examination session',
          });
          return;
        }
      }
      throw error;
    } finally {
      await startSittingDbSession.endSession();
    }
  }),
);

// ── Student Session Recovery ──────────────────────────────────────────────────

router.get(
  '/:id/my-session',
  authenticateToken,
  requireRole(UserRole.STUDENT),
  asyncRoute(async (req, res) => {
    if (!req.user || !mongoose.isValidObjectId(req.user.id)) {
      throw unauthorized('Student account session is invalid');
    }
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw notFound('Examination');
    }

    const studentId = new mongoose.Types.ObjectId(req.user.id);
    const studentUser = await User.findById(studentId);
    if (
      !studentUser ||
      studentUser.role !== UserRole.STUDENT ||
      studentUser.status !== UserStatus.ACTIVE ||
      studentUser.applicationStatus !== ApplicationStatus.APPROVED
    ) {
      throw forbidden('Student account is not active or approved');
    }

    const exam = await Exam.findById(req.params.id);
    if (!exam || exam.status === ExamStatus.DRAFT) {
      throw notFound('Examination');
    }

    const session = await ExamSession.findOne({
      examId: exam._id,
      studentId,
    });
    if (!session) {
      throw notFound('No examination session found for this student and examination');
    }

    const mongoNow = await getAuthoritativeMongoNow(ExamSession, session._id);

    // If active, evaluate deadline inside transaction and commit expiry if reached
    if (session.status === SessionStatus.ACTIVE) {
      const mongoSession = await mongoose.startSession();
      try {
        await mongoSession.withTransaction(async () => {
          const expiryResult = await checkAndExpireSessionInTransaction(
            session._id,
            mongoSession,
          );
          if (
            expiryResult.outcome === 'expired_now' ||
            expiryResult.outcome === 'already_expired'
          ) {
            session.status = SessionStatus.EXPIRED;
            if (expiryResult.submissionType) {
              session.submissionType = expiryResult.submissionType;
            }
            if (expiryResult.submittedAt) {
              session.submittedAt = expiryResult.submittedAt;
            }
          }
        });
      } finally {
        await mongoSession.endSession();
      }
    }

    const rawQuestions = await Question.find({ examId: exam._id })
      .select('_id order type prompt options points difficulty')
      .sort({ order: 1 });

    const sortedQuestions = sortQuestionsByOrder(rawQuestions, session.questionOrder);
    const serializedAnswers = serializeSessionAnswers(session.answers);
    const answeredCount = calculateSessionAnsweredCount(session.answers, rawQuestions);

    const { effectiveDeadline } = computeEffectiveDeadline(
      session.startedAt,
      exam.durationMinutes,
      exam.availableTo,
    );

    res.json({
      success: true,
      data: {
        session: {
          id: session.id,
          examId: exam._id.toString(),
          status: session.status,
          startedAt: session.startedAt.toISOString(),
          expiresAt: effectiveDeadline.toISOString(),
          submittedAt: session.submittedAt?.toISOString(),
          submissionType: session.submissionType,
          answeredCount,
          totalQuestions: rawQuestions.length,
          serverTime: mongoNow.toISOString(),
        },
        questions: sortedQuestions,
        answers: serializedAnswers,
      },
    });
  }),
);

// ── Student Lightweight Session Synchronization ──────────────────────────────

router.get(
  '/:id/my-session/sync',
  authenticateToken,
  requireRole(UserRole.STUDENT),
  asyncRoute(async (req, res) => {
    if (!req.user || !mongoose.isValidObjectId(req.user.id)) {
      throw unauthorized('Student account session is invalid');
    }
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw notFound('Examination');
    }

    const studentId = new mongoose.Types.ObjectId(req.user.id);
    const studentUser = await User.findById(studentId);
    if (
      !studentUser ||
      studentUser.role !== UserRole.STUDENT ||
      studentUser.status !== UserStatus.ACTIVE ||
      studentUser.applicationStatus !== ApplicationStatus.APPROVED
    ) {
      throw forbidden('Student account is not active or approved');
    }

    const exam = await Exam.findById(req.params.id);
    if (!exam || exam.status === ExamStatus.DRAFT) {
      throw notFound('Examination');
    }

    const session = await ExamSession.findOne({
      examId: exam._id,
      studentId,
    });
    if (!session) {
      throw notFound('No examination session found for this student and examination');
    }

    const { effectiveDeadline } = computeEffectiveDeadline(
      session.startedAt,
      exam.durationMinutes,
      exam.availableTo,
    );

    const questions = await Question.find({ examId: exam._id });
    const answeredCount = calculateSessionAnsweredCount(session.answers, questions);

    // If session is already terminal, preserve terminal state and never reactivate
    if (session.status !== SessionStatus.ACTIVE) {
      const mongoNow = await getAuthoritativeMongoNow(ExamSession, session._id);
      const syncResponse: ExamSessionSyncResponseDto = {
        id: session.id,
        status: session.status,
        expiresAt: effectiveDeadline.toISOString(),
        serverTime: mongoNow.toISOString(),
        answeredCount,
        ...(session.submissionType ? { submissionType: session.submissionType } : {}),
      };
      res.json({ success: true, data: syncResponse });
      return;
    }

    // Active session: evaluate expiry in transaction
    const mongoSession = await mongoose.startSession();
    let currentStatus: SessionStatus = SessionStatus.ACTIVE;
    let currentSubmissionType: SubmissionType | undefined = undefined;
    let authoritativeServerTime: string;

    try {
      await mongoSession.withTransaction(async () => {
        currentStatus = SessionStatus.ACTIVE;
        currentSubmissionType = undefined;
        const expiryResult = await checkAndExpireSessionInTransaction(
          session._id,
          mongoSession,
        );
        const mongoNow = await getAuthoritativeMongoNow(
          ExamSession,
          session._id,
          mongoSession,
        );
        authoritativeServerTime = mongoNow.toISOString();

        if (
          expiryResult.outcome === 'expired_now' ||
          expiryResult.outcome === 'already_expired'
        ) {
          currentStatus = SessionStatus.EXPIRED;
          currentSubmissionType = expiryResult.submissionType;
          return; // Commits EXPIRED update!
        }

        if (expiryResult.outcome === 'already_submitted') {
          currentStatus = SessionStatus.SUBMITTED;
          currentSubmissionType = expiryResult.submissionType;
          return;
        }

        if (expiryResult.outcome !== 'active') {
          throw forbidden('Unable to synchronize examination session at this time');
        }

        currentStatus = SessionStatus.ACTIVE;
      });
    } finally {
      await mongoSession.endSession();
    }

    const syncResponse: ExamSessionSyncResponseDto = {
      id: session.id,
      status: currentStatus,
      expiresAt: effectiveDeadline.toISOString(),
      serverTime: authoritativeServerTime!,
      answeredCount,
      ...(currentSubmissionType ? { submissionType: currentSubmissionType } : {}),
    };

    res.json({ success: true, data: syncResponse });
  }),
);

// ── Student Batch Answer Auto-Save ───────────────────────────────────────────

router.post(
  '/:id/my-session/answers',
  authenticateToken,
  requireRole(UserRole.STUDENT),
  asyncRoute(async (req, res) => {
    if (!req.user || !mongoose.isValidObjectId(req.user.id)) {
      throw unauthorized('Student account session is invalid');
    }
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw notFound('Examination');
    }

    const studentId = new mongoose.Types.ObjectId(req.user.id);
    const studentUser = await User.findById(studentId);
    if (
      !studentUser ||
      studentUser.role !== UserRole.STUDENT ||
      studentUser.status !== UserStatus.ACTIVE ||
      studentUser.applicationStatus !== ApplicationStatus.APPROVED
    ) {
      throw forbidden('Student account is not active or approved');
    }

    const exam = await Exam.findById(req.params.id);
    if (!exam || exam.status === ExamStatus.DRAFT) {
      throw notFound('Examination');
    }

    const enrollment = await Enrollment.findOne({
      classId: exam.classId,
      studentId,
      status: EnrollmentStatus.ENROLLED,
    });
    if (!enrollment) {
      throw forbidden('You are not actively enrolled in the class section for this examination.');
    }

    const batchSaveAnswersSchema = z.object({
      answers: z
        .array(
          z.object({
            questionId: z.string().trim().min(1, 'Question ID is required'),
            value: z.unknown(),
            clientVersion: z.number().int().min(1, 'Client version must be an integer >= 1'),
            flaggedForReview: z.boolean().optional(),
          }),
        )
        .min(1, 'At least one answer must be provided')
        .max(
          MAX_BATCH_SAVE_ANSWERS,
          `Cannot save more than ${MAX_BATCH_SAVE_ANSWERS} answers in a single batch`,
        ),
    });

    const parsed = batchSaveAnswersSchema.safeParse(req.body);
    if (!parsed.success) {
      throw unprocessable('Invalid batch save answers payload', parsed.error.flatten().fieldErrors);
    }

    // Reject duplicate question IDs within batch payload
    const seenQuestionIds = new Set<string>();
    for (const item of parsed.data.answers) {
      if (seenQuestionIds.has(item.questionId)) {
        throw unprocessable(`Duplicate questionId '${item.questionId}' detected in batch payload`);
      }
      seenQuestionIds.add(item.questionId);
    }

    const sessionDoc = await ExamSession.findOne({
      examId: exam._id,
      studentId,
    });
    if (!sessionDoc) {
      throw notFound('No examination session found for this student and examination');
    }

    if (sessionDoc.status === SessionStatus.SUBMITTED) {
      throw forbidden(
        'This examination session has already been submitted and cannot accept new answers',
      );
    }
    if (sessionDoc.status === SessionStatus.EXPIRED) {
      throw forbidden(
        'This examination session has expired and cannot accept new answers',
      );
    }

    const questions = await Question.find({ examId: exam._id });
    const questionMap = new Map(questions.map((q) => [q._id.toString(), q]));

    const mongoSession = await mongoose.startSession();
    let terminalReason: 'expired' | 'submitted' | null = null;
    const results: BatchSaveAnswersResultItemDto[] = [];
    let updatedAnsweredCount = 0;
    let authoritativeServerTime: string;

    try {
      await mongoSession.withTransaction(async () => {
        results.length = 0;
        terminalReason = null;
        const expiryResult = await checkAndExpireSessionInTransaction(
          sessionDoc._id,
          mongoSession,
        );
        if (
          expiryResult.outcome === 'expired_now' ||
          expiryResult.outcome === 'already_expired'
        ) {
          terminalReason = 'expired';
          return; // Commits EXPIRED update!
        }
        if (expiryResult.outcome === 'already_submitted') {
          terminalReason = 'submitted';
          return;
        }
        if (expiryResult.outcome !== 'active') {
          throw forbidden('Unable to process examination session at this time');
        }

        const mongoNow = await getAuthoritativeMongoNow(
          ExamSession,
          sessionDoc._id,
          mongoSession,
        );
        authoritativeServerTime = mongoNow.toISOString();

        const sitting = expiryResult.session;
        let hasAnySaved = false;

        for (const item of parsed.data.answers) {
          const question = questionMap.get(item.questionId);
          if (!question) {
            results.push({
              questionId: item.questionId,
              status: 'rejected',
              error: 'Question does not belong to this examination',
            });
            continue;
          }

          const valResult = validateSubmittedAnswerValue(question, item.value);
          if (!valResult.isValid) {
            results.push({
              questionId: item.questionId,
              status: 'rejected',
              error: valResult.error || 'Invalid answer format for question type',
            });
            continue;
          }

          const existingAnswer = sitting.answers.get(item.questionId);
          const currentVersion = existingAnswer?.version ?? 0;

          if (item.clientVersion <= currentVersion) {
            results.push({
              questionId: item.questionId,
              status: 'conflict',
              currentVersion,
              error: 'Answer version is stale; a newer version already exists on the server',
            });
            continue;
          }

          if (item.clientVersion > currentVersion + 1) {
            results.push({
              questionId: item.questionId,
              status: 'rejected',
              currentVersion,
              error: `Client version gap detected: clientVersion ${item.clientVersion} exceeds currentVersion ${currentVersion} + 1`,
            });
            continue;
          }

          // C === currentVersion + 1: ACCEPT
          sitting.answers.set(item.questionId, {
            questionId: item.questionId,
            value: item.value,
            savedAt: mongoNow,
            version: item.clientVersion,
            flaggedForReview: item.flaggedForReview ?? false,
          });

          hasAnySaved = true;
          results.push({
            questionId: item.questionId,
            status: 'saved',
            version: item.clientVersion,
            savedAt: authoritativeServerTime,
          });
        }

        if (hasAnySaved) {
          updatedAnsweredCount = calculateSessionAnsweredCount(sitting.answers, questions);
          sitting.answeredCount = updatedAnsweredCount;
          await sitting.save({ session: mongoSession });
        } else {
          updatedAnsweredCount =
            sitting.answeredCount ??
            calculateSessionAnsweredCount(sitting.answers, questions);
        }
      });
    } finally {
      await mongoSession.endSession();
    }

    if (terminalReason === 'expired') {
      throw forbidden('This examination session has expired and cannot accept new answers');
    }
    if (terminalReason === 'submitted') {
      throw forbidden(
        'This examination session has already been submitted and cannot accept new answers',
      );
    }

    const responseDto: BatchSaveAnswersResponseDto = {
      results,
      answeredCount: updatedAnsweredCount,
      serverTime: authoritativeServerTime!,
    };

    res.json({
      success: true,
      data: responseDto,
    });
  }),
);

// ── Student Browser Activity Telemetry (Stage 8 — Task 5) ─────────────────────

/**
 * POST /api/exams/:id/my-session/activity
 * Records privacy-conscious browser activity events for the student's active exam session.
 * Events: TAB_HIDDEN, WINDOW_BLUR, WINDOW_FOCUS.
 * Strictly associates event with req.user.id and assigns authoritative server timestamps.
 */
router.post(
  '/:id/my-session/activity',
  authenticateToken,
  requireRole(UserRole.STUDENT),
  asyncRoute(async (req, res) => {
    if (!req.user || !mongoose.isValidObjectId(req.user.id)) {
      throw unauthorized('Authentication required');
    }
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw notFound('Examination');
    }

    const activityEventSchema = z.object({
      eventType: z.enum(['TAB_HIDDEN', 'WINDOW_BLUR', 'WINDOW_FOCUS']),
      clientTimestamp: z.string().optional(),
      details: z.string().trim().max(300).optional(),
    });

    const bodySchema = z.union([
      activityEventSchema,
      z.object({
        events: z.array(activityEventSchema).min(1).max(50),
      }),
    ]);

    const parsed = bodySchema.parse(req.body);
    const incomingEvents = 'events' in parsed ? parsed.events : [parsed];

    const studentId = new mongoose.Types.ObjectId(req.user.id);
    const examId = new mongoose.Types.ObjectId(req.params.id);

    // Retrieve active student session strictly bound to authenticated student
    const session = await ExamSession.findOne({
      examId,
      studentId,
    });

    if (!session) {
      throw notFound('Examination session');
    }

    // Only active sessions record live browser telemetry
    if (session.status !== SessionStatus.ACTIVE) {
      res.json({
        success: true,
        data: {
          recordedCount: 0,
          totalActivityCount: session.activityLogs?.length ?? 0,
          serverTime: new Date().toISOString(),
          message: 'Session is no longer active; telemetry ignored.',
        },
      });
      return;
    }

    const serverNow = new Date();
    const existingLogs = session.activityLogs || [];
    let lastLog = existingLogs[existingLogs.length - 1];

    const newLogs: Array<{ event: string; timestamp: Date; details?: string | undefined }> = [];

    for (const evt of incomingEvents) {
      // Deduplication: suppress duplicate event types occurring within 500ms of the previous log
      if (
        lastLog &&
        lastLog.event === evt.eventType &&
        serverNow.getTime() - lastLog.timestamp.getTime() < 500
      ) {
        continue;
      }

      const logItem: { event: string; timestamp: Date; details?: string | undefined } = {
        event: evt.eventType,
        timestamp: serverNow,
        details: evt.details ? evt.details : undefined,
      };
      newLogs.push(logItem);
      lastLog = logItem;
    }

    if (newLogs.length > 0) {
      // Atomic bounded push: limit total activity logs per session to 500 entries
      await ExamSession.updateOne(
        { _id: session._id, status: SessionStatus.ACTIVE },
        {
          $push: {
            activityLogs: {
              $each: newLogs,
              $slice: -500,
            },
          },
        },
      );
    }

    const updatedCount =
      existingLogs.filter(
        (l) => l.event === 'TAB_HIDDEN' || l.event === 'WINDOW_BLUR' || l.event === 'WINDOW_FOCUS',
      ).length + newLogs.length;

    res.json({
      success: true,
      data: {
        recordedCount: newLogs.length,
        totalActivityCount: updatedCount,
        serverTime: serverNow.toISOString(),
      },
    });
  }),
);

// ── Student Manual Examination Submission ─────────────────────────────────────

router.post(
  '/:id/my-session/submit',
  authenticateToken,
  requireRole(UserRole.STUDENT),
  asyncRoute(async (req, res) => {
    if (!req.user || !mongoose.isValidObjectId(req.user.id)) {
      throw unauthorized('Student account session is invalid');
    }
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw notFound('Examination');
    }

    const studentId = new mongoose.Types.ObjectId(req.user.id);
    const studentUser = await User.findById(studentId);
    if (
      !studentUser ||
      studentUser.role !== UserRole.STUDENT ||
      studentUser.status !== UserStatus.ACTIVE ||
      studentUser.applicationStatus !== ApplicationStatus.APPROVED
    ) {
      throw forbidden('Student account is not active or approved');
    }

    const exam = await Exam.findById(req.params.id);
    if (!exam || exam.status === ExamStatus.DRAFT) {
      throw notFound('Examination');
    }

    const enrollment = await Enrollment.findOne({
      classId: exam.classId,
      studentId,
      status: EnrollmentStatus.ENROLLED,
    });
    if (!enrollment) {
      throw forbidden('You are not actively enrolled in the class section for this examination.');
    }

    const submitExamSessionSchema = z
      .object({
        finalAnswers: z
          .array(
            z.object({
              questionId: z.string().trim().min(1, 'Question ID is required'),
              value: z.unknown(),
              clientVersion: z.number().int().min(1, 'Client version must be an integer >= 1'),
              flaggedForReview: z.boolean().optional(),
            }),
          )
          .max(
            MAX_BATCH_SAVE_ANSWERS,
            `Cannot exceed ${MAX_BATCH_SAVE_ANSWERS} final answers`,
          )
          .optional(),
      })
      .optional();

    const parsed = submitExamSessionSchema.safeParse(req.body);
    if (!parsed.success) {
      throw unprocessable(
        'Invalid submit examination session payload',
        parsed.error.flatten().fieldErrors,
      );
    }

    // Reject duplicate question IDs in finalAnswers
    if (parsed.data?.finalAnswers && parsed.data.finalAnswers.length > 0) {
      const seenIds = new Set<string>();
      for (const item of parsed.data.finalAnswers) {
        if (seenIds.has(item.questionId)) {
          throw unprocessable(
            `Duplicate questionId '${item.questionId}' detected in submission payload`,
          );
        }
        seenIds.add(item.questionId);
      }
    }

    const sessionDoc = await ExamSession.findOne({
      examId: exam._id,
      studentId,
    });
    if (!sessionDoc) {
      throw notFound('No examination session found for this student and examination');
    }

    const questions = await Question.find({ examId: exam._id });
    const questionMap = new Map(questions.map((q) => [q._id.toString(), q]));

    // Idempotent return if already submitted
    if (sessionDoc.status === SessionStatus.SUBMITTED) {
      const idempotentDto: SubmitExamSessionResponseDto = {
        id: sessionDoc.id,
        examId: exam._id.toString(),
        status: SessionStatus.SUBMITTED,
        submittedAt: sessionDoc.submittedAt
          ? sessionDoc.submittedAt.toISOString()
          : new Date().toISOString(),
        submissionType: sessionDoc.submissionType ?? SubmissionType.MANUAL,
        answeredCount:
          sessionDoc.answeredCount ??
          calculateSessionAnsweredCount(sessionDoc.answers, questions),
        totalQuestions: questions.length,
      };
      res.json({
        success: true,
        data: idempotentDto,
        message: 'Examination session was already submitted',
      });
      return;
    }

    if (sessionDoc.status === SessionStatus.EXPIRED) {
      throw forbidden('This examination session has expired and cannot be manually submitted');
    }

    const mongoSession = await mongoose.startSession();
    let terminalReason: 'expired' | null = null;
    let wasAlreadySubmitted = false;
    let submissionDto: SubmitExamSessionResponseDto;

    try {
      await mongoSession.withTransaction(async () => {
        terminalReason = null;
        wasAlreadySubmitted = false;
        const expiryResult = await checkAndExpireSessionInTransaction(
          sessionDoc._id,
          mongoSession,
        );
        if (
          expiryResult.outcome === 'expired_now' ||
          expiryResult.outcome === 'already_expired'
        ) {
          terminalReason = 'expired';
          return; // Commits EXPIRED!
        }

        if (expiryResult.outcome === 'already_submitted') {
          wasAlreadySubmitted = true;
          submissionDto = {
            id: sessionDoc.id,
            examId: exam._id.toString(),
            status: SessionStatus.SUBMITTED,
            submittedAt: sessionDoc.submittedAt
              ? sessionDoc.submittedAt.toISOString()
              : new Date().toISOString(),
            submissionType: sessionDoc.submissionType ?? SubmissionType.MANUAL,
            answeredCount:
              sessionDoc.answeredCount ??
              calculateSessionAnsweredCount(sessionDoc.answers, questions),
            totalQuestions: questions.length,
          };
          return;
        }

        if (expiryResult.outcome !== 'active') {
          throw forbidden('Unable to process examination session at this time');
        }

        const mongoNow = await getAuthoritativeMongoNow(
          ExamSession,
          sessionDoc._id,
          mongoSession,
        );
        const sitting = expiryResult.session;

        // Process finalAnswers if provided
        if (parsed.data?.finalAnswers && parsed.data.finalAnswers.length > 0) {
          for (const item of parsed.data.finalAnswers) {
            const question = questionMap.get(item.questionId);
            if (!question) {
              throw unprocessable(
                `Question '${item.questionId}' does not belong to this examination`,
              );
            }

            const valResult = validateSubmittedAnswerValue(question, item.value);
            if (!valResult.isValid) {
              throw unprocessable(
                `Invalid answer format for question '${item.questionId}': ${valResult.error}`,
              );
            }

            const existingAnswer = sitting.answers.get(item.questionId);
            const currentVersion = existingAnswer?.version ?? 0;

            // finalAnswers rules:
            // C <= N: preserve existing answer
            // C = N + 1: apply answer
            // C > N + 1: ABORT entire submission transaction with HTTP 422
            if (item.clientVersion <= currentVersion) {
              continue;
            }

            if (item.clientVersion > currentVersion + 1) {
              throw unprocessable(
                `Client version gap detected for question '${item.questionId}': clientVersion ${item.clientVersion} exceeds currentVersion ${currentVersion} + 1`,
              );
            }

            sitting.answers.set(item.questionId, {
              questionId: item.questionId,
              value: item.value,
              savedAt: mongoNow,
              version: item.clientVersion,
              flaggedForReview: item.flaggedForReview ?? false,
            });
          }
        }

        // Evaluate session answers using accepted pure auto-grading engine
        const evaluation = evaluateSessionAnswers(questions, sitting.answers, mongoNow);
        for (const [key, evalAns] of evaluation.evaluatedAnswers.entries()) {
          sitting.answers.set(key, evalAns as any);
        }

        const finalAnsweredCount = calculateSessionAnsweredCount(sitting.answers, questions);
        sitting.status = SessionStatus.SUBMITTED;
        sitting.submissionType = SubmissionType.MANUAL;
        sitting.submittedAt = mongoNow;
        sitting.answeredCount = finalAnsweredCount;
        sitting.activityLogs.push({
          event: 'SESSION_SUBMITTED',
          timestamp: mongoNow,
          details: 'Student manually submitted examination session',
        });

        await sitting.save({ session: mongoSession });

        await recordAuditEvent({
          action: AuditAction.EXAM_SESSION_SUBMITTED,
          category: AuditCategory.SESSION,
          actor: {
            type: 'AUTHENTICATED',
            id: req.user!.id,
            role: req.user!.role,
          },
          target: { type: 'ExamSession', id: sitting.id },
          details: {
            examId: exam.id,
            sessionId: sitting.id,
            answeredCount: finalAnsweredCount,
            totalQuestions: questions.length,
            submissionType: SubmissionType.MANUAL,
          },
          session: mongoSession,
          critical: true,
        });

        await sendCriticalNotification(
          {
            recipientId: studentId,
            type: NotificationType.EXAM_SUBMISSION_CONFIRMED,
            title: 'Exam Submission Confirmed',
            message: `Your answers for "${exam.title}" have been submitted successfully.`,
            link: '/student/exams',
            idempotencyKey: `EXAM_SUBMISSION_CONFIRMED:${sitting.id}`,
          },
          mongoSession,
        );

        submissionDto = {
          id: sitting.id,
          examId: exam._id.toString(),
          status: SessionStatus.SUBMITTED,
          submittedAt: mongoNow.toISOString(),
          submissionType: SubmissionType.MANUAL,
          answeredCount: finalAnsweredCount,
          totalQuestions: questions.length,
        };
      });
    } finally {
      await mongoSession.endSession();
    }

    if (terminalReason === 'expired') {
      throw forbidden('This examination session has expired and cannot be manually submitted');
    }

    res.json({
      success: true,
      data: submissionDto!,
      message: wasAlreadySubmitted
        ? 'Examination session was already submitted'
        : 'Examination submitted successfully',
    });
  }),
);

// ── Student Official Results Endpoints (Stage 4 Checkpoint 4) ────────────────────

function canStudentViewAnswerKey(
  exam: { showCorrectAnswers: ShowCorrectAnswers; status: ExamStatus },
  session: { status: SessionStatus },
): boolean {
  if (exam.showCorrectAnswers === ShowCorrectAnswers.NEVER) {
    return false;
  }
  if (exam.showCorrectAnswers === ShowCorrectAnswers.AFTER_SUBMISSION) {
    return (
      session.status === SessionStatus.SUBMITTED ||
      session.status === SessionStatus.EXPIRED
    );
  }
  if (exam.showCorrectAnswers === ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED) {
    return exam.status === ExamStatus.PUBLISHED;
  }
  return false;
}

function extractAuthoritativePublicationTimestamp(
  examTitle: string,
  statusHistory?: ExamStatusHistoryRecord[],
): string {
  const publicationEntry = (statusHistory || [])
    .filter(
      (h) =>
        h.fromStatus === ExamStatus.GRADING_COMPLETE &&
        h.toStatus === ExamStatus.PUBLISHED,
    )
    .sort((a, b) => {
      const bTime = b.changedAt ? new Date(b.changedAt).getTime() : 0;
      const aTime = a.changedAt ? new Date(a.changedAt).getTime() : 0;
      return (Number.isFinite(bTime) ? bTime : 0) - (Number.isFinite(aTime) ? aTime : 0);
    })[0];

  if (!publicationEntry) {
    throw conflict(
      `Data integrity conflict: Authoritative publication history record from GRADING_COMPLETE is missing for examination '${examTitle}'. Please contact academic registry.`,
    );
  }

  if (!publicationEntry.changedAt) {
    throw conflict(
      `Data integrity conflict: Authoritative publication timestamp is corrupted for examination '${examTitle}'. Please contact academic registry.`,
    );
  }

  const timestampNum = new Date(publicationEntry.changedAt).getTime();
  if (Number.isNaN(timestampNum) || !Number.isFinite(timestampNum) || timestampNum <= 0) {
    throw conflict(
      `Data integrity conflict: Authoritative publication timestamp is corrupted for examination '${examTitle}'. Please contact academic registry.`,
    );
  }

  return new Date(timestampNum).toISOString();
}

router.get(
  '/student/my-results',
  authenticateToken,
  requireRole(UserRole.STUDENT),
  asyncRoute(async (req, res) => {
    if (!req.user || !mongoose.isValidObjectId(req.user.id)) {
      throw unauthorized('Student account session is invalid');
    }

    const studentId = new mongoose.Types.ObjectId(req.user.id);
    const studentUser = await User.findById(studentId);
    if (
      !studentUser ||
      studentUser.role !== UserRole.STUDENT ||
      studentUser.status !== UserStatus.ACTIVE ||
      studentUser.applicationStatus !== ApplicationStatus.APPROVED
    ) {
      throw forbidden('Student account is not active or approved');
    }

    // Session-first historical results discovery:
    // Query completed sitting sessions for this student first, preserving legitimate historical results
    const studentSessions = await ExamSession.find({
      studentId,
      status: { $in: [SessionStatus.SUBMITTED, SessionStatus.EXPIRED] },
    }).sort({ submittedAt: -1, createdAt: -1 });

    if (studentSessions.length === 0) {
      res.json({
        success: true,
        data: {
          items: [],
          total: 0,
        },
      });
      return;
    }

    // Fail-closed verification: group sessions by examId and ensure no duplicates
    const sessionMap = new Map<string, ExamSessionDocument[]>();
    for (const sessionDoc of studentSessions) {
      const eId = sessionDoc.examId.toString();
      const list = sessionMap.get(eId) || [];
      list.push(sessionDoc);
      sessionMap.set(eId, list);
    }

    const satExamIds = Array.from(sessionMap.keys());
    const publishedExams = await Exam.find({
      _id: { $in: satExamIds },
      status: ExamStatus.PUBLISHED,
    })
      .populate<{
        classId: { _id: mongoose.Types.ObjectId; sectionCode: string } | null;
      }>('classId', 'sectionCode')
      .populate<{
        courseId: {
          _id: mongoose.Types.ObjectId;
          code: string;
          title: string;
          department?: string;
        } | null;
      }>('courseId', 'code title department')
      .populate<{
        termId: { _id: mongoose.Types.ObjectId; code: string; name: string } | null;
      }>('termId', 'code name')
      .sort({ availableFrom: -1, createdAt: -1 });

    if (publishedExams.length === 0) {
      res.json({
        success: true,
        data: {
          items: [],
          total: 0,
        },
      });
      return;
    }

    const publishedExamIds = publishedExams.map((e) => e._id);
    const questions = await Question.find({ examId: { $in: publishedExamIds } }).sort({ order: 1 });
    const questionsByExamId = new Map<string, QuestionDocument[]>();
    for (const q of questions) {
      const eId = q.examId.toString();
      const list = questionsByExamId.get(eId) || [];
      list.push(q);
      questionsByExamId.set(eId, list);
    }

    const items: StudentExamResultSummaryDto[] = [];

    for (const exam of publishedExams) {
      const examIdStr = exam._id.toString();
      const sessionsForExam = sessionMap.get(examIdStr) || [];

      // Fail-closed strategy: reject if multiple sessions exist for the student
      if (sessionsForExam.length > 1) {
        throw conflict(
          `Data integrity conflict: Multiple sitting sessions detected for student on examination '${exam.title}'. Please contact academic registry.`,
        );
      }

      const session = sessionsForExam[0];
      if (!session) continue;

      const examQuestions = questionsByExamId.get(examIdStr) || [];
      const totals = calculateExamSessionTotals(examQuestions, session.answers, exam.passingMarks);

      // Extract authoritative publication timestamp from exam statusHistory (fail-closed)
      const publishedAt = extractAuthoritativePublicationTimestamp(exam.title, exam.statusHistory);

      items.push({
        examId: exam.id,
        examTitle: exam.title,
        courseCode: exam.courseId?.code,
        courseTitle: exam.courseId?.title,
        sectionCode: exam.classId?.sectionCode,
        totalScore: totals.totalScore ?? 0,
        totalPossibleMarks: totals.totalPossibleMarks ?? exam.totalMarks ?? 0,
        percentage: totals.percentage ?? 0,
        passed: totals.passed,
        passingMarks: exam.passingMarks ?? undefined,
        publishedAt,
        submittedAt: (session.submittedAt || session.startedAt).toISOString(),
        submissionType: session.submissionType,
      });
    }

    res.json({
      success: true,
      data: {
        items,
        total: items.length,
      },
    });
  }),
);

// ── Student Cumulative Academic History Endpoint (Stage 8 — Task 7) ──────────

router.get(
  '/student/academic-history',
  authenticateToken,
  requireRole(UserRole.STUDENT),
  asyncRoute(async (req, res) => {
    if (!req.user || !mongoose.isValidObjectId(req.user.id)) {
      throw unauthorized('Student account session is invalid');
    }

    const history = await getStudentCumulativeAcademicHistory(req.user.id);

    res.json({
      success: true,
      data: history,
    });
  }),
);

router.get(
  '/:id/my-result',
  authenticateToken,
  requireRole(UserRole.STUDENT),
  asyncRoute(async (req, res) => {
    if (!req.user || !mongoose.isValidObjectId(req.user.id)) {
      throw unauthorized('Student account session is invalid');
    }
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw notFound('Examination');
    }

    const studentId = new mongoose.Types.ObjectId(req.user.id);
    const studentUser = await User.findById(studentId);
    if (
      !studentUser ||
      studentUser.role !== UserRole.STUDENT ||
      studentUser.status !== UserStatus.ACTIVE ||
      studentUser.applicationStatus !== ApplicationStatus.APPROVED
    ) {
      throw forbidden('Student account is not active or approved');
    }

    const exam = await Exam.findById(req.params.id)
      .populate<{ classId: { _id: mongoose.Types.ObjectId; sectionCode: string } | null }>('classId', 'sectionCode')
      .populate<{ courseId: { _id: mongoose.Types.ObjectId; code: string; title: string; department?: string } | null }>('courseId', 'code title department')
      .populate<{ termId: { _id: mongoose.Types.ObjectId; code: string; name: string } | null }>('termId', 'code name');

    if (!exam || exam.status === ExamStatus.DRAFT) {
      throw notFound('Examination');
    }

    // Results are strictly withheld unless exam is PUBLISHED
    if (exam.status !== ExamStatus.PUBLISHED) {
      throw forbidden('Official results have not been published for this examination');
    }

    const sessions = await ExamSession.find({
      examId: exam._id,
      studentId,
    });

    if (sessions.length === 0) {
      throw notFound('No examination submission found for your student account');
    }

    // Fail-closed guard: reject if duplicate sessions exist
    if (sessions.length > 1) {
      throw conflict('Data integrity conflict: Multiple sitting sessions detected for student on examination. Please contact academic registry.');
    }

    const session = sessions[0]!;
    if (session.status !== SessionStatus.SUBMITTED && session.status !== SessionStatus.EXPIRED) {
      throw forbidden('Examination session was not completed or submitted');
    }

    const questions = await Question.find({ examId: exam._id });
    const questionMap = new Map<string, QuestionDocument>();
    for (const q of questions) {
      questionMap.set(q._id.toString(), q);
    }

    // Order questions according to student's unique sitting questionOrder
    let orderedQuestions: QuestionDocument[] = [];
    if (session.questionOrder && session.questionOrder.length > 0) {
      for (const qId of session.questionOrder) {
        const q = questionMap.get(qId);
        if (q) orderedQuestions.push(q);
      }
      for (const q of questions) {
        if (!orderedQuestions.includes(q)) orderedQuestions.push(q);
      }
    } else {
      orderedQuestions = [...questions].sort((a, b) => a.order - b.order);
    }

    const canViewKey = canStudentViewAnswerKey(exam, session);
    const totals = calculateExamSessionTotals(questions, session.answers, exam.passingMarks);

    const questionItems: StudentQuestionResultItemDto[] = orderedQuestions.map((q) => {
      const qId = q._id.toString();
      const ans = session.answers.get(qId) || session.answers.get(q.id);

      return {
        questionId: qId,
        order: q.order,
        type: q.type,
        prompt: q.prompt,
        points: q.points,
        marksAwarded: ans?.marksAwarded ?? 0,
        isCorrect: ans?.isCorrect,
        isUnanswered: ans?.isUnanswered ?? true,
        studentAnswer: ans?.value ?? null,
        feedback: ans?.feedback,
        options: q.options?.map((opt) => ({ id: opt.id, text: opt.text })),
        correctAnswer: canViewKey ? q.correctAnswer : undefined,
        explanation: canViewKey ? q.explanation : undefined,
        image: q.image
          ? {
              url: q.image.url,
              altText: q.image.altText,
              width: q.image.width,
              height: q.image.height,
            }
          : undefined,
      };
    });

    // Authoritative publication timestamp from statusHistory (fail-closed)
    const publishedAt = extractAuthoritativePublicationTimestamp(exam.title, exam.statusHistory);

    const responseData: StudentExamResultDto = {
      examId: exam.id,
      examTitle: exam.title,
      courseCode: exam.courseId?.code,
      courseTitle: exam.courseId?.title,
      sectionCode: exam.classId?.sectionCode,
      totalScore: totals.totalScore ?? 0,
      totalPossibleMarks: totals.totalPossibleMarks ?? exam.totalMarks ?? 0,
      percentage: totals.percentage ?? 0,
      letterGrade: calculateLetterGrade(totals.percentage),
      passed: totals.passed,
      passingMarks: exam.passingMarks ?? undefined,
      publishedAt,
      submittedAt: session.submittedAt?.toISOString(),
      submissionType: session.submissionType,
      canViewAnswerKey: canViewKey,
      questions: questionItems,
    };

    res.json({
      success: true,
      data: responseData,
    });
  }),
);

// ── Teacher & Admin Gradebook CSV Export Endpoint ─────────────────────────────

router.get(
  '/:id/export-grades',
  authenticateToken,
  requireRole(UserRole.TEACHER, UserRole.ADMIN),
  asyncRoute(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw notFound('Examination');
    }

    const exam = await Exam.findById(req.params.id)
      .populate<{ classId: { _id: mongoose.Types.ObjectId; sectionCode: string } | null }>('classId', 'sectionCode')
      .populate<{ courseId: { _id: mongoose.Types.ObjectId; code: string; title: string } | null }>('courseId', 'code title')
      .populate<{ termId: { _id: mongoose.Types.ObjectId; code: string; name: string } | null }>('termId', 'code name');

    if (!exam) {
      throw notFound('Examination');
    }

    // Role-based authority: Teachers can only export their own assigned exams
    if (req.user!.role === UserRole.TEACHER) {
      if (exam.teacherId.toString() !== req.user!.id) {
        throw forbidden('You are not authorized to export grades for this examination');
      }
    }

    // Status rule: Only finalized grading data may be exported
    if (exam.status !== ExamStatus.GRADING_COMPLETE && exam.status !== ExamStatus.PUBLISHED) {
      throw conflict(
        `Cannot export grades: Examination grading has not been finalized (current status is '${exam.status}').`,
      );
    }

    const questions = await Question.find({ examId: exam._id });
    const sessions = await ExamSession.find({ examId: exam._id })
      .populate<{
        studentId: {
          _id: mongoose.Types.ObjectId;
          name: string;
          email: string;
          studentFid?: string;
        } | null;
      }>('studentId', 'name email studentFid')
      .sort({ createdAt: 1 });

    const rows: GradebookRowData[] = sessions.map((s) => {
      const student = s.studentId;
      const totals = calculateExamSessionTotals(questions, s.answers, exam.passingMarks);

      return {
        studentName: student?.name || 'Unknown Student',
        studentFid: student?.studentFid || 'N/A',
        studentEmail: student?.email || 'N/A',
        submissionType: s.submissionType || 'N/A',
        totalMarks: totals.totalScore,
        totalPossibleMarks: totals.totalPossibleMarks ?? exam.totalMarks,
        percentage: totals.percentage,
        passed: totals.passed,
        status: s.status,
      };
    });

    const csvContent = buildExamGradebookCsv(rows);
    const sanitizedTitle = exam.title.replace(/[^a-zA-Z0-9_-]/g, '_');
    const filename = `gradebook-${sanitizedTitle}-${exam.id}.csv`;

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.status(200).send(csvContent);
  }),
);

// ── Student Official Result Slip PDF Download Endpoint ────────────────────────

router.get(
  '/:id/result-slip',
  authenticateToken,
  requireRole(UserRole.STUDENT),
  asyncRoute(async (req, res) => {
    if (!req.user || !mongoose.isValidObjectId(req.user.id)) {
      throw unauthorized('Student account session is invalid');
    }
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw notFound('Examination');
    }

    const studentId = new mongoose.Types.ObjectId(req.user.id);
    const studentUser = await User.findById(studentId);
    if (
      !studentUser ||
      studentUser.role !== UserRole.STUDENT ||
      studentUser.status !== UserStatus.ACTIVE ||
      studentUser.applicationStatus !== ApplicationStatus.APPROVED
    ) {
      throw forbidden('Student account is not active or approved');
    }

    const exam = await Exam.findById(req.params.id)
      .populate<{ classId: { _id: mongoose.Types.ObjectId; sectionCode: string } | null }>('classId', 'sectionCode')
      .populate<{ courseId: { _id: mongoose.Types.ObjectId; code: string; title: string } | null }>('courseId', 'code title')
      .populate<{ termId: { _id: mongoose.Types.ObjectId; code: string; name: string } | null }>('termId', 'code name');

    if (!exam || exam.status === ExamStatus.DRAFT) {
      throw notFound('Examination');
    }

    // Results are strictly withheld unless exam is officially PUBLISHED
    if (exam.status !== ExamStatus.PUBLISHED) {
      throw forbidden('Official results have not been published for this examination');
    }

    const sessions = await ExamSession.find({
      examId: exam._id,
      studentId,
    });

    if (sessions.length === 0) {
      throw notFound('No examination submission found for your student account');
    }

    if (sessions.length > 1) {
      throw conflict(
        'Data integrity conflict: Multiple sitting sessions detected for student on examination. Please contact academic registry.',
      );
    }

    const session = sessions[0]!;
    if (session.status !== SessionStatus.SUBMITTED && session.status !== SessionStatus.EXPIRED) {
      throw forbidden('Examination session was not completed or submitted');
    }

    const questions = await Question.find({ examId: exam._id });
    const totals = calculateExamSessionTotals(questions, session.answers, exam.passingMarks);

    // Extract authoritative publication timestamp from exam statusHistory (fail-closed)
    const publishedAt = extractAuthoritativePublicationTimestamp(exam.title, exam.statusHistory);

    const pdfBuffer = generateResultSlipPdf({
      studentName: studentUser.name,
      studentFid: studentUser.studentFid || 'N/A',
      studentEmail: studentUser.email,
      courseCode: exam.courseId?.code || 'COURSE',
      courseTitle: exam.courseId?.title || 'Course Assessment',
      examTitle: exam.title,
      termName: exam.termId?.name || 'Current Term',
      termCode: exam.termId?.code || 'TERM',
      sectionCode: exam.classId?.sectionCode || 'Standard',
      totalScore: totals.totalScore ?? 0,
      totalPossibleMarks: totals.totalPossibleMarks ?? exam.totalMarks ?? 0,
      percentage: totals.percentage ?? 0,
      passed: Boolean(totals.passed),
      passingMarks: exam.passingMarks ?? undefined,
      letterGrade: calculateLetterGrade(totals.percentage),
      publishedAt,
      submittedAt: session.submittedAt?.toISOString(),
      submissionType: session.submissionType,
    });

    const sanitizedCourse = (exam.courseId?.code || 'course').replace(/[^a-zA-Z0-9_-]/g, '_');
    const filename = `result-slip-${sanitizedCourse}-${exam.id}.pdf`;

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.status(200).send(pdfBuffer);
  }),
);

// ── Teacher Examination Performance Analytics Endpoint (Stage 8 — Task 6) ───

router.get(
  '/:id/analytics',
  authenticateToken,
  requireRole(UserRole.TEACHER, UserRole.ADMIN),
  asyncRoute(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw notFound('Examination');
    }

    const exam = await Exam.findById(req.params.id);
    if (!exam || exam.status === ExamStatus.DRAFT) {
      throw notFound('Examination');
    }

    // Role-based authorization: Teachers can access analytics only for their own assigned exams
    if (req.user!.role === UserRole.TEACHER) {
      if (exam.teacherId.toString() !== req.user!.id) {
        throw forbidden('You are not authorized to view performance analytics for this examination');
      }
    }

    const questions = await Question.find({ examId: exam._id }).sort({ order: 1 });
    const sessions = await ExamSession.find({ examId: exam._id }).sort({ createdAt: 1 });

    const enrolledStudentsCount = await Enrollment.countDocuments({
      classId: exam.classId,
      status: EnrollmentStatus.ENROLLED,
    });

    const analytics = computeExamAnalytics({
      exam,
      questions,
      sessions,
      enrolledStudentsCount,
    });

    res.json({
      success: true,
      data: analytics,
    });
    return;
  }),
);

export default router;
