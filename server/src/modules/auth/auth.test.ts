import type { Express } from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

let memory: MongoMemoryReplSet | undefined;
let app: Express;
let User: typeof import('./user.model').User;
let AuthSession: typeof import('./session.model').AuthSession;
let isAllowedInitialAdminEmail: typeof import('../../scripts/bootstrapAdmin').isAllowedInitialAdminEmail;
let parseFrontendOrigins: typeof import('../../config/env').parseFrontendOrigins;
let getRefreshCookieSecurityOptions: typeof import('./auth.routes').getRefreshCookieSecurityOptions;

function getRefreshCookie(response: request.Response): string {
  const raw = response.headers['set-cookie'];
  const cookies = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const cookie = cookies.find((value) => value.startsWith('refreshToken='));
  if (!cookie) throw new Error('Expected the server to set a refresh cookie');
  return cookie.split(';')[0];
}

async function createUser(
  email: string,
  options: {
    role?: 'admin' | 'teacher' | 'student';
    status?: 'active' | 'locked' | 'deactivated';
    applicationStatus?: 'pending' | 'approved' | 'rejected';
    password?: string;
  } = {},
) {
  const bcrypt = await import('bcryptjs');
  return User.create({
    name: 'Test Account',
    email,
    passwordHash: await bcrypt.hash(options.password ?? 'correct horse battery', 4),
    role: options.role ?? 'student',
    status: options.status ?? 'active',
    ...(options.applicationStatus ? { applicationStatus: options.applicationStatus } : {}),
  });
}

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'test-only-secret-that-is-never-used-outside-this-suite';
  process.env.JWT_ACCESS_EXPIRES = '15m';
  process.env.JWT_REFRESH_EXPIRES = '7d';
  process.env.UNIVERSITY_EMAIL_DOMAIN = 'university.edu';
  process.env.INITIAL_ADMIN_EMAIL_EXCEPTION = 'adugna5@gmail.com';
  process.env.STUDENT_REGISTRATION_START = '2020-01-01T00:00:00.000Z';
  process.env.STUDENT_REGISTRATION_END = '2099-01-01T00:00:00.000Z';
  process.env.FRONTEND_URL = 'https://online-exam-management-system-ttfs.vercel.app/, http://localhost:5173';

  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }

  memory = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  process.env.MONGODB_URI = memory.getUri('authentication_test');
  if (!process.env.MONGODB_URI.includes('127.0.0.1') && !process.env.MONGODB_URI.includes('localhost')) {
    throw new Error('Refusing to run authentication tests without the local memory database URI');
  }

  const database = await import('../../config/database');
  const application = await import('../../app');
  const envModule = await import('../../config/env');
  const authRoutes = await import('./auth.routes');
  ({ User } = await import('./user.model'));
  ({ AuthSession } = await import('./session.model'));
  ({ isAllowedInitialAdminEmail } = await import('../../scripts/bootstrapAdmin'));
  ({ parseFrontendOrigins } = envModule);
  ({ getRefreshCookieSecurityOptions } = authRoutes);
  app = application.default;
  await database.connectDatabase();
  await User.init();
  await AuthSession.init();
});

afterEach(async () => {
  await Promise.all(
    Object.values(mongoose.connection.collections).map((collection) => collection.deleteMany({})),
  );
});

afterAll(async () => {
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  if (memory) await memory.stop();
});

describe('authentication API', () => {
  test('allows only the configured email exception for initial administrator setup', () => {
    expect(isAllowedInitialAdminEmail('adugna5@gmail.com')).toBe(true);
    expect(isAllowedInitialAdminEmail('admin@university.edu')).toBe(true);
    expect(isAllowedInitialAdminEmail('other@gmail.com')).toBe(false);
  });

  test('allows the configured Gmail exception only for an administrator login', async () => {
    await createUser('adugna5@gmail.com', { role: 'admin' });
    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'adugna5@gmail.com', password: 'correct horse battery' });
    expect(adminLogin.status).toBe(200);
    expect(adminLogin.body.data.user.role).toBe('admin');

    await createUser('student@gmail.com', {
      role: 'student',
      applicationStatus: 'approved',
    });
    const studentLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'student@gmail.com', password: 'correct horse battery' });
    expect(studentLogin.status).toBe(401);
  });

  test('accepts valid login and rejects invalid credentials', async () => {
    await createUser('student@university.edu', { applicationStatus: 'approved' });

    const success = await request(app)
      .post('/api/auth/login')
      .send({ email: 'student@university.edu', password: 'correct horse battery' });
    expect(success.status).toBe(200);
    expect(success.body.data.accessToken).toBeTruthy();
    expect(success.body.data.user.role).toBe('student');
    expect(getRefreshCookie(success)).toContain('refreshToken=');
    const cookieHeaders = success.headers['set-cookie'];
    const cookieHeader = Array.isArray(cookieHeaders) ? cookieHeaders[0] : cookieHeaders;
    expect(cookieHeader).toMatch(/httponly/i);
    expect(cookieHeader).toMatch(/samesite=strict/i);

    const failure = await request(app)
      .post('/api/auth/login')
      .send({ email: 'student@university.edu', password: 'wrong password' });
    expect(failure.status).toBe(401);
  });

  test.each([
    ['pending application', { applicationStatus: 'pending' as const }],
    ['rejected application', { applicationStatus: 'rejected' as const }],
    ['locked account', { applicationStatus: 'approved' as const, status: 'locked' as const }],
    ['deactivated account', { applicationStatus: 'approved' as const, status: 'deactivated' as const }],
  ])('blocks sign-in for a %s', async (_label, options) => {
    await createUser('restricted@university.edu', options);
    const response = await request(app)
      .post('/api/auth/login')
      .send({ email: 'restricted@university.edu', password: 'correct horse battery' });
    expect(response.status).toBe(401);
  });

  test('rotates refresh tokens and revokes the session on logout', async () => {
    await createUser('student@university.edu', { applicationStatus: 'approved' });
    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'student@university.edu', password: 'correct horse battery' });
    const originalCookie = getRefreshCookie(login);

    const refreshed = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', originalCookie);
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.data.accessToken).toBeTruthy();
    const rotatedCookie = getRefreshCookie(refreshed);
    expect(rotatedCookie).not.toBe(originalCookie);

    const replay = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', originalCookie);
    expect(replay.status).toBe(401);

    const logout = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', rotatedCookie);
    expect(logout.status).toBe(200);
    expect(await AuthSession.countDocuments({ revokedAt: { $exists: true } })).toBe(1);

    const protectedRequest = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${refreshed.body.data.accessToken}`);
    expect(protectedRequest.status).toBe(401);
  });

  test('rejects unauthorized calls and limits user administration to admins', async () => {
    const unauthenticated = await request(app).get('/api/auth/me');
    expect(unauthenticated.status).toBe(401);

    await createUser('student@university.edu', { applicationStatus: 'approved' });
    const studentLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'student@university.edu', password: 'correct horse battery' });
    const denied = await request(app)
      .post('/api/users/teachers')
      .set('Authorization', `Bearer ${studentLogin.body.data.accessToken}`)
      .send({
        name: 'Unauthorized Teacher',
        email: 'teacher@university.edu',
        password: 'correct horse battery',
      });
    expect(denied.status).toBe(403);

    await createUser('admin@university.edu', { role: 'admin' });
    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@university.edu', password: 'correct horse battery' });
    const created = await request(app)
      .post('/api/users/teachers')
      .set('Authorization', `Bearer ${adminLogin.body.data.accessToken}`)
      .send({
        name: 'Authorized Teacher',
        email: 'teacher@university.edu',
        password: 'correct horse battery',
      });
    expect(created.status).toBe(201);
    expect(created.body.data.role).toBe('teacher');
  });

  test('keeps new student applications pending and issues sequential yearly FIDs on approval', async () => {
    const first = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'First Applicant',
        email: 'first@university.edu',
        password: 'correct horse battery',
      });
    expect(first.status).toBe(201);
    expect(first.body.data.applicationStatus).toBe('pending');
    const blockedLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'first@university.edu', password: 'correct horse battery' });
    expect(blockedLogin.status).toBe(401);

    await createUser('admin@university.edu', { role: 'admin' });
    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@university.edu', password: 'correct horse battery' });
    const authorization = `Bearer ${adminLogin.body.data.accessToken}`;
    const second = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Second Applicant',
        email: 'second@university.edu',
        password: 'correct horse battery',
      });
    const [firstApproval, secondApproval] = await Promise.all([
      request(app)
        .patch(`/api/users/students/${first.body.data.id}/decision`)
        .set('Authorization', authorization)
        .send({ decision: 'approved' }),
      request(app)
        .patch(`/api/users/students/${second.body.data.id}/decision`)
        .set('Authorization', authorization)
        .send({ decision: 'approved' }),
    ]);
    expect(firstApproval.status).toBe(200);
    expect(secondApproval.status).toBe(200);

    const year = new Date().getUTCFullYear();
    const issuedFids = [
      firstApproval.body.data.studentFid,
      secondApproval.body.data.studentFid,
    ].sort();
    expect(issuedFids).toEqual([`FID-${year}-000001`, `FID-${year}-000002`]);
    const approvedLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'first@university.edu', password: 'correct horse battery' });
    expect(approvedLogin.status).toBe(200);
  });

  test('validates university registration input and rejects national-ID fields', async () => {
    const publicAdminAttempt = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Public Admin',
        email: 'admin@university.edu',
        password: 'correct horse battery',
        role: 'admin',
      });
    expect(publicAdminAttempt.status).toBe(422);

    const invalidDomain = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Applicant',
        email: 'applicant@example.com',
        password: 'correct horse battery',
      });
    expect(invalidDomain.status).toBe(409);

    const nationalIdSubmitted = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Applicant',
        email: 'applicant@university.edu',
        password: 'correct horse battery',
        nationalId: 'not-collected',
      });
    expect(nationalIdSubmitted.status).toBe(422);
    expect(await User.countDocuments({})).toBe(0);
  });

  test('authenticates student, teacher, and admin accounts, trims/lowercases email, and enforces role RBAC', async () => {
    const adminPassword = 'AdminStrongPassword123';
    const teacherPassword = 'TeacherStrongPassword123';
    const studentPassword = 'StudentStrongPassword123';

    await createUser('admin@university.edu', { role: 'admin', password: adminPassword });
    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: '  Admin@University.Edu  ', password: adminPassword });
    expect(adminLogin.status).toBe(200);
    expect(adminLogin.body.data.user.role).toBe('admin');

    const createTeacherRes = await request(app)
      .post('/api/users/teachers')
      .set('Authorization', `Bearer ${adminLogin.body.data.accessToken}`)
      .send({
        name: 'Teacher One',
        email: '  Teacher.One@University.Edu ',
        password: teacherPassword,
      });
    expect(createTeacherRes.status).toBe(201);

    const teacherLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'teacher.one@university.edu', password: teacherPassword });
    expect(teacherLogin.status).toBe(200);
    expect(teacherLogin.body.data.user.role).toBe('teacher');

    const teacherDeniedAdminRoute = await request(app)
      .get('/api/users/teachers')
      .set('Authorization', `Bearer ${teacherLogin.body.data.accessToken}`);
    expect(teacherDeniedAdminRoute.status).toBe(403);

    const regRes = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Student One',
        email: '  Student.One@University.Edu ',
        password: studentPassword,
      });
    expect(regRes.status).toBe(201);

    const approveRes = await request(app)
      .patch(`/api/users/students/${regRes.body.data.id}/decision`)
      .set('Authorization', `Bearer ${adminLogin.body.data.accessToken}`)
      .send({ decision: 'approved' });
    expect(approveRes.status).toBe(200);

    const studentLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'STUDENT.ONE@UNIVERSITY.EDU', password: studentPassword });
    expect(studentLogin.status).toBe(200);
    expect(studentLogin.body.data.user.role).toBe('student');

    const studentDeniedAdmin = await request(app)
      .get('/api/users/teachers')
      .set('Authorization', `Bearer ${studentLogin.body.data.accessToken}`);
    expect(studentDeniedAdmin.status).toBe(403);

    const studentDeniedTeacherRoute = await request(app)
      .get('/api/academic/my-classes')
      .set('Authorization', `Bearer ${studentLogin.body.data.accessToken}`);
    expect(studentDeniedTeacherRoute.status).toBe(403);

    const wrongPassword = await request(app)
      .post('/api/auth/login')
      .send({ email: 'student.one@university.edu', password: 'WrongPassword123' });
    expect(wrongPassword.status).toBe(401);
    expect(wrongPassword.body.error.message).toBe('Email or password is incorrect');

    const unknownEmail = await request(app)
      .post('/api/auth/login')
      .send({ email: 'nobody@university.edu', password: studentPassword });
    expect(unknownEmail.status).toBe(401);
    expect(unknownEmail.body.error.message).toBe('Email or password is incorrect');

    const invalidEmail = await request(app)
      .post('/api/auth/login')
      .send({ email: 'not-an-email', password: studentPassword });
    expect(invalidEmail.status).toBe(422);
  });

  test('normalizes FRONTEND_URL origins and enforces cross-origin CORS with credentials', async () => {
    expect(
      parseFrontendOrigins('https://online-exam-management-system-ttfs.vercel.app/, http://localhost:5173/'),
    ).toEqual([
      'https://online-exam-management-system-ttfs.vercel.app',
      'http://localhost:5173',
    ]);
    expect(() => parseFrontendOrigins('ftp://example.com')).toThrow(/Unsupported FRONTEND_URL/);

    const vercelOrigin = 'https://online-exam-management-system-ttfs.vercel.app';
    const preflight = await request(app)
      .options('/api/auth/refresh')
      .set('Origin', vercelOrigin)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'Content-Type');
    expect(preflight.status).toBe(204);
    expect(preflight.headers['access-control-allow-origin']).toBe(vercelOrigin);
    expect(preflight.headers['access-control-allow-credentials']).toBe('true');

    const unauthenticatedRefresh = await request(app)
      .post('/api/auth/refresh')
      .set('Origin', vercelOrigin);
    expect(unauthenticatedRefresh.status).toBe(401);
    expect(unauthenticatedRefresh.headers['access-control-allow-origin']).toBe(vercelOrigin);
    expect(unauthenticatedRefresh.headers['access-control-allow-credentials']).toBe('true');

    const untrustedRefresh = await request(app)
      .post('/api/auth/refresh')
      .set('Origin', 'https://untrusted.example.com');
    expect(untrustedRefresh.status).toBe(401);
    expect(untrustedRefresh.headers['access-control-allow-origin']).toBeUndefined();
  });

  test('applies SameSite=None and Secure in production while preserving strict cookies locally', async () => {
    expect(getRefreshCookieSecurityOptions('production')).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      path: '/api/auth',
    });
    expect(getRefreshCookieSecurityOptions('test')).toEqual({
      httpOnly: true,
      secure: false,
      sameSite: 'strict',
      path: '/api/auth',
    });

    await createUser('expired-session@university.edu', { applicationStatus: 'approved' });
    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'expired-session@university.edu', password: 'correct horse battery' });
    expect(login.status).toBe(200);
    const cookie = getRefreshCookie(login);

    await AuthSession.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    const expiredRefresh = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', cookie);
    expect(expiredRefresh.status).toBe(401);
    const clearedHeaders = expiredRefresh.headers['set-cookie'];
    const clearedCookie = Array.isArray(clearedHeaders) ? clearedHeaders[0] : clearedHeaders;
    expect(clearedCookie).toMatch(/refreshToken=;/i);
    expect(clearedCookie).toMatch(/path=\/api\/auth/i);
    expect(clearedCookie).toMatch(/httponly/i);
  });

  test('rate limits repeated sign-in attempts', async () => {
    let response: request.Response | undefined;
    for (let attempt = 0; attempt < 110; attempt += 1) {
      response = await request(app)
        .post('/api/auth/login')
        .send({ email: `missing${attempt}@university.edu`, password: 'wrong password' });
      if (response.status === 429) break;
    }
    expect(response?.status).toBe(429);
  });
});
