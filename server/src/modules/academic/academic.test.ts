import type { Express } from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { AcademicStatus, UserRole, UserStatus } from '@exam-system/shared';

let memory: MongoMemoryReplSet | undefined;
let app: Express;
let User: typeof import('../auth/user.model').User;
let AuthSession: typeof import('../auth/session.model').AuthSession;
let AcademicTerm: typeof import('./academicTerm.model').AcademicTerm;
let Course: typeof import('./course.model').Course;
let ClassModel: typeof import('./class.model').Class;

async function createAdminUser(email = 'admin@university.edu', password = 'Password123!@#') {
  const bcrypt = await import('bcryptjs');
  return User.create({
    name: 'Admin User',
    email,
    passwordHash: await bcrypt.hash(password, 4),
    role: UserRole.ADMIN,
    status: UserStatus.ACTIVE,
  });
}

async function createTeacherUser(email = 'teacher@university.edu', password = 'Password123!@#') {
  const bcrypt = await import('bcryptjs');
  return User.create({
    name: 'Teacher User',
    email,
    passwordHash: await bcrypt.hash(password, 4),
    role: UserRole.TEACHER,
    status: UserStatus.ACTIVE,
  });
}

async function createStudentUser(email = 'student@university.edu', password = 'Password123!@#') {
  const bcrypt = await import('bcryptjs');
  return User.create({
    name: 'Student User',
    email,
    passwordHash: await bcrypt.hash(password, 4),
    role: UserRole.STUDENT,
    status: UserStatus.ACTIVE,
    applicationStatus: 'approved',
    studentFid: 'FID-2026-000001',
  });
}

async function getAccessToken(email: string, password = 'Password123!@#'): Promise<string> {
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
  process.env.JWT_SECRET = 'academic-test-secret-never-used-in-production';
  process.env.JWT_ACCESS_EXPIRES = '15m';
  process.env.JWT_REFRESH_EXPIRES = '7d';
  process.env.UNIVERSITY_EMAIL_DOMAIN = 'university.edu';
  process.env.INITIAL_ADMIN_EMAIL_EXCEPTION = 'adugna5@gmail.com';

  memory = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  process.env.MONGODB_URI = memory.getUri('academic_foundations_test');
  if (!process.env.MONGODB_URI.includes('127.0.0.1') && !process.env.MONGODB_URI.includes('localhost')) {
    throw new Error('Refusing to run academic tests without local memory database URI');
  }

  const database = await import('../../config/database');
  const application = await import('../../app');
  ({ User } = await import('../auth/user.model'));
  ({ AuthSession } = await import('../auth/session.model'));
  ({ AcademicTerm } = await import('./academicTerm.model'));
  ({ Course } = await import('./course.model'));
  ({ Class: ClassModel } = await import('./class.model'));

  app = application.default;
  await database.connectDatabase();
  await Promise.all([
    User.init(),
    AuthSession.init(),
    AcademicTerm.init(),
    Course.init(),
    ClassModel.init(),
  ]);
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

describe('Academic Foundations & Teacher API', () => {
  test('rejects unauthenticated and non-admin requests with 401 or 403', async () => {
    await createStudentUser('student@university.edu');
    await createTeacherUser('teacher@university.edu');

    const studentToken = await getAccessToken('student@university.edu');
    const teacherToken = await getAccessToken('teacher@university.edu');

    // Unauthenticated
    const noAuth = await request(app).get('/api/academic/terms');
    expect(noAuth.status).toBe(401);

    // Student forbidden
    const studentTerms = await request(app)
      .get('/api/academic/terms')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(studentTerms.status).toBe(403);

    const studentTeachers = await request(app)
      .get('/api/users/teachers')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(studentTeachers.status).toBe(403);

    // Teacher forbidden
    const teacherTerms = await request(app)
      .get('/api/academic/terms')
      .set('Authorization', `Bearer ${teacherToken}`);
    expect(teacherTerms.status).toBe(403);
  });

  test('creates teachers, lists directory, and safely updates teacher status with session revocation', async () => {
    await createAdminUser('admin@university.edu');
    const adminToken = await getAccessToken('admin@university.edu');

    // Create teacher
    const createRes = await request(app)
      .post('/api/users/teachers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Dr. Chala Desta',
        email: 'chala@university.edu',
        password: 'Password123!@#',
      });
    expect(createRes.status).toBe(201);
    expect(createRes.body.data.role).toBe(UserRole.TEACHER);
    const teacherId = createRes.body.data.id;

    // Teacher can log in and gets active session
    const teacherToken = await getAccessToken('chala@university.edu');
    expect(teacherToken).toBeTruthy();

    // List teachers
    const listRes = await request(app)
      .get('/api/users/teachers')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.items).toHaveLength(1);
    expect(listRes.body.data.items[0]).toMatchObject({
      id: teacherId,
      name: 'Dr. Chala Desta',
      email: 'chala@university.edu',
      status: UserStatus.ACTIVE,
      assignedClassCount: 0,
    });

    // Reject invalid teacher ObjectId with 404
    const invalidIdRes = await request(app)
      .patch('/api/users/teachers/not-a-valid-object-id/status')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: UserStatus.LOCKED });
    expect(invalidIdRes.status).toBe(404);

    // Lock teacher
    const lockRes = await request(app)
      .patch(`/api/users/teachers/${teacherId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: UserStatus.LOCKED });
    expect(lockRes.status).toBe(200);
    expect(lockRes.body.data.status).toBe(UserStatus.LOCKED);

    // Previously issued access token is immediately rejected due to tokenVersion and status check
    const callWithOldToken = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${teacherToken}`);
    expect(callWithOldToken.status).toBe(401);

    // Teacher cannot sign in while locked
    const lockedLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'chala@university.edu', password: 'Password123!@#' });
    expect(lockedLogin.status).toBe(401);
  });

  test('manages academic terms, prevents duplicate codes, and enforces single current term', async () => {
    await createAdminUser('admin@university.edu');
    const adminToken = await getAccessToken('admin@university.edu');

    // Create Term 1 (marked current)
    const term1Res = await request(app)
      .post('/api/academic/terms')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: '2026-S1',
        name: 'Academic Year 2026 - Semester 1',
        startDate: '2026-01-01',
        endDate: '2026-06-30',
        isCurrent: true,
      });
    expect(term1Res.status).toBe(201);
    expect(term1Res.body.data.isCurrent).toBe(true);
    const term1Id = term1Res.body.data.id;

    // Reject duplicate term code
    const duplicateRes = await request(app)
      .post('/api/academic/terms')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: '2026-S1',
        name: 'Duplicate Semester',
        startDate: '2026-02-01',
        endDate: '2026-07-31',
      });
    expect(duplicateRes.status).toBe(409);

    // Create Term 2 (also marked current -> should atomically unset Term 1)
    const term2Res = await request(app)
      .post('/api/academic/terms')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: '2026-S2',
        name: 'Academic Year 2026 - Semester 2',
        startDate: '2026-07-01',
        endDate: '2026-12-31',
        isCurrent: true,
      });
    expect(term2Res.status).toBe(201);
    expect(term2Res.body.data.isCurrent).toBe(true);

    // Verify Term 1 is no longer current
    const term1Doc = await AcademicTerm.findById(term1Id);
    expect(term1Doc?.isCurrent).toBe(false);

    // Reject updating only startDate to be after existing endDate (term1 endDate is 2026-06-30)
    const invalidSingleStartDateRes = await request(app)
      .patch(`/api/academic/terms/${term1Id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ startDate: '2026-07-01' });
    expect(invalidSingleStartDateRes.status).toBe(422);

    // Reject updating only endDate to be before existing startDate (term1 startDate is 2026-01-01)
    const invalidSingleEndDateRes = await request(app)
      .patch(`/api/academic/terms/${term1Id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ endDate: '2025-12-31' });
    expect(invalidSingleEndDateRes.status).toBe(422);

    // List terms
    const listRes = await request(app)
      .get('/api/academic/terms')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.items).toHaveLength(2);
  });

  test('manages course catalog, normalizes uppercase code, and prevents duplicate codes', async () => {
    await createAdminUser('admin@university.edu');
    const adminToken = await getAccessToken('admin@university.edu');

    // Create course with lowercase code -> should be saved as uppercase
    const courseRes = await request(app)
      .post('/api/academic/courses')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'cs101',
        title: 'Introduction to Computer Science',
        department: 'Computer Science & IT',
        creditHours: 3,
      });
    expect(courseRes.status).toBe(201);
    expect(courseRes.body.data.code).toBe('CS101');
    const courseId = courseRes.body.data.id;

    // Duplicate code rejection
    const duplicateRes = await request(app)
      .post('/api/academic/courses')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'CS101',
        title: 'Another Course',
        department: 'Engineering',
        creditHours: 4,
      });
    expect(duplicateRes.status).toBe(409);

    // Update course
    const updateRes = await request(app)
      .patch(`/api/academic/courses/${courseId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: 'Intro to Computer Science & Programming' });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.data.title).toBe('Intro to Computer Science & Programming');
  });

  test('validates class references, rejects invalid teachers, and enforces compound section uniqueness', async () => {
    await createAdminUser('admin@university.edu');
    await createTeacherUser('teacher@university.edu');
    await createStudentUser('student@university.edu');

    const adminToken = await getAccessToken('admin@university.edu');
    const teacher = await User.findOne({ email: 'teacher@university.edu' });
    const student = await User.findOne({ email: 'student@university.edu' });

    // Setup active course and term
    const course = await Course.create({
      code: 'CS201',
      title: 'Data Structures',
      department: 'Computer Science',
      creditHours: 4,
      status: AcademicStatus.ACTIVE,
    });
    const term = await AcademicTerm.create({
      code: '2026-TERM1',
      name: 'Term 1 2026',
      startDate: new Date('2026-01-01'),
      endDate: new Date('2026-06-30'),
      isCurrent: true,
      status: AcademicStatus.ACTIVE,
    });

    // Rejects invalid course
    const invalidCourse = await request(app)
      .post('/api/academic/classes')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        courseId: new mongoose.Types.ObjectId().toString(),
        termId: term.id,
        sectionCode: 'SEC-A',
        teacherId: teacher?.id,
      });
    expect(invalidCourse.status).toBe(422);

    // Rejects student as teacher
    const studentAsTeacher = await request(app)
      .post('/api/academic/classes')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        courseId: course.id,
        termId: term.id,
        sectionCode: 'SEC-A',
        teacherId: student?.id,
      });
    expect(studentAsTeacher.status).toBe(422);

    // Successful class section creation
    const classRes = await request(app)
      .post('/api/academic/classes')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        courseId: course.id,
        termId: term.id,
        sectionCode: 'SEC-A',
        teacherId: teacher?.id,
        capacity: 45,
      });
    expect(classRes.status).toBe(201);
    expect(classRes.body.data.sectionCode).toBe('SEC-A');

    // Duplicate section code for same course and term is rejected
    const duplicateSection = await request(app)
      .post('/api/academic/classes')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        courseId: course.id,
        termId: term.id,
        sectionCode: 'SEC-A',
        teacherId: teacher?.id,
      });
    expect(duplicateSection.status).toBe(409);

    // Query teacher list to verify assignedClassCount populated correctly
    const teachersList = await request(app)
      .get('/api/users/teachers')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(teachersList.status).toBe(200);
    const teacherItem = teachersList.body.data.items.find((item: { id: string }) => item.id === teacher?.id);
    expect(teacherItem?.assignedClassCount).toBe(1);
  });

  test('prevents deletion of courses and terms that have dependent class sections', async () => {
    await createAdminUser('admin@university.edu');
    await createTeacherUser('teacher@university.edu');
    const adminToken = await getAccessToken('admin@university.edu');
    const teacher = await User.findOne({ email: 'teacher@university.edu' });

    const course = await Course.create({
      code: 'EE101',
      title: 'Circuits',
      department: 'Electrical Engineering',
      creditHours: 3,
      status: AcademicStatus.ACTIVE,
    });
    const term = await AcademicTerm.create({
      code: '2026-EE-TERM',
      name: 'EE Term 2026',
      startDate: new Date('2026-01-01'),
      endDate: new Date('2026-06-30'),
      isCurrent: false,
      status: AcademicStatus.ACTIVE,
    });
    const classItem = await ClassModel.create({
      courseId: course._id,
      termId: term._id,
      sectionCode: 'EE-SEC-1',
      teacherId: teacher?._id,
      capacity: 30,
      status: AcademicStatus.ACTIVE,
    });

    // Attempt to delete course with classes -> blocked 409
    const deleteCourseBlocked = await request(app)
      .delete(`/api/academic/courses/${course.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(deleteCourseBlocked.status).toBe(409);

    // Attempt to delete term with classes -> blocked 409
    const deleteTermBlocked = await request(app)
      .delete(`/api/academic/terms/${term.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(deleteTermBlocked.status).toBe(409);

    // Delete class section first
    const deleteClass = await request(app)
      .delete(`/api/academic/classes/${classItem.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(deleteClass.status).toBe(200);

    // Now deleting course and term succeeds
    const deleteCourseSuccess = await request(app)
      .delete(`/api/academic/courses/${course.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(deleteCourseSuccess.status).toBe(200);

    const deleteTermSuccess = await request(app)
      .delete(`/api/academic/terms/${term.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(deleteTermSuccess.status).toBe(200);
  });
});
