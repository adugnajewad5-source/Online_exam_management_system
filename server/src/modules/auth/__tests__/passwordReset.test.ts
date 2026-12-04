import type { Express } from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import {
  AuditAction,
  AuditCategory,
  NotificationType,
  UserRole,
  UserStatus,
} from '@exam-system/shared';
import type { OutboundEmailPayload } from '../../../services/email.service';

let memory: MongoMemoryReplSet | undefined;
let app: Express;
let User: typeof import('../user.model').User;
let AuthSession: typeof import('../session.model').AuthSession;
let PasswordResetToken: typeof import('../passwordResetToken.model').PasswordResetToken;
let AuditLog: typeof import('../../../models/auditLog.model').AuditLog;
let Notification: typeof import('../../../models/notification.model').Notification;
let AcademicTerm: typeof import('../../academic/academicTerm.model').AcademicTerm;
let Course: typeof import('../../academic/course.model').Course;
let Class: typeof import('../../academic/class.model').Class;
let Enrollment: typeof import('../../academic/enrollment.model').Enrollment;
let setEmailTransportForTesting: typeof import('../../../services/email.service').setEmailTransportForTesting;

const sentEmails: OutboundEmailPayload[] = [];

const INITIAL_PASSWORD = 'InitialValidPassword123!';
const NEW_PASSWORD = 'RecoveredStrongPassword456!';

function extractTokenFromEmail(email: OutboundEmailPayload): string {
  const match = /https:\/\/online-exam-management-system-ttfs\.vercel\.app\/reset-password\?token=([A-Za-z0-9_-]+)/.exec(
    email.text,
  );
  if (!match?.[1]) {
    throw new Error(`Expected production reset URL with token in email: ${email.text}`);
  }
  return match[1];
}

async function loginAccount(email: string, password: string) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  const rawCookies = res.headers['set-cookie'];
  const cookies = Array.isArray(rawCookies)
    ? rawCookies
    : rawCookies
      ? [rawCookies]
      : [];
  return { res, cookies };
}

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'test-secret-key-that-is-at-least-32-characters-long!';
  process.env.JWT_ACCESS_EXPIRES = '15m';
  process.env.JWT_REFRESH_EXPIRES = '7d';
  process.env.UNIVERSITY_EMAIL_DOMAIN = 'ginirpolytechnic.edu.et';
  process.env.INITIAL_ADMIN_EMAIL_EXCEPTION = 'adugna5@gmail.com';
  process.env.PASSWORD_RESET_BASE_URL = 'https://online-exam-management-system-ttfs.vercel.app';
  process.env.PASSWORD_RESET_EXPIRES_MINUTES = '20';

  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }

  memory = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  process.env.MONGODB_URI = memory.getUri('password_reset_test');

  const database = await import('../../../config/database');
  const application = await import('../../../app');
  ({ User } = await import('../user.model'));
  ({ AuthSession } = await import('../session.model'));
  ({ PasswordResetToken } = await import('../passwordResetToken.model'));
  ({ AuditLog } = await import('../../../models/auditLog.model'));
  ({ Notification } = await import('../../../models/notification.model'));
  ({ AcademicTerm } = await import('../../academic/academicTerm.model'));
  ({ Course } = await import('../../academic/course.model'));
  ({ Class } = await import('../../academic/class.model'));
  ({ Enrollment } = await import('../../academic/enrollment.model'));
  ({ setEmailTransportForTesting } = await import('../../../services/email.service'));

  app = application.default;
  await database.connectDatabase();
  await database.initializeDatabaseIndexes();
});

beforeEach(() => {
  sentEmails.length = 0;
  setEmailTransportForTesting(async (payload) => {
    sentEmails.push(payload);
    return { provider: 'test', messageId: `test-msg-${sentEmails.length}` };
  });
});

afterEach(async () => {
  setEmailTransportForTesting(null);
  await Promise.all([
    PasswordResetToken.deleteMany({}),
    AuthSession.deleteMany({}),
    Notification.deleteMany({}),
    AuditLog.deleteMany({}),
    Enrollment.deleteMany({}),
    Class.deleteMany({}),
    Course.deleteMany({}),
    AcademicTerm.deleteMany({}),
    User.deleteMany({}),
  ]);
});

afterAll(async () => {
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  if (memory) await memory.stop();
});

async function seedAccounts() {
  const hash = await bcrypt.hash(INITIAL_PASSWORD, 4);

  const primaryAdmin = await User.create({
    name: 'Primary Admin',
    email: 'admin@ginirpolytechnic.edu.et',
    passwordHash: hash,
    role: UserRole.ADMIN,
    status: UserStatus.ACTIVE,
  });

  const secondaryAdmin = await User.create({
    name: 'Secondary Admin',
    email: 'admin2@ginirpolytechnic.edu.et',
    passwordHash: hash,
    role: UserRole.ADMIN,
    status: UserStatus.ACTIVE,
  });

  const teacher = await User.create({
    name: 'Selamawit Tadesse',
    email: 'selam.tadesse@ginirpolytechnic.edu.et',
    passwordHash: hash,
    role: UserRole.TEACHER,
    status: UserStatus.ACTIVE,
  });

  const student = await User.create({
    name: 'Dawit Bekele',
    email: 'dawit.bekele@ginirpolytechnic.edu.et',
    passwordHash: hash,
    role: UserRole.STUDENT,
    status: UserStatus.ACTIVE,
    applicationStatus: 'approved',
    studentFid: 'FID-2026-000412',
  });

  return { primaryAdmin, secondaryAdmin, teacher, student };
}

describe('Admin & Self-Service Password Reset Management', () => {
  it('supports student search, admin-initiated reset, session revocation, password update, and full record retention', async () => {
    const { primaryAdmin, teacher, student } = await seedAccounts();

    // Seed academic enrollment record to prove student data remains untouched
    const term = await AcademicTerm.create({
      name: '2026 Term 1',
      code: '2026-T1',
      startDate: new Date('2026-09-01T00:00:00Z'),
      endDate: new Date('2026-12-30T00:00:00Z'),
      isCurrent: true,
    });
    const course = await Course.create({
      code: 'CS-101',
      title: 'Intro to Computing',
      department: 'Computer Science',
      credits: 3,
      createdBy: primaryAdmin._id,
    });
    const cls = await Class.create({
      termId: term._id,
      courseId: course._id,
      teacherId: teacher._id,
      sectionCode: 'A',
      createdBy: primaryAdmin._id,
    });
    const enrollment = await Enrollment.create({
      classId: cls._id,
      studentId: student._id,
      termId: term._id,
      enrolledBy: primaryAdmin._id,
    });

    const { res: adminLoginRes } = await loginAccount(primaryAdmin.email, INITIAL_PASSWORD);
    const adminToken = adminLoginRes.body.data.accessToken as string;

    // Student signs in before reset so we can verify session revocation later
    const { res: studentLoginBefore, cookies: oldStudentCookies } = await loginAccount(
      student.email,
      INITIAL_PASSWORD,
    );
    expect(studentLoginBefore.status).toBe(200);
    const oldStudentAccessToken = studentLoginBefore.body.data.accessToken as string;

    // 1. Admin searches student by Student FID / name / email
    const searchByFid = await request(app)
      .get('/api/users/students')
      .query({ search: 'FID-2026-000412' })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(searchByFid.status).toBe(200);
    expect(searchByFid.body.data.items).toHaveLength(1);
    expect(searchByFid.body.data.items[0]).toMatchObject({
      id: student.id,
      name: 'Dawit Bekele',
      email: student.email,
      studentFid: 'FID-2026-000412',
      status: UserStatus.ACTIVE,
    });

    // 2. Admin initiates password reset after verifying identity
    const initiateRes = await request(app)
      .post(`/api/users/accounts/${student.id}/password-reset`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        confirmedIdentity: true,
        verifiedEmail: student.email,
        verificationMethod: 'student_fid_and_email',
      });
    expect(initiateRes.status).toBe(200);
    expect(initiateRes.body.data.emailSent).toBe(true);
    expect(initiateRes.body.data.targetUserId).toBe(student.id);

    // 3. Reset email delivered with production Vercel URL & token hashed in DB
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0]!.to).toBe(student.email);
    const rawToken = extractTokenFromEmail(sentEmails[0]!);

    const tokenDoc = await PasswordResetToken.findOne({ userId: student._id }).select('+tokenHash');
    expect(tokenDoc).toBeDefined();
    expect(tokenDoc!.tokenHash).not.toBe(rawToken);
    expect(tokenDoc!.tokenHash).toHaveLength(64);
    expect(tokenDoc!.initiatedBy).toBe('admin');
    expect(String(tokenDoc!.initiatedByAdminId)).toBe(primaryAdmin.id);

    // 4. Token validation returns safe masked email & role
    const validateRes = await request(app)
      .get('/api/auth/reset-password/validate')
      .query({ token: rawToken });
    expect(validateRes.status).toBe(200);
    expect(validateRes.body.data).toMatchObject({
      valid: true,
      role: UserRole.STUDENT,
    });
    expect(validateRes.body.data.maskedEmail).toContain('@ginirpolytechnic.edu.et');
    expect(validateRes.body.data.maskedEmail).not.toBe(student.email);

    // 5. Student sets new password
    const resetRes = await request(app).post('/api/auth/reset-password').send({
      token: rawToken,
      newPassword: NEW_PASSWORD,
    });
    expect(resetRes.status).toBe(200);

    // Password changed notification email dispatched + in-app notification saved
    expect(sentEmails).toHaveLength(2);
    expect(sentEmails[1]!.to).toBe(student.email);
    expect(sentEmails[1]!.subject).toContain('Password Was Changed');

    const notificationDoc = await Notification.findOne({
      recipientId: student._id,
      type: NotificationType.PASSWORD_CHANGED,
    });
    expect(notificationDoc).toBeDefined();

    // 6. Token reuse is rejected cleanly
    const reuseSubmit = await request(app).post('/api/auth/reset-password').send({
      token: rawToken,
      newPassword: 'AnotherPassword789!',
    });
    expect(reuseSubmit.status).toBe(410);
    expect(reuseSubmit.body.error.code).toBe('RESET_TOKEN_USED');

    const reuseValidate = await request(app)
      .get('/api/auth/reset-password/validate')
      .query({ token: rawToken });
    expect(reuseValidate.status).toBe(410);
    expect(reuseValidate.body.error.code).toBe('RESET_TOKEN_USED');

    // 7. Old access token & old refresh token are revoked
    const oldMeRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${oldStudentAccessToken}`);
    expect(oldMeRes.status).toBe(401);

    const oldRefreshRes = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', oldStudentCookies);
    expect(oldRefreshRes.status).toBe(401);

    // 8. Old password no longer works; new password works with role & FID intact
    const oldPasswordLogin = await loginAccount(student.email, INITIAL_PASSWORD);
    expect(oldPasswordLogin.res.status).toBe(401);

    const newPasswordLogin = await loginAccount(student.email, NEW_PASSWORD);
    expect(newPasswordLogin.res.status).toBe(200);
    expect(newPasswordLogin.res.body.data.user).toMatchObject({
      id: student.id,
      name: 'Dawit Bekele',
      email: student.email,
      role: UserRole.STUDENT,
      status: UserStatus.ACTIVE,
      applicationStatus: 'approved',
      studentFid: 'FID-2026-000412',
    });

    // Existing enrollment record untouched
    const persistedEnrollment = await Enrollment.findById(enrollment._id);
    expect(persistedEnrollment).toBeDefined();
    expect(String(persistedEnrollment!.studentId)).toBe(student.id);

    // 9. Audit trail recorded both events with ZERO PII
    const requestedAudit = await AuditLog.findOne({
      action: AuditAction.PASSWORD_RESET_REQUESTED,
    });
    const completedAudit = await AuditLog.findOne({
      action: AuditAction.PASSWORD_RESET_COMPLETED,
    });
    expect(requestedAudit).toBeDefined();
    expect(requestedAudit!.category).toBe(AuditCategory.AUTH);
    expect((requestedAudit!.details as Record<string, unknown>).email).toBeUndefined();
    expect((requestedAudit!.details as Record<string, unknown>).token).toBeUndefined();

    expect(completedAudit).toBeDefined();
    expect(completedAudit!.category).toBe(AuditCategory.AUTH);
    expect((completedAudit!.details as Record<string, unknown>).userId).toBe(student.id);
  });

  it('allows admin reset for teachers, blocks unauthorized callers & cross-admin resets', async () => {
    const { primaryAdmin, secondaryAdmin, teacher, student } = await seedAccounts();

    const adminToken = (await loginAccount(primaryAdmin.email, INITIAL_PASSWORD)).res.body.data
      .accessToken as string;
    const teacherToken = (await loginAccount(teacher.email, INITIAL_PASSWORD)).res.body.data
      .accessToken as string;
    const studentToken = (await loginAccount(student.email, INITIAL_PASSWORD)).res.body.data
      .accessToken as string;

    // Unauthorized callers rejected
    expect((await request(app).get('/api/users/students')).status).toBe(401);
    expect(
      (
        await request(app)
          .get('/api/users/students')
          .set('Authorization', `Bearer ${studentToken}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(`/api/users/accounts/${student.id}/password-reset`)
          .set('Authorization', `Bearer ${teacherToken}`)
          .send({
            confirmedIdentity: true,
            verifiedEmail: student.email,
            verificationMethod: 'student_fid_and_email',
          })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(`/api/users/accounts/${student.id}/password-reset`)
          .set('Authorization', `Bearer ${studentToken}`)
          .send({
            confirmedIdentity: true,
            verifiedEmail: student.email,
            verificationMethod: 'student_fid_and_email',
          })
      ).status,
    ).toBe(403);

    // Admin CANNOT reset another Admin account
    const crossAdminRes = await request(app)
      .post(`/api/users/accounts/${secondaryAdmin.id}/password-reset`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        confirmedIdentity: true,
        verifiedEmail: secondaryAdmin.email,
        verificationMethod: 'institutional_email_and_id',
      });
    expect(crossAdminRes.status).toBe(403);

    // Mismatched verification email rejected
    const mismatchRes = await request(app)
      .post(`/api/users/accounts/${teacher.id}/password-reset`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        confirmedIdentity: true,
        verifiedEmail: student.email,
        verificationMethod: 'institutional_email_and_id',
      });
    expect(mismatchRes.status).toBe(422);

    // Admin CAN reset Teacher password
    const teacherResetInit = await request(app)
      .post(`/api/users/accounts/${teacher.id}/password-reset`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        confirmedIdentity: true,
        verifiedEmail: teacher.email,
        verificationMethod: 'institutional_email_and_id',
      });
    expect(teacherResetInit.status).toBe(200);
    expect(sentEmails).toHaveLength(1);
    const teacherTokenRaw = extractTokenFromEmail(sentEmails[0]!);

    const completeTeacherReset = await request(app).post('/api/auth/reset-password').send({
      token: teacherTokenRaw,
      newPassword: NEW_PASSWORD,
    });
    expect(completeTeacherReset.status).toBe(200);

    const teacherLoginAfter = await loginAccount(teacher.email, NEW_PASSWORD);
    expect(teacherLoginAfter.res.status).toBe(200);
    expect(teacherLoginAfter.res.body.data.user.role).toBe(UserRole.TEACHER);
  });

  it('rejects expired & invalid tokens and prevents email delivery lies when mailer fails', async () => {
    const { primaryAdmin, student } = await seedAccounts();
    const adminToken = (await loginAccount(primaryAdmin.email, INITIAL_PASSWORD)).res.body.data
      .accessToken as string;

    // Invalid token rejection
    const invalidValidate = await request(app)
      .get('/api/auth/reset-password/validate')
      .query({ token: 'nonexistent-random-token-value-123456' });
    expect(invalidValidate.status).toBe(400);
    expect(invalidValidate.body.error.code).toBe('RESET_TOKEN_INVALID');

    const invalidSubmit = await request(app).post('/api/auth/reset-password').send({
      token: 'nonexistent-random-token-value-123456',
      newPassword: NEW_PASSWORD,
    });
    expect(invalidSubmit.status).toBe(400);

    // Issue token, then expire it in DB
    await request(app)
      .post(`/api/users/accounts/${student.id}/password-reset`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        confirmedIdentity: true,
        verifiedEmail: student.email,
        verificationMethod: 'student_fid_and_email',
      })
      .expect(200);

    const expiredRawToken = extractTokenFromEmail(sentEmails[0]!);
    await PasswordResetToken.updateOne(
      { userId: student._id, invalidatedAt: { $exists: false } },
      { $set: { expiresAt: new Date(Date.now() - 60_000) } },
    );

    const expiredValidate = await request(app)
      .get('/api/auth/reset-password/validate')
      .query({ token: expiredRawToken });
    expect(expiredValidate.status).toBe(410);
    expect(expiredValidate.body.error.code).toBe('RESET_TOKEN_EXPIRED');

    const expiredSubmit = await request(app).post('/api/auth/reset-password').send({
      token: expiredRawToken,
      newPassword: NEW_PASSWORD,
    });
    expect(expiredSubmit.status).toBe(410);
    expect(expiredSubmit.body.error.code).toBe('RESET_TOKEN_EXPIRED');

    // Unconfigured mailer returns 503 and does NOT leave active token
    setEmailTransportForTesting(null);
    const unconfiguredRes = await request(app)
      .post(`/api/users/accounts/${student.id}/password-reset`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        confirmedIdentity: true,
        verifiedEmail: student.email,
        verificationMethod: 'student_fid_and_email',
      });
    expect(unconfiguredRes.status).toBe(503);
    expect(unconfiguredRes.body.error.code).toBe('EMAIL_NOT_CONFIGURED');

    // Failing transport invalidates newly created token & returns error
    setEmailTransportForTesting(async () => {
      throw new Error('SMTP connection timeout');
    });
    const failedDeliveryRes = await request(app)
      .post(`/api/users/accounts/${student.id}/password-reset`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        confirmedIdentity: true,
        verifiedEmail: student.email,
        verificationMethod: 'student_fid_and_email',
      });
    expect(failedDeliveryRes.status).toBe(500);
    const activeUnusedTokens = await PasswordResetToken.countDocuments({
      userId: student._id,
      usedAt: { $exists: false },
      invalidatedAt: { $exists: false },
      expiresAt: { $gt: new Date() },
    });
    expect(activeUnusedTokens).toBe(0);
  });

  it('supports admin self-service password recovery without leaking account existence publicly', async () => {
    const { primaryAdmin, student } = await seedAccounts();

    // Unknown email -> generic 200 and zero emails
    const unknownRes = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: 'missing@ginirpolytechnic.edu.et' });
    expect(unknownRes.status).toBe(200);
    expect(sentEmails).toHaveLength(0);

    // Student email -> identical generic 200 and zero emails
    const studentRecoveryRes = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: student.email });
    expect(studentRecoveryRes.status).toBe(200);
    expect(studentRecoveryRes.body.data.message).toBe(unknownRes.body.data.message);
    expect(sentEmails).toHaveLength(0);

    // Admin email -> generic 200 AND sends recovery link
    const adminRecoveryRes = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: primaryAdmin.email });
    expect(adminRecoveryRes.status).toBe(200);
    expect(adminRecoveryRes.body.data.message).toBe(unknownRes.body.data.message);
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0]!.to).toBe(primaryAdmin.email);

    const adminResetToken = extractTokenFromEmail(sentEmails[0]!);
    const completeAdminReset = await request(app).post('/api/auth/reset-password').send({
      token: adminResetToken,
      newPassword: NEW_PASSWORD,
    });
    expect(completeAdminReset.status).toBe(200);

    const newAdminLogin = await loginAccount(primaryAdmin.email, NEW_PASSWORD);
    expect(newAdminLogin.res.status).toBe(200);
    expect(newAdminLogin.res.body.data.user.role).toBe(UserRole.ADMIN);
  });
});
