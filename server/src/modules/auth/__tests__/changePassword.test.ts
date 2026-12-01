import type { Express } from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { AuditAction, AuditCategory, UserRole, UserStatus } from '@exam-system/shared';

let memory: MongoMemoryReplSet | undefined;
let app: Express;
let User: typeof import('../user.model').User;
let AuthSession: typeof import('../session.model').AuthSession;
let AuditLog: typeof import('../../../models/auditLog.model').AuditLog;

async function createTestUser(
  email: string,
  role: 'admin' | 'teacher' | 'student' = 'student',
  rawPassword = 'InitialValidPassword123!',
) {
  const passwordHash = await bcrypt.hash(rawPassword, 4);
  return User.create({
    name: 'Test Account',
    email,
    passwordHash,
    role,
    status: UserStatus.ACTIVE,
    ...(role === 'student' ? { applicationStatus: 'approved' } : {}),
  });
}

async function loginAndGetToken(email: string, password: string): Promise<{ accessToken: string; refreshTokenCookie: string }> {
  const res = await request(app)
    .post('/api/auth/login')
    .send({ email, password });
  expect(res.status).toBe(200);
  const rawCookie = res.headers['set-cookie'];
  const cookies = Array.isArray(rawCookie) ? rawCookie : [rawCookie];
  const cookie = cookies.find((c) => c && c.startsWith('refreshToken='));
  return {
    accessToken: res.body.data.accessToken,
    refreshTokenCookie: cookie ? cookie.split(';')[0] : '',
  };
}

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'test-secret-key-that-is-at-least-32-characters-long!';
  process.env.JWT_ACCESS_EXPIRES = '15m';
  process.env.JWT_REFRESH_EXPIRES = '7d';
  process.env.UNIVERSITY_EMAIL_DOMAIN = 'university.edu';
  process.env.INITIAL_ADMIN_EMAIL_EXCEPTION = 'adugna5@gmail.com';

  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }

  memory = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  process.env.MONGODB_URI = memory.getUri('change_password_test');

  const database = await import('../../../config/database');
  const application = await import('../../../app');
  ({ User } = await import('../user.model'));
  ({ AuthSession } = await import('../session.model'));
  ({ AuditLog } = await import('../../../models/auditLog.model'));

  app = application.default;
  await database.connectDatabase();
  await database.initializeDatabaseIndexes();
});

afterEach(async () => {
  await Promise.all(
    Object.values(mongoose.connection.collections).map((col) => col.deleteMany({})),
  );
});

afterAll(async () => {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  if (memory) {
    await memory.stop();
  }
});

describe('PATCH /api/auth/change-password', () => {
  test('rejects unauthenticated requests with HTTP 401', async () => {
    const res = await request(app)
      .patch('/api/auth/change-password')
      .send({
        currentPassword: 'InitialValidPassword123!',
        newPassword: 'BrandNewPassword123!',
      });

    expect(res.status).toBe(401);
  });

  test('rejects requests with incorrect current password with HTTP 401', async () => {
    const email = 'student1@university.edu';
    await createTestUser(email, 'student', 'InitialValidPassword123!');
    const { accessToken } = await loginAndGetToken(email, 'InitialValidPassword123!');

    const res = await request(app)
      .patch('/api/auth/change-password')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        currentPassword: 'WrongCurrentPassword!',
        newPassword: 'BrandNewPassword123!',
      });

    expect(res.status).toBe(401);
    expect(res.body.error.message).toMatch(/Current password is incorrect/i);
  });

  test('rejects weak passwords (<12 chars) with HTTP 422', async () => {
    const email = 'teacher1@university.edu';
    await createTestUser(email, 'teacher', 'InitialValidPassword123!');
    const { accessToken } = await loginAndGetToken(email, 'InitialValidPassword123!');

    const res = await request(app)
      .patch('/api/auth/change-password')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        currentPassword: 'InitialValidPassword123!',
        newPassword: 'short',
      });

    expect(res.status).toBe(422);
    expect(JSON.stringify(res.body)).toMatch(/at least 12 characters/i);
  });

  test('rejects when new password equals current password with HTTP 422', async () => {
    const email = 'admin@university.edu';
    await createTestUser(email, 'admin', 'InitialValidPassword123!');
    const { accessToken } = await loginAndGetToken(email, 'InitialValidPassword123!');

    const res = await request(app)
      .patch('/api/auth/change-password')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        currentPassword: 'InitialValidPassword123!',
        newPassword: 'InitialValidPassword123!',
      });

    expect(res.status).toBe(422);
    expect(res.body.error.message).toMatch(/different from current password/i);
  });

  test('successfully changes password for Student, Teacher, and Admin roles', async () => {
    const roles: Array<'student' | 'teacher' | 'admin'> = ['student', 'teacher', 'admin'];

    for (const role of roles) {
      const email = `${role}@university.edu`;
      await createTestUser(email, role, 'OldPassword12345!');
      const { accessToken } = await loginAndGetToken(email, 'OldPassword12345!');

      const res = await request(app)
        .patch('/api/auth/change-password')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          currentPassword: 'OldPassword12345!',
          newPassword: 'NewSecurePassword999!',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.message).toMatch(/Password changed successfully/i);

      // Verify that old password no longer works
      const oldLogin = await request(app)
        .post('/api/auth/login')
        .send({ email, password: 'OldPassword12345!' });
      expect(oldLogin.status).toBe(401);

      // Verify that new password works
      const newLogin = await request(app)
        .post('/api/auth/login')
        .send({ email, password: 'NewSecurePassword999!' });
      expect(newLogin.status).toBe(200);
      expect(newLogin.body.data.user.email).toBe(email);
    }
  });

  test('revokes existing sessions and tokens: old access token fails with 401', async () => {
    const email = 'session_test@university.edu';
    const user = await createTestUser(email, 'teacher', 'PreSessionPassword1!');
    const { accessToken, refreshTokenCookie } = await loginAndGetToken(email, 'PreSessionPassword1!');

    // Before password change, /api/auth/me works
    const meBefore = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(meBefore.status).toBe(200);

    // Change password
    const changeRes = await request(app)
      .patch('/api/auth/change-password')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        currentPassword: 'PreSessionPassword1!',
        newPassword: 'PostSessionPassword2@!',
      });
    expect(changeRes.status).toBe(200);

    // After password change, old access token must immediately fail
    const meAfter = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(meAfter.status).toBe(401);
    expect(meAfter.body.error.message).toMatch(/Session is no longer valid/i);

    // Old refresh token must also be revoked in database
    const dbSessions = await AuthSession.find({ userId: user._id });
    expect(dbSessions.length).toBeGreaterThan(0);
    for (const s of dbSessions) {
      expect(s.revokedAt).toBeDefined();
    }

    // Refreshing using the old cookie must fail
    const refreshRes = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', refreshTokenCookie);
    expect(refreshRes.status).toBe(401);
  });

  test('records PASSWORD_CHANGED audit log with user metadata and zero sensitive data', async () => {
    const email = 'audit_user@university.edu';
    const user = await createTestUser(email, 'student', 'InitialPassword111!');
    const { accessToken } = await loginAndGetToken(email, 'InitialPassword111!');

    await request(app)
      .patch('/api/auth/change-password')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        currentPassword: 'InitialPassword111!',
        newPassword: 'ChangedPassword222!',
      });

    const auditEvent = await AuditLog.findOne({
      action: AuditAction.PASSWORD_CHANGED,
      'actor.id': user._id.toString(),
    });

    expect(auditEvent).not.toBeNull();
    expect(auditEvent!.category).toBe(AuditCategory.AUTH);
    expect(auditEvent!.actor.id).toBe(user._id.toString());
    expect(auditEvent!.target?.id).toBe(user._id.toString());
    expect(auditEvent!.details.userId).toBe(user._id.toString());

    // Strict security assertions: zero passwords, tokens, or hashes anywhere in audit record
    const auditJson = JSON.stringify(auditEvent);
    expect(auditJson).not.toContain('InitialPassword111!');
    expect(auditJson).not.toContain('ChangedPassword222!');
    expect(auditJson).not.toContain('passwordHash');
  });
});
