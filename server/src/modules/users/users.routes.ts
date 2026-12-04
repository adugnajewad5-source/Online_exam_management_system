import { Router, Request, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { z } from 'zod';
import { ApplicationStatus, AuditAction, AuditCategory, NotificationType, UserRole, UserStatus } from '@exam-system/shared';
import { env } from '../../config/env';
import { conflict, forbidden, notFound, unprocessable } from '../../middleware/errorHandler';
import { adminPasswordResetLimiter } from '../../middleware/rateLimiter';
import { authenticateToken, requireRole } from '../auth/auth.middleware';
import { issueAndSendPasswordReset } from '../auth/passwordReset.service';
import { recordAuditEvent } from '../audit/audit.service';
import { sendCriticalNotification } from '../notifications/notifications.service';
import { AuthSession } from '../auth/session.model';
import { User, UserDocument } from '../auth/user.model';
import {
  getRegistrationPortalStatus,
  updateRegistrationPortalStatus,
} from '../auth/registrationPortal.service';
import { Class } from '../academic/class.model';
import { FidSequence } from './fidSequence.model';
import {
  listDeadLetterCleanupJobs,
  reprocessDeadLetterCleanupJob,
} from './cloudinaryCleanup.service';

const router = Router();
const newAccountSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  password: z.string().min(12).refine(
    (value) => Buffer.byteLength(value, 'utf8') <= 72,
    'Password is too long',
  ),
}).strict();
const decisionSchema = z.object({
  decision: z.enum([ApplicationStatus.APPROVED, ApplicationStatus.REJECTED]),
}).strict();
const teacherStatusSchema = z.object({
  status: z.enum([UserStatus.ACTIVE, UserStatus.LOCKED, UserStatus.DEACTIVATED]),
}).strict();
const deadLetterQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
const registrationPortalUpdateSchema = z
  .object({
    isOpen: z.boolean(),
  })
  .strict();
const studentApplicationsQuerySchema = z.object({
  status: z
    .enum([
      'all',
      ApplicationStatus.PENDING,
      ApplicationStatus.APPROVED,
      ApplicationStatus.REJECTED,
    ])
    .default('all'),
});
const studentDirectoryQuerySchema = z.object({
  search: z.string().trim().max(120).optional().default(''),
  status: z
    .enum(['all', UserStatus.ACTIVE, UserStatus.LOCKED, UserStatus.DEACTIVATED])
    .default('all'),
});
const adminResetPasswordSchema = z
  .object({
    confirmedIdentity: z.literal(true),
    verifiedEmail: z
      .string()
      .trim()
      .email()
      .max(254)
      .transform((value) => value.toLowerCase()),
    verificationMethod: z.enum([
      'student_fid_and_email',
      'institutional_email_and_id',
      'in_person_id_verified',
    ]),
  })
  .strict();

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function assertUniversityEmail(email: string): void {
  const domain = env.UNIVERSITY_EMAIL_DOMAIN.toLowerCase();
  if (email.slice(email.lastIndexOf('@') + 1) !== domain) {
    throw conflict(`Use a university email address ending in @${domain}`);
  }
}

function asyncRoute(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<void>,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    void handler(req, res, next).catch(next);
  };
}

router.use(authenticateToken, requireRole(UserRole.ADMIN));

router.get('/registration-portal', asyncRoute(async (_req, res) => {
  const portalStatus = await getRegistrationPortalStatus();
  res.json({
    success: true,
    data: portalStatus,
  });
}));

router.patch('/registration-portal', asyncRoute(async (req, res) => {
  const { isOpen } = registrationPortalUpdateSchema.parse(req.body);
  const updated = await updateRegistrationPortalStatus(isOpen, req.user!.id);
  res.json({
    success: true,
    data: updated,
    message: updated.isOpen
      ? 'Student registration portal is now OPEN. Students can register.'
      : 'Student registration portal is now CLOSED. New student registration is disabled.',
  });
}));

router.get('/students', asyncRoute(async (req, res) => {
  const { search, status } = studentDirectoryQuerySchema.parse(req.query);
  const filter: Record<string, unknown> = {
    role: UserRole.STUDENT,
    applicationStatus: ApplicationStatus.APPROVED,
  };

  if (status !== 'all') {
    filter.status = status;
  }

  if (search) {
    const escapedSearch = escapeRegex(search);
    filter.$or = [
      { name: { $regex: escapedSearch, $options: 'i' } },
      { email: { $regex: escapedSearch, $options: 'i' } },
      { studentFid: { $regex: escapedSearch, $options: 'i' } },
    ];
  }

  const students = await User.find(filter)
    .select('_id name email status applicationStatus studentFid profilePhoto.url createdAt')
    .sort({ name: 1, createdAt: -1 })
    .limit(200);

  res.json({
    success: true,
    data: {
      items: students.map((student) => ({
        id: student.id,
        name: student.name,
        email: student.email,
        status: student.status,
        applicationStatus: student.applicationStatus,
        ...(student.studentFid ? { studentFid: student.studentFid } : {}),
        ...(student.profilePhoto?.url
          ? { profilePhoto: { url: student.profilePhoto.url } }
          : {}),
        createdAt: student.createdAt,
      })),
    },
  });
}));

router.post(
  '/accounts/:id/password-reset',
  adminPasswordResetLimiter,
  asyncRoute(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw notFound('User account');
    }

    const input = adminResetPasswordSchema.parse(req.body);
    const targetUser = await User.findById(req.params.id).select(
      '_id name email role status applicationStatus studentFid',
    );

    if (!targetUser) {
      throw notFound('User account');
    }

    if (targetUser.role === UserRole.ADMIN) {
      throw forbidden(
        'Administrator accounts cannot be reset by another administrator. Use self-service password recovery instead.',
      );
    }

    if (targetUser.role !== UserRole.STUDENT && targetUser.role !== UserRole.TEACHER) {
      throw forbidden('Password reset is not supported for this account role.');
    }

    if (input.verifiedEmail !== targetUser.email.toLowerCase()) {
      throw unprocessable('Confirmed email address does not match the selected account.');
    }

    if (targetUser.status !== UserStatus.ACTIVE) {
      throw conflict('Account must be active before issuing a password reset link.');
    }

    if (
      targetUser.role === UserRole.STUDENT &&
      targetUser.applicationStatus !== ApplicationStatus.APPROVED
    ) {
      throw conflict('Student application must be approved before issuing a password reset link.');
    }

    const { expiresAt } = await issueAndSendPasswordReset({
      targetUser,
      initiatedBy: 'admin',
      adminId: req.user!.id,
      verificationMethod: input.verificationMethod,
    });

    res.json({
      success: true,
      data: {
        targetUserId: targetUser.id,
        targetRole: targetUser.role,
        expiresAt: expiresAt.toISOString(),
        emailSent: true,
        message: `A single-use password reset link was sent to ${targetUser.email}.`,
      },
    });
  }),
);

router.get('/students/applications', asyncRoute(async (req, res) => {
  const { status } = studentApplicationsQuerySchema.parse(req.query);
  const baseFilter = {
    role: UserRole.STUDENT,
    applicationStatus: {
      $in: [
        ApplicationStatus.PENDING,
        ApplicationStatus.APPROVED,
        ApplicationStatus.REJECTED,
      ],
    },
  };
  const filter =
    status === 'all'
      ? baseFilter
      : { role: UserRole.STUDENT, applicationStatus: status };

  const [users, groupedCounts] = await Promise.all([
    User.find(filter)
      .select('_id name email status applicationStatus studentFid createdAt updatedAt')
      .sort({ createdAt: -1 })
      .limit(200),
    User.aggregate<{ _id: ApplicationStatus; count: number }>([
      { $match: baseFilter },
      { $group: { _id: '$applicationStatus', count: { $sum: 1 } } },
    ]),
  ]);

  const countMap = new Map<string, number>(
    groupedCounts.map((entry) => [entry._id, entry.count]),
  );
  const pending = countMap.get(ApplicationStatus.PENDING) ?? 0;
  const approved = countMap.get(ApplicationStatus.APPROVED) ?? 0;
  const rejected = countMap.get(ApplicationStatus.REJECTED) ?? 0;

  res.json({
    success: true,
    data: {
      items: users.map((user) => ({
        id: user.id,
        name: user.name,
        email: user.email,
        status: user.status,
        applicationStatus: user.applicationStatus ?? ApplicationStatus.PENDING,
        ...(user.studentFid ? { studentFid: user.studentFid } : {}),
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      })),
      counts: {
        all: pending + approved + rejected,
        pending,
        approved,
        rejected,
      },
    },
  });
}));

router.get('/students/pending', asyncRoute(async (_req, res) => {
  const users = await User.find({
    role: UserRole.STUDENT,
    applicationStatus: ApplicationStatus.PENDING,
  }).select('_id name email createdAt');
  res.json({
    success: true,
    data: {
      items: users.map((user) => ({
        id: user.id,
        name: user.name,
        email: user.email,
        createdAt: user.createdAt,
      })),
    },
  });
}));

router.get('/students/eligible', asyncRoute(async (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const filter: Record<string, unknown> = {
    role: UserRole.STUDENT,
    status: UserStatus.ACTIVE,
    applicationStatus: ApplicationStatus.APPROVED,
    studentFid: { $exists: true, $ne: '' },
  };
  if (search) {
    filter.$or = [
      { name: { $regex: search, $options: 'i' } },
      { email: { $regex: search, $options: 'i' } },
      { studentFid: { $regex: search, $options: 'i' } },
    ];
  }
  const users = await User.find(filter)
    .select('_id name email studentFid status createdAt')
    .sort({ name: 1 })
    .limit(100);

  res.json({
    success: true,
    data: {
      items: users.map((user) => ({
        id: user.id,
        name: user.name,
        email: user.email,
        studentFid: user.studentFid,
        status: user.status,
        createdAt: user.createdAt,
      })),
    },
  });
}));

router.get('/teachers', asyncRoute(async (_req, res) => {
  const teachers = await User.find({ role: UserRole.TEACHER })
    .select('_id name email status createdAt profilePhoto.url')
    .sort({ createdAt: -1 });

  const teacherIds = teachers.map((teacher) => teacher._id);
  const classCounts = await Class.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
    { $match: { teacherId: { $in: teacherIds } } },
    { $group: { _id: '$teacherId', count: { $sum: 1 } } },
  ]);
  const countMap = new Map<string, number>(
    classCounts.map((item) => [item._id.toString(), item.count]),
  );

  res.json({
    success: true,
    data: {
      items: teachers.map((teacher) => ({
        id: teacher.id,
        name: teacher.name,
        email: teacher.email,
        status: teacher.status,
        createdAt: teacher.createdAt,
        assignedClassCount: countMap.get(teacher.id) ?? 0,
        ...(teacher.profilePhoto?.url
          ? { profilePhoto: { url: teacher.profilePhoto.url } }
          : {}),
      })),
    },
  });
}));

router.post('/teachers', asyncRoute(async (req, res) => {
  const input = newAccountSchema.parse(req.body);
  assertUniversityEmail(input.email);
  const passwordHash = await bcrypt.hash(input.password, 12);
  const session = await User.startSession();
  try {
    const user = await session.withTransaction(async (): Promise<UserDocument> => {
      const [created] = await User.create(
        [
          {
            name: input.name,
            email: input.email,
            passwordHash,
            role: UserRole.TEACHER,
            status: UserStatus.ACTIVE,
          },
        ],
        { session },
      );
      if (!created) {
        throw new Error('Failed to create teacher account');
      }

      await recordAuditEvent({
        action: AuditAction.TEACHER_ACCOUNT_CREATED,
        category: AuditCategory.USER,
        actor: {
          type: 'AUTHENTICATED',
          id: req.user!.id,
          role: req.user!.role,
        },
        target: { type: 'User', id: created.id },
        details: { teacherId: created.id },
        session,
        critical: true,
      });

      return created;
    });

    res.status(201).json({
      success: true,
      data: { id: user.id, name: user.name, email: user.email, role: user.role, status: user.status },
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'MongoServerError' && 'code' in error && error.code === 11000) {
      throw conflict('An account already exists for this email address');
    }
    throw error;
  } finally {
    await session.endSession();
  }
}));

router.patch('/teachers/:id/status', asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    throw notFound('Teacher account');
  }
  const { status } = teacherStatusSchema.parse(req.body);
  const session = await User.startSession();
  try {
    const updatedTeacher = await session.withTransaction(async (): Promise<UserDocument> => {
      const teacher = await User.findOne({
        _id: req.params.id,
        role: UserRole.TEACHER,
      }).session(session);
      if (!teacher) throw notFound('Teacher account');

      const previousStatus = teacher.status;
      teacher.status = status;
      if (status !== UserStatus.ACTIVE) {
        teacher.tokenVersion += 1;
        await AuthSession.updateMany(
          { userId: teacher.id, revokedAt: { $exists: false } },
          { $set: { revokedAt: new Date() } },
          { session },
        );
      }
      await teacher.save({ session });

      await recordAuditEvent({
        action: AuditAction.TEACHER_STATUS_CHANGED,
        category: AuditCategory.USER,
        actor: {
          type: 'AUTHENTICATED',
          id: req.user!.id,
          role: req.user!.role,
        },
        target: { type: 'User', id: teacher.id },
        details: {
          teacherId: teacher.id,
          previousStatus,
          newStatus: status,
        },
        session,
        critical: true,
      });

      return teacher;
    });

    res.json({
      success: true,
      data: {
        id: updatedTeacher.id,
        name: updatedTeacher.name,
        email: updatedTeacher.email,
        status: updatedTeacher.status,
      },
      message: `Teacher account status updated to ${status}`,
    });
  } finally {
    await session.endSession();
  }
}));

router.patch('/students/:id/decision', asyncRoute(async (req, res) => {
  const { decision } = decisionSchema.parse(req.body);
  const session = await User.startSession();
  try {
    const decidedUser = await session.withTransaction(async (): Promise<UserDocument> => {
      const student = await User.findOne({
        _id: req.params.id,
        role: UserRole.STUDENT,
        applicationStatus: ApplicationStatus.PENDING,
      }).session(session);
      if (!student) throw notFound('Pending student application');

      const update: {
        applicationStatus: ApplicationStatus;
        studentFid?: string;
      } = { applicationStatus: decision };

      if (decision === ApplicationStatus.APPROVED) {
        const year = new Date().getUTCFullYear();
        const counter = await FidSequence.findOneAndUpdate(
          { _id: year },
          { $inc: { sequence: 1 } },
          { upsert: true, new: true, session },
        );
        if (!counter || counter.sequence > 999999) {
          throw new Error(`Student FID sequence exhausted for ${year}`);
        }
        update.studentFid = `FID-${year}-${String(counter.sequence).padStart(6, '0')}`;
      }

      const updatedUser = await User.findOneAndUpdate(
        { _id: student.id, applicationStatus: ApplicationStatus.PENDING },
        { $set: update },
        { new: true, session },
      );
      if (!updatedUser) throw conflict('The application was already decided');

      if (decision === ApplicationStatus.APPROVED) {
        await recordAuditEvent({
          action: AuditAction.STUDENT_APPLICATION_APPROVED,
          category: AuditCategory.USER,
          actor: {
            type: 'AUTHENTICATED',
            id: req.user!.id,
            role: req.user!.role,
          },
          target: { type: 'User', id: student.id },
          details: {
            studentId: student.id,
            decision: 'APPROVED',
          },
          session,
          critical: true,
        });

        await sendCriticalNotification(
          {
            recipientId: student.id,
            type: NotificationType.STUDENT_APPLICATION_APPROVED,
            title: 'Application Approved',
            message: 'Your student application has been approved. You may now log in and enroll in courses.',
            link: '/student/dashboard',
            idempotencyKey: `STUDENT_APPLICATION_APPROVED:${student.id}`,
          },
          session,
        );
      } else {
        await recordAuditEvent({
          action: AuditAction.STUDENT_APPLICATION_REJECTED,
          category: AuditCategory.USER,
          actor: {
            type: 'AUTHENTICATED',
            id: req.user!.id,
            role: req.user!.role,
          },
          target: { type: 'User', id: student.id },
          details: {
            studentId: student.id,
            decision: 'REJECTED',
          },
          session,
          critical: true,
        });

        await sendCriticalNotification(
          {
            recipientId: student.id,
            type: NotificationType.STUDENT_APPLICATION_REJECTED,
            title: 'Application Not Approved',
            message: 'Your student application was not approved. Please contact the admissions office for further information.',
            idempotencyKey: `STUDENT_APPLICATION_REJECTED:${student.id}`,
          },
          session,
        );
      }

      return updatedUser;
    });
    if (!decidedUser) throw notFound('Student application');
    res.json({
      success: true,
      data: {
        id: decidedUser._id.toString(),
        applicationStatus: decidedUser.applicationStatus,
        ...(decidedUser.studentFid ? { studentFid: decidedUser.studentFid } : {}),
      },
    });
  } finally {
    await session.endSession();
  }
}));

router.get('/profile-photo-cleanup/dead-letter', asyncRoute(async (req, res) => {
  const query = deadLetterQuerySchema.parse(req.query);
  if (query.page * query.limit > 10_000) {
    throw unprocessable(
      `Requested page and limit (${query.page} * ${query.limit}) exceeds the maximum query ceiling of 10,000 records.`,
    );
  }

  const result = await listDeadLetterCleanupJobs(query);
  res.json({
    success: true,
    data: result,
  });
}));

router.post('/profile-photo-cleanup/dead-letter/:id/reprocess', asyncRoute(async (req, res) => {
  const job = await reprocessDeadLetterCleanupJob(req.params.id ?? '');
  res.json({
    success: true,
    data: { job },
    message: 'Cleanup job transitioned to PENDING for immediate retry',
  });
}));

export default router;
