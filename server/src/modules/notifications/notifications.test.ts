/**
 * Notifications Integration and Concurrency Test Suite.
 * Validates:
 * - REST authentication and role privacy isolation.
 * - Pagination ceiling and query filters.
 * - Single read, mark all read, and unread count operations.
 * - Transaction-bound publishing and session enforcement.
 * - Concurrency idempotency and exact-pair bulk deduplication.
 * - End-to-end event hook integration (registration, decision, enrollment).
 */
import type { Express } from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import bcrypt from 'bcryptjs';
import {
  NotificationType,
  UserRole,
  UserStatus,
  ApplicationStatus,
  AcademicStatus,
} from '@exam-system/shared';
import { env } from '../../config/env';
import { Notification } from '../../models/notification.model';
import {
  sendCriticalNotification,
  sendCriticalBulkNotifications,
} from './notifications.service';

let memory: MongoMemoryReplSet | undefined;
let app: Express;
let adminToken: string;
let teacherToken: string;
let studentToken: string;
let adminUserId: string;
let teacherUserId: string;
let studentUserId: string;

const DEFAULT_PASSWORD = 'Password123!@#';

async function getAccessToken(email: string, password = DEFAULT_PASSWORD): Promise<string> {
  const response = await request(app)
    .post('/api/auth/login')
    .send({ email, password });
  if (response.status !== 200 || !response.body.data?.accessToken) {
    throw new Error(`Failed to log in as ${email}: ${JSON.stringify(response.body)}`);
  }
  return response.body.data.accessToken;
}

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'test-notifications-suite-secret-key-12345';
  process.env.JWT_ACCESS_EXPIRES = '15m';
  process.env.JWT_REFRESH_EXPIRES = '7d';
  process.env.UNIVERSITY_EMAIL_DOMAIN = 'university.edu';
  process.env.INITIAL_ADMIN_EMAIL_EXCEPTION = 'adugna5@gmail.com';
  process.env.STUDENT_REGISTRATION_START = new Date(Date.now() - 3600000).toISOString();
  process.env.STUDENT_REGISTRATION_END = new Date(Date.now() + 86400000).toISOString();

  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }

  memory = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  process.env.MONGODB_URI = memory.getUri('notifications_integration_test');

  const database = await import('../../config/database');
  const application = await import('../../app');
  const { User } = await import('../auth/user.model');
  const { AuthSession } = await import('../auth/session.model');
  const { AcademicTerm } = await import('../academic/academicTerm.model');
  const { Course } = await import('../academic/course.model');
  const { Class } = await import('../academic/class.model');
  const { Enrollment } = await import('../academic/enrollment.model');
  const { FidSequence } = await import('../users/fidSequence.model');

  app = application.default;
  await database.connectDatabase();
  await database.initializeDatabaseIndexes();

  // Ensure registration window is active in environment config
  (env as unknown as { STUDENT_REGISTRATION_START: Date; STUDENT_REGISTRATION_END: Date }).STUDENT_REGISTRATION_START =
    new Date(Date.now() - 3600000);
  (env as unknown as { STUDENT_REGISTRATION_START: Date; STUDENT_REGISTRATION_END: Date }).STUDENT_REGISTRATION_END =
    new Date(Date.now() + 86400000);

  const currentYear = new Date().getUTCFullYear();
  await FidSequence.create({ _id: currentYear, sequence: 100 });

  const passwordHash = await bcrypt.hash(DEFAULT_PASSWORD, 4);
  const domain = env.UNIVERSITY_EMAIL_DOMAIN;
  const adminEmail = `admin@${domain}`;
  const teacherEmail = `teacher@${domain}`;
  const studentEmail = `student@${domain}`;

  const admin = await User.create({
    name: 'Admin User',
    email: adminEmail,
    passwordHash,
    role: UserRole.ADMIN,
    status: UserStatus.ACTIVE,
  });
  adminUserId = admin.id;

  const teacher = await User.create({
    name: 'Teacher User',
    email: teacherEmail,
    passwordHash,
    role: UserRole.TEACHER,
    status: UserStatus.ACTIVE,
  });
  teacherUserId = teacher.id;

  const student = await User.create({
    name: 'Student User',
    email: studentEmail,
    passwordHash,
    role: UserRole.STUDENT,
    status: UserStatus.ACTIVE,
    applicationStatus: ApplicationStatus.APPROVED,
    studentFid: `FID-${currentYear}-000050`,
  });
  studentUserId = student.id;

  adminToken = await getAccessToken(adminEmail);
  teacherToken = await getAccessToken(teacherEmail);
  studentToken = await getAccessToken(studentEmail);
});

afterEach(async () => {
  await Notification.deleteMany({});
});

afterAll(async () => {
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  if (memory) await memory.stop();
});

describe('In-App Persistent Notifications Subsystem', () => {
  describe('REST Endpoints & Authentication Isolation', () => {
    it('rejects unauthenticated requests with 401', async () => {
      const res = await request(app).get('/api/notifications');
      expect(res.status).toBe(401);
    });

    it('allows authenticated users to query their notifications', async () => {
      const res = await request(app)
        .get('/api/notifications')
        .set('Authorization', `Bearer ${studentToken}`);
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data.items)).toBe(true);
      expect(res.body.data.total).toBe(0);
      expect(res.body.data.unreadCount).toBe(0);
    });

    it('enforces user privacy isolation: user cannot see another user notifications', async () => {
      // Create notification for admin and notification for student
      await Notification.create([
        {
          recipientId: new mongoose.Types.ObjectId(adminUserId),
          type: NotificationType.ADMIN_NEW_APPLICATION,
          title: 'Admin Alert',
          message: 'An application needs review.',
          idempotencyKey: 'TEST_ADMIN_1',
          isRead: false,
        },
        {
          recipientId: new mongoose.Types.ObjectId(studentUserId),
          type: NotificationType.STUDENT_APPLICATION_APPROVED,
          title: 'Student Alert',
          message: 'Your application has been approved.',
          idempotencyKey: 'TEST_STUDENT_1',
          isRead: false,
        },
      ]);

      const studentRes = await request(app)
        .get('/api/notifications')
        .set('Authorization', `Bearer ${studentToken}`);
      expect(studentRes.status).toBe(200);
      expect(studentRes.body.data.items).toHaveLength(1);
      expect(studentRes.body.data.items[0].title).toBe('Student Alert');

      const adminRes = await request(app)
        .get('/api/notifications')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(adminRes.status).toBe(200);
      expect(adminRes.body.data.items).toHaveLength(1);
      expect(adminRes.body.data.items[0].title).toBe('Admin Alert');
    });

    it('enforces pagination ceiling: limit > 50 returns 422', async () => {
      const res = await request(app)
        .get('/api/notifications?limit=51')
        .set('Authorization', `Bearer ${studentToken}`);
      expect(res.status).toBe(422);
    });

    it('filters unread notifications with unreadOnly=true', async () => {
      await Notification.create([
        {
          recipientId: new mongoose.Types.ObjectId(studentUserId),
          type: NotificationType.STUDENT_APPLICATION_APPROVED,
          title: 'Read Notification',
          message: 'Already read',
          idempotencyKey: 'TEST_READ_1',
          isRead: true,
          readAt: new Date(),
        },
        {
          recipientId: new mongoose.Types.ObjectId(studentUserId),
          type: NotificationType.STUDENT_ENROLLED,
          title: 'Unread Notification',
          message: 'Needs attention',
          idempotencyKey: 'TEST_UNREAD_1',
          isRead: false,
        },
      ]);

      const resAll = await request(app)
        .get('/api/notifications')
        .set('Authorization', `Bearer ${studentToken}`);
      expect(resAll.body.data.total).toBe(2);
      expect(resAll.body.data.unreadCount).toBe(1);

      const resUnread = await request(app)
        .get('/api/notifications?unreadOnly=true')
        .set('Authorization', `Bearer ${studentToken}`);
      expect(resUnread.status).toBe(200);
      expect(resUnread.body.data.items).toHaveLength(1);
      expect(resUnread.body.data.items[0].title).toBe('Unread Notification');
    });
  });

  describe('Unread Count & Mark-As-Read Operations', () => {
    it('returns unread count via /api/notifications/unread-count', async () => {
      await Notification.create([
        {
          recipientId: new mongoose.Types.ObjectId(studentUserId),
          type: NotificationType.EXAM_AVAILABLE,
          title: 'Exam Alert 1',
          message: 'Test exam ready',
          idempotencyKey: 'EXAM_1',
          isRead: false,
        },
        {
          recipientId: new mongoose.Types.ObjectId(studentUserId),
          type: NotificationType.EXAM_AVAILABLE,
          title: 'Exam Alert 2',
          message: 'Test exam 2 ready',
          idempotencyKey: 'EXAM_2',
          isRead: false,
        },
      ]);

      const res = await request(app)
        .get('/api/notifications/unread-count')
        .set('Authorization', `Bearer ${studentToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.unreadCount).toBe(2);
    });

    it('marks a single notification as read via PATCH /:id/read', async () => {
      const notif = await Notification.create({
        recipientId: new mongoose.Types.ObjectId(studentUserId),
        type: NotificationType.EXAM_AVAILABLE,
        title: 'Exam Alert',
        message: 'Exam is available',
        idempotencyKey: 'EXAM_SINGLE_READ',
        isRead: false,
      });

      const res = await request(app)
        .patch(`/api/notifications/${notif.id}/read`)
        .set('Authorization', `Bearer ${studentToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.isRead).toBe(true);
      expect(res.body.data.readAt).toBeDefined();

      const refreshed = await Notification.findById(notif.id);
      expect(refreshed?.isRead).toBe(true);
      expect(refreshed?.readAt).toBeInstanceOf(Date);
    });

    it('rejects marking another user notification as read with 404', async () => {
      const adminNotif = await Notification.create({
        recipientId: new mongoose.Types.ObjectId(adminUserId),
        type: NotificationType.ADMIN_NEW_APPLICATION,
        title: 'Admin only',
        message: 'Admin message',
        idempotencyKey: 'ADMIN_SECRET',
        isRead: false,
      });

      const res = await request(app)
        .patch(`/api/notifications/${adminNotif.id}/read`)
        .set('Authorization', `Bearer ${studentToken}`);
      expect(res.status).toBe(404);
    });

    it('marks all unread notifications as read via PATCH /read-all', async () => {
      await Notification.create([
        {
          recipientId: new mongoose.Types.ObjectId(studentUserId),
          type: NotificationType.EXAM_AVAILABLE,
          title: 'Alert A',
          message: 'Msg A',
          idempotencyKey: 'A',
          isRead: false,
        },
        {
          recipientId: new mongoose.Types.ObjectId(studentUserId),
          type: NotificationType.EXAM_AVAILABLE,
          title: 'Alert B',
          message: 'Msg B',
          idempotencyKey: 'B',
          isRead: false,
        },
      ]);

      const res = await request(app)
        .patch('/api/notifications/read-all')
        .set('Authorization', `Bearer ${studentToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.modifiedCount).toBe(2);

      const countRes = await request(app)
        .get('/api/notifications/unread-count')
        .set('Authorization', `Bearer ${studentToken}`);
      expect(countRes.body.data.unreadCount).toBe(0);
    });
  });

  describe('Service Concurrency, Idempotency & Transaction Safety', () => {
    it('throws error if sendCriticalNotification is invoked outside a transaction', async () => {
      const dummySession = await mongoose.startSession();
      try {
        await expect(
          sendCriticalNotification(
            {
              recipientId: studentUserId,
              type: NotificationType.EXAM_AVAILABLE,
              title: 'No Tx',
              message: 'Should fail',
              idempotencyKey: 'FAIL_NO_TX',
            },
            dummySession, // not in transaction
          ),
        ).rejects.toThrow('requires an active MongoDB transaction session');
      } finally {
        await dummySession.endSession();
      }
    });

    it('idempotently skips duplicate notification insert inside transaction', async () => {
      const session = await mongoose.startSession();
      try {
        await session.withTransaction(async () => {
          const first = await sendCriticalNotification(
            {
              recipientId: studentUserId,
              type: NotificationType.EXAM_AVAILABLE,
              title: 'Duplicate Test',
              message: 'Testing idempotency',
              idempotencyKey: 'IDEMP_KEY_1',
            },
            session,
          );
          expect(first).toBeDefined();

          // Second call in same transaction with same idempotencyKey
          const second = await sendCriticalNotification(
            {
              recipientId: studentUserId,
              type: NotificationType.EXAM_AVAILABLE,
              title: 'Duplicate Test',
              message: 'Testing idempotency',
              idempotencyKey: 'IDEMP_KEY_1',
            },
            session,
          );
          expect(second).toBeDefined();
          expect(second?._id.toString()).toBe(first?._id.toString());
        });

        // Verify only 1 document exists in database
        const count = await Notification.countDocuments({ idempotencyKey: 'IDEMP_KEY_1' });
        expect(count).toBe(1);
      } finally {
        await session.endSession();
      }
    });

    it('rolls back notification write when transaction aborts (zero phantom writes)', async () => {
      const session = await mongoose.startSession();
      try {
        await expect(
          session.withTransaction(async () => {
            await sendCriticalNotification(
              {
                recipientId: studentUserId,
                type: NotificationType.EXAM_AVAILABLE,
                title: 'Rollback Test',
                message: 'Should not persist',
                idempotencyKey: 'ROLLBACK_KEY_1',
              },
              session,
            );
            // Simulate business transaction abort
            throw new Error('Business validation simulated failure');
          }),
        ).rejects.toThrow('Business validation simulated failure');

        // Verify zero phantom notifications exist
        const count = await Notification.countDocuments({ idempotencyKey: 'ROLLBACK_KEY_1' });
        expect(count).toBe(0);
      } finally {
        await session.endSession();
      }
    });

    it('sendCriticalBulkNotifications performs exact-pair deduplication', async () => {
      const session = await mongoose.startSession();
      try {
        await session.withTransaction(async () => {
          // Pass items with duplicate keys in memory
          const inserted = await sendCriticalBulkNotifications(
            [
              {
                recipientId: studentUserId,
                type: NotificationType.EXAM_AVAILABLE,
                title: 'Bulk 1',
                message: 'Bulk msg 1',
                idempotencyKey: 'BULK_PAIR_1',
              },
              {
                recipientId: studentUserId,
                type: NotificationType.EXAM_AVAILABLE,
                title: 'Bulk 1 Duplicate',
                message: 'Bulk msg 1 Dup',
                idempotencyKey: 'BULK_PAIR_1', // same pair
              },
              {
                recipientId: teacherUserId,
                type: NotificationType.EXAM_AVAILABLE,
                title: 'Bulk 2 Teacher',
                message: 'Bulk msg 2',
                idempotencyKey: 'BULK_PAIR_1', // different recipient, same key
              },
            ],
            session,
          );

          expect(inserted).toHaveLength(2);
        });

        const totalInDb = await Notification.countDocuments({ idempotencyKey: 'BULK_PAIR_1' });
        expect(totalInDb).toBe(2);

        // Run second transaction with one existing and one new item
        await session.withTransaction(async () => {
          const secondRun = await sendCriticalBulkNotifications(
            [
              {
                recipientId: studentUserId,
                type: NotificationType.EXAM_AVAILABLE,
                title: 'Bulk 1 Again',
                message: 'Should be skipped',
                idempotencyKey: 'BULK_PAIR_1',
              },
              {
                recipientId: adminUserId,
                type: NotificationType.EXAM_AVAILABLE,
                title: 'Bulk 3 Admin',
                message: 'New item',
                idempotencyKey: 'BULK_PAIR_1',
              },
            ],
            session,
          );
          expect(secondRun).toHaveLength(1);
          expect(secondRun[0]!.recipientId.toString()).toBe(adminUserId);
        });

        const finalTotal = await Notification.countDocuments({ idempotencyKey: 'BULK_PAIR_1' });
        expect(finalTotal).toBe(3);
      } finally {
        await session.endSession();
      }
    });
  });

  describe('End-to-End Business Mutation Event Hooks', () => {
    it('creates ADMIN_NEW_APPLICATION notification on student registration', async () => {
      const email = `freshstudent@${env.UNIVERSITY_EMAIL_DOMAIN}`;
      const res = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Fresh Student',
          email,
          password: 'Password123!@#',
        });
      expect(res.status).toBe(201);

      const adminNotifs = await Notification.find({
        recipientId: new mongoose.Types.ObjectId(adminUserId),
        type: NotificationType.ADMIN_NEW_APPLICATION,
      });
      expect(adminNotifs.length).toBeGreaterThanOrEqual(1);
      expect(adminNotifs[0]!.title).toBe('New Student Application');
    });

    it('creates STUDENT_APPLICATION_APPROVED notification on student decision', async () => {
      // Create a pending student directly
      const { User } = await import('../auth/user.model');
      const pendingStudent = await User.create({
        name: 'Pending Applicant',
        email: 'applicant@university.edu',
        passwordHash: await bcrypt.hash(DEFAULT_PASSWORD, 4),
        role: UserRole.STUDENT,
        status: UserStatus.ACTIVE,
        applicationStatus: ApplicationStatus.PENDING,
      });

      const res = await request(app)
        .patch(`/api/users/students/${pendingStudent.id}/decision`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ decision: ApplicationStatus.APPROVED });
      expect(res.status).toBe(200);

      const studentNotif = await Notification.findOne({
        recipientId: pendingStudent._id,
        type: NotificationType.STUDENT_APPLICATION_APPROVED,
      });
      expect(studentNotif).toBeDefined();
      expect(studentNotif?.title).toBe('Application Approved');
    });

    it('creates STUDENT_ENROLLED and FACULTY_STUDENT_ENROLLED on enrollment', async () => {
      const { AcademicTerm } = await import('../academic/academicTerm.model');
      const { Course } = await import('../academic/course.model');
      const { Class } = await import('../academic/class.model');

      const term = await AcademicTerm.create({
        code: 'FA2026',
        name: 'Fall 2026',
        startDate: new Date('2026-09-01'),
        endDate: new Date('2026-12-31'),
        isCurrent: true,
        status: AcademicStatus.ACTIVE,
      });

      const course = await Course.create({
        code: 'CS101',
        title: 'Introduction to Computer Science',
        department: 'CS',
        creditHours: 3,
        status: AcademicStatus.ACTIVE,
      });

      const classSection = await Class.create({
        courseId: course._id,
        termId: term._id,
        sectionCode: 'CS101-01',
        teacherId: new mongoose.Types.ObjectId(teacherUserId),
        capacity: 30,
        enrolledCount: 0,
        status: AcademicStatus.ACTIVE,
      });

      const res = await request(app)
        .post('/api/academic/enrollments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          classId: classSection.id,
          studentId: studentUserId,
        });
      expect(res.status).toBe(201);

      // Student notification check
      const studentNotif = await Notification.findOne({
        recipientId: new mongoose.Types.ObjectId(studentUserId),
        type: NotificationType.STUDENT_ENROLLED,
      });
      expect(studentNotif).toBeDefined();
      expect(studentNotif?.title).toBe('Course Enrollment Confirmed');

      // Teacher notification check
      const teacherNotif = await Notification.findOne({
        recipientId: new mongoose.Types.ObjectId(teacherUserId),
        type: NotificationType.FACULTY_STUDENT_ENROLLED,
      });
      expect(teacherNotif).toBeDefined();
      expect(teacherNotif?.title).toBe('New Student Enrolled');
    });
  });
});
