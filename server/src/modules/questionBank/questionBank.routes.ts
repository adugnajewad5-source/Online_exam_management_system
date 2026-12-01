import { Router, Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import {
  AcademicStatus,
  QuestionBankItemStatus,
  QuestionDifficulty,
  QuestionType,
  UserRole,
  type QuestionBankItemDto,
} from '@exam-system/shared';
import { authenticateToken, requireRole } from '../auth/auth.middleware';
import {
  conflict,
  forbidden,
  notFound,
  unauthorized,
  unprocessable,
} from '../../middleware/errorHandler';
import { QuestionBankItem, type QuestionImageAttachment } from './questionBank.model';
import { Course } from '../academic/course.model';
import { Class } from '../academic/class.model';
import { User } from '../auth/user.model';
import { Question } from '../exams/question.model';
import {
  uploadImageToCloudinary,
  destroyCloudinaryImage,
  checkImageReferences,
} from './cloudinary.service';
import {
  parseCsvQuestions,
  parseJsonQuestions,
  validateImportBatch,
  buildQuestionBankCsv,
  buildQuestionBankJson,
  getQuestionBankCsvTemplate,
  getQuestionBankJsonTemplate,
  type RawParsedQuestion,
} from './questionBankFileService';

function asyncRoute(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void | Response>,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next);
  };
}

const router = Router();

// ── Validation Schemas ────────────────────────────────────────────────────────

const optionSchema = z.object({
  id: z.string().trim().min(1, 'Option id is required'),
  text: z.string().trim().min(1, 'Option text is required'),
});

const questionTypeValidator = z
  .object({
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
    defaultPoints: z.number().min(0.5, 'Points must be at least 0.5').max(100).default(1),
    difficulty: z
      .enum([QuestionDifficulty.EASY, QuestionDifficulty.MEDIUM, QuestionDifficulty.HARD])
      .default(QuestionDifficulty.MEDIUM),
    tags: z.array(z.string().trim().max(50)).optional().default([]),
  })
  .superRefine((data, ctx) => {
    // 1. MCQ Single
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

    // 2. MCQ Multi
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

    // 3. True / False
    if (data.type === QuestionType.TRUE_FALSE) {
      if (typeof data.correctAnswer !== 'boolean') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'True/False correct answer must be a boolean (true or false)',
          path: ['correctAnswer'],
        });
      }
    }

    // 4. Short Answer
    if (data.type === QuestionType.SHORT_ANSWER) {
      if (typeof data.correctAnswer !== 'string' || !data.correctAnswer.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Short answer must provide a non-empty text answer or keyword key',
          path: ['correctAnswer'],
        });
      }
    }

    // 5. Essay
    if (data.type === QuestionType.ESSAY) {
      if (
        data.correctAnswer === undefined ||
        data.correctAnswer === null ||
        (typeof data.correctAnswer === 'string' && !data.correctAnswer.trim())
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Essay must provide an evaluation guide or rubric in correctAnswer',
          path: ['correctAnswer'],
        });
      }
    }
  });

const questionImageAttachmentSchema = z.object({
  url: z.string().url('Invalid image URL').max(2000),
  publicId: z.string().trim().min(1, 'publicId is required').max(500),
  filename: z.string().trim().max(255).optional(),
  format: z.string().trim().max(20).optional(),
  sizeBytes: z.number().int().min(0).max(10 * 1024 * 1024).optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  altText: z.string().trim().max(500).optional(),
});

const uploadQuestionImageSchema = z.object({
  courseId: z.string().refine((val) => mongoose.isValidObjectId(val), {
    message: 'Invalid course ID format',
  }),
  dataUri: z.string().min(1, 'Image data URI is required'),
  filename: z.string().trim().max(255).optional(),
  altText: z.string().trim().max(500).optional(),
});

const deleteQuestionImageSchema = z.object({
  questionBankItemId: z.string().refine((val) => mongoose.isValidObjectId(val), {
    message: 'Invalid Question Bank item ID format',
  }),
  publicId: z.string().trim().min(1, 'publicId is required'),
});

const createQuestionBankItemSchema = z
  .object({
    courseId: z.string().refine((val) => mongoose.isValidObjectId(val), {
      message: 'Invalid course ID format',
    }),
    sourceExamId: z
      .string()
      .refine((val) => mongoose.isValidObjectId(val), {
        message: 'Invalid source exam ID format',
      })
      .optional(),
    sourceQuestionId: z
      .string()
      .refine((val) => mongoose.isValidObjectId(val), {
        message: 'Invalid source question ID format',
      })
      .optional(),
    image: questionImageAttachmentSchema.optional(),
  })
  .and(questionTypeValidator);

const updateQuestionBankItemSchema = z.object({
  version: z.number().int().positive('Current version is required for concurrency control'),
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
  defaultPoints: z.number().min(0.5).max(100).optional(),
  difficulty: z
    .enum([QuestionDifficulty.EASY, QuestionDifficulty.MEDIUM, QuestionDifficulty.HARD])
    .optional(),
  tags: z.array(z.string().trim().max(50)).optional(),
  status: z.enum([QuestionBankItemStatus.ACTIVE, QuestionBankItemStatus.ARCHIVED]).optional(),
  image: questionImageAttachmentSchema.nullable().optional(),
});

// ── Helpers ───────────────────────────────────────────────────────────────────

interface PopulatedQuestionBankItem {
  _id: mongoose.Types.ObjectId;
  courseId?: mongoose.Types.ObjectId | { _id: mongoose.Types.ObjectId; code?: string; title?: string } | null | undefined;
  authorTeacherId?: mongoose.Types.ObjectId | { _id: mongoose.Types.ObjectId; name?: string } | null | undefined;
  lastModifiedBy?: mongoose.Types.ObjectId | { _id: mongoose.Types.ObjectId; name?: string } | null | undefined;
  type: QuestionType;
  prompt: string;
  options?: Array<{ id: string; text: string }> | undefined;
  correctAnswer: unknown;
  explanation?: string | undefined;
  defaultPoints: number;
  difficulty: QuestionDifficulty;
  tags: string[];
  status: QuestionBankItemStatus;
  version: number;
  usageCount: number;
  sourceExamId?: mongoose.Types.ObjectId | null | undefined;
  sourceQuestionId?: mongoose.Types.ObjectId | null | undefined;
  image?: QuestionImageAttachment | undefined;
  createdAt: Date;
  updatedAt: Date;
}

function mapQuestionBankItemToDto(item: PopulatedQuestionBankItem): QuestionBankItemDto {
  let courseIdStr = '';
  let courseCode: string | undefined = undefined;
  let courseTitle: string | undefined = undefined;

  if (item.courseId) {
    if (typeof item.courseId === 'object' && 'code' in item.courseId) {
      courseIdStr = item.courseId._id.toString();
      courseCode = item.courseId.code;
      courseTitle = item.courseId.title;
    } else {
      courseIdStr = item.courseId.toString();
    }
  }

  let authorIdStr = '';
  let authorName: string | undefined = undefined;
  if (item.authorTeacherId) {
    if (typeof item.authorTeacherId === 'object' && 'name' in item.authorTeacherId) {
      authorIdStr = item.authorTeacherId._id.toString();
      authorName = item.authorTeacherId.name;
    } else {
      authorIdStr = item.authorTeacherId.toString();
    }
  }

  let modifierIdStr: string | undefined = undefined;
  let modifierName: string | undefined = undefined;
  if (item.lastModifiedBy) {
    if (typeof item.lastModifiedBy === 'object' && 'name' in item.lastModifiedBy) {
      modifierIdStr = item.lastModifiedBy._id.toString();
      modifierName = item.lastModifiedBy.name;
    } else {
      modifierIdStr = item.lastModifiedBy.toString();
    }
  }

  return {
    id: item._id.toString(),
    courseId: courseIdStr,
    courseCode,
    courseTitle,
    authorTeacherId: authorIdStr,
    authorName,
    lastModifiedBy: modifierIdStr,
    lastModifiedByName: modifierName,
    type: item.type,
    prompt: item.prompt,
    options: item.options ? item.options.map((o) => ({ id: o.id, text: o.text })) : undefined,
    correctAnswer: item.correctAnswer,
    explanation: item.explanation,
    defaultPoints: item.defaultPoints,
    difficulty: item.difficulty,
    tags: item.tags || [],
    status: item.status,
    version: item.version,
    usageCount: item.usageCount,
    sourceExamId: item.sourceExamId ? item.sourceExamId.toString() : undefined,
    sourceQuestionId: item.sourceQuestionId ? item.sourceQuestionId.toString() : undefined,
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
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
  };
}

async function verifyCourseAuthority(
  courseId: string | mongoose.Types.ObjectId,
  user: { id: string; role: string },
) {
  if (!mongoose.isValidObjectId(courseId)) {
    throw notFound('Course');
  }

  const course = await Course.findById(courseId);
  if (!course) {
    throw notFound('Course');
  }

  if (course.status !== AcademicStatus.ACTIVE) {
    throw unprocessable('Cannot manage questions for an inactive or archived course');
  }

  if (user.role === UserRole.TEACHER) {
    const isAssigned = await Class.exists({
      courseId: course._id,
      teacherId: new mongoose.Types.ObjectId(user.id),
    });

    if (!isAssigned) {
      throw forbidden('You are not authorized to access questions for this course');
    }
  }

  return course;
}

// ── Routes ───────────────────────────────────────────────────────────────────

/**
 * POST /api/question-bank
 * Creates a new reusable question bank item.
 * Restricted to Teachers assigned to the course and Administrators.
 */
router.post(
  '/',
  authenticateToken,
  requireRole(UserRole.TEACHER, UserRole.ADMIN),
  asyncRoute(async (req, res) => {
    if (!req.user || !mongoose.isValidObjectId(req.user.id)) {
      throw unauthorized('Authentication required');
    }

    const input = createQuestionBankItemSchema.parse(req.body);
    const course = await verifyCourseAuthority(input.courseId, req.user);

    try {
      const created = await QuestionBankItem.create({
        courseId: course._id,
        authorTeacherId: new mongoose.Types.ObjectId(req.user.id),
        type: input.type,
        prompt: input.prompt,
        options: input.options,
        correctAnswer: input.correctAnswer,
        explanation: input.explanation,
        defaultPoints: input.defaultPoints,
        difficulty: input.difficulty,
        tags: input.tags,
        status: QuestionBankItemStatus.ACTIVE,
        version: 1,
        usageCount: 0,
        sourceExamId: input.sourceExamId ? new mongoose.Types.ObjectId(input.sourceExamId) : undefined,
        sourceQuestionId: input.sourceQuestionId
          ? new mongoose.Types.ObjectId(input.sourceQuestionId)
          : undefined,
        image: input.image
          ? {
              url: input.image.url,
              publicId: input.image.publicId,
              filename: input.image.filename,
              format: input.image.format,
              sizeBytes: input.image.sizeBytes,
              width: input.image.width,
              height: input.image.height,
              altText: input.image.altText,
            }
          : undefined,
      });

      const author = await User.findById(req.user.id).select('name');

      const populatedItem: PopulatedQuestionBankItem = {
        _id: created._id,
        courseId: { _id: course._id, code: course.code, title: course.title },
        authorTeacherId: author ? { _id: author._id, name: author.name } : created.authorTeacherId,
        type: created.type,
        prompt: created.prompt,
        options: created.options,
        correctAnswer: created.correctAnswer,
        explanation: created.explanation,
        defaultPoints: created.defaultPoints,
        difficulty: created.difficulty,
        tags: created.tags,
        status: created.status,
        version: created.version,
        usageCount: created.usageCount,
        sourceExamId: created.sourceExamId,
        sourceQuestionId: created.sourceQuestionId,
        image: created.image,
        createdAt: created.createdAt,
        updatedAt: created.updatedAt,
      };

      res.status(201).json({
        success: true,
        data: mapQuestionBankItemToDto(populatedItem),
        message: 'Question added to Question Bank successfully',
      });
    } catch (error) {
      if (
        error instanceof Error &&
        'code' in error &&
        (error as { code: unknown }).code === 11000
      ) {
        throw conflict('A question derived from this source already exists in this course question bank');
      }
      throw error;
    }
  }),
);

/**
 * GET /api/question-bank
 * Paginated query for Question Bank items.
 * Bounded pagination (max 100), ReDoS-safe search, course authority enforcement.
 */
router.get(
  '/',
  authenticateToken,
  requireRole(UserRole.TEACHER, UserRole.ADMIN),
  asyncRoute(async (req, res) => {
    if (!req.user || !mongoose.isValidObjectId(req.user.id)) {
      throw unauthorized('Authentication required');
    }

    const queryCourseId = typeof req.query.courseId === 'string' ? req.query.courseId.trim() : '';

    if (req.user.role === UserRole.TEACHER) {
      if (!queryCourseId) {
        throw unprocessable('courseId query parameter is required for faculty queries');
      }
      await verifyCourseAuthority(queryCourseId, req.user);
    } else if (queryCourseId) {
      if (!mongoose.isValidObjectId(queryCourseId)) {
        throw notFound('Course');
      }
      const course = await Course.findById(queryCourseId);
      if (!course) {
        throw notFound('Course');
      }
    }

    const page = Math.max(1, parseInt(req.query.page as string, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string, 10) || 20));

    const filter: Record<string, unknown> = {};

    if (queryCourseId) {
      filter.courseId = new mongoose.Types.ObjectId(queryCourseId);
    }

    const requestedStatus = req.query.status as string;
    if (
      requestedStatus &&
      Object.values(QuestionBankItemStatus).includes(requestedStatus as QuestionBankItemStatus)
    ) {
      filter.status = requestedStatus;
    } else {
      filter.status = QuestionBankItemStatus.ACTIVE;
    }

    const requestedType = req.query.type as string;
    if (requestedType && Object.values(QuestionType).includes(requestedType as QuestionType)) {
      filter.type = requestedType;
    }

    const requestedDifficulty = req.query.difficulty as string;
    if (
      requestedDifficulty &&
      Object.values(QuestionDifficulty).includes(requestedDifficulty as QuestionDifficulty)
    ) {
      filter.difficulty = requestedDifficulty;
    }

    const requestedTag = typeof req.query.tag === 'string' ? req.query.tag.trim().toLowerCase() : '';
    if (requestedTag) {
      filter.tags = requestedTag;
    }

    const rawSearch = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';
    if (rawSearch) {
      const sanitized = rawSearch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { prompt: { $regex: sanitized, $options: 'i' } },
        { tags: { $regex: sanitized, $options: 'i' } },
      ];
    }

    const total = await QuestionBankItem.countDocuments(filter);
    const items = await QuestionBankItem.find(filter)
      .populate<{ courseId: { _id: mongoose.Types.ObjectId; code: string; title: string } | null }>(
        'courseId',
        'code title',
      )
      .populate<{ authorTeacherId: { _id: mongoose.Types.ObjectId; name: string } | null }>(
        'authorTeacherId',
        'name',
      )
      .populate<{ lastModifiedBy: { _id: mongoose.Types.ObjectId; name: string } | null }>(
        'lastModifiedBy',
        'name',
      )
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit);

    const mappedItems: QuestionBankItemDto[] = (items as unknown as PopulatedQuestionBankItem[]).map((item) =>
      mapQuestionBankItemToDto(item),
    );

    res.json({
      success: true,
      data: {
        items: mappedItems,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit) || 1,
        },
      },
    });
  }),
);

// ── Question Image Upload & Delete Endpoints ─────────────────────────────────

/**
 * POST /api/question-bank/upload-image
 * Uploads an image or diagram to Cloudinary for Question Bank questions.
 * Restricted to Teachers assigned to the course and Administrators.
 * Enforces 5MB limit, accepts PNG, JPEG, WebP, GIF; strictly rejects SVG.
 */
router.post(
  '/upload-image',
  authenticateToken,
  requireRole(UserRole.TEACHER, UserRole.ADMIN),
  asyncRoute(async (req, res) => {
    if (!req.user || !mongoose.isValidObjectId(req.user.id)) {
      throw unauthorized('Authentication required');
    }

    const input = uploadQuestionImageSchema.parse(req.body);
    await verifyCourseAuthority(input.courseId, req.user);

    const uploaded = await uploadImageToCloudinary({
      dataUri: input.dataUri,
      filename: input.filename,
      altText: input.altText,
    });

    res.status(201).json({
      success: true,
      data: { image: uploaded },
      message: 'Image uploaded successfully',
    });
  }),
);

/**
 * DELETE /api/question-bank/images
 * POST /api/question-bank/delete-image
 * Deletes or unlinks an image attached to a Question Bank item.
 * Strictly verifies caller role, question ownership, and course authority.
 * Never accepts an arbitrary publicId: checks that publicId matches the item's attached image.
 * Safely checks cross-collection references: if the image is in use by another question
 * or exam, the Cloudinary asset is preserved and only unlinked from this question.
 */
const handleDeleteImage = asyncRoute(async (req: Request, res: Response) => {
  if (!req.user || !mongoose.isValidObjectId(req.user.id)) {
    throw unauthorized('Authentication required');
  }

  const input = deleteQuestionImageSchema.parse(req.body);

  const item = await QuestionBankItem.findById(input.questionBankItemId);
  if (!item) {
    throw notFound('Question');
  }

  // Delete Authorization: Verify ownership and course authority
  if (req.user.role === UserRole.TEACHER) {
    if (item.authorTeacherId.toString() !== req.user.id) {
      throw forbidden('Only the authoring faculty member or an administrator may delete this image');
    }
    await verifyCourseAuthority(item.courseId, req.user);
  }

  // Strict publicId match: never allow deletion of arbitrary publicIds
  if (!item.image || item.image.publicId !== input.publicId) {
    throw unprocessable('Provided publicId does not match the image attached to this question');
  }

  // Safe Cloudinary deletion: checks references first (lifecycle protection)
  const destroyResult = await destroyCloudinaryImage(input.publicId, {
    excludeQuestionBankItemIds: [item._id],
  });

  // Remove image from database item
  item.image = undefined;
  item.lastModifiedBy = new mongoose.Types.ObjectId(req.user.id);
  await item.save();

  res.json({
    success: true,
    data: {
      deletedFromStorage: destroyResult.deleted,
      skippedReason: destroyResult.skippedReason,
    },
    message: destroyResult.deleted
      ? 'Image deleted successfully from question and storage'
      : 'Image removed from question (storage asset preserved because it is referenced elsewhere)',
  });
});

router.delete(
  '/images',
  authenticateToken,
  requireRole(UserRole.TEACHER, UserRole.ADMIN),
  handleDeleteImage,
);

router.post(
  '/delete-image',
  authenticateToken,
  requireRole(UserRole.TEACHER, UserRole.ADMIN),
  handleDeleteImage,
);

// ── External Question Bank Import & Export Endpoints ─────────────────────────

/**
 * GET /api/question-bank/templates/csv
 * Downloads standard CSV template for Question Bank import.
 */
router.get(
  '/templates/csv',
  authenticateToken,
  requireRole(UserRole.TEACHER, UserRole.ADMIN),
  (_req, res) => {
    const csvContent = getQuestionBankCsvTemplate();
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="question-bank-template.csv"');
    res.status(200).send(csvContent);
  },
);

/**
 * GET /api/question-bank/templates/json
 * Downloads standard JSON template for Question Bank import.
 */
router.get(
  '/templates/json',
  authenticateToken,
  requireRole(UserRole.TEACHER, UserRole.ADMIN),
  (_req, res) => {
    const jsonContent = getQuestionBankJsonTemplate();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="question-bank-template.json"');
    res.status(200).send(jsonContent);
  },
);

/**
 * GET /api/question-bank/export
 * Exports Question Bank items as CSV or JSON.
 * Teachers may export only assigned courses; Admins may export any course.
 */
router.get(
  '/export',
  authenticateToken,
  requireRole(UserRole.TEACHER, UserRole.ADMIN),
  asyncRoute(async (req, res) => {
    if (!req.user || !mongoose.isValidObjectId(req.user.id)) {
      throw unauthorized('Authentication required');
    }

    const format = req.query.format === 'json' ? 'json' : 'csv';
    const queryCourseId = typeof req.query.courseId === 'string' ? req.query.courseId.trim() : '';

    let courseCode = 'all';
    if (req.user.role === UserRole.TEACHER) {
      if (!queryCourseId) {
        throw unprocessable('courseId query parameter is required for faculty exports');
      }
      const course = await verifyCourseAuthority(queryCourseId, req.user);
      courseCode = course.code;
    } else if (queryCourseId) {
      if (!mongoose.isValidObjectId(queryCourseId)) {
        throw notFound('Course');
      }
      const course = await Course.findById(queryCourseId);
      if (!course) {
        throw notFound('Course');
      }
      courseCode = course.code;
    }

    const filter: Record<string, unknown> = {};
    if (queryCourseId) {
      filter.courseId = new mongoose.Types.ObjectId(queryCourseId);
    }

    const requestedStatus = req.query.status as string;
    if (
      requestedStatus &&
      Object.values(QuestionBankItemStatus).includes(requestedStatus as QuestionBankItemStatus)
    ) {
      filter.status = requestedStatus;
    } else {
      filter.status = QuestionBankItemStatus.ACTIVE;
    }

    const requestedType = req.query.type as string;
    if (requestedType && Object.values(QuestionType).includes(requestedType as QuestionType)) {
      filter.type = requestedType;
    }

    const requestedDifficulty = req.query.difficulty as string;
    if (
      requestedDifficulty &&
      Object.values(QuestionDifficulty).includes(requestedDifficulty as QuestionDifficulty)
    ) {
      filter.difficulty = requestedDifficulty;
    }

    const requestedTag = typeof req.query.tag === 'string' ? req.query.tag.trim().toLowerCase() : '';
    if (requestedTag) {
      filter.tags = requestedTag;
    }

    const rawSearch = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';
    if (rawSearch) {
      const sanitized = rawSearch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { prompt: { $regex: sanitized, $options: 'i' } },
        { tags: { $regex: sanitized, $options: 'i' } },
      ];
    }

    const items = await QuestionBankItem.find(filter).sort({ createdAt: -1 });

    const safeCourseCode = courseCode.replace(/[^a-zA-Z0-9_-]/g, '_');
    const timestamp = new Date().toISOString().slice(0, 10);

    if (format === 'json') {
      const jsonContent = buildQuestionBankJson(items);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="question-bank-${safeCourseCode}-${timestamp}.json"`,
      );
      return res.status(200).send(jsonContent);
    } else {
      const csvContent = buildQuestionBankCsv(items);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="question-bank-${safeCourseCode}-${timestamp}.csv"`,
      );
      return res.status(200).send(csvContent);
    }
  }),
);

/**
 * POST /api/question-bank/import/preview
 * Parses and validates uploaded CSV/JSON questions without writing to the database.
 */
router.post(
  '/import/preview',
  authenticateToken,
  requireRole(UserRole.TEACHER, UserRole.ADMIN),
  asyncRoute(async (req, res) => {
    if (!req.user || !mongoose.isValidObjectId(req.user.id)) {
      throw unauthorized('Authentication required');
    }

    const previewSchema = z.object({
      courseId: z.string().refine((val) => mongoose.isValidObjectId(val), {
        message: 'Invalid course ID format',
      }),
      format: z.enum(['csv', 'json']).default('csv'),
      content: z.string().min(1, 'File content cannot be empty'),
    });

    const { courseId, format, content } = previewSchema.parse(req.body);
    const course = await verifyCourseAuthority(courseId, req.user);

    // Guard against oversized inputs (> 5MB)
    if (content.length > 5 * 1024 * 1024) {
      throw unprocessable('File size exceeds 5MB limit.');
    }

    let parsedItems: RawParsedQuestion[] = [];
    let parseErrors: string[] = [];

    if (format === 'json') {
      const resJson = parseJsonQuestions(content);
      parsedItems = resJson.items;
      parseErrors = resJson.errors;
    } else {
      const resCsv = parseCsvQuestions(content);
      parsedItems = resCsv.items;
      parseErrors = resCsv.errors;
    }

    if (parseErrors.length > 0) {
      return res.status(422).json({
        success: false,
        error: {
          code: 'PARSE_ERROR',
          message: parseErrors.join(' '),
          details: parseErrors,
        },
      });
    }

    if (parsedItems.length === 0) {
      throw unprocessable('File contains no questions.');
    }

    if (parsedItems.length > 500) {
      throw unprocessable('File exceeds maximum batch limit of 500 questions.');
    }

    const preview = await validateImportBatch(parsedItems, course._id.toString());

    return res.json({
      success: true,
      data: preview,
    });
  }),
);

/**
 * POST /api/question-bank/import/confirm
 * Commits pre-validated questions into the Question Bank atomically.
 */
router.post(
  '/import/confirm',
  authenticateToken,
  requireRole(UserRole.TEACHER, UserRole.ADMIN),
  asyncRoute(async (req, res) => {
    if (!req.user || !mongoose.isValidObjectId(req.user.id)) {
      throw unauthorized('Authentication required');
    }

    const confirmSchema = z.object({
      courseId: z.string().refine((val) => mongoose.isValidObjectId(val), {
        message: 'Invalid course ID format',
      }),
      questions: z
        .array(createQuestionBankItemSchema)
        .min(1, 'At least one valid question is required for import')
        .max(500, 'Cannot import more than 500 questions at once'),
    });

    const { courseId, questions } = confirmSchema.parse(req.body);
    const course = await verifyCourseAuthority(courseId, req.user);

    // Check DB duplicates to prevent duplicate insertion
    const existing = await QuestionBankItem.find({
      courseId: course._id,
      status: QuestionBankItemStatus.ACTIVE,
    })
      .select('prompt type')
      .lean();

    const existingKeys = new Set(
      existing.map((e) => `${e.type}:::${e.prompt.trim().toLowerCase()}`),
    );

    const docsToInsert: Array<Record<string, unknown>> = [];
    let skippedCount = 0;
    const seenBatchKeys = new Set<string>();

    for (const q of questions) {
      const key = `${q.type}:::${q.prompt.trim().toLowerCase()}`;
      if (existingKeys.has(key) || seenBatchKeys.has(key)) {
        skippedCount++;
        continue;
      }
      seenBatchKeys.add(key);

      docsToInsert.push({
        courseId: course._id,
        authorTeacherId: new mongoose.Types.ObjectId(req.user.id),
        type: q.type,
        prompt: q.prompt,
        options: q.options,
        correctAnswer: q.correctAnswer,
        explanation: q.explanation,
        defaultPoints: q.defaultPoints,
        difficulty: q.difficulty,
        tags: q.tags,
        status: QuestionBankItemStatus.ACTIVE,
        version: 1,
        usageCount: 0,
      });
    }

    if (docsToInsert.length === 0) {
      return res.json({
        success: true,
        data: {
          importedCount: 0,
          skippedCount,
          failedCount: 0,
          importedIds: [],
        },
        message: 'All questions were duplicates and were skipped.',
      });
    }

    let importedIds: string[] = [];
    let session: mongoose.ClientSession | null = null;
    try {
      session = await mongoose.startSession();
    } catch {
      // In standalone / non-replSet environments (like simple unit tests), session is null
      session = null;
    }

    if (session) {
      try {
        await session.withTransaction(async () => {
          const created = (await QuestionBankItem.insertMany(docsToInsert, {
            session,
          })) as Array<{ _id: mongoose.Types.ObjectId }>;
          importedIds = created.map((doc) => doc._id.toString());
        });
      } finally {
        await session.endSession();
      }
    } else {
      const created = (await QuestionBankItem.insertMany(docsToInsert)) as Array<{
        _id: mongoose.Types.ObjectId;
      }>;
      importedIds = created.map((doc) => doc._id.toString());
    }

    return res.status(201).json({
      success: true,
      data: {
        importedCount: docsToInsert.length,
        skippedCount,
        failedCount: 0,
        importedIds,
      },
      message: `Successfully imported ${docsToInsert.length} questions into Question Bank (${skippedCount} duplicates skipped).`,
    });
  }),
);

/**
 * GET /api/question-bank/:id
 * Retrieves single Question Bank item.
 */
router.get(
  '/:id',
  authenticateToken,
  requireRole(UserRole.TEACHER, UserRole.ADMIN),
  asyncRoute(async (req, res) => {
    if (!req.user || !mongoose.isValidObjectId(req.user.id)) {
      throw unauthorized('Authentication required');
    }

    if (!mongoose.isValidObjectId(req.params.id)) {
      throw notFound('Question');
    }

    const item = await QuestionBankItem.findById(req.params.id)
      .populate<{ courseId: { _id: mongoose.Types.ObjectId; code: string; title: string } | null }>(
        'courseId',
        'code title',
      )
      .populate<{ authorTeacherId: { _id: mongoose.Types.ObjectId; name: string } | null }>(
        'authorTeacherId',
        'name',
      )
      .populate<{ lastModifiedBy: { _id: mongoose.Types.ObjectId; name: string } | null }>(
        'lastModifiedBy',
        'name',
      );

    if (!item) {
      throw notFound('Question');
    }

    if (req.user.role === UserRole.TEACHER) {
      const courseIdForAuth =
        item.courseId && typeof item.courseId === 'object' && '_id' in item.courseId
          ? item.courseId._id
          : item.courseId;
      if (!courseIdForAuth) {
        throw notFound('Course');
      }
      await verifyCourseAuthority(courseIdForAuth, req.user);
    }

    res.json({
      success: true,
      data: mapQuestionBankItemToDto(item as unknown as PopulatedQuestionBankItem),
    });
  }),
);

/**
 * PATCH /api/question-bank/:id
 * Updates Question Bank item with optimistic concurrency control (OCC).
 * Teacher must be author and assigned to course; Admin has system-wide update authority.
 */
router.patch(
  '/:id',
  authenticateToken,
  requireRole(UserRole.TEACHER, UserRole.ADMIN),
  asyncRoute(async (req, res) => {
    if (!req.user || !mongoose.isValidObjectId(req.user.id)) {
      throw unauthorized('Authentication required');
    }

    if (!mongoose.isValidObjectId(req.params.id)) {
      throw notFound('Question');
    }

    const input = updateQuestionBankItemSchema.parse(req.body);
    const item = await QuestionBankItem.findById(req.params.id);
    if (!item) {
      throw notFound('Question');
    }

    // Authorization: Teacher must be author and assigned to course
    if (req.user.role === UserRole.TEACHER) {
      if (item.authorTeacherId.toString() !== req.user.id) {
        throw forbidden('Only the authoring faculty member or an administrator may modify this question');
      }
      await verifyCourseAuthority(item.courseId, req.user);
    }

    // Merge existing with updates
    const targetType = input.type !== undefined ? input.type : item.type;
    const isTargetMCQ =
      targetType === QuestionType.MCQ_SINGLE || targetType === QuestionType.MCQ_MULTI;

    const existingOptions =
      isTargetMCQ && item.options
        ? item.options.map((o) => ({ id: o.id, text: o.text }))
        : undefined;

    const mergedData = {
      type: targetType,
      prompt: input.prompt !== undefined ? input.prompt : item.prompt,
      options: isTargetMCQ
        ? input.options !== undefined
          ? input.options
          : existingOptions
        : undefined,
      correctAnswer: input.correctAnswer !== undefined ? input.correctAnswer : item.correctAnswer,
      explanation: input.explanation !== undefined ? input.explanation : item.explanation,
      defaultPoints: input.defaultPoints !== undefined ? input.defaultPoints : item.defaultPoints,
      difficulty: input.difficulty !== undefined ? input.difficulty : item.difficulty,
      tags: input.tags !== undefined ? input.tags : item.tags,
    };

    // Cross-validate merged data against question type semantics
    const validatedMerged = questionTypeValidator.parse(mergedData);

    // Handle image update/replacement/removal
    let imageToSet: QuestionImageAttachment | undefined = item.image;
    if (input.image === null) {
      // User explicitly removed the image
      if (item.image?.publicId) {
        // Safe lifecycle cleanup: delete only if unreferenced
        await destroyCloudinaryImage(item.image.publicId, {
          excludeQuestionBankItemIds: [item._id],
        });
      }
      imageToSet = undefined;
    } else if (input.image !== undefined) {
      // User provided a new/updated image
      if (item.image?.publicId && item.image.publicId !== input.image.publicId) {
        // Replaced old image: clean up old asset if unreferenced
        await destroyCloudinaryImage(item.image.publicId, {
          excludeQuestionBankItemIds: [item._id],
        });
      }
      imageToSet = {
        url: input.image.url,
        publicId: input.image.publicId,
        filename: input.image.filename,
        format: input.image.format,
        sizeBytes: input.image.sizeBytes,
        width: input.image.width,
        height: input.image.height,
        altText: input.image.altText,
      };
    }

    const updateDoc: Record<string, unknown> = {
      $set: {
        type: validatedMerged.type,
        prompt: validatedMerged.prompt,
        options: validatedMerged.options,
        correctAnswer: validatedMerged.correctAnswer,
        explanation: validatedMerged.explanation,
        defaultPoints: validatedMerged.defaultPoints,
        difficulty: validatedMerged.difficulty,
        tags: validatedMerged.tags,
        status: input.status ?? item.status,
        lastModifiedBy: new mongoose.Types.ObjectId(req.user.id),
      },
      $inc: { version: 1 },
    };

    if (input.image === null) {
      updateDoc.$unset = { image: 1 };
    } else if (input.image !== undefined) {
      (updateDoc.$set as Record<string, unknown>).image = imageToSet;
    }

    // Atomic version-based conditional update (OCC)
    const updated = await QuestionBankItem.findOneAndUpdate(
      {
        _id: item._id,
        version: input.version,
      },
      updateDoc,
      { new: true },
    )
      .populate<{ courseId: { _id: mongoose.Types.ObjectId; code: string; title: string } | null }>(
        'courseId',
        'code title',
      )
      .populate<{ authorTeacherId: { _id: mongoose.Types.ObjectId; name: string } | null }>(
        'authorTeacherId',
        'name',
      )
      .populate<{ lastModifiedBy: { _id: mongoose.Types.ObjectId; name: string } | null }>(
        'lastModifiedBy',
        'name',
      );

    if (!updated) {
      const current = await QuestionBankItem.findById(item._id);
      if (!current) {
        throw notFound('Question');
      }
      throw conflict(
        `Concurrent modification detected. Current version is ${current.version}, submitted version was ${input.version}. Please refresh and retry.`,
      );
    }

    res.json({
      success: true,
      data: mapQuestionBankItemToDto(updated as unknown as PopulatedQuestionBankItem),
      message: 'Question updated successfully',
    });
  }),
);

/**
 * DELETE /api/question-bank/:id
 * Deletes or archives Question Bank item.
 * Incorporates double-check deletion safety: checks usageCount, question references, and source references.
 * Automatically archives items with historical references; permanently removes unreferenced items.
 */
router.delete(
  '/:id',
  authenticateToken,
  requireRole(UserRole.TEACHER, UserRole.ADMIN),
  asyncRoute(async (req, res) => {
    if (!req.user || !mongoose.isValidObjectId(req.user.id)) {
      throw unauthorized('Authentication required');
    }

    if (!mongoose.isValidObjectId(req.params.id)) {
      throw notFound('Question');
    }

    const item = await QuestionBankItem.findById(req.params.id);
    if (!item) {
      throw notFound('Question');
    }

    // Authorization: Teacher must be author and assigned to course
    if (req.user.role === UserRole.TEACHER) {
      if (item.authorTeacherId.toString() !== req.user.id) {
        throw forbidden('Only the authoring faculty member or an administrator may delete this question');
      }
      await verifyCourseAuthority(item.courseId, req.user);
    }

    const course = await Course.findById(item.courseId).select('code title');

    // Deletion Safety Verification (Condition 1 & 2):
    // Check both usageCount AND database references across Question and QuestionBankItem collections.
    const isReferencedInExamQuestions = await Question.collection.findOne({
      questionBankItemId: item._id,
    });
    const isReferencedAsSource = await QuestionBankItem.exists({
      sourceQuestionId: item._id,
    });
    const isReferenced =
      item.usageCount > 0 ||
      Boolean(isReferencedInExamQuestions) ||
      Boolean(isReferencedAsSource);

    if (isReferenced) {
      // Historical references exist -> preserve auditability via soft archival
      if (item.status === QuestionBankItemStatus.ARCHIVED) {
        return res.json({
          success: true,
          data: mapQuestionBankItemToDto({
            ...item.toObject(),
            courseId: course ? { _id: course._id, code: course.code, title: course.title } : item.courseId,
          } as PopulatedQuestionBankItem),
          message: 'Question is referenced by examinations and remains archived.',
        });
      }

      item.status = QuestionBankItemStatus.ARCHIVED;
      item.lastModifiedBy = new mongoose.Types.ObjectId(req.user.id);
      await item.save();

      return res.json({
        success: true,
        data: mapQuestionBankItemToDto({
          ...item.toObject(),
          courseId: course ? { _id: course._id, code: course.code, title: course.title } : item.courseId,
        } as PopulatedQuestionBankItem),
        message:
          'Question is referenced by examinations or historical records and was archived to preserve auditability.',
      });
    }

    // Unreferenced -> safely permanent delete
    await QuestionBankItem.deleteOne({ _id: item._id });

    // Clean up associated image asset if exists and unreferenced elsewhere
    if (item.image?.publicId) {
      await destroyCloudinaryImage(item.image.publicId, {
        excludeQuestionBankItemIds: [item._id],
      });
    }

    return res.json({
      success: true,
      message: 'Question deleted permanently.',
    });
  }),
);

export default router;
