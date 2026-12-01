import { Router, Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { AcademicStatus, AuditAction, AuditCategory, UserRole, UserStatus } from '@exam-system/shared';
import { conflict, notFound, unauthorized, unprocessable } from '../../middleware/errorHandler';
import { authenticateToken, requireRole } from '../auth/auth.middleware';
import { recordAuditEvent } from '../audit/audit.service';
import { User } from '../auth/user.model';
import { AcademicTerm, AcademicTermDocument } from './academicTerm.model';
import { Course } from './course.model';
import { Class } from './class.model';
import { Enrollment } from './enrollment.model';

const router = Router();

function asyncRoute(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<void>,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    void handler(req, res, next).catch(next);
  };
}

// ── Validation Schemas ─────────────────────────────────────────────────────────

const termCreateSchema = z
  .object({
    code: z.string().trim().min(1).max(30).transform((v) => v.toUpperCase()),
    name: z.string().trim().min(1).max(120),
    startDate: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}/)).transform((v) => new Date(v)),
    endDate: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}/)).transform((v) => new Date(v)),
    isCurrent: z.boolean().optional().default(false),
  })
  .strict()
  .refine((data) => data.endDate > data.startDate, {
    message: 'End date must be after start date',
    path: ['endDate'],
  });

const termUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    startDate: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}/)).transform((v) => new Date(v)).optional(),
    endDate: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}/)).transform((v) => new Date(v)).optional(),
    isCurrent: z.boolean().optional(),
    status: z.enum([AcademicStatus.ACTIVE, AcademicStatus.ARCHIVED]).optional(),
  })
  .strict()
  .refine(
    (data) => {
      if (data.startDate && data.endDate) return data.endDate > data.startDate;
      return true;
    },
    {
      message: 'End date must be after start date',
      path: ['endDate'],
    },
  );

const courseCreateSchema = z
  .object({
    code: z.string().trim().min(1).max(30).transform((v) => v.toUpperCase()),
    title: z.string().trim().min(1).max(150),
    department: z.string().trim().min(1).max(100),
    creditHours: z.number().int().min(1).max(12).default(3),
  })
  .strict();

const courseUpdateSchema = z
  .object({
    title: z.string().trim().min(1).max(150).optional(),
    department: z.string().trim().min(1).max(100).optional(),
    creditHours: z.number().int().min(1).max(12).optional(),
    status: z.enum([AcademicStatus.ACTIVE, AcademicStatus.ARCHIVED]).optional(),
  })
  .strict();

const classCreateSchema = z
  .object({
    courseId: z.string().refine((val) => mongoose.isValidObjectId(val), 'Invalid course ID'),
    termId: z.string().refine((val) => mongoose.isValidObjectId(val), 'Invalid academic term ID'),
    sectionCode: z.string().trim().min(1).max(30).transform((v) => v.toUpperCase()),
    teacherId: z.string().refine((val) => mongoose.isValidObjectId(val), 'Invalid teacher ID'),
    capacity: z.number().int().min(1).default(50),
  })
  .strict();

const classUpdateSchema = z
  .object({
    sectionCode: z.string().trim().min(1).max(30).transform((v) => v.toUpperCase()).optional(),
    teacherId: z.string().refine((val) => mongoose.isValidObjectId(val), 'Invalid teacher ID').optional(),
    capacity: z.number().int().min(1).optional(),
    status: z.enum([AcademicStatus.ACTIVE, AcademicStatus.ARCHIVED]).optional(),
  })
  .strict();

// ── Teacher-facing Academic Endpoints ─────────────────────────────────────────

router.get(
  '/my-classes',
  authenticateToken,
  requireRole(UserRole.TEACHER),
  asyncRoute(async (req, res) => {
    if (!req.user || !mongoose.isValidObjectId(req.user.id)) {
      throw unauthorized('Teacher account session is invalid');
    }

    const teacherObjectId = new mongoose.Types.ObjectId(req.user.id);

    const classes = await Class.find({ teacherId: teacherObjectId })
      .populate<{
        courseId: {
          _id: mongoose.Types.ObjectId;
          code: string;
          title: string;
          department: string;
          creditHours: number;
        } | null;
      }>('courseId', 'code title department creditHours')
      .populate<{
        termId: {
          _id: mongoose.Types.ObjectId;
          code: string;
          name: string;
          isCurrent: boolean;
          startDate: Date;
          endDate: Date;
        } | null;
      }>('termId', 'code name isCurrent startDate endDate')
      .sort({ createdAt: -1 });

    res.json({
      success: true,
      data: {
        items: classes.map((item) => ({
          id: item.id,
          courseId: item.courseId ? item.courseId._id.toString() : '',
          termId: item.termId ? item.termId._id.toString() : '',
          sectionCode: item.sectionCode,
          teacherId: item.teacherId.toString(),
          capacity: item.capacity,
          enrolledCount: item.enrolledCount ?? 0,
          status: item.status,
          createdAt: item.createdAt.toISOString(),
          course: item.courseId
            ? {
                id: item.courseId._id.toString(),
                code: item.courseId.code,
                title: item.courseId.title,
                department: item.courseId.department,
                creditHours: item.courseId.creditHours,
              }
            : undefined,
          term: item.termId
            ? {
                id: item.termId._id.toString(),
                code: item.termId.code,
                name: item.termId.name,
                isCurrent: item.termId.isCurrent,
                startDate: item.termId.startDate ? item.termId.startDate.toISOString() : undefined,
                endDate: item.termId.endDate ? item.termId.endDate.toISOString() : undefined,
              }
            : undefined,
        })),
      },
    });
  }),
);

// Require administrator authorization for all academic management routes below
router.use(authenticateToken, requireRole(UserRole.ADMIN));

// ── Academic Terms ────────────────────────────────────────────────────────────

router.get(
  '/terms',
  asyncRoute(async (_req, res) => {
    const terms = await AcademicTerm.find().sort({ startDate: -1 });
    res.json({
      success: true,
      data: {
        items: terms.map((term) => ({
          id: term.id,
          code: term.code,
          name: term.name,
          startDate: term.startDate.toISOString(),
          endDate: term.endDate.toISOString(),
          isCurrent: term.isCurrent,
          status: term.status,
          createdAt: term.createdAt.toISOString(),
        })),
      },
    });
  }),
);

router.post(
  '/terms',
  asyncRoute(async (req, res) => {
    const input = termCreateSchema.parse(req.body);

    const session = await AcademicTerm.startSession();
    try {
      const createdTerm = await session.withTransaction(async (): Promise<AcademicTermDocument> => {
        if (input.isCurrent) {
          await AcademicTerm.updateMany(
            { isCurrent: true },
            { $set: { isCurrent: false } },
            { session },
          );
        }

        const [term] = await AcademicTerm.create(
          [
            {
              code: input.code,
              name: input.name,
              startDate: input.startDate,
              endDate: input.endDate,
              isCurrent: input.isCurrent,
              status: AcademicStatus.ACTIVE,
            },
          ],
          { session },
        );

        if (!term) throw new Error('Failed to create academic term');

        await recordAuditEvent({
          action: AuditAction.ACADEMIC_TERM_CREATED,
          category: AuditCategory.ACADEMIC,
          actor: {
            type: req.user ? 'AUTHENTICATED' : 'SYSTEM',
            id: req.user?.id,
            role: req.user?.role || 'admin',
          },
          target: { type: 'AcademicTerm', id: term.id },
          details: {
            termId: term.id,
            code: term.code,
            isCurrent: term.isCurrent,
          },
          session,
          critical: true,
        });

        return term;
      });

      res.status(201).json({
        success: true,
        data: {
          id: createdTerm.id,
          code: createdTerm.code,
          name: createdTerm.name,
          startDate: createdTerm.startDate.toISOString(),
          endDate: createdTerm.endDate.toISOString(),
          isCurrent: createdTerm.isCurrent,
          status: createdTerm.status,
          createdAt: createdTerm.createdAt.toISOString(),
        },
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'MongoServerError' && 'code' in error && error.code === 11000) {
        throw conflict('An academic term with this code already exists');
      }
      throw error;
    } finally {
      await session.endSession();
    }
  }),
);

router.patch(
  '/terms/:id',
  asyncRoute(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw notFound('Academic term');
    }
    const input = termUpdateSchema.parse(req.body);

    const session = await AcademicTerm.startSession();
    try {
      const updatedTerm = await session.withTransaction(async (): Promise<AcademicTermDocument> => {
        const existingTerm = await AcademicTerm.findById(req.params.id).session(session);
        if (!existingTerm) throw notFound('Academic term');

        const newStart = input.startDate ?? existingTerm.startDate;
        const newEnd = input.endDate ?? existingTerm.endDate;
        if (newEnd <= newStart) {
          throw unprocessable('End date must be after start date');
        }

        if (input.isCurrent === true) {
          await AcademicTerm.updateMany(
            { isCurrent: true, _id: { $ne: existingTerm._id } },
            { $set: { isCurrent: false } },
            { session },
          );
        }

        if (input.name !== undefined) existingTerm.name = input.name;
        if (input.startDate !== undefined) existingTerm.startDate = input.startDate;
        if (input.endDate !== undefined) existingTerm.endDate = input.endDate;
        if (input.isCurrent !== undefined) existingTerm.isCurrent = input.isCurrent;
        if (input.status !== undefined) {
          existingTerm.status = input.status;
          if (input.status === AcademicStatus.ARCHIVED && existingTerm.isCurrent) {
            existingTerm.isCurrent = false;
          }
        }

        await existingTerm.save({ session });

        await recordAuditEvent({
          action: AuditAction.ACADEMIC_TERM_UPDATED,
          category: AuditCategory.ACADEMIC,
          actor: {
            type: req.user ? 'AUTHENTICATED' : 'SYSTEM',
            id: req.user?.id,
            role: req.user?.role || 'admin',
          },
          target: { type: 'AcademicTerm', id: existingTerm.id },
          details: {
            termId: existingTerm.id,
            code: existingTerm.code,
            ...(input.isCurrent !== undefined ? { isCurrent: existingTerm.isCurrent } : {}),
            ...(input.status !== undefined ? { status: existingTerm.status } : {}),
          },
          session,
          critical: true,
        });

        return existingTerm;
      });

      res.json({
        success: true,
        data: {
          id: updatedTerm.id,
          code: updatedTerm.code,
          name: updatedTerm.name,
          startDate: updatedTerm.startDate.toISOString(),
          endDate: updatedTerm.endDate.toISOString(),
          isCurrent: updatedTerm.isCurrent,
          status: updatedTerm.status,
        },
      });
    } finally {
      await session.endSession();
    }
  }),
);

router.delete(
  '/terms/:id',
  asyncRoute(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw notFound('Academic term');
    }
    const term = await AcademicTerm.findById(req.params.id);
    if (!term) throw notFound('Academic term');

    const classCount = await Class.countDocuments({ termId: term._id });
    if (classCount > 0) {
      throw conflict(
        'Cannot delete academic term because class sections reference it. Archive the term instead.',
      );
    }

    await AcademicTerm.deleteOne({ _id: term._id });
    res.json({
      success: true,
      message: 'Academic term deleted successfully',
      data: { id: term.id },
    });
  }),
);

// ── Courses ───────────────────────────────────────────────────────────────────

router.get(
  '/courses',
  asyncRoute(async (_req, res) => {
    const courses = await Course.find().sort({ code: 1 });
    res.json({
      success: true,
      data: {
        items: courses.map((course) => ({
          id: course.id,
          code: course.code,
          title: course.title,
          department: course.department,
          creditHours: course.creditHours,
          status: course.status,
          createdAt: course.createdAt.toISOString(),
        })),
      },
    });
  }),
);

router.post(
  '/courses',
  asyncRoute(async (req, res) => {
    const input = courseCreateSchema.parse(req.body);
    try {
      const course = await Course.create({
        code: input.code,
        title: input.title,
        department: input.department,
        creditHours: input.creditHours,
        status: AcademicStatus.ACTIVE,
      });

      res.status(201).json({
        success: true,
        data: {
          id: course.id,
          code: course.code,
          title: course.title,
          department: course.department,
          creditHours: course.creditHours,
          status: course.status,
          createdAt: course.createdAt.toISOString(),
        },
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'MongoServerError' && 'code' in error && error.code === 11000) {
        throw conflict('A course with this code already exists');
      }
      throw error;
    }
  }),
);

router.patch(
  '/courses/:id',
  asyncRoute(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw notFound('Course');
    }
    const input = courseUpdateSchema.parse(req.body);
    const course = await Course.findById(req.params.id);
    if (!course) throw notFound('Course');

    if (input.title !== undefined) course.title = input.title;
    if (input.department !== undefined) course.department = input.department;
    if (input.creditHours !== undefined) course.creditHours = input.creditHours;
    if (input.status !== undefined) course.status = input.status;

    await course.save();
    res.json({
      success: true,
      data: {
        id: course.id,
        code: course.code,
        title: course.title,
        department: course.department,
        creditHours: course.creditHours,
        status: course.status,
      },
    });
  }),
);

router.delete(
  '/courses/:id',
  asyncRoute(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw notFound('Course');
    }
    const course = await Course.findById(req.params.id);
    if (!course) throw notFound('Course');

    const classCount = await Class.countDocuments({ courseId: course._id });
    if (classCount > 0) {
      throw conflict(
        'Cannot delete course because class sections reference it. Archive the course instead.',
      );
    }

    await Course.deleteOne({ _id: course._id });
    res.json({
      success: true,
      message: 'Course deleted successfully',
      data: { id: course.id },
    });
  }),
);

// ── Classes (Course Offerings / Sections) ─────────────────────────────────────

router.get(
  '/classes',
  asyncRoute(async (req, res) => {
    const filter: Record<string, unknown> = {};
    if (req.query.termId && typeof req.query.termId === 'string' && mongoose.isValidObjectId(req.query.termId)) {
      filter.termId = req.query.termId;
    }
    if (req.query.courseId && typeof req.query.courseId === 'string' && mongoose.isValidObjectId(req.query.courseId)) {
      filter.courseId = req.query.courseId;
    }
    if (req.query.teacherId && typeof req.query.teacherId === 'string' && mongoose.isValidObjectId(req.query.teacherId)) {
      filter.teacherId = req.query.teacherId;
    }
    if (req.query.status && typeof req.query.status === 'string' && Object.values(AcademicStatus).includes(req.query.status as AcademicStatus)) {
      filter.status = req.query.status;
    }

    const classes = await Class.find(filter)
      .populate<{
        courseId: {
          _id: mongoose.Types.ObjectId;
          code: string;
          title: string;
          department: string;
          creditHours: number;
        } | null;
      }>('courseId', 'code title department creditHours')
      .populate<{
        termId: {
          _id: mongoose.Types.ObjectId;
          code: string;
          name: string;
          isCurrent: boolean;
          startDate: Date;
          endDate: Date;
        } | null;
      }>('termId', 'code name isCurrent startDate endDate')
      .populate<{
        teacherId: {
          _id: mongoose.Types.ObjectId;
          name: string;
          email: string;
        } | null;
      }>('teacherId', 'name email')
      .sort({ createdAt: -1 });

    res.json({
      success: true,
      data: {
        items: classes.map((item) => ({
          id: item.id,
          courseId: item.courseId ? item.courseId._id.toString() : '',
          termId: item.termId ? item.termId._id.toString() : '',
          sectionCode: item.sectionCode,
          teacherId: item.teacherId ? item.teacherId._id.toString() : '',
          capacity: item.capacity,
          enrolledCount: item.enrolledCount ?? 0,
          status: item.status,
          createdAt: item.createdAt.toISOString(),
          course: item.courseId
            ? {
                id: item.courseId._id.toString(),
                code: item.courseId.code,
                title: item.courseId.title,
                department: item.courseId.department,
                creditHours: item.courseId.creditHours,
              }
            : undefined,
          term: item.termId
            ? {
                id: item.termId._id.toString(),
                code: item.termId.code,
                name: item.termId.name,
                isCurrent: item.termId.isCurrent,
                startDate: item.termId.startDate ? item.termId.startDate.toISOString() : undefined,
                endDate: item.termId.endDate ? item.termId.endDate.toISOString() : undefined,
              }
            : undefined,
          teacher: item.teacherId
            ? {
                id: item.teacherId._id.toString(),
                name: item.teacherId.name,
                email: item.teacherId.email,
              }
            : undefined,
        })),
      },
    });
  }),
);

router.post(
  '/classes',
  asyncRoute(async (req, res) => {
    const input = classCreateSchema.parse(req.body);

    // Validate course exists and is active
    const course = await Course.findOne({
      _id: input.courseId,
      status: AcademicStatus.ACTIVE,
    });
    if (!course) throw unprocessable('Active course not found');

    // Validate academic term exists and is active
    const term = await AcademicTerm.findOne({
      _id: input.termId,
      status: AcademicStatus.ACTIVE,
    });
    if (!term) throw unprocessable('Active academic term not found');

    // Validate teacher exists, has teacher role, and is active
    const teacher = await User.findById(input.teacherId);
    if (!teacher) throw unprocessable('Teacher account not found');
    if (teacher.role !== UserRole.TEACHER) throw unprocessable('Selected user is not a teacher');
    if (teacher.status !== UserStatus.ACTIVE) throw unprocessable('Teacher account is not active');

    // Prevent duplicate section for same course and term
    const existingDuplicate = await Class.findOne({
      courseId: course._id,
      termId: term._id,
      sectionCode: input.sectionCode,
    });
    if (existingDuplicate) {
      throw conflict('A section with this code already exists for this course and term');
    }

    try {
      const createdClass = await Class.create({
        courseId: course._id,
        termId: term._id,
        sectionCode: input.sectionCode,
        teacherId: teacher._id,
        capacity: input.capacity,
        status: AcademicStatus.ACTIVE,
      });

      res.status(201).json({
        success: true,
        data: {
          id: createdClass.id,
          courseId: createdClass.courseId.toString(),
          termId: createdClass.termId.toString(),
          sectionCode: createdClass.sectionCode,
          teacherId: createdClass.teacherId.toString(),
          capacity: createdClass.capacity,
          enrolledCount: createdClass.enrolledCount ?? 0,
          status: createdClass.status,
          createdAt: createdClass.createdAt.toISOString(),
        },
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'MongoServerError' && 'code' in error && error.code === 11000) {
        throw conflict('A section with this code already exists for this course and term');
      }
      throw error;
    }
  }),
);

const handleUpdateClass = async (req: Request, res: Response) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    throw notFound('Class section');
  }
  const input = classUpdateSchema.parse(req.body);
  const classItem = await Class.findById(req.params.id);
  if (!classItem) throw notFound('Class section');

  if (input.teacherId !== undefined) {
    const teacher = await User.findById(input.teacherId);
    if (!teacher) throw unprocessable('Teacher account not found');
    if (teacher.role !== UserRole.TEACHER) throw unprocessable('Selected user is not a teacher');
    if (teacher.status !== UserStatus.ACTIVE) throw unprocessable('Teacher account is not active');
    classItem.teacherId = teacher._id;
  }

  if (input.sectionCode !== undefined && input.sectionCode !== classItem.sectionCode) {
    const duplicate = await Class.findOne({
      courseId: classItem.courseId,
      termId: classItem.termId,
      sectionCode: input.sectionCode,
      _id: { $ne: classItem._id },
    });
    if (duplicate) {
      throw conflict('A section with this code already exists for this course and term');
    }
    classItem.sectionCode = input.sectionCode;
  }

  if (input.capacity !== undefined) {
    const enrolledCount = classItem.enrolledCount ?? 0;
    if (input.capacity < enrolledCount) {
      throw unprocessable(`Capacity cannot be lower than currently enrolled students (${enrolledCount})`);
    }
    classItem.capacity = input.capacity;
  }

  if (input.status !== undefined) classItem.status = input.status;

  try {
    await classItem.save();
    res.json({
      success: true,
      data: {
        id: classItem.id,
        courseId: classItem.courseId.toString(),
        termId: classItem.termId.toString(),
        sectionCode: classItem.sectionCode,
        teacherId: classItem.teacherId.toString(),
        capacity: classItem.capacity,
        enrolledCount: classItem.enrolledCount ?? 0,
        status: classItem.status,
      },
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'MongoServerError' && 'code' in error && error.code === 11000) {
      throw conflict('A section with this code already exists for this course and term');
    }
    throw error;
  }
};

router.put('/classes/:id', asyncRoute(handleUpdateClass));
router.patch('/classes/:id', asyncRoute(handleUpdateClass));

router.delete(
  '/classes/:id',
  asyncRoute(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw notFound('Class section');
    }
    const classItem = await Class.findById(req.params.id);
    if (!classItem) throw notFound('Class section');

    const hasEnrollmentHistory = await Enrollment.exists({ classId: classItem._id });
    const currentEnrolled = classItem.enrolledCount ?? 0;
    if (hasEnrollmentHistory || currentEnrolled > 0) {
      throw conflict(
        'Cannot delete class section with existing enrollment records. Archive the section instead.',
      );
    }

    await Class.deleteOne({ _id: classItem._id });
    res.json({
      success: true,
      message: 'Class section deleted successfully',
      data: { id: classItem.id },
    });
  }),
);

export default router;
