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

    const studentAppsGet = await request(app)
      .get('/api/users/students/applications')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(studentAppsGet.status).toBe(403);

    const teacherAppsGet = await request(app)
      .get('/api/users/students/applications')
      .set('Authorization', `Bearer ${teacherToken}`);
    expect(teacherAppsGet.status).toBe(403);

    const unauthAppsGet = await request(app).get('/api/users/students/applications');
    expect(unauthAppsGet.status).toBe(401);
  });

  test('retains student registration record across admin approval and surfaces it in admin applications & student portal', async () => {
    await request(app)
      .patch('/api/users/registration-portal')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isOpen: true })
      .expect(200);

    const applicantEmail = 'retained.student@university.edu';
    const registerRes = await request(app).post('/api/auth/register').send({
      name: 'Retained Student',
      email: applicantEmail,
      password: TEST_PASSWORD,
    });
    expect(registerRes.status).toBe(201);
    const createdId = registerRes.body.data.id as string;
    expect(registerRes.body.data.applicationStatus).toBe('pending');

    // Before approval: visible under pending & all in admin applications
    const pendingList = await request(app)
      .get('/api/users/students/applications')
      .query({ status: 'pending' })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(pendingList.status).toBe(200);
    expect(pendingList.body.data.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: createdId,
          email: applicantEmail,
          applicationStatus: 'pending',
          status: UserStatus.ACTIVE,
        }),
      ]),
    );

    // Admin approves the application
    const approveRes = await request(app)
      .patch(`/api/users/students/${createdId}/decision`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'approved' });
    expect(approveRes.status).toBe(200);
    const assignedFid = approveRes.body.data.studentFid as string;
    expect(assignedFid).toMatch(/^FID-\d{4}-\d{6}$/);
    expect(approveRes.body.data.applicationStatus).toBe('approved');

    // Original MongoDB record is updated in place without duplication
    const matchingDocs = await User.find({ email: applicantEmail });
    expect(matchingDocs).toHaveLength(1);
    const [persistedDoc] = matchingDocs;
    expect(persistedDoc).toBeDefined();
    expect(String(persistedDoc!._id)).toBe(createdId);
    expect(persistedDoc!.name).toBe('Retained Student');
    expect(persistedDoc!.status).toBe(UserStatus.ACTIVE);
    expect(persistedDoc!.applicationStatus).toBe('approved');
    expect(persistedDoc!.studentFid).toBe(assignedFid);

    // Approved student remains visible in Admin Applications (all & approved), with updated counts
    const allApps = await request(app)
      .get('/api/users/students/applications')
      .query({ status: 'all' })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(allApps.status).toBe(200);
    expect(allApps.body.data.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: createdId,
          name: 'Retained Student',
          email: applicantEmail,
          applicationStatus: 'approved',
          status: UserStatus.ACTIVE,
          studentFid: assignedFid,
        }),
      ]),
    );
    expect(allApps.body.data.counts.pending).toBe(0);
    expect(allApps.body.data.counts.approved).toBeGreaterThanOrEqual(2);

    const approvedOnly = await request(app)
      .get('/api/users/students/applications')
      .query({ status: 'approved' })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(approvedOnly.status).toBe(200);
    expect(approvedOnly.body.data.items.some((item: { id: string }) => item.id === createdId)).toBe(
      true,
    );

    // Pending-only endpoint now returns empty for this student
    const legacyPending = await request(app)
      .get('/api/users/students/pending')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(legacyPending.status).toBe(200);
    expect(legacyPending.body.data.items.some((item: { id: string }) => item.id === createdId)).toBe(
      false,
    );

    // Approved student logs in and sees retained application & account metadata in auth/login, auth/me, auth/refresh
    const loginRes = await request(app).post('/api/auth/login').send({
      email: applicantEmail,
      password: TEST_PASSWORD,
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.user).toMatchObject({
      id: createdId,
      name: 'Retained Student',
      email: applicantEmail,
      role: UserRole.STUDENT,
      status: UserStatus.ACTIVE,
      applicationStatus: 'approved',
      studentFid: assignedFid,
    });
    expect(loginRes.body.data.user.createdAt).toBeTruthy();
    expect(loginRes.body.data.user.passwordHash).toBeUndefined();

    const approvedAccessToken = loginRes.body.data.accessToken as string;
    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${approvedAccessToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user).toMatchObject({
      id: createdId,
      name: 'Retained Student',
      email: applicantEmail,
      role: UserRole.STUDENT,
      status: UserStatus.ACTIVE,
      applicationStatus: 'approved',
      studentFid: assignedFid,
    });
    expect(meRes.body.data.user.createdAt).toBeTruthy();
    expect(meRes.body.data.user.passwordHash).toBeUndefined();

    const rawCookies = loginRes.headers['set-cookie'];
    const cookies = Array.isArray(rawCookies)
      ? rawCookies
      : rawCookies
        ? [rawCookies]
        : [];
    expect(cookies.length).toBeGreaterThan(0);
    const refreshRes = await request(app).post('/api/auth/refresh').set('Cookie', cookies);
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.data.user).toMatchObject({
      id: createdId,
      applicationStatus: 'approved',
      status: UserStatus.ACTIVE,
      studentFid: assignedFid,
    });
    expect(refreshRes.body.data.user.createdAt).toBeTruthy();
  });
});
