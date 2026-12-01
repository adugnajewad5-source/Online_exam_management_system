import { Router, Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import {
  AcademicStatus,
  ApplicationStatus,
  AuditAction,
  AuditCategory,
  EnrollmentStatus,
  NotificationType,
  UserRole,
  UserStatus,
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
import { sendCriticalNotification } from '../notifications/notifications.service';
import { User } from '../auth/user.model';
import { AcademicTerm } from './academicTerm.model';
import { Class } from './class.model';
import { Enrollment, EnrollmentDocument } from './enrollment.model';
import { getStudentCumulativeAcademicHistory } from './academicHistory.service';

const router = Router();

function asyncRoute(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<void>,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    void handler(req, res, next).catch(next);
  };
}

// ── Validation Schemas ─────────────────────────────────────────────────────────

const enrollStudentSchema = z
  .object({
    classId: z.string().refine((val) => mongoose.isValidObjectId(val), {
      message: 'Invalid class section ID format',
    }),
    studentId: z.string().refine((val) => mongoose.isValidObjectId(val), {
      message: 'Invalid student ID format',
    }),
  })
  .strict();

const updateStatusSchema = z
  .object({
    status: z.enum([EnrollmentStatus.WITHDRAWN, EnrollmentStatus.COMPLETED]),
    reason: z.string().trim().max(250).optional(),
  })
  .strict();

// ── Student Self-Service Endpoints ───────────────────────────────────────────

router.get(
  '/my-enrollments',
  authenticateToken,
  requireRole(UserRole.STUDENT),
  asyncRoute(async (req, res) => {
    if (!req.user || !mongoose.isValidObjectId(req.user.id)) {
      throw unauthorized('Student account session is invalid');
    }

    const studentObjectId = new mongoose.Types.ObjectId(req.user.id);

    const enrollments = await Enrollment.find({ studentId: studentObjectId })
      .populate<{
        classId: {
          _id: mongoose.Types.ObjectId;
          sectionCode: string;
          capacity: number;
          enrolledCount: number;
          courseId: {
            _id: mongoose.Types.ObjectId;
            code: string;
            title: string;
            department: string;
            creditHours: number;
          } | null;
          termId: {
            _id: mongoose.Types.ObjectId;
            code: string;
            name: string;
            isCurrent: boolean;
            startDate: Date;
            endDate: Date;
          } | null;
        } | null;
      }>({
        path: 'classId',
        populate: [
          { path: 'courseId', select: 'code title department creditHours' },
          { path: 'termId', select: 'code name isCurrent startDate endDate' },
        ],
      })
      .sort({ enrolledAt: -1 });

    res.json({
      success: true,
      data: {
        items: enrollments.map((item) => ({
          id: item.id,
          classId: item.classId ? item.classId._id.toString() : '',
          studentId: item.studentId.toString(),
          status: item.status,
          enrolledAt: item.enrolledAt.toISOString(),
          withdrawnAt: item.withdrawnAt ? item.withdrawnAt.toISOString() : undefined,
          completedAt: item.completedAt ? item.completedAt.toISOString() : undefined,
          class: item.classId
            ? {
                id: item.classId._id.toString(),
                sectionCode: item.classId.sectionCode,
                capacity: item.classId.capacity,
                enrolledCount: item.classId.enrolledCount ?? 0,
                courseCode: item.classId.courseId?.code,
                courseTitle: item.classId.courseId?.title,
                department: item.classId.courseId?.department,
                termCode: item.classId.termId?.code,
                termName: item.classId.termId?.name,
              }
            : undefined,
          history: item.history?.map((h) => ({
            from: h.from,
            to: h.to,
            changedAt: h.changedAt.toISOString(),
            reason: h.reason,
          })),
        })),
      },
    });
  }),
);

// ── Student Cumulative Academic History (Stage 8 — Task 7) ───────────────────

router.get(
  '/my-history',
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

// ── Teacher Roster Endpoints ──────────────────────────────────────────────────

router.get(
  '/my-classes/:id/roster',
  authenticateToken,
  requireRole(UserRole.TEACHER),
  asyncRoute(async (req, res) => {
    if (!req.user || !mongoose.isValidObjectId(req.user.id)) {
      throw unauthorized('Teacher account session is invalid');
    }
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw notFound('Class section');
    }

    const classSection = await Class.findById(req.params.id);
    if (!classSection) {
      throw notFound('Class section');
    }

    if (classSection.teacherId.toString() !== req.user.id) {
      throw forbidden('You are not authorized to view the roster for this class section');
    }

    const enrollments = await Enrollment.find({ classId: classSection._id })
      .populate<{
        studentId: {
          _id: mongoose.Types.ObjectId;
          name: string;
          email: string;
          studentFid?: string;
          status: UserStatus;
          profilePhoto?: { url?: string } | undefined;
        } | null;
      }>('studentId', 'name email studentFid status profilePhoto.url')
      .sort({ enrolledAt: -1 });

    res.json({
      success: true,
      data: {
        items: enrollments.map((item) => ({
          id: item.id,
          classId: item.classId.toString(),
          studentId: item.studentId ? item.studentId._id.toString() : '',
          status: item.status,
          enrolledAt: item.enrolledAt.toISOString(),
          withdrawnAt: item.withdrawnAt ? item.withdrawnAt.toISOString() : undefined,
          completedAt: item.completedAt ? item.completedAt.toISOString() : undefined,
          student: item.studentId
            ? {
                id: item.studentId._id.toString(),
                name: item.studentId.name,
                email: item.studentId.email,
                studentFid: item.studentId.studentFid,
                status: item.studentId.status,
                ...(item.studentId.profilePhoto?.url
                  ? { profilePhoto: { url: item.studentId.profilePhoto.url } }
                  : {}),
              }
            : undefined,
        })),
      },
    });
  }),
);

// ── Administrator Enrollment Endpoints ────────────────────────────────────────

router.get(
  '/enrollments',
  authenticateToken,
  requireRole(UserRole.ADMIN),
  asyncRoute(async (req, res) => {
    const filter: Record<string, unknown> = {};

    if (req.query.classId && typeof req.query.classId === 'string') {
      if (mongoose.isValidObjectId(req.query.classId)) {
        filter.classId = new mongoose.Types.ObjectId(req.query.classId);
      }
    }

    if (req.query.studentId && typeof req.query.studentId === 'string') {
      if (mongoose.isValidObjectId(req.query.studentId)) {
        filter.studentId = new mongoose.Types.ObjectId(req.query.studentId);
      }
    }

    if (req.query.status && typeof req.query.status === 'string') {
      if (Object.values(EnrollmentStatus).includes(req.query.status as EnrollmentStatus)) {
        filter.status = req.query.status;
      }
    }

    const enrollments = await Enrollment.find(filter)
      .populate<{
        studentId: {
          _id: mongoose.Types.ObjectId;
          name: string;
          email: string;
          studentFid?: string;
          status: UserStatus;
        } | null;
      }>('studentId', 'name email studentFid status')
      .populate<{
        classId: {
          _id: mongoose.Types.ObjectId;
          sectionCode: string;
          capacity: number;
          enrolledCount: number;
          courseId: {
            _id: mongoose.Types.ObjectId;
            code: string;
            title: string;
            department: string;
          } | null;
          termId: {
            _id: mongoose.Types.ObjectId;
            code: string;
            name: string;
          } | null;
        } | null;
      }>({
        path: 'classId',
        populate: [
          { path: 'courseId', select: 'code title department' },
          { path: 'termId', select: 'code name' },
        ],
      })
      .sort({ createdAt: -1 });

    const search = typeof req.query.search === 'string' ? req.query.search.toLowerCase().trim() : '';

    const filtered = search
      ? enrollments.filter((item) => {
          const student = item.studentId;
          const sName = student?.name?.toLowerCase() ?? '';
          const sEmail = student?.email?.toLowerCase() ?? '';
          const sFid = student?.studentFid?.toLowerCase() ?? '';
          const cCode = item.classId?.courseId?.code?.toLowerCase() ?? '';
          const cSection = item.classId?.sectionCode?.toLowerCase() ?? '';
          return (
            sName.includes(search) ||
            sEmail.includes(search) ||
            sFid.includes(search) ||
            cCode.includes(search) ||
            cSection.includes(search)
          );
        })
      : enrollments;

    res.json({
      success: true,
      data: {
        items: filtered.map((item) => ({
          id: item.id,
          classId: item.classId ? item.classId._id.toString() : '',
          studentId: item.studentId ? item.studentId._id.toString() : '',
          status: item.status,
          enrolledAt: item.enrolledAt.toISOString(),
          withdrawnAt: item.withdrawnAt ? item.withdrawnAt.toISOString() : undefined,
          completedAt: item.completedAt ? item.completedAt.toISOString() : undefined,
          student: item.studentId
            ? {
                id: item.studentId._id.toString(),
                name: item.studentId.name,
                email: item.studentId.email,
                studentFid: item.studentId.studentFid,
              }
            : undefined,
          class: item.classId
            ? {
                id: item.classId._id.toString(),
                sectionCode: item.classId.sectionCode,
                capacity: item.classId.capacity,
                enrolledCount: item.classId.enrolledCount ?? 0,
                courseCode: item.classId.courseId?.code,
                courseTitle: item.classId.courseId?.title,
                department: item.classId.courseId?.department,
                termCode: item.classId.termId?.code,
                termName: item.classId.termId?.name,
              }
            : undefined,
          history: item.history?.map((h) => ({
            from: h.from,
            to: h.to,
            changedAt: h.changedAt.toISOString(),
            reason: h.reason,
          })),
        })),
      },
    });
  }),
);

router.post(
  '/enrollments',
  authenticateToken,
  requireRole(UserRole.ADMIN),
  asyncRoute(async (req, res) => {
    const input = enrollStudentSchema.parse(req.body);

    const session = await mongoose.startSession();
    try {
      const enrollment = await session.withTransaction(async (): Promise<EnrollmentDocument> => {
        // 1. Verify student eligibility
        const student = await User.findOne({
          _id: input.studentId,
          role: UserRole.STUDENT,
          status: UserStatus.ACTIVE,
          applicationStatus: ApplicationStatus.APPROVED,
        }).session(session);

        if (!student || !student.studentFid) {
          throw unprocessable('Student must be approved and active with an assigned institutional FID');
        }

        // 2. Verify class section & term
        const classItem = await Class.findById(input.classId).session(session);
        if (!classItem) {
          throw notFound('Class section');
        }
        if (classItem.status !== AcademicStatus.ACTIVE) {
          throw unprocessable('Cannot enroll in an archived or inactive class section');
        }

        const term = await AcademicTerm.findById(classItem.termId).session(session);
        if (!term || term.status === AcademicStatus.ARCHIVED) {
          throw unprocessable('Cannot enroll in a class section under an archived academic term');
        }

        // 3. Check existing enrollment
        const existing = await Enrollment.findOne({
          classId: classItem._id,
          studentId: student._id,
        }).session(session);

        if (existing) {
          if (existing.status === EnrollmentStatus.ENROLLED) {
            throw conflict('Student is already actively enrolled in this class section');
          }
          if (existing.status === EnrollmentStatus.COMPLETED) {
            throw conflict('Student has already completed this class section');
          }

          // Reactivate withdrawn enrollment record
          const reactivated = await Enrollment.findOneAndUpdate(
            { _id: existing._id, status: EnrollmentStatus.WITHDRAWN },
            {
              $set: {
                status: EnrollmentStatus.ENROLLED,
                enrolledAt: new Date(),
              },
              $unset: { withdrawnAt: 1 },
              $push: {
                history: {
                  from: EnrollmentStatus.WITHDRAWN,
                  to: EnrollmentStatus.ENROLLED,
                  changedAt: new Date(),
                  changedBy: new mongoose.Types.ObjectId(req.user!.id),
                  reason: 'Re-enrolled by administrator',
                },
              },
            },
            { new: true, session },
          );

          if (!reactivated) {
            throw conflict(
              'Student enrollment record could not be reactivated. Status may have already changed.',
            );
          }

          // Atomic capacity verification and increment
          const updatedClass = await Class.findOneAndUpdate(
            {
              _id: classItem._id,
              status: AcademicStatus.ACTIVE,
              $expr: {
                $lt: [{ $ifNull: ['$enrolledCount', 0] }, '$capacity'],
              },
            },
            { $inc: { enrolledCount: 1 } },
            { new: true, session },
          );

          if (!updatedClass) {
            throw conflict('Class section is full. Capacity limit reached.');
          }

          await recordAuditEvent({
            action: AuditAction.STUDENT_ENROLLED,
            category: AuditCategory.ACADEMIC,
            actor: {
              type: 'AUTHENTICATED',
              id: req.user!.id,
              role: req.user!.role,
            },
            target: { type: 'Enrollment', id: reactivated.id },
            details: {
              classId: classItem.id,
              studentId: student.id,
              termId: term.id,
            },
            session,
            critical: true,
          });

          const reactivatedHistLen = reactivated.history?.length ?? 1;

          await sendCriticalNotification(
            {
              recipientId: student.id,
              type: NotificationType.STUDENT_ENROLLED,
              title: 'Course Enrollment Confirmed',
              message: `You have been enrolled in ${classItem.sectionCode}.`,
              link: '/student/dashboard',
              idempotencyKey: `STUDENT_ENROLLED:${classItem.id}:${student.id}:${reactivatedHistLen}`,
            },
            session,
          );

          if (classItem.teacherId) {
            await sendCriticalNotification(
              {
                recipientId: classItem.teacherId,
                type: NotificationType.FACULTY_STUDENT_ENROLLED,
                title: 'New Student Enrolled',
                message: `${student.name} has enrolled in your class section ${classItem.sectionCode}.`,
                link: '/teacher/dashboard',
                idempotencyKey: `FACULTY_STUDENT_ENROLLED:${classItem.id}:${student.id}:${reactivatedHistLen}`,
              },
              session,
            );
          }

          return reactivated;
        }

        // Atomic capacity verification and increment for new enrollment
        const updatedClass = await Class.findOneAndUpdate(
          {
            _id: classItem._id,
            status: AcademicStatus.ACTIVE,
            $expr: {
              $lt: [{ $ifNull: ['$enrolledCount', 0] }, '$capacity'],
            },
          },
          { $inc: { enrolledCount: 1 } },
          { new: true, session },
        );

        if (!updatedClass) {
          throw conflict('Class section is full. Capacity limit reached.');
        }

        const [newEnrollment] = await Enrollment.create(
          [
            {
              classId: classItem._id,
              studentId: student._id,
              status: EnrollmentStatus.ENROLLED,
              enrolledAt: new Date(),
              history: [
                {
                  from: null,
                  to: EnrollmentStatus.ENROLLED,
                  changedAt: new Date(),
                  changedBy: new mongoose.Types.ObjectId(req.user!.id),
                  reason: 'Initial enrollment',
                },
              ],
            },
          ],
          { session },
        );

        if (!newEnrollment) {
          throw conflict('Failed to create enrollment record');
        }

        await recordAuditEvent({
          action: AuditAction.STUDENT_ENROLLED,
          category: AuditCategory.ACADEMIC,
          actor: {
            type: 'AUTHENTICATED',
            id: req.user!.id,
            role: req.user!.role,
          },
          target: { type: 'Enrollment', id: newEnrollment.id },
          details: {
            classId: classItem.id,
            studentId: student.id,
            termId: term.id,
          },
          session,
          critical: true,
        });

        const newEnrollmentHistLen = newEnrollment.history?.length ?? 1;

        await sendCriticalNotification(
          {
            recipientId: student.id,
            type: NotificationType.STUDENT_ENROLLED,
            title: 'Course Enrollment Confirmed',
            message: `You have been enrolled in ${classItem.sectionCode}.`,
            link: '/student/dashboard',
            idempotencyKey: `STUDENT_ENROLLED:${classItem.id}:${student.id}:${newEnrollmentHistLen}`,
          },
          session,
        );

        if (classItem.teacherId) {
          await sendCriticalNotification(
            {
              recipientId: classItem.teacherId,
              type: NotificationType.FACULTY_STUDENT_ENROLLED,
              title: 'New Student Enrolled',
              message: `${student.name} has enrolled in your class section ${classItem.sectionCode}.`,
              link: '/teacher/dashboard',
              idempotencyKey: `FACULTY_STUDENT_ENROLLED:${classItem.id}:${student.id}:${newEnrollmentHistLen}`,
            },
            session,
          );
        }

        return newEnrollment;
      });

      res.status(201).json({
        success: true,
        data: {
          id: enrollment.id,
          classId: enrollment.classId.toString(),
          studentId: enrollment.studentId.toString(),
          status: enrollment.status,
          enrolledAt: enrollment.enrolledAt.toISOString(),
          history: enrollment.history?.map((h) => ({
            from: h.from,
            to: h.to,
            changedAt: h.changedAt.toISOString(),
            reason: h.reason,
          })),
        },
        message: 'Student enrolled successfully',
      });
    } catch (error) {
      if (
        error instanceof Error &&
        'code' in error &&
        (error as { code: unknown }).code === 11000
      ) {
        throw conflict('Student is already actively enrolled in this class section');
      }
      throw error;
    } finally {
      await session.endSession();
    }
  }),
);

router.patch(
  '/enrollments/:id/status',
  authenticateToken,
  requireRole(UserRole.ADMIN),
  asyncRoute(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw notFound('Enrollment record');
    }

    const input = updateStatusSchema.parse(req.body);
    const session = await mongoose.startSession();

    try {
      const updatedEnrollment = await session.withTransaction(
        async (): Promise<EnrollmentDocument> => {
          const targetStatus = input.status;
          const now = new Date();

          // 1. Atomically update enrollment ONLY if currently enrolled
          const enrollment = await Enrollment.findOneAndUpdate(
            {
              _id: req.params.id,
              status: EnrollmentStatus.ENROLLED,
            },
            {
              $set: {
                status: targetStatus,
                ...(targetStatus === EnrollmentStatus.WITHDRAWN
                  ? { withdrawnAt: now }
                  : { completedAt: now }),
              },
              $push: {
                history: {
                  from: EnrollmentStatus.ENROLLED,
                  to: targetStatus,
                  changedAt: now,
                  changedBy: new mongoose.Types.ObjectId(req.user!.id),
                  reason: input.reason,
                },
              },
            },
            { new: true, session },
          );

          if (!enrollment) {
            throw conflict(
              `Cannot transition status to '${targetStatus}'. Enrollment is not actively enrolled or has already changed.`,
            );
          }

          // 2. Atomically release capacity using safe $expr and $ifNull
          const updatedClass = await Class.findOneAndUpdate(
            {
              _id: enrollment.classId,
              $expr: {
                $gt: [{ $ifNull: ['$enrolledCount', 0] }, 0],
              },
            },
            { $inc: { enrolledCount: -1 } },
            { new: true, session },
          );

          if (!updatedClass) {
            throw conflict('Unable to release class section capacity.');
          }

          await recordAuditEvent({
            action: AuditAction.STUDENT_ENROLLMENT_STATUS_CHANGED,
            category: AuditCategory.ACADEMIC,
            actor: {
              type: 'AUTHENTICATED',
              id: req.user!.id,
              role: req.user!.role,
            },
            target: { type: 'Enrollment', id: enrollment.id },
            details: {
              classId: enrollment.classId.toString(),
              studentId: enrollment.studentId.toString(),
              previousStatus: EnrollmentStatus.ENROLLED,
              newStatus: targetStatus,
              ...(input.reason ? { reason: input.reason } : {}),
            },
            session,
            critical: true,
          });

          if (targetStatus === EnrollmentStatus.WITHDRAWN) {
            await sendCriticalNotification(
              {
                recipientId: enrollment.studentId,
                type: NotificationType.STUDENT_ENROLLMENT_DROPPED,
                title: 'Course Enrollment Dropped',
                message: 'Your course enrollment has been withdrawn.',
                link: '/student/dashboard',
                idempotencyKey: `STUDENT_ENROLLMENT_DROPPED:${enrollment.classId.toString()}:${enrollment.studentId.toString()}:${enrollment.history?.length ?? 1}`,
              },
              session,
            );
          }

          return enrollment;
        },
      );

      res.json({
        success: true,
        data: {
          id: updatedEnrollment.id,
          classId: updatedEnrollment.classId.toString(),
          studentId: updatedEnrollment.studentId.toString(),
          status: updatedEnrollment.status,
          enrolledAt: updatedEnrollment.enrolledAt.toISOString(),
          withdrawnAt: updatedEnrollment.withdrawnAt ? updatedEnrollment.withdrawnAt.toISOString() : undefined,
          completedAt: updatedEnrollment.completedAt ? updatedEnrollment.completedAt.toISOString() : undefined,
          history: updatedEnrollment.history?.map((h) => ({
            from: h.from,
            to: h.to,
            changedAt: h.changedAt.toISOString(),
            reason: h.reason,
          })),
        },
        message: `Enrollment status updated to ${input.status}`,
      });
    } finally {
      await session.endSession();
    }
  }),
);

export default router;
