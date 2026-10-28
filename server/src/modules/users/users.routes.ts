import { Router, Request, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { z } from 'zod';
import { ApplicationStatus, UserRole, UserStatus } from '@exam-system/shared';
import { env } from '../../config/env';
import { conflict, notFound } from '../../middleware/errorHandler';
import { authenticateToken, requireRole } from '../auth/auth.middleware';
import { AuthSession } from '../auth/session.model';
import { User, UserDocument } from '../auth/user.model';
import { Class } from '../academic/class.model';
import { FidSequence } from './fidSequence.model';

const router = Router();
const newAccountSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().email().max(254).transform((value) => value.toLowerCase()),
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

router.get('/teachers', asyncRoute(async (_req, res) => {
  const teachers = await User.find({ role: UserRole.TEACHER })
    .select('_id name email status createdAt')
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
      })),
    },
  });
}));

router.post('/teachers', asyncRoute(async (req, res) => {
  const input = newAccountSchema.parse(req.body);
  assertUniversityEmail(input.email);
  const passwordHash = await bcrypt.hash(input.password, 12);
  try {
    const user = await User.create({
      name: input.name,
      email: input.email,
      passwordHash,
      role: UserRole.TEACHER,
      status: UserStatus.ACTIVE,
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

export default router;
