import type { Express } from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import {
  AcademicStatus,
  ApplicationStatus,
  EnrollmentStatus,
  UserRole,
  UserStatus,
} from '@exam-system/shared';

let memory: MongoMemoryReplSet | undefined;
let app: Express;
let User: typeof import('../auth/user.model').User;
let AuthSession: typeof import('../auth/session.model').AuthSession;
let AcademicTerm: typeof import('./academicTerm.model').AcademicTerm;
let Course: typeof import('./course.model').Course;
let ClassModel: typeof import('./class.model').Class;
let EnrollmentModel: typeof import('./enrollment.model').Enrollment;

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

let studentFidCounter = 1;

async function createStudentUser(
  email = 'student@university.edu',
  name = 'Student User',
  studentFid?: string,
  applicationStatus: ApplicationStatus = ApplicationStatus.APPROVED,
  status: UserStatus = UserStatus.ACTIVE,
  password = 'Password123!@#',
) {
  const bcrypt = await import('bcryptjs');
  const fid =
    studentFid !== undefined
      ? studentFid
      : applicationStatus === ApplicationStatus.APPROVED
        ? `FID-2026-${String(studentFidCounter++).padStart(6, '0')}`
        : undefined;

  return User.create({
    name,
    email,
    passwordHash: await bcrypt.hash(password, 4),
    role: UserRole.STUDENT,
    status,
    applicationStatus,
    ...(fid ? { studentFid: fid } : {}),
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
  process.env.MONGODB_URI = memory.getUri('enrollment_test');
  if (!process.env.MONGODB_URI.includes('127.0.0.1') && !process.env.MONGODB_URI.includes('localhost')) {
    throw new Error('Refusing to run tests without local memory database URI');
  }

  const database = await import('../../config/database');
  const application = await import('../../app');
  ({ User } = await import('../auth/user.model'));
  ({ AuthSession } = await import('../auth/session.model'));
  ({ AcademicTerm } = await import('./academicTerm.model'));
  ({ Course } = await import('./course.model'));
  ({ Class: ClassModel } = await import('./class.model'));
  ({ Enrollment: EnrollmentModel } = await import('./enrollment.model'));

  app = application.default;
  await database.connectDatabase();
  await Promise.all([
    User.init(),
    AuthSession.init(),
    AcademicTerm.init(),
    Course.init(),
    ClassModel.init(),
    EnrollmentModel.init(),
  ]);
});

afterEach(async () => {
  studentFidCounter = 1;
  await Promise.all(
    Object.values(mongoose.connection.collections).map((collection) => collection.deleteMany({})),
  );
});

afterAll(async () => {
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  if (memory) await memory.stop();
});

describe('Stage 3D.1 Student Enrollment Management API', () => {
  async function seedAcademicHierarchy() {
    const term = await AcademicTerm.create({
      code: 'FALL2026',
      name: 'Fall Semester 2026',
      startDate: new Date('2026-09-01'),
      endDate: new Date('2027-01-31'),
      isCurrent: true,
      status: AcademicStatus.ACTIVE,
    });

    const course = await Course.create({
      code: 'CS101',
      title: 'Introduction to Computer Science',
      department: 'Computer Science',
      creditHours: 3,
      status: AcademicStatus.ACTIVE,
    });

    const teacher = await createTeacherUser('lead.teacher@university.edu');

    const classSection = await ClassModel.create({
      courseId: course._id,
      termId: term._id,
      sectionCode: 'SEC-A',
      teacherId: teacher._id,
      capacity: 2,
      enrolledCount: 0,
      status: AcademicStatus.ACTIVE,
    });

    return { term, course, teacher, classSection };
  }

  describe('POST /api/academic/enrollments', () => {
    test('admin can enroll approved student and increment enrolledCount atomically', async () => {
      await createAdminUser();
      const adminToken = await getAccessToken('admin@university.edu');
      const { classSection } = await seedAcademicHierarchy();
      const student = await createStudentUser('student1@university.edu', 'Student One', 'FID-2026-000001');

      const res = await request(app)
        .post('/api/academic/enrollments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          classId: classSection.id,
          studentId: student.id,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe(EnrollmentStatus.ENROLLED);
      expect(res.body.data.classId).toBe(classSection.id);
      expect(res.body.data.studentId).toBe(student.id);

      // Verify Class enrolledCount incremented in DB
      const updatedClass = await ClassModel.findById(classSection.id);
      expect(updatedClass?.enrolledCount).toBe(1);

      // Verify Enrollment record in DB
      const enrollmentDoc = await EnrollmentModel.findOne({
        classId: classSection._id,
        studentId: student._id,
      });
      expect(enrollmentDoc).not.toBeNull();
      expect(enrollmentDoc?.status).toBe(EnrollmentStatus.ENROLLED);
      expect(enrollmentDoc?.history).toHaveLength(1);
      expect(enrollmentDoc?.history[0]?.to).toBe(EnrollmentStatus.ENROLLED);
    });

    test('rejects enrollment by non-admin roles with 403', async () => {
      await createTeacherUser('teacher1@university.edu');
      const student = await createStudentUser('student1@university.edu');
      const { classSection } = await seedAcademicHierarchy();

      const teacherToken = await getAccessToken('teacher1@university.edu');
      const studentToken = await getAccessToken('student1@university.edu');

      const resTeacher = await request(app)
        .post('/api/academic/enrollments')
        .set('Authorization', `Bearer ${teacherToken}`)
        .send({ classId: classSection.id, studentId: student.id });
      expect(resTeacher.status).toBe(403);

      const resStudent = await request(app)
        .post('/api/academic/enrollments')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ classId: classSection.id, studentId: student.id });
      expect(resStudent.status).toBe(403);
    });

    test('rejects unapproved student or student without FID with 422', async () => {
      await createAdminUser();
      const adminToken = await getAccessToken('admin@university.edu');
      const { classSection } = await seedAcademicHierarchy();

      const pendingStudent = await createStudentUser(
        'pending@university.edu',
        'Pending Student',
        undefined,
        ApplicationStatus.PENDING,
      );

      const res = await request(app)
        .post('/api/academic/enrollments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ classId: classSection.id, studentId: pendingStudent.id });

      expect(res.status).toBe(422);
      expect(res.body.error.message).toMatch(/approved and active/i);

      // Ensure class count remained 0
      const classAfter = await ClassModel.findById(classSection.id);
      expect(classAfter?.enrolledCount).toBe(0);
    });

    test('rejects enrollment into archived class section or archived term with 422', async () => {
      await createAdminUser();
      const adminToken = await getAccessToken('admin@university.edu');
      const { classSection, term } = await seedAcademicHierarchy();
      const student = await createStudentUser('student1@university.edu');

      // 1. Inactive class section
      classSection.status = AcademicStatus.ARCHIVED;
      await classSection.save();

      const resArchivedClass = await request(app)
        .post('/api/academic/enrollments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ classId: classSection.id, studentId: student.id });
      expect(resArchivedClass.status).toBe(422);
      expect(resArchivedClass.body.error.message).toMatch(/archived or inactive/i);

      // 2. Archived term
      classSection.status = AcademicStatus.ACTIVE;
      await classSection.save();
      term.status = AcademicStatus.ARCHIVED;
      await term.save();

      const resArchivedTerm = await request(app)
        .post('/api/academic/enrollments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ classId: classSection.id, studentId: student.id });
      expect(resArchivedTerm.status).toBe(422);
      expect(resArchivedTerm.body.error.message).toMatch(/archived academic term/i);
    });

    test('enforces capacity limit and rejects over-enrollment with 409', async () => {
      await createAdminUser();
      const adminToken = await getAccessToken('admin@university.edu');
      const { classSection } = await seedAcademicHierarchy(); // capacity = 2

      const student1 = await createStudentUser('s1@university.edu', 'S1', 'FID-2026-000001');
      const student2 = await createStudentUser('s2@university.edu', 'S2', 'FID-2026-000002');
      const student3 = await createStudentUser('s3@university.edu', 'S3', 'FID-2026-000003');

      // Fill seat 1
      const res1 = await request(app)
        .post('/api/academic/enrollments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ classId: classSection.id, studentId: student1.id });
      expect(res1.status).toBe(201);

      // Fill seat 2
      const res2 = await request(app)
        .post('/api/academic/enrollments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ classId: classSection.id, studentId: student2.id });
      expect(res2.status).toBe(201);

      // Verify class is full
      const fullClass = await ClassModel.findById(classSection.id);
      expect(fullClass?.enrolledCount).toBe(2);

      // Attempt seat 3 -> should fail with 409
      const res3 = await request(app)
        .post('/api/academic/enrollments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ classId: classSection.id, studentId: student3.id });
      expect(res3.status).toBe(409);
      expect(res3.body.error.message).toMatch(/full|capacity/i);

      // Verify count did not exceed capacity
      const stillFullClass = await ClassModel.findById(classSection.id);
      expect(stillFullClass?.enrolledCount).toBe(2);
    });

    test('rejects duplicate active enrollment with 409', async () => {
      await createAdminUser();
      const adminToken = await getAccessToken('admin@university.edu');
      const { classSection } = await seedAcademicHierarchy();
      const student = await createStudentUser('student1@university.edu');

      const res1 = await request(app)
        .post('/api/academic/enrollments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ classId: classSection.id, studentId: student.id });
      expect(res1.status).toBe(201);

      const res2 = await request(app)
        .post('/api/academic/enrollments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ classId: classSection.id, studentId: student.id });
      expect(res2.status).toBe(409);
      expect(res2.body.error.message).toMatch(/already actively enrolled/i);

      // Class count should still be 1
      const classDoc = await ClassModel.findById(classSection.id);
      expect(classDoc?.enrolledCount).toBe(1);
    });

    test('re-enrolls previously withdrawn student by reactivating existing record', async () => {
      await createAdminUser();
      const adminToken = await getAccessToken('admin@university.edu');
      const { classSection } = await seedAcademicHierarchy();
      const student = await createStudentUser('student1@university.edu');

      // 1. Initial enrollment
      const enrollRes = await request(app)
        .post('/api/academic/enrollments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ classId: classSection.id, studentId: student.id });
      expect(enrollRes.status).toBe(201);
      const enrollmentId = enrollRes.body.data.id;

      // 2. Withdraw
      const withdrawRes = await request(app)
        .patch(`/api/academic/enrollments/${enrollmentId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: EnrollmentStatus.WITHDRAWN, reason: 'Temporary medical leave' });
      expect(withdrawRes.status).toBe(200);

      // Class enrolledCount should have decremented to 0
      let classDoc = await ClassModel.findById(classSection.id);
      expect(classDoc?.enrolledCount).toBe(0);

      // 3. Re-enroll same student into same section
      const reEnrollRes = await request(app)
        .post('/api/academic/enrollments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ classId: classSection.id, studentId: student.id });

      expect(reEnrollRes.status).toBe(201);
      expect(reEnrollRes.body.data.id).toBe(enrollmentId); // Reused document ID!
      expect(reEnrollRes.body.data.status).toBe(EnrollmentStatus.ENROLLED);

      // Class enrolledCount should have incremented back to 1
      classDoc = await ClassModel.findById(classSection.id);
      expect(classDoc?.enrolledCount).toBe(1);

      // Verify only ONE document exists in DB for this student and class
      const count = await EnrollmentModel.countDocuments({
        classId: classSection._id,
        studentId: student._id,
      });
      expect(count).toBe(1);

      // Verify audit history contains initial enroll, withdraw, and re-enroll
      const doc = await EnrollmentModel.findById(enrollmentId);
      expect(doc?.history).toHaveLength(3);
      expect(doc?.history[0]?.to).toBe(EnrollmentStatus.ENROLLED);
      expect(doc?.history[1]?.to).toBe(EnrollmentStatus.WITHDRAWN);
      expect(doc?.history[2]?.to).toBe(EnrollmentStatus.ENROLLED);
    });

    test('rejects re-enrollment when student already completed section with 409', async () => {
      await createAdminUser();
      const adminToken = await getAccessToken('admin@university.edu');
      const { classSection } = await seedAcademicHierarchy();
      const student = await createStudentUser('student1@university.edu');

      const enrollRes = await request(app)
        .post('/api/academic/enrollments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ classId: classSection.id, studentId: student.id });
      const enrollmentId = enrollRes.body.data.id;

      // Complete the enrollment
      await request(app)
        .patch(`/api/academic/enrollments/${enrollmentId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: EnrollmentStatus.COMPLETED });

      // Attempt re-enroll
      const retryRes = await request(app)
        .post('/api/academic/enrollments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ classId: classSection.id, studentId: student.id });

      expect(retryRes.status).toBe(409);
      expect(retryRes.body.error.message).toMatch(/already completed/i);
    });
  });

  describe('PATCH /api/academic/enrollments/:id/status', () => {
    test('admin can complete an enrollment, decrement capacity, and set completedAt', async () => {
      await createAdminUser();
      const adminToken = await getAccessToken('admin@university.edu');
      const { classSection } = await seedAcademicHierarchy();
      const student = await createStudentUser('student1@university.edu');

      const enrollRes = await request(app)
        .post('/api/academic/enrollments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ classId: classSection.id, studentId: student.id });
      const enrollmentId = enrollRes.body.data.id;

      const completeRes = await request(app)
        .patch(`/api/academic/enrollments/${enrollmentId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: EnrollmentStatus.COMPLETED, reason: 'Term finished successfully' });

      expect(completeRes.status).toBe(200);
      expect(completeRes.body.data.status).toBe(EnrollmentStatus.COMPLETED);
      expect(completeRes.body.data.completedAt).toBeDefined();

      const classDoc = await ClassModel.findById(classSection.id);
      expect(classDoc?.enrolledCount).toBe(0);

      // Attempt redundant completion -> fails with 409
      const redundantRes = await request(app)
        .patch(`/api/academic/enrollments/${enrollmentId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: EnrollmentStatus.COMPLETED });
      expect(redundantRes.status).toBe(409);

      // Counter must not be decremented below 0
      const classDocAfter = await ClassModel.findById(classSection.id);
      expect(classDocAfter?.enrolledCount).toBe(0);
    });
  });

  describe('Concurrency & Race-Condition Safeguards', () => {
    test('concurrent seat competition: exactly one student gets last seat, other receives 409', async () => {
      await createAdminUser();
      const adminToken = await getAccessToken('admin@university.edu');
      const { classSection } = await seedAcademicHierarchy();

      classSection.capacity = 1;
      classSection.enrolledCount = 0;
      await classSection.save();

      const studentA = await createStudentUser('studentA@university.edu', 'Student A', 'FID-2026-000101');
      const studentB = await createStudentUser('studentB@university.edu', 'Student B', 'FID-2026-000102');

      const [resA, resB] = await Promise.all([
        request(app)
          .post('/api/academic/enrollments')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ classId: classSection.id, studentId: studentA.id }),
        request(app)
          .post('/api/academic/enrollments')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ classId: classSection.id, studentId: studentB.id }),
      ]);

      const statuses = [resA.status, resB.status].sort();
      expect(statuses).toEqual([201, 409]);

      const totalEnrolled = await EnrollmentModel.countDocuments({
        classId: classSection._id,
        status: EnrollmentStatus.ENROLLED,
      });
      expect(totalEnrolled).toBe(1);

      const classDoc = await ClassModel.findById(classSection.id);
      expect(classDoc?.enrolledCount).toBe(1);
    });

    test('concurrent re-enrollment: exactly one request reactivates withdrawn record, other receives 409', async () => {
      await createAdminUser();
      const adminToken = await getAccessToken('admin@university.edu');
      const { classSection } = await seedAcademicHierarchy();
      const student = await createStudentUser('studentR@university.edu', 'Student R', 'FID-2026-000201');

      const enrollRes = await request(app)
        .post('/api/academic/enrollments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ classId: classSection.id, studentId: student.id });
      expect(enrollRes.status).toBe(201);
      const enrollmentId = enrollRes.body.data.id;

      const withdrawRes = await request(app)
        .patch(`/api/academic/enrollments/${enrollmentId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: EnrollmentStatus.WITHDRAWN, reason: 'Temporary withdrawal' });
      expect(withdrawRes.status).toBe(200);

      let classDoc = await ClassModel.findById(classSection.id);
      expect(classDoc?.enrolledCount).toBe(0);

      const [reRes1, reRes2] = await Promise.all([
        request(app)
          .post('/api/academic/enrollments')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ classId: classSection.id, studentId: student.id }),
        request(app)
          .post('/api/academic/enrollments')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ classId: classSection.id, studentId: student.id }),
      ]);

      const statuses = [reRes1.status, reRes2.status].sort();
      expect(statuses).toEqual([201, 409]);

      const count = await EnrollmentModel.countDocuments({
        classId: classSection._id,
        studentId: student._id,
      });
      expect(count).toBe(1);

      classDoc = await ClassModel.findById(classSection.id);
      expect(classDoc?.enrolledCount).toBe(1);
    });

    test('concurrent status transitions: exactly one transition succeeds, other receives 409, capacity decrements once', async () => {
      await createAdminUser();
      const adminToken = await getAccessToken('admin@university.edu');
      const { classSection } = await seedAcademicHierarchy();
      const student = await createStudentUser('studentT@university.edu', 'Student T', 'FID-2026-000301');

      const enrollRes = await request(app)
        .post('/api/academic/enrollments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ classId: classSection.id, studentId: student.id });
      expect(enrollRes.status).toBe(201);
      const enrollmentId = enrollRes.body.data.id;

      let classDoc = await ClassModel.findById(classSection.id);
      expect(classDoc?.enrolledCount).toBe(1);

      const [transition1, transition2] = await Promise.all([
        request(app)
          .patch(`/api/academic/enrollments/${enrollmentId}/status`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ status: EnrollmentStatus.WITHDRAWN, reason: 'Concurrent withdrawal' }),
        request(app)
          .patch(`/api/academic/enrollments/${enrollmentId}/status`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ status: EnrollmentStatus.COMPLETED, reason: 'Concurrent completion' }),
      ]);

      const statuses = [transition1.status, transition2.status].sort();
      expect(statuses).toEqual([200, 409]);

      classDoc = await ClassModel.findById(classSection.id);
      expect(classDoc?.enrolledCount).toBe(0);

      const doc = await EnrollmentModel.findById(enrollmentId);
      expect([EnrollmentStatus.WITHDRAWN, EnrollmentStatus.COMPLETED]).toContain(doc?.status);
      expect(doc?.history).toHaveLength(2);
    });
  });

  describe('DELETE /api/academic/classes/:id (Class Deletion Guard)', () => {
    test('prevents deletion of class section with enrollment records', async () => {
      await createAdminUser();
      const adminToken = await getAccessToken('admin@university.edu');
      const { classSection } = await seedAcademicHierarchy();
      const student = await createStudentUser('student1@university.edu');

      // Enroll student
      await request(app)
        .post('/api/academic/enrollments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ classId: classSection.id, studentId: student.id });

      // Attempt to delete class
      const delRes = await request(app)
        .delete(`/api/academic/classes/${classSection.id}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(delRes.status).toBe(409);
      expect(delRes.body.error.message).toMatch(/existing enrollment records/i);

      // Class section still exists
      const sectionStillExists = await ClassModel.findById(classSection.id);
      expect(sectionStillExists).not.toBeNull();
    });

    test('allows deletion of class section without any enrollment history', async () => {
      await createAdminUser();
      const adminToken = await getAccessToken('admin@university.edu');
      const { classSection } = await seedAcademicHierarchy();

      const delRes = await request(app)
        .delete(`/api/academic/classes/${classSection.id}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(delRes.status).toBe(200);
      expect(delRes.body.success).toBe(true);

      const sectionGone = await ClassModel.findById(classSection.id);
      expect(sectionGone).toBeNull();
    });
  });

  describe('GET /api/academic/my-classes/:id/roster (Teacher Roster Isolation)', () => {
    test('assigned teacher can view roster for their class section', async () => {
      await createAdminUser();
      const adminToken = await getAccessToken('admin@university.edu');
      const { classSection, teacher } = await seedAcademicHierarchy();
      const student = await createStudentUser('student1@university.edu', 'Enrolled Student', 'FID-2026-000001');

      await request(app)
        .post('/api/academic/enrollments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ classId: classSection.id, studentId: student.id });

      const teacherToken = await getAccessToken(teacher.email);
      const rosterRes = await request(app)
        .get(`/api/academic/my-classes/${classSection.id}/roster`)
        .set('Authorization', `Bearer ${teacherToken}`);

      expect(rosterRes.status).toBe(200);
      expect(rosterRes.body.success).toBe(true);
      expect(rosterRes.body.data.items).toHaveLength(1);
      expect(rosterRes.body.data.items[0].student.name).toBe('Enrolled Student');
      expect(rosterRes.body.data.items[0].student.studentFid).toBe('FID-2026-000001');
    });

    test('teacher is rejected with 403 when attempting to view roster of another teacher section', async () => {
      const { classSection } = await seedAcademicHierarchy();
      await createTeacherUser('other.teacher@university.edu');
      const otherTeacherToken = await getAccessToken('other.teacher@university.edu');

      const res = await request(app)
        .get(`/api/academic/my-classes/${classSection.id}/roster`)
        .set('Authorization', `Bearer ${otherTeacherToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error.message).toMatch(/not authorized to view the roster/i);
    });

    test('roster returns minimal student profilePhoto url when present, omits when absent, and hides private metadata', async () => {
      await createAdminUser();
      const adminToken = await getAccessToken('admin@university.edu');
      const { classSection, teacher } = await seedAcademicHierarchy();
      const photoStudent = await createStudentUser('photo.student@university.edu', 'Photo Student', 'FID-2026-000101');
      const plainStudent = await createStudentUser('plain.student@university.edu', 'Plain Student', 'FID-2026-000102');

      await User.findByIdAndUpdate(photoStudent._id, {
        $set: {
          profilePhoto: {
            url: 'https://res.cloudinary.com/demo/image/upload/v2/exam-system/profile-photos/student/avatar.png',
            publicId: 'exam-system/profile-photos/student/private-public-id',
            format: 'png',
            sizeBytes: 18432,
            width: 512,
            height: 512,
            uploadedAt: new Date('2026-12-01T11:00:00.000Z'),
          },
        },
      });

      await request(app)
        .post('/api/academic/enrollments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ classId: classSection.id, studentId: photoStudent.id });

      await request(app)
        .post('/api/academic/enrollments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ classId: classSection.id, studentId: plainStudent.id });

      // Unauthenticated and student access remain rejected
      const unauthRes = await request(app).get(`/api/academic/my-classes/${classSection.id}/roster`);
      expect(unauthRes.status).toBe(401);

      const studentToken = await getAccessToken(photoStudent.email);
      const studentRes = await request(app)
        .get(`/api/academic/my-classes/${classSection.id}/roster`)
        .set('Authorization', `Bearer ${studentToken}`);
      expect(studentRes.status).toBe(403);

      // Assigned teacher receives minimal { url } for photoStudent and omits profilePhoto for plainStudent
      const teacherToken = await getAccessToken(teacher.email);
      const rosterRes = await request(app)
        .get(`/api/academic/my-classes/${classSection.id}/roster`)
        .set('Authorization', `Bearer ${teacherToken}`);

      expect(rosterRes.status).toBe(200);
      const items = rosterRes.body.data.items as Array<{
        student?: Record<string, unknown>;
      }>;
      expect(items).toHaveLength(2);

      const withPhoto = items.find((item) => item.student?.id === photoStudent.id)?.student;
      const withoutPhoto = items.find((item) => item.student?.id === plainStudent.id)?.student;

      expect(withPhoto?.profilePhoto).toEqual({
        url: 'https://res.cloudinary.com/demo/image/upload/v2/exam-system/profile-photos/student/avatar.png',
      });
      expect(Object.keys((withPhoto?.profilePhoto as Record<string, unknown>) ?? {})).toEqual(['url']);
      expect(JSON.stringify(rosterRes.body)).not.toContain('private-public-id');

      expect(withoutPhoto).toBeDefined();
      expect(withoutPhoto).not.toHaveProperty('profilePhoto');
    });
  });

  describe('GET /api/academic/my-enrollments (Student Self-Service Isolation)', () => {
    test('student receives only their own enrollments', async () => {
      await createAdminUser();
      const adminToken = await getAccessToken('admin@university.edu');
      const { classSection } = await seedAcademicHierarchy();
      const student1 = await createStudentUser('s1@university.edu', 'Student 1', 'FID-2026-000001');
      await createStudentUser('s2@university.edu', 'Student 2', 'FID-2026-000002');

      // Enroll student1
      await request(app)
        .post('/api/academic/enrollments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ classId: classSection.id, studentId: student1.id });

      // Student 1 requests their enrollments
      const s1Token = await getAccessToken('s1@university.edu');
      const s1Res = await request(app)
        .get('/api/academic/my-enrollments')
        .set('Authorization', `Bearer ${s1Token}`);

      expect(s1Res.status).toBe(200);
      expect(s1Res.body.data.items).toHaveLength(1);
      expect(s1Res.body.data.items[0].class.sectionCode).toBe('SEC-A');
      expect(s1Res.body.data.items[0].class.courseCode).toBe('CS101');

      // Student 2 requests their enrollments -> receives empty list
      const s2Token = await getAccessToken('s2@university.edu');
      const s2Res = await request(app)
        .get('/api/academic/my-enrollments')
        .set('Authorization', `Bearer ${s2Token}`);

      expect(s2Res.status).toBe(200);
      expect(s2Res.body.data.items).toHaveLength(0);
    });
  });

  describe('GET /api/users/students/eligible', () => {
    test('admin can retrieve approved active students with FIDs', async () => {
      await createAdminUser();
      const adminToken = await getAccessToken('admin@university.edu');

      await createStudentUser('active1@university.edu', 'Alpha Student', 'FID-2026-000001');
      await createStudentUser('active2@university.edu', 'Beta Student', 'FID-2026-000002');
      await createStudentUser(
        'pending@university.edu',
        'Pending Student',
        undefined,
        ApplicationStatus.PENDING,
      );

      const res = await request(app)
        .get('/api/users/students/eligible')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.items).toHaveLength(2);
      expect(res.body.data.items.map((i: { name: string }) => i.name)).toEqual(['Alpha Student', 'Beta Student']);

      // Test search filter
      const searchRes = await request(app)
        .get('/api/users/students/eligible?search=Beta')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(searchRes.status).toBe(200);
      expect(searchRes.body.data.items).toHaveLength(1);
      expect(searchRes.body.data.items[0].name).toBe('Beta Student');
    });
  });
});

