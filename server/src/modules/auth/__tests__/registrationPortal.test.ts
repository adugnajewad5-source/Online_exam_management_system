import type { Express } from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import bcrypt from 'bcryptjs';
import { AuditAction, AuditCategory, UserRole, UserStatus } from '@exam-system/shared';

let memory: MongoMemoryReplSet | undefined;
let app: Express;
let User: typeof import('../user.model').User;
let SystemSetting: typeof import('../../../models/systemSetting.model').SystemSetting;
let AuditLog: typeof import('../../../models/auditLog.model').AuditLog;

let adminToken: string;
let teacherToken: string;
let studentToken: string;

const TEST_PASSWORD = 'PortalTestPassword123!';

async function seedAndLoginUsers() {
  const passwordHash = await bcrypt.hash(TEST_PASSWORD, 4);

  await User.create({
    name: 'Portal Admin',
    email: 'admin@university.edu',
    passwordHash,
    role: UserRole.ADMIN,
    status: UserStatus.ACTIVE,
  });

  await User.create({
    name: 'Portal Teacher',
    email: 'teacher@university.edu',
    passwordHash,
    role: UserRole.TEACHER,
    status: UserStatus.ACTIVE,
  });

  await User.create({
    name: 'Existing Approved Student',
    email: 'existing.student@university.edu',
    passwordHash,
    role: UserRole.STUDENT,
    status: UserStatus.ACTIVE,
    applicationStatus: 'approved',
    studentFid: 'FID-2026-000901',
  });

  const adminLogin = await request(app)
    .post('/api/auth/login')
    .send({ email: 'admin@university.edu', password: TEST_PASSWORD });
  adminToken = adminLogin.body.data.accessToken;

  const teacherLogin = await request(app)
    .post('/api/auth/login')
    .send({ email: 'teacher@university.edu', password: TEST_PASSWORD });
  teacherToken = teacherLogin.body.data.accessToken;

  const studentLogin = await request(app)
    .post('/api/auth/login')
    .send({ email: 'existing.student@university.edu', password: TEST_PASSWORD });
  studentToken = studentLogin.body.data.accessToken;
}

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'test-only-secret-that-is-never-used-outside-this-suite';
  process.env.JWT_ACCESS_EXPIRES = '15m';
  process.env.JWT_REFRESH_EXPIRES = '7d';
  process.env.UNIVERSITY_EMAIL_DOMAIN = 'university.edu';
  process.env.INITIAL_ADMIN_EMAIL_EXCEPTION = 'adugna5@gmail.com';
  delete process.env.STUDENT_REGISTRATION_START;
  delete process.env.STUDENT_REGISTRATION_END;

  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }

  memory = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  process.env.MONGODB_URI = memory.getUri('registration_portal_test');

  const database = await import('../../../config/database');
  const envModule = await import('../../../config/env');
  const application = await import('../../../app');
  envModule.env.STUDENT_REGISTRATION_START = undefined;
  envModule.env.STUDENT_REGISTRATION_END = undefined;
  ({ User } = await import('../user.model'));
  ({ SystemSetting } = await import('../../../models/systemSetting.model'));
  ({ AuditLog } = await import('../../../models/auditLog.model'));

  app = application.default;
  await database.connectDatabase();
  await database.initializeDatabaseIndexes();
  await seedAndLoginUsers();
});

afterEach(async () => {
  await SystemSetting.deleteMany({});
  await AuditLog.deleteMany({});
  await User.deleteMany({
    email: {
      $nin: [
        'admin@university.edu',
        'teacher@university.edu',
        'existing.student@university.edu',
      ],
    },
  });
});

afterAll(async () => {
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  if (memory) await memory.stop();
});

describe('Student Registration Portal Management End-to-End', () => {
  test('defaults to CLOSED when no persisted setting or env window is configured', async () => {
    const publicStatus = await request(app).get('/api/auth/registration-portal');
    expect(publicStatus.status).toBe(200);
    expect(publicStatus.body.data).toMatchObject({
      isOpen: false,
      status: 'CLOSED',
    });

    const blockedRegister = await request(app).post('/api/auth/register').send({
      name: 'Blocked Student',
      email: 'blocked@university.edu',
      password: TEST_PASSWORD,
    });
    expect(blockedRegister.status).toBe(403);
    expect(blockedRegister.body.error.code).toBe('REGISTRATION_CLOSED');
  });

  test('completes full open -> register -> close -> blocked -> persistence -> existing login workflow', async () => {
    // 1. Admin opens the student registration portal
    const openRes = await request(app)
      .patch('/api/users/registration-portal')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isOpen: true });
    expect(openRes.status).toBe(200);
    expect(openRes.body.data).toMatchObject({
      isOpen: true,
      status: 'OPEN',
    });
    expect(openRes.body.data.updatedAt).toBeTruthy();

    // Verify MongoDB persistence directly and public read consistency
    const persistedOpen = await SystemSetting.findById('student-registration-portal');
    expect(persistedOpen?.registrationOpen).toBe(true);

    const publicOpen = await request(app).get('/api/auth/registration-portal');
    expect(publicOpen.status).toBe(200);
    expect(publicOpen.body.data).toMatchObject({ isOpen: true, status: 'OPEN' });

    // 2. New student successfully registers while portal is OPEN
    const firstReg = await request(app).post('/api/auth/register').send({
      name: 'First New Student',
      email: 'new.student1@university.edu',
      password: TEST_PASSWORD,
    });
    expect(firstReg.status).toBe(201);
    expect(firstReg.body.data.applicationStatus).toBe('pending');

    // 3. Admin closes the student registration portal
    const closeRes = await request(app)
      .patch('/api/users/registration-portal')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isOpen: false });
    expect(closeRes.status).toBe(200);
    expect(closeRes.body.data).toMatchObject({
      isOpen: false,
      status: 'CLOSED',
    });

    // 4. Refresh check (new read request) continues returning CLOSED from MongoDB
    const adminReadAfterClose = await request(app)
      .get('/api/users/registration-portal')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminReadAfterClose.status).toBe(200);
    expect(adminReadAfterClose.body.data).toMatchObject({
      isOpen: false,
      status: 'CLOSED',
    });

    const publicClosed = await request(app).get('/api/auth/registration-portal');
    expect(publicClosed.status).toBe(200);
    expect(publicClosed.body.data).toMatchObject({ isOpen: false, status: 'CLOSED' });

    // 5. Another new student cannot register when portal is CLOSED
    const secondReg = await request(app).post('/api/auth/register').send({
      name: 'Second New Student',
      email: 'new.student2@university.edu',
      password: TEST_PASSWORD,
    });
    expect(secondReg.status).toBe(403);
    expect(secondReg.body.error.code).toBe('REGISTRATION_CLOSED');
    expect(secondReg.body.error.message).toBe('Student registration is currently closed');

    // 6. Existing approved student can still log in normally when registration portal is CLOSED
    const existingStudentLogin = await request(app).post('/api/auth/login').send({
      email: 'existing.student@university.edu',
      password: TEST_PASSWORD,
    });
    expect(existingStudentLogin.status).toBe(200);
    expect(existingStudentLogin.body.data.user.role).toBe(UserRole.STUDENT);

    // 7. Audit logs captured both portal transitions under SYSTEM
    const auditRes = await request(app)
      .get('/api/audit')
      .query({ action: AuditAction.STUDENT_REGISTRATION_PORTAL_UPDATED })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(auditRes.status).toBe(200);
    expect(auditRes.body.data.items.length).toBe(2);
    expect(auditRes.body.data.items[0].category).toBe(AuditCategory.SYSTEM);
  });

  test('blocks unauthenticated and non-admin callers from portal management endpoints', async () => {
    const unauthGet = await request(app).get('/api/users/registration-portal');
    expect(unauthGet.status).toBe(401);

    const unauthPatch = await request(app)
      .patch('/api/users/registration-portal')
      .send({ isOpen: true });
    expect(unauthPatch.status).toBe(401);

    const studentGet = await request(app)
      .get('/api/users/registration-portal')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(studentGet.status).toBe(403);

    const studentPatch = await request(app)
      .patch('/api/users/registration-portal')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ isOpen: true });
    expect(studentPatch.status).toBe(403);

    const teacherGet = await request(app)
      .get('/api/users/registration-portal')
      .set('Authorization', `Bearer ${teacherToken}`);
    expect(teacherGet.status).toBe(403);

    const teacherPatch = await request(app)
      .patch('/api/users/registration-portal')
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({ isOpen: true });
    expect(teacherPatch.status).toBe(403);

    const invalidPayload = await request(app)
      .patch('/api/users/registration-portal')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isOpen: 'yes' });
    expect(invalidPayload.status).toBe(422);
  });
});
