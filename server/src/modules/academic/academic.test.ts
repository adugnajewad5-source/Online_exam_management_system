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

  test('teacher directory returns minimal profilePhoto url when present, omits when absent, and enforces admin RBAC', async () => {
    await createAdminUser('admin@university.edu');
    const adminToken = await getAccessToken('admin@university.edu');
    const photoTeacher = await createTeacherUser('photo.teacher@university.edu');
    const plainTeacher = await createTeacherUser('plain.teacher@university.edu');
    const student = await createStudentUser('student.rbac@university.edu');

    await User.findByIdAndUpdate(photoTeacher._id, {
      $set: {
        profilePhoto: {
          url: 'https://res.cloudinary.com/demo/image/upload/v1/exam-system/profile-photos/teacher/avatar.webp',
          publicId: 'exam-system/profile-photos/teacher/secret-public-id',
          format: 'webp',
          sizeBytes: 34567,
          width: 512,
          height: 512,
          uploadedAt: new Date('2026-12-01T10:00:00.000Z'),
        },
      },
    });

    // Unauthenticated & non-admin requests remain rejected
    const unauthRes = await request(app).get('/api/users/teachers');
    expect(unauthRes.status).toBe(401);

    const teacherToken = await getAccessToken(photoTeacher.email);
    const teacherRes = await request(app)
      .get('/api/users/teachers')
      .set('Authorization', `Bearer ${teacherToken}`);
    expect(teacherRes.status).toBe(403);

    const studentToken = await getAccessToken(student.email);
    const studentRes = await request(app)
      .get('/api/users/teachers')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(studentRes.status).toBe(403);

    // Admin sees only url for photoTeacher and omits profilePhoto for plainTeacher
    const adminRes = await request(app)
      .get('/api/users/teachers')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminRes.status).toBe(200);

    const items = adminRes.body.data.items as Array<Record<string, unknown>>;
    const withPhoto = items.find((item) => item.id === photoTeacher.id);
    const withoutPhoto = items.find((item) => item.id === plainTeacher.id);

    expect(withPhoto).toBeDefined();
    expect(withPhoto?.profilePhoto).toEqual({
      url: 'https://res.cloudinary.com/demo/image/upload/v1/exam-system/profile-photos/teacher/avatar.webp',
    });
    expect(Object.keys((withPhoto?.profilePhoto as Record<string, unknown>) ?? {})).toEqual(['url']);
    expect(JSON.stringify(adminRes.body)).not.toContain('secret-public-id');

    expect(withoutPhoto).toBeDefined();
    expect(withoutPhoto).not.toHaveProperty('profilePhoto');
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

  it('securely retrieves authenticated teacher assigned classes with populated details', async () => {
    const teacherA = await createTeacherUser('teachera@university.edu');
    const teacherB = await createTeacherUser('teacherb@university.edu');
    await createStudentUser('student1@university.edu');

    const teacherAToken = await getAccessToken('teachera@university.edu');
    const teacherBToken = await getAccessToken('teacherb@university.edu');
    const studentToken = await getAccessToken('student1@university.edu');

    const course1 = await Course.create({
      code: 'CS101',
      title: 'Intro to CS',
      department: 'Computer Science',
      creditHours: 3,
      status: AcademicStatus.ACTIVE,
    });
    const course2 = await Course.create({
      code: 'CS201',
      title: 'Data Structures',
      department: 'Computer Science',
      creditHours: 4,
      status: AcademicStatus.ACTIVE,
    });
    const term = await AcademicTerm.create({
      code: '2026-FALL',
      name: 'Fall 2026',
      startDate: new Date('2026-09-01'),
      endDate: new Date('2027-01-15'),
      isCurrent: true,
      status: AcademicStatus.ACTIVE,
    });

    // Assign CS101 to Teacher A
    await ClassModel.create({
      courseId: course1._id,
      termId: term._id,
      sectionCode: 'A',
      teacherId: teacherA._id,
      capacity: 45,
      status: AcademicStatus.ACTIVE,
    });

    // Assign CS201 to Teacher B
    await ClassModel.create({
      courseId: course2._id,
      termId: term._id,
      sectionCode: 'B',
      teacherId: teacherB._id,
      capacity: 40,
      status: AcademicStatus.ACTIVE,
    });

    // 1. Teacher A calls /my-classes: receives only CS101 Section A
    const resA = await request(app)
      .get('/api/academic/my-classes')
      .set('Authorization', `Bearer ${teacherAToken}`);

    expect(resA.status).toBe(200);
    expect(resA.body.success).toBe(true);
    expect(resA.body.data.items).toHaveLength(1);
    expect(resA.body.data.items[0]).toMatchObject({
      sectionCode: 'A',
      capacity: 45,
      status: 'active',
      course: {
        code: 'CS101',
        title: 'Intro to CS',
        department: 'Computer Science',
        creditHours: 3,
      },
      term: {
        code: '2026-FALL',
        name: 'Fall 2026',
        isCurrent: true,
      },
    });

    // 2. Teacher B calls /my-classes: receives only CS201 Section B
    const resB = await request(app)
      .get('/api/academic/my-classes')
      .set('Authorization', `Bearer ${teacherBToken}`);

    expect(resB.status).toBe(200);
    expect(resB.body.success).toBe(true);
    expect(resB.body.data.items).toHaveLength(1);
    expect(resB.body.data.items[0].course.code).toBe('CS201');

    // 3. Client parameter spoofing attempt (?teacherId=...) is ignored
    const resSpoof = await request(app)
      .get(`/api/academic/my-classes?teacherId=${teacherB._id.toString()}`)
      .set('Authorization', `Bearer ${teacherAToken}`);

    expect(resSpoof.status).toBe(200);
    expect(resSpoof.body.data.items).toHaveLength(1);
    expect(resSpoof.body.data.items[0].course.code).toBe('CS101'); // Still Teacher A's class only!

    // 4. Student token is rejected with 403 Forbidden
    const resStudent = await request(app)
      .get('/api/academic/my-classes')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(resStudent.status).toBe(403);

    // 5. Unauthenticated request is rejected with 401 Unauthorized
    const resUnauth = await request(app).get('/api/academic/my-classes');
    expect(resUnauth.status).toBe(401);

    // 6. Teacher attempting to access admin endpoints is rejected with 403 Forbidden
    const resAdminClasses = await request(app)
      .get('/api/academic/classes')
      .set('Authorization', `Bearer ${teacherAToken}`);
    expect(resAdminClasses.status).toBe(403);

    const resAdminCourses = await request(app)
      .post('/api/academic/courses')
      .set('Authorization', `Bearer ${teacherAToken}`)
      .send({ code: 'CS999', title: 'Hacked', department: 'CS', creditHours: 3 });
    expect(resAdminCourses.status).toBe(403);
  });

  describe('Stage 3C.2: Admin Class Sections Management', () => {
    it('manages class sections with strict validation, duplicate prevention, and unbounded positive capacity', async () => {
      await createAdminUser('admin3c2@university.edu');
      const teacher1 = await createTeacherUser('teacher1_3c2@university.edu');
      const teacher2 = await createTeacherUser('teacher2_3c2@university.edu');
      const adminToken = await getAccessToken('admin3c2@university.edu');
      const teacher1Token = await getAccessToken('teacher1_3c2@university.edu');

      const course = await Course.create({
        code: 'SE301',
        title: 'Software Engineering',
        department: 'Software Engineering',
        creditHours: 3,
        status: AcademicStatus.ACTIVE,
      });

      const archivedCourse = await Course.create({
        code: 'OLD101',
        title: 'Legacy Computing',
        department: 'CS',
        creditHours: 3,
        status: AcademicStatus.ARCHIVED,
      });

      const term = await AcademicTerm.create({
        code: '2026-TERM-3C2',
        name: 'Spring 2026',
        startDate: new Date('2026-02-01'),
        endDate: new Date('2026-06-30'),
        isCurrent: true,
        status: AcademicStatus.ACTIVE,
      });

      const archivedTerm = await AcademicTerm.create({
        code: '2025-ARCHIVED',
        name: 'Past Term',
        startDate: new Date('2025-01-01'),
        endDate: new Date('2025-06-30'),
        isCurrent: false,
        status: AcademicStatus.ARCHIVED,
      });

      // 1. Rejects creation with archived course
      const resArchivedCourse = await request(app)
        .post('/api/academic/classes')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          courseId: archivedCourse.id,
          termId: term.id,
          sectionCode: 'SEC-1',
          teacherId: teacher1.id,
          capacity: 40,
        });
      expect(resArchivedCourse.status).toBe(422);

      // 2. Rejects creation with archived term
      const resArchivedTerm = await request(app)
        .post('/api/academic/classes')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          courseId: course.id,
          termId: archivedTerm.id,
          sectionCode: 'SEC-1',
          teacherId: teacher1.id,
          capacity: 40,
        });
      expect(resArchivedTerm.status).toBe(422);

      // 3. Rejects invalid capacity (<= 0 or non-integer)
      const resInvalidCap = await request(app)
        .post('/api/academic/classes')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          courseId: course.id,
          termId: term.id,
          sectionCode: 'SEC-1',
          teacherId: teacher1.id,
          capacity: 0,
        });
      expect(resInvalidCap.status).toBe(422);

      // 4. Creates section with unbounded positive capacity (> 500, e.g. 600)
      const resCreate = await request(app)
        .post('/api/academic/classes')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          courseId: course.id,
          termId: term.id,
          sectionCode: 'sec-a', // lower-case, server should uppercase
          teacherId: teacher1.id,
          capacity: 600,
        });
      expect(resCreate.status).toBe(201);
      expect(resCreate.body.success).toBe(true);
      expect(resCreate.body.data.sectionCode).toBe('SEC-A');
      expect(resCreate.body.data.capacity).toBe(600);
      const classId = resCreate.body.data.id;

      // 5. Rejects duplicate sectionCode for same course and term with HTTP 409
      const resDuplicate = await request(app)
        .post('/api/academic/classes')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          courseId: course.id,
          termId: term.id,
          sectionCode: 'SEC-A',
          teacherId: teacher2.id,
          capacity: 50,
        });
      expect(resDuplicate.status).toBe(409);

      // 6. Admin can list classes with populated course, term, and teacher
      const resList = await request(app)
        .get(`/api/academic/classes?termId=${term.id}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(resList.status).toBe(200);
      expect(resList.body.data.items).toHaveLength(1);
      const listed = resList.body.data.items[0];
      expect(listed.sectionCode).toBe('SEC-A');
      expect(listed.capacity).toBe(600);
      expect(listed.course.code).toBe('SE301');
      expect(listed.course.department).toBe('Software Engineering');
      expect(listed.term.name).toBe('Spring 2026');
      expect(listed.teacher.name).toBe(teacher1.name);

      // 7. Admin updates class (PUT): reassigns to teacher2, updates sectionCode, capacity
      const resUpdate = await request(app)
        .put(`/api/academic/classes/${classId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          teacherId: teacher2.id,
          sectionCode: 'SEC-B',
          capacity: 750,
        });
      expect(resUpdate.status).toBe(200);
      expect(resUpdate.body.data.sectionCode).toBe('SEC-B');
      expect(resUpdate.body.data.capacity).toBe(750);
      expect(resUpdate.body.data.teacherId).toBe(teacher2.id);

      // 8. Rejects duplicate sectionCode on update if clashes with another section
      await ClassModel.create({
        courseId: course._id,
        termId: term._id,
        sectionCode: 'SEC-C',
        teacherId: teacher1._id,
        capacity: 35,
        status: AcademicStatus.ACTIVE,
      });

      const resUpdateDuplicate = await request(app)
        .put(`/api/academic/classes/${classId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          sectionCode: 'SEC-C',
        });
      expect(resUpdateDuplicate.status).toBe(409);

      // 9. Teacher 1 no longer has the updated class; Teacher 2 now sees it in /my-classes
      const resTeacher1 = await request(app)
        .get('/api/academic/my-classes')
        .set('Authorization', `Bearer ${teacher1Token}`);
      expect(resTeacher1.status).toBe(200);
      // Teacher 1 only sees SEC-C, not SEC-B
      expect(resTeacher1.body.data.items).toHaveLength(1);
      expect(resTeacher1.body.data.items[0].sectionCode).toBe('SEC-C');

      // 10. Teacher is forbidden from calling admin class endpoints
      const resForbiddenPost = await request(app)
        .post('/api/academic/classes')
        .set('Authorization', `Bearer ${teacher1Token}`)
        .send({
          courseId: course.id,
          termId: term.id,
          sectionCode: 'HACK',
          teacherId: teacher1.id,
          capacity: 30,
        });
      expect(resForbiddenPost.status).toBe(403);
    });
  });
});
