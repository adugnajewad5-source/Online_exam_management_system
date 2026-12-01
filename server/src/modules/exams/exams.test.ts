import type { Express } from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import {
  AcademicStatus,
  ApplicationStatus,
  EnrollmentStatus,
  ExamStatus,
  ExamType,
  MAX_BATCH_SAVE_ANSWERS,
  QuestionDifficulty,
  QuestionType,
  SessionStatus,
  ShowCorrectAnswers,
  SubmissionType,
  UserRole,
  UserStatus,
  QuestionBankItemStatus,
} from '@exam-system/shared';

let memory: MongoMemoryReplSet | undefined;
let app: Express;
let User: typeof import('../auth/user.model').User;
let AuthSession: typeof import('../auth/session.model').AuthSession;
let AcademicTerm: typeof import('../academic/academicTerm.model').AcademicTerm;
let Course: typeof import('../academic/course.model').Course;
let ClassModel: typeof import('../academic/class.model').Class;
let EnrollmentModel: typeof import('../academic/enrollment.model').Enrollment;
let ExamModel: typeof import('./exam.model').Exam;
let QuestionModel: typeof import('./question.model').Question;
let ExamSessionModel: typeof import('./examSession.model').ExamSession;
let QuestionBankItemModel: typeof import('../questionBank/questionBank.model').QuestionBankItem;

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

async function createTeacherUser(email = 'teacher@university.edu', name = 'Teacher User', password = 'Password123!@#') {
  const bcrypt = await import('bcryptjs');
  return User.create({
    name,
    email,
    passwordHash: await bcrypt.hash(password, 4),
    role: UserRole.TEACHER,
    status: UserStatus.ACTIVE,
  });
}

let studentFidCounter = 100;

async function createStudentUser(
  email = 'student@university.edu',
  name = 'Student User',
  password = 'Password123!@#',
) {
  const bcrypt = await import('bcryptjs');
  return User.create({
    name,
    email,
    passwordHash: await bcrypt.hash(password, 4),
    role: UserRole.STUDENT,
    status: UserStatus.ACTIVE,
    applicationStatus: ApplicationStatus.APPROVED,
    studentFid: `FID-2026-${String(studentFidCounter++).padStart(6, '0')}`,
  });
}

async function getAccessToken(email: string): Promise<string> {
  const { randomUUID } = await import('crypto');
  const user = await User.findOne({ email });
  if (!user) {
    throw new Error(`User not found for email: ${email}`);
  }
  const session = await AuthSession.create({
    userId: user._id,
    refreshTokenHash: randomUUID(),
    userAgent: 'test-agent',
    ipAddress: '127.0.0.1',
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
  });
  return jwt.sign(
    {
      sub: user._id.toString(),
      role: user.role,
      tokenVersion: user.tokenVersion,
      sid: session._id.toString(),
    },
    process.env.JWT_SECRET || 'exam-backend-test-secret-never-used-in-production',
    { expiresIn: '15m' },
  );
}

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'exam-backend-test-secret-never-used-in-production';
  process.env.JWT_ACCESS_EXPIRES = '15m';
  process.env.JWT_REFRESH_EXPIRES = '7d';
  process.env.UNIVERSITY_EMAIL_DOMAIN = 'university.edu';
  process.env.INITIAL_ADMIN_EMAIL_EXCEPTION = 'adugna5@gmail.com';

  memory = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  process.env.MONGODB_URI = memory.getUri('exams_test');
  if (!process.env.MONGODB_URI.includes('127.0.0.1') && !process.env.MONGODB_URI.includes('localhost')) {
    throw new Error('Refusing to run tests without local memory database URI');
  }

  const database = await import('../../config/database');
  const application = await import('../../app');
  ({ User } = await import('../auth/user.model'));
  ({ AuthSession } = await import('../auth/session.model'));
  ({ AcademicTerm } = await import('../academic/academicTerm.model'));
  ({ Course } = await import('../academic/course.model'));
  ({ Class: ClassModel } = await import('../academic/class.model'));
  ({ Enrollment: EnrollmentModel } = await import('../academic/enrollment.model'));
  ({ Exam: ExamModel } = await import('./exam.model'));
  ({ Question: QuestionModel } = await import('./question.model'));
  ({ ExamSession: ExamSessionModel } = await import('./examSession.model'));
  ({ QuestionBankItem: QuestionBankItemModel } = await import('../questionBank/questionBank.model'));

  app = application.default;
  await database.connectDatabase(process.env.MONGODB_URI);
  await Promise.all([
    User.init(),
    AuthSession.init(),
    AcademicTerm.init(),
    Course.init(),
    ClassModel.init(),
    EnrollmentModel.init(),
    ExamModel.init(),
    QuestionModel.init(),
    ExamSessionModel.init(),
    QuestionBankItemModel.init(),
  ]);
}, 120000);

afterEach(async () => {
  studentFidCounter = 100;
  if (mongoose.connection.readyState === 1) {
    await Promise.all(
      Object.values(mongoose.connection.collections).map((collection) => collection.deleteMany({})),
    );
  }
});

afterAll(async () => {
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  if (memory) await memory.stop();
});

describe('Stage 3E.1 Examination Management Backend Foundations', () => {
  async function seedAcademicHierarchy() {
    const activeTerm = await AcademicTerm.create({
      code: 'FALL2026',
      name: 'Fall Semester 2026',
      startDate: new Date('2026-09-01'),
      endDate: new Date('2026-12-31'),
      status: AcademicStatus.ACTIVE,
    });

    const archivedTerm = await AcademicTerm.create({
      code: 'SUMMER2025',
      name: 'Summer Session 2025',
      startDate: new Date('2025-06-01'),
      endDate: new Date('2025-08-31'),
      status: AcademicStatus.ARCHIVED,
    });

    const course = await Course.create({
      code: 'CSE-101',
      title: 'Introduction to Computer Science',
      credits: 3,
      department: 'Computer Science',
      status: AcademicStatus.ACTIVE,
    });

    const teacher1 = await createTeacherUser('teacher1@university.edu', 'Teacher One');
    const teacher2 = await createTeacherUser('teacher2@university.edu', 'Teacher Two');
    const student1 = await createStudentUser('student1@university.edu', 'Student One');
    const student2 = await createStudentUser('student2@university.edu', 'Student Two');
    const studentWithdrawn = await createStudentUser('student3@university.edu', 'Student Three');
    const admin = await createAdminUser('admin@university.edu');

    const classSection1 = await ClassModel.create({
      courseId: course._id,
      termId: activeTerm._id,
      sectionCode: 'SEC-A',
      teacherId: teacher1._id,
      capacity: 30,
      enrolledCount: 2,
      status: AcademicStatus.ACTIVE,
    });

    const classSection2 = await ClassModel.create({
      courseId: course._id,
      termId: activeTerm._id,
      sectionCode: 'SEC-B',
      teacherId: teacher2._id,
      capacity: 30,
      enrolledCount: 0,
      status: AcademicStatus.ACTIVE,
    });

    const classArchived = await ClassModel.create({
      courseId: course._id,
      termId: archivedTerm._id,
      sectionCode: 'SEC-C',
      teacherId: teacher1._id,
      capacity: 30,
      enrolledCount: 0,
      status: AcademicStatus.ACTIVE,
    });

    // Enrolled student in classSection1
    await EnrollmentModel.create({
      classId: classSection1._id,
      studentId: student1._id,
      status: EnrollmentStatus.ENROLLED,
      enrolledAt: new Date(),
    });

    // Withdrawn student in classSection1
    await EnrollmentModel.create({
      classId: classSection1._id,
      studentId: studentWithdrawn._id,
      status: EnrollmentStatus.WITHDRAWN,
      enrolledAt: new Date(),
      withdrawnAt: new Date(),
    });

    const teacher1Token = await getAccessToken('teacher1@university.edu');
    const teacher2Token = await getAccessToken('teacher2@university.edu');
    const student1Token = await getAccessToken('student1@university.edu');
    const student2Token = await getAccessToken('student2@university.edu');
    const studentWithdrawnToken = await getAccessToken('student3@university.edu');
    const adminToken = await getAccessToken('admin@university.edu');

    return {
      activeTerm,
      archivedTerm,
      course,
      teacher1,
      teacher2,
      student1,
      student2,
      studentWithdrawn,
      admin,
      classSection1,
      classSection2,
      classArchived,
      teacher1Token,
      teacher2Token,
      student1Token,
      student2Token,
      studentWithdrawnToken,
      adminToken,
    };
  }

  describe('1. Exam Creation & Ownership Enforcement (POST /api/exams)', () => {
    it('allows assigned teacher to create a draft exam copying courseId and termId from the section', async () => {
      const data = await seedAcademicHierarchy();
      const from = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const to = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();

      const res = await request(app)
        .post('/api/exams')
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          classId: data.classSection1._id.toString(),
          title: 'Midterm Examination 2026',
          description: 'Covers Chapters 1-5',
          instructions: 'No calculators allowed',
          type: ExamType.MIDTERM,
          durationMinutes: 60,
          passingMarks: 50,
          availableFrom: from,
          availableTo: to,
          showCorrectAnswers: ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED,
          shuffleQuestions: true,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toMatchObject({
        title: 'Midterm Examination 2026',
        type: ExamType.MIDTERM,
        status: ExamStatus.DRAFT,
        durationMinutes: 60,
        totalMarks: 0,
        passingMarks: 50,
        shuffleQuestions: true,
      });

      // Verify courseId and termId were copied directly from class section
      expect(res.body.data.courseId).toBe(data.course._id.toString());
      expect(res.body.data.termId).toBe(data.activeTerm._id.toString());
      expect(res.body.data.teacherId).toBe(data.teacher1._id.toString());
    });

    it('rejects exam creation by a teacher not assigned to the class section (403 Forbidden)', async () => {
      const data = await seedAcademicHierarchy();
      const from = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const to = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();

      const res = await request(app)
        .post('/api/exams')
        .set('Authorization', `Bearer ${data.teacher2Token}`) // teacher2 is assigned to section B, not section A
        .send({
          classId: data.classSection1._id.toString(),
          title: 'Unauthorized Midterm',
          type: ExamType.MIDTERM,
          durationMinutes: 60,
          availableFrom: from,
          availableTo: to,
        });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('rejects exam creation for a section in an archived academic term (422 Unprocessable)', async () => {
      const data = await seedAcademicHierarchy();
      const from = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const to = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();

      const res = await request(app)
        .post('/api/exams')
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          classId: data.classArchived._id.toString(),
          title: 'Archived Term Exam',
          type: ExamType.FINAL,
          durationMinutes: 90,
          availableFrom: from,
          availableTo: to,
        });

      expect(res.status).toBe(422);
      expect(res.body.error.message).toMatch(/archived academic term/i);
    });

    it('rejects exam creation by a student (403 Forbidden)', async () => {
      const data = await seedAcademicHierarchy();
      const from = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const to = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();

      const res = await request(app)
        .post('/api/exams')
        .set('Authorization', `Bearer ${data.student1Token}`)
        .send({
          classId: data.classSection1._id.toString(),
          title: 'Student Attempted Exam',
          type: ExamType.QUIZ,
          durationMinutes: 30,
          availableFrom: from,
          availableTo: to,
        });

      expect(res.status).toBe(403);
    });

    it('rejects exam creation with availableTo before availableFrom (422 Unprocessable)', async () => {
      const data = await seedAcademicHierarchy();
      const from = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();
      const to = new Date(Date.now() + 60 * 60 * 1000).toISOString(); // before 'from'

      const res = await request(app)
        .post('/api/exams')
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          classId: data.classSection1._id.toString(),
          title: 'Invalid Date Exam',
          type: ExamType.QUIZ,
          durationMinutes: 30,
          availableFrom: from,
          availableTo: to,
        });

      expect(res.status).toBe(422);
    });
  });

  describe('2. Teacher Exam Listing & Details (GET /api/exams/my-assigned & GET /api/exams/:id)', () => {
    it('returns assigned exams for the teacher and allows filtering', async () => {
      const data = await seedAcademicHierarchy();
      const from = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const to = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();

      // Create exam for teacher 1
      await request(app)
        .post('/api/exams')
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          classId: data.classSection1._id.toString(),
          title: 'Exam 1',
          type: ExamType.QUIZ,
          durationMinutes: 30,
          availableFrom: from,
          availableTo: to,
        });

      // Teacher 1 gets their exams
      const res1 = await request(app)
        .get('/api/exams/my-assigned')
        .set('Authorization', `Bearer ${data.teacher1Token}`);

      expect(res1.status).toBe(200);
      expect(res1.body.data.items).toHaveLength(1);
      expect(res1.body.data.items[0].title).toBe('Exam 1');

      // Teacher 2 gets their exams (should be empty)
      const res2 = await request(app)
        .get('/api/exams/my-assigned')
        .set('Authorization', `Bearer ${data.teacher2Token}`);

      expect(res2.status).toBe(200);
      expect(res2.body.data.items).toHaveLength(0);
    });

    it('allows exam owner or admin to view full exam details with questions, but forbids other teachers', async () => {
      const data = await seedAcademicHierarchy();
      const from = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const to = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();

      const created = await request(app)
        .post('/api/exams')
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          classId: data.classSection1._id.toString(),
          title: 'Exam with Questions',
          type: ExamType.QUIZ,
          durationMinutes: 30,
          availableFrom: from,
          availableTo: to,
        });

      const examId = created.body.data.id;

      // Add a question
      await request(app)
        .post(`/api/exams/${examId}/questions`)
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          type: QuestionType.TRUE_FALSE,
          prompt: 'Is TypeScript a superset of JavaScript?',
          correctAnswer: true,
          points: 5,
          difficulty: QuestionDifficulty.EASY,
        });

      // Teacher 1 (owner) can retrieve details with questions
      const resOwner = await request(app)
        .get(`/api/exams/${examId}`)
        .set('Authorization', `Bearer ${data.teacher1Token}`);

      expect(resOwner.status).toBe(200);
      expect(resOwner.body.data.id).toBe(examId);
      expect(resOwner.body.data.questions).toHaveLength(1);
      expect(resOwner.body.data.questions[0].prompt).toBe('Is TypeScript a superset of JavaScript?');

      // Admin can also view details
      const resAdmin = await request(app)
        .get(`/api/exams/${examId}`)
        .set('Authorization', `Bearer ${data.adminToken}`);

      expect(resAdmin.status).toBe(200);

      // Teacher 2 is forbidden
      const resOtherTeacher = await request(app)
        .get(`/api/exams/${examId}`)
        .set('Authorization', `Bearer ${data.teacher2Token}`);

      expect(resOtherTeacher.status).toBe(403);
    });
  });

  describe('3. Question Validation, Management & Marks Recalculation', () => {
    it('validates MCQ Single question options and correctAnswer existence', async () => {
      const data = await seedAcademicHierarchy();
      const from = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const to = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();

      const created = await request(app)
        .post('/api/exams')
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          classId: data.classSection1._id.toString(),
          title: 'Question Validation Test',
          type: ExamType.QUIZ,
          durationMinutes: 30,
          availableFrom: from,
          availableTo: to,
        });

      const examId = created.body.data.id;

      // Fails with fewer than 2 options
      const failOptions = await request(app)
        .post(`/api/exams/${examId}/questions`)
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          type: QuestionType.MCQ_SINGLE,
          prompt: 'What is 2+2?',
          options: [{ id: 'opt1', text: '4' }],
          correctAnswer: 'opt1',
          points: 5,
        });

      expect(failOptions.status).toBe(422);

      // Fails when correctAnswer does not match any option id
      const failCorrect = await request(app)
        .post(`/api/exams/${examId}/questions`)
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          type: QuestionType.MCQ_SINGLE,
          prompt: 'What is 2+2?',
          options: [
            { id: 'opt1', text: '4' },
            { id: 'opt2', text: '5' },
          ],
          correctAnswer: 'opt999', // Non-existent
          points: 5,
        });

      expect(failCorrect.status).toBe(422);

      // Succeeds with valid MCQ Single
      const passMCQ = await request(app)
        .post(`/api/exams/${examId}/questions`)
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          type: QuestionType.MCQ_SINGLE,
          prompt: 'What is 2+2?',
          options: [
            { id: 'opt1', text: '4' },
            { id: 'opt2', text: '5' },
          ],
          correctAnswer: 'opt1',
          points: 10,
        });

      expect(passMCQ.status).toBe(201);
      expect(passMCQ.body.data.points).toBe(10);

      // Verify Exam document totalMarks is updated atomically
      const examDoc = await ExamModel.findById(examId);
      expect(examDoc?.totalMarks).toBe(10);
    });

    it('validates MCQ Multi, True/False, Short Answer, and Essay question types', async () => {
      const data = await seedAcademicHierarchy();
      const from = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const to = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();

      const created = await request(app)
        .post('/api/exams')
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          classId: data.classSection1._id.toString(),
          title: 'Multiple Question Types',
          type: ExamType.QUIZ,
          durationMinutes: 30,
          availableFrom: from,
          availableTo: to,
        });

      const examId = created.body.data.id;

      // MCQ Multi
      const mcqMulti = await request(app)
        .post(`/api/exams/${examId}/questions`)
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          type: QuestionType.MCQ_MULTI,
          prompt: 'Select even numbers',
          options: [
            { id: '1', text: 'One' },
            { id: '2', text: 'Two' },
            { id: '4', text: 'Four' },
          ],
          correctAnswer: ['2', '4'],
          points: 10,
        });
      expect(mcqMulti.status).toBe(201);

      // True/False
      const tf = await request(app)
        .post(`/api/exams/${examId}/questions`)
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          type: QuestionType.TRUE_FALSE,
          prompt: 'The sky is blue',
          correctAnswer: true,
          points: 5,
        });
      expect(tf.status).toBe(201);

      // Short Answer
      const sa = await request(app)
        .post(`/api/exams/${examId}/questions`)
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          type: QuestionType.SHORT_ANSWER,
          prompt: 'What does CPU stand for?',
          correctAnswer: 'Central Processing Unit',
          points: 5,
        });
      expect(sa.status).toBe(201);

      // Essay
      const essay = await request(app)
        .post(`/api/exams/${examId}/questions`)
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          type: QuestionType.ESSAY,
          prompt: 'Describe the differences between relational and non-relational databases.',
          correctAnswer: 'Rubric: Mention ACID, schema structure, scalability, and common use cases.',
          points: 20,
        });
      expect(essay.status).toBe(201);

      // Total marks should be 10 + 5 + 5 + 20 = 40
      const examDoc = await ExamModel.findById(examId);
      expect(examDoc?.totalMarks).toBe(40);
    });

    it('correctly recalculates totalMarks when editing question points or deleting questions', async () => {
      const data = await seedAcademicHierarchy();
      const from = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const to = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();

      const created = await request(app)
        .post('/api/exams')
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          classId: data.classSection1._id.toString(),
          title: 'Marks Recalculation Test',
          type: ExamType.QUIZ,
          durationMinutes: 30,
          availableFrom: from,
          availableTo: to,
        });

      const examId = created.body.data.id;

      // Add Q1 (10 pts)
      const q1Res = await request(app)
        .post(`/api/exams/${examId}/questions`)
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          type: QuestionType.TRUE_FALSE,
          prompt: 'Q1',
          correctAnswer: true,
          points: 10,
        });
      const q1Id = q1Res.body.data.id;

      // Add Q2 (15 pts)
      const q2Res = await request(app)
        .post(`/api/exams/${examId}/questions`)
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          type: QuestionType.TRUE_FALSE,
          prompt: 'Q2',
          correctAnswer: false,
          points: 15,
        });
      const q2Id = q2Res.body.data.id;

      let exam = await ExamModel.findById(examId);
      expect(exam?.totalMarks).toBe(25);

      // Edit Q1 from 10 to 20 pts
      const patchRes = await request(app)
        .patch(`/api/exams/${examId}/questions/${q1Id}`)
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({ points: 20 });

      expect(patchRes.status).toBe(200);
      expect(patchRes.body.data.points).toBe(20);

      exam = await ExamModel.findById(examId);
      expect(exam?.totalMarks).toBe(35);

      // Delete Q2 (15 pts)
      const deleteRes = await request(app)
        .delete(`/api/exams/${examId}/questions/${q2Id}`)
        .set('Authorization', `Bearer ${data.teacher1Token}`);

      expect(deleteRes.status).toBe(200);

      exam = await ExamModel.findById(examId);
      expect(exam?.totalMarks).toBe(20);
    });

    it('rejects changing options without updating correctAnswer when the old answer becomes invalid (400 Bad Request)', async () => {
      const data = await seedAcademicHierarchy();
      const from = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const to = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();

      const created = await request(app)
        .post('/api/exams')
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          classId: data.classSection1._id.toString(),
          title: 'Patch Question Validation Exam',
          type: ExamType.QUIZ,
          durationMinutes: 30,
          availableFrom: from,
          availableTo: to,
        });

      const examId = created.body.data.id;

      // Create an MCQ single question with options A and B, correctAnswer = 'opt-a'
      const qRes = await request(app)
        .post(`/api/exams/${examId}/questions`)
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          type: QuestionType.MCQ_SINGLE,
          prompt: 'Which option is correct?',
          options: [
            { id: 'opt-a', text: 'Option Alpha' },
            { id: 'opt-b', text: 'Option Beta' },
          ],
          correctAnswer: 'opt-a',
          points: 10,
        });
      expect(qRes.status).toBe(201);
      const questionId = qRes.body.data.id;

      // Attempt to patch options to C and D WITHOUT updating correctAnswer (old answer 'opt-a' becomes invalid)
      const patchRes = await request(app)
        .patch(`/api/exams/${examId}/questions/${questionId}`)
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          options: [
            { id: 'opt-c', text: 'Option Charlie' },
            { id: 'opt-d', text: 'Option Delta' },
          ],
        });

      expect([400, 422]).toContain(patchRes.status);
      expect(JSON.stringify(patchRes.body)).toMatch(/valid option ID/i);

      // Verify no changes were committed to database
      const dbQuestion = await QuestionModel.findById(questionId);
      expect(dbQuestion?.options).toHaveLength(2);
      expect(dbQuestion?.options?.[0]?.id).toBe('opt-a');
      expect(dbQuestion?.correctAnswer).toBe('opt-a');

      const dbExam = await ExamModel.findById(examId);
      expect(dbExam?.totalMarks).toBe(10);
    });

    it('rejects providing an invalid correctAnswer after changing options (400 Bad Request)', async () => {
      const data = await seedAcademicHierarchy();
      const from = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const to = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();

      const created = await request(app)
        .post('/api/exams')
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          classId: data.classSection1._id.toString(),
          title: 'Patch Question Validation Exam 2',
          type: ExamType.QUIZ,
          durationMinutes: 30,
          availableFrom: from,
          availableTo: to,
        });

      const examId = created.body.data.id;

      const qRes = await request(app)
        .post(`/api/exams/${examId}/questions`)
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          type: QuestionType.MCQ_SINGLE,
          prompt: 'Choose one',
          options: [
            { id: 'opt-1', text: 'First' },
            { id: 'opt-2', text: 'Second' },
          ],
          correctAnswer: 'opt-1',
          points: 5,
        });
      const questionId = qRes.body.data.id;

      // Send new options AND an invalid correctAnswer that does not match any of the new option IDs
      const patchRes = await request(app)
        .patch(`/api/exams/${examId}/questions/${questionId}`)
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          options: [
            { id: 'opt-x', text: 'X' },
            { id: 'opt-y', text: 'Y' },
          ],
          correctAnswer: 'opt-nonexistent',
        });

      expect([400, 422]).toContain(patchRes.status);
      expect(JSON.stringify(patchRes.body)).toMatch(/valid option ID/i);

      // Verify database unchanged
      const dbQuestion = await QuestionModel.findById(questionId);
      expect(dbQuestion?.options?.[0]?.id).toBe('opt-1');
      expect(dbQuestion?.correctAnswer).toBe('opt-1');
    });

    it('clears incompatible old options when changing an MCQ question to a non-MCQ type (e.g. True/False)', async () => {
      const data = await seedAcademicHierarchy();
      const from = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const to = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();

      const created = await request(app)
        .post('/api/exams')
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          classId: data.classSection1._id.toString(),
          title: 'MCQ to Non-MCQ Exam',
          type: ExamType.QUIZ,
          durationMinutes: 30,
          availableFrom: from,
          availableTo: to,
        });

      const examId = created.body.data.id;

      const qRes = await request(app)
        .post(`/api/exams/${examId}/questions`)
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          type: QuestionType.MCQ_SINGLE,
          prompt: 'Is water wet?',
          options: [
            { id: 'opt-yes', text: 'Yes' },
            { id: 'opt-no', text: 'No' },
          ],
          correctAnswer: 'opt-yes',
          points: 5,
        });
      const questionId = qRes.body.data.id;

      // Changing type to TRUE_FALSE without boolean correctAnswer must fail with 400
      const invalidTypeRes = await request(app)
        .patch(`/api/exams/${examId}/questions/${questionId}`)
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          type: QuestionType.TRUE_FALSE,
        });
      expect([400, 422]).toContain(invalidTypeRes.status);
      expect(JSON.stringify(invalidTypeRes.body)).toMatch(/boolean/i);

      // Now successfully change type to TRUE_FALSE with boolean correctAnswer
      const patchRes = await request(app)
        .patch(`/api/exams/${examId}/questions/${questionId}`)
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          type: QuestionType.TRUE_FALSE,
          prompt: 'Water is wet.',
          correctAnswer: true,
        });

      expect(patchRes.status).toBe(200);
      expect(patchRes.body.data.type).toBe(QuestionType.TRUE_FALSE);
      expect(patchRes.body.data.options).toBeUndefined();

      // Verify directly from Mongoose document that options is cleared
      const dbQuestion = await QuestionModel.findById(questionId);
      expect(dbQuestion?.type).toBe(QuestionType.TRUE_FALSE);
      expect(dbQuestion?.correctAnswer).toBe(true);
      expect(dbQuestion?.options).toBeUndefined();
    });

    it('successfully updates a question with a valid complete set of fields and updates totalMarks', async () => {
      const data = await seedAcademicHierarchy();
      const from = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const to = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();

      const created = await request(app)
        .post('/api/exams')
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          classId: data.classSection1._id.toString(),
          title: 'Complete Question Update Exam',
          type: ExamType.QUIZ,
          durationMinutes: 30,
          availableFrom: from,
          availableTo: to,
        });

      const examId = created.body.data.id;

      const qRes = await request(app)
        .post(`/api/exams/${examId}/questions`)
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          type: QuestionType.MCQ_SINGLE,
          prompt: 'Initial question',
          options: [
            { id: '1', text: 'Old 1' },
            { id: '2', text: 'Old 2' },
          ],
          correctAnswer: '1',
          points: 10,
        });
      const questionId = qRes.body.data.id;

      let exam = await ExamModel.findById(examId);
      expect(exam?.totalMarks).toBe(10);

      // Send a complete update with all fields
      const patchRes = await request(app)
        .patch(`/api/exams/${examId}/questions/${questionId}`)
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          order: 1,
          type: QuestionType.MCQ_SINGLE,
          prompt: 'Updated prompt: What is the speed of light?',
          options: [
            { id: 'opt-1', text: '300,000 km/s' },
            { id: 'opt-2', text: '150,000 km/s' },
            { id: 'opt-3', text: 'Infinite' },
          ],
          correctAnswer: 'opt-1',
          explanation: 'Light travels at roughly 300,000 km/s in vacuum.',
          points: 25,
          difficulty: QuestionDifficulty.HARD,
        });

      expect(patchRes.status).toBe(200);
      expect(patchRes.body.data.prompt).toBe('Updated prompt: What is the speed of light?');
      expect(patchRes.body.data.points).toBe(25);
      expect(patchRes.body.data.difficulty).toBe(QuestionDifficulty.HARD);
      expect(patchRes.body.data.correctAnswer).toBe('opt-1');
      expect(patchRes.body.data.options).toHaveLength(3);

      // Verify database state
      const dbQuestion = await QuestionModel.findById(questionId);
      expect(dbQuestion?.prompt).toBe('Updated prompt: What is the speed of light?');
      expect(dbQuestion?.points).toBe(25);
      expect(dbQuestion?.difficulty).toBe(QuestionDifficulty.HARD);
      expect(dbQuestion?.explanation).toBe('Light travels at roughly 300,000 km/s in vacuum.');

      // Verify total marks incremented by delta (25 - 10 = +15 -> 25)
      exam = await ExamModel.findById(examId);
      expect(exam?.totalMarks).toBe(25);
    });
  });

  describe('4. Scheduling State Transitions (PATCH /api/exams/:id/schedule)', () => {
    it('blocks scheduling an exam with zero questions (422 Unprocessable)', async () => {
      const data = await seedAcademicHierarchy();
      const from = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const to = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();

      const created = await request(app)
        .post('/api/exams')
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          classId: data.classSection1._id.toString(),
          title: 'Empty Exam',
          type: ExamType.QUIZ,
          durationMinutes: 30,
          availableFrom: from,
          availableTo: to,
        });

      const examId = created.body.data.id;

      const scheduleRes = await request(app)
        .patch(`/api/exams/${examId}/schedule`)
        .set('Authorization', `Bearer ${data.teacher1Token}`);

      expect(scheduleRes.status).toBe(422);
      expect(scheduleRes.body.error.message).toMatch(/without questions/i);
    });

    it('succeeds in scheduling an exam with questions and prevents question mutations once scheduled', async () => {
      const data = await seedAcademicHierarchy();
      const from = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const to = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();

      const created = await request(app)
        .post('/api/exams')
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          classId: data.classSection1._id.toString(),
          title: 'Schedulable Exam',
          type: ExamType.QUIZ,
          durationMinutes: 30,
          availableFrom: from,
          availableTo: to,
        });

      const examId = created.body.data.id;

      // Add a question
      await request(app)
        .post(`/api/exams/${examId}/questions`)
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          type: QuestionType.TRUE_FALSE,
          prompt: 'Sample Question',
          correctAnswer: true,
          points: 10,
        });

      // Schedule the exam
      const scheduleRes = await request(app)
        .patch(`/api/exams/${examId}/schedule`)
        .set('Authorization', `Bearer ${data.teacher1Token}`);

      expect(scheduleRes.status).toBe(200);
      expect(scheduleRes.body.data.status).toBe(ExamStatus.SCHEDULED);

      // Verify adding questions is now locked (409 Conflict)
      const addQuestionRes = await request(app)
        .post(`/api/exams/${examId}/questions`)
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          type: QuestionType.TRUE_FALSE,
          prompt: 'Post-schedule Question',
          correctAnswer: false,
          points: 5,
        });

      expect(addQuestionRes.status).toBe(409);
      expect(addQuestionRes.body.error.message).toMatch(/only draft examinations/i);

      // Scheduling again is also rejected (409 Conflict)
      const reschedRes = await request(app)
        .patch(`/api/exams/${examId}/schedule`)
        .set('Authorization', `Bearer ${data.teacher1Token}`);

      expect(reschedRes.status).toBe(409);
    });
  });

  describe('5. Student Examination Sitting & Data Seclusion (POST /api/exams/:id/start-session)', () => {
    it('enforces student enrollment, rejects unenrolled and withdrawn students (403 Forbidden)', async () => {
      const data = await seedAcademicHierarchy();
      // Set availability to active right now
      const from = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      const to = new Date(Date.now() + 60 * 60 * 1000).toISOString();

      const created = await request(app)
        .post('/api/exams')
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          classId: data.classSection1._id.toString(),
          title: 'Enrollment Sitting Check',
          type: ExamType.QUIZ,
          durationMinutes: 30,
          availableFrom: from,
          availableTo: to,
        });

      const examId = created.body.data.id;

      await request(app)
        .post(`/api/exams/${examId}/questions`)
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          type: QuestionType.TRUE_FALSE,
          prompt: 'Live question',
          correctAnswer: true,
          points: 10,
        });

      // Schedule it
      await request(app)
        .patch(`/api/exams/${examId}/schedule`)
        .set('Authorization', `Bearer ${data.teacher1Token}`);

      // 1. Unenrolled student (student 2) attempts to start
      const unenrolledRes = await request(app)
        .post(`/api/exams/${examId}/start-session`)
        .set('Authorization', `Bearer ${data.student2Token}`);

      expect(unenrolledRes.status).toBe(403);
      expect(unenrolledRes.body.error.message).toMatch(/not actively enrolled/i);

      // 2. Withdrawn student (student 3) attempts to start
      const withdrawnRes = await request(app)
        .post(`/api/exams/${examId}/start-session`)
        .set('Authorization', `Bearer ${data.studentWithdrawnToken}`);

      expect(withdrawnRes.status).toBe(403);
      expect(withdrawnRes.body.error.message).toMatch(/not actively enrolled/i);
    });

    it('starts an active sitting and NEVER exposes correctAnswer or explanation to the student', async () => {
      const data = await seedAcademicHierarchy();
      const from = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      const to = new Date(Date.now() + 60 * 60 * 1000).toISOString();

      const created = await request(app)
        .post('/api/exams')
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          classId: data.classSection1._id.toString(),
          title: 'Secure Live Exam',
          type: ExamType.QUIZ,
          durationMinutes: 45,
          availableFrom: from,
          availableTo: to,
        });

      const examId = created.body.data.id;

      // Add a question with sensitive correct answer and private teacher explanation
      await request(app)
        .post(`/api/exams/${examId}/questions`)
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          type: QuestionType.MCQ_SINGLE,
          prompt: 'What is the speed of light in vacuum?',
          options: [
            { id: 'a', text: '300,000 km/s' },
            { id: 'b', text: '150,000 km/s' },
          ],
          correctAnswer: 'a',
          explanation: 'Strictly 299,792 km/s rounded to 300,000 km/s.',
          points: 10,
        });

      // Schedule it
      await request(app)
        .patch(`/api/exams/${examId}/schedule`)
        .set('Authorization', `Bearer ${data.teacher1Token}`);

      // Student 1 starts session
      const startRes = await request(app)
        .post(`/api/exams/${examId}/start-session`)
        .set('Authorization', `Bearer ${data.student1Token}`);

      expect(startRes.status).toBe(201);
      expect(startRes.body.success).toBe(true);
      expect(startRes.body.data.session.status).toBe(SessionStatus.ACTIVE);

      // Verify timing calculation: expiresAt is calculated
      expect(startRes.body.data.session.expiresAt).toBeDefined();

      // CRITICAL SECURITY ASSERTION: Correct answers and explanations are stripped!
      const questions = startRes.body.data.questions;
      expect(questions).toHaveLength(1);
      expect(questions[0].prompt).toBe('What is the speed of light in vacuum?');
      expect(questions[0].correctAnswer).toBeUndefined();
      expect(questions[0].explanation).toBeUndefined();
      expect((questions[0] as Record<string, unknown>)['correctAnswer']).toBeUndefined();
      expect((questions[0] as Record<string, unknown>)['explanation']).toBeUndefined();

      // Resuming session should return HTTP 200 with same session details and still secluded answers
      const resumeRes = await request(app)
        .post(`/api/exams/${examId}/start-session`)
        .set('Authorization', `Bearer ${data.student1Token}`);

      expect(resumeRes.status).toBe(200);
      expect(resumeRes.body.data.session.id).toBe(startRes.body.data.session.id);
      expect(resumeRes.body.data.questions[0].correctAnswer).toBeUndefined();
      expect(resumeRes.body.data.questions[0].explanation).toBeUndefined();
    });

    it('enforces one sitting per student via unique index and safe concurrent creation', async () => {
      const data = await seedAcademicHierarchy();
      const from = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      const to = new Date(Date.now() + 60 * 60 * 1000).toISOString();

      const created = await request(app)
        .post('/api/exams')
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          classId: data.classSection1._id.toString(),
          title: 'Concurrency Sitting Exam',
          type: ExamType.QUIZ,
          durationMinutes: 30,
          availableFrom: from,
          availableTo: to,
        });

      const examId = created.body.data.id;

      await request(app)
        .post(`/api/exams/${examId}/questions`)
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          type: QuestionType.TRUE_FALSE,
          prompt: 'Concurrency Check',
          correctAnswer: true,
          points: 5,
        });

      await request(app)
        .patch(`/api/exams/${examId}/schedule`)
        .set('Authorization', `Bearer ${data.teacher1Token}`);

      // Enroll student 2 in classSection1 as well
      await EnrollmentModel.create({
        classId: data.classSection1._id,
        studentId: data.student2._id,
        status: EnrollmentStatus.ENROLLED,
        enrolledAt: new Date(),
      });

      // Fire two concurrent requests for student 2 to start the exam session
      const [resA, resB] = await Promise.all([
        request(app)
          .post(`/api/exams/${examId}/start-session`)
          .set('Authorization', `Bearer ${data.student2Token}`),
        request(app)
          .post(`/api/exams/${examId}/start-session`)
          .set('Authorization', `Bearer ${data.student2Token}`),
      ]);

      // Both requests should succeed (one 201 created, one 200 resumed or both returning valid data)
      expect([200, 201]).toContain(resA.status);
      expect([200, 201]).toContain(resB.status);
      expect(resA.body.data.session.id).toBe(resB.body.data.session.id);

      // Verify in MongoDB that EXACTLY 1 ExamSession document was created
      const sessionCount = await ExamSessionModel.countDocuments({
        examId: new mongoose.Types.ObjectId(examId),
        studentId: data.student2._id,
      });

      expect(sessionCount).toBe(1);
    });
  });

  describe('6. Admin Examination Oversight & Session Monitoring (Stage 3E.3A)', () => {
    it('enforces admin-only authorization on GET /api/exams/admin/oversight', async () => {
      const data = await seedAcademicHierarchy();

      // 401 Unauthenticated
      const noAuthRes = await request(app).get('/api/exams/admin/oversight');
      expect(noAuthRes.status).toBe(401);

      // 403 Student
      const studentRes = await request(app)
        .get('/api/exams/admin/oversight')
        .set('Authorization', `Bearer ${data.student1Token}`);
      expect(studentRes.status).toBe(403);

      // 403 Teacher
      const teacherRes = await request(app)
        .get('/api/exams/admin/oversight')
        .set('Authorization', `Bearer ${data.teacher1Token}`);
      expect(teacherRes.status).toBe(403);

      // 200 Admin
      const adminRes = await request(app)
        .get('/api/exams/admin/oversight')
        .set('Authorization', `Bearer ${data.adminToken}`);
      expect(adminRes.status).toBe(200);
      expect(adminRes.body.success).toBe(true);
      expect(Array.isArray(adminRes.body.data.items)).toBe(true);
    });

    it('allows admin to list examinations across multiple teachers with populated details and aggregated counts', async () => {
      const data = await seedAcademicHierarchy();
      const from = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const to = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();

      // Teacher 1 creates Exam 1
      const exam1Res = await request(app)
        .post('/api/exams')
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          classId: data.classSection1._id.toString(),
          title: 'Teacher 1 Midterm',
          type: ExamType.MIDTERM,
          durationMinutes: 60,
          availableFrom: from,
          availableTo: to,
        });
      const exam1Id = exam1Res.body.data.id;

      // Add 2 questions to Exam 1
      await request(app)
        .post(`/api/exams/${exam1Id}/questions`)
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          type: QuestionType.TRUE_FALSE,
          prompt: 'Q1',
          correctAnswer: true,
          points: 10,
        });
      await request(app)
        .post(`/api/exams/${exam1Id}/questions`)
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          type: QuestionType.TRUE_FALSE,
          prompt: 'Q2',
          correctAnswer: false,
          points: 15,
        });

      // Teacher 2 creates Exam 2
      const exam2Res = await request(app)
        .post('/api/exams')
        .set('Authorization', `Bearer ${data.teacher2Token}`)
        .send({
          classId: data.classSection2._id.toString(),
          title: 'Teacher 2 Quiz',
          type: ExamType.QUIZ,
          durationMinutes: 30,
          availableFrom: from,
          availableTo: to,
        });

      // Admin requests oversight list
      const listRes = await request(app)
        .get('/api/exams/admin/oversight')
        .set('Authorization', `Bearer ${data.adminToken}`);

      expect(listRes.status).toBe(200);
      expect(listRes.body.data.total).toBe(2);

      const items = listRes.body.data.items;
      const foundExam1 = items.find((e: { id: string }) => e.id === exam1Id);
      const foundExam2 = items.find((e: { id: string }) => e.id === exam2Res.body.data.id);

      expect(foundExam1).toBeDefined();
      expect(foundExam2).toBeDefined();

      // Populated relationships
      expect(foundExam1.teacher.name).toBe('Teacher One');
      expect(foundExam1.course.code).toBe('CSE-101');
      expect(foundExam1.class.sectionCode).toBe('SEC-A');
      expect(foundExam1.term.code).toBe('FALL2026');
      expect(foundExam1.questionCount).toBe(2);
      expect(foundExam1.sessionStats).toMatchObject({
        totalSessions: 0,
        activeSessions: 0,
        submittedSessions: 0,
        expiredSessions: 0,
      });

      // DATA PRIVACY: Ensure question bodies, rubrics, and answer keys are NEVER exposed in the directory list
      expect(foundExam1.questions).toBeUndefined();
      expect((foundExam1 as Record<string, unknown>).correctAnswer).toBeUndefined();
      expect(JSON.stringify(listRes.body)).not.toMatch(/"correctAnswer":/i);
    });

    it('supports filtering by status, examination type, and search keyword', async () => {
      const data = await seedAcademicHierarchy();
      const from = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const to = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();

      // Create Draft Quiz
      const quizRes = await request(app)
        .post('/api/exams')
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          classId: data.classSection1._id.toString(),
          title: 'Python Basics Quiz',
          type: ExamType.QUIZ,
          durationMinutes: 30,
          availableFrom: from,
          availableTo: to,
        });

      // Add question and schedule the Quiz
      await request(app)
        .post(`/api/exams/${quizRes.body.data.id}/questions`)
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          type: QuestionType.TRUE_FALSE,
          prompt: 'Is Python interpreted?',
          correctAnswer: true,
          points: 10,
        });
      await request(app)
        .patch(`/api/exams/${quizRes.body.data.id}/schedule`)
        .set('Authorization', `Bearer ${data.teacher1Token}`);

      // Create Draft Final
      await request(app)
        .post('/api/exams')
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          classId: data.classSection1._id.toString(),
          title: 'Data Structures Final',
          type: ExamType.FINAL,
          durationMinutes: 120,
          availableFrom: from,
          availableTo: to,
        });

      // Filter by status=scheduled
      const scheduledRes = await request(app)
        .get('/api/exams/admin/oversight?status=scheduled')
        .set('Authorization', `Bearer ${data.adminToken}`);
      expect(scheduledRes.status).toBe(200);
      expect(scheduledRes.body.data.total).toBe(1);
      expect(scheduledRes.body.data.items[0].title).toBe('Python Basics Quiz');

      // Filter by type=final
      const finalRes = await request(app)
        .get('/api/exams/admin/oversight?type=final')
        .set('Authorization', `Bearer ${data.adminToken}`);
      expect(finalRes.status).toBe(200);
      expect(finalRes.body.data.total).toBe(1);
      expect(finalRes.body.data.items[0].title).toBe('Data Structures Final');

      // Search by keyword 'Python'
      const searchRes = await request(app)
        .get('/api/exams/admin/oversight?search=Python')
        .set('Authorization', `Bearer ${data.adminToken}`);
      expect(searchRes.status).toBe(200);
      expect(searchRes.body.data.total).toBe(1);
      expect(searchRes.body.data.items[0].title).toBe('Python Basics Quiz');
    });

    it('supports pagination on the admin oversight list', async () => {
      const data = await seedAcademicHierarchy();
      const from = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const to = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();

      for (let i = 1; i <= 3; i++) {
        await request(app)
          .post('/api/exams')
          .set('Authorization', `Bearer ${data.teacher1Token}`)
          .send({
            classId: data.classSection1._id.toString(),
            title: `Assessment ${i}`,
            type: ExamType.QUIZ,
            durationMinutes: 30,
            availableFrom: from,
            availableTo: to,
          });
      }

      const p1Res = await request(app)
        .get('/api/exams/admin/oversight?page=1&limit=2')
        .set('Authorization', `Bearer ${data.adminToken}`);

      expect(p1Res.status).toBe(200);
      expect(p1Res.body.data.items).toHaveLength(2);
      expect(p1Res.body.data.total).toBe(3);
      expect(p1Res.body.data.page).toBe(1);
      expect(p1Res.body.data.limit).toBe(2);
      expect(p1Res.body.data.totalPages).toBe(2);

      const p2Res = await request(app)
        .get('/api/exams/admin/oversight?page=2&limit=2')
        .set('Authorization', `Bearer ${data.adminToken}`);

      expect(p2Res.status).toBe(200);
      expect(p2Res.body.data.items).toHaveLength(1);
      expect(p2Res.body.data.page).toBe(2);
    });

    it('allows admin to inspect examination details and records status history on schedule', async () => {
      const data = await seedAcademicHierarchy();
      const from = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const to = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();

      const created = await request(app)
        .post('/api/exams')
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          classId: data.classSection1._id.toString(),
          title: 'Audit Trail Exam',
          type: ExamType.QUIZ,
          durationMinutes: 45,
          availableFrom: from,
          availableTo: to,
        });

      const examId = created.body.data.id;

      await request(app)
        .post(`/api/exams/${examId}/questions`)
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          type: QuestionType.TRUE_FALSE,
          prompt: 'Audit Q',
          correctAnswer: true,
          points: 10,
        });

      await request(app)
        .patch(`/api/exams/${examId}/schedule`)
        .set('Authorization', `Bearer ${data.teacher1Token}`);

      // Admin accesses GET /api/exams/:id
      const detailRes = await request(app)
        .get(`/api/exams/${examId}`)
        .set('Authorization', `Bearer ${data.adminToken}`);

      expect(detailRes.status).toBe(200);
      expect(detailRes.body.data.title).toBe('Audit Trail Exam');
      expect(detailRes.body.data.status).toBe(ExamStatus.SCHEDULED);
      expect(Array.isArray(detailRes.body.data.statusHistory)).toBe(true);
      expect(detailRes.body.data.statusHistory).toHaveLength(1);
      expect(detailRes.body.data.statusHistory[0].fromStatus).toBe(ExamStatus.DRAFT);
      expect(detailRes.body.data.statusHistory[0].toStatus).toBe(ExamStatus.SCHEDULED);
      expect(detailRes.body.data.statusHistory[0].reason).toMatch(/scheduled by assigned faculty/i);
    });

    it('enforces admin-only authorization and returns student session oversight on GET /api/exams/:id/sessions', async () => {
      const data = await seedAcademicHierarchy();
      const from = new Date(Date.now() - 10 * 60 * 1000).toISOString(); // Open now
      const to = new Date(Date.now() + 60 * 60 * 1000).toISOString();

      const created = await request(app)
        .post('/api/exams')
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          classId: data.classSection1._id.toString(),
          title: 'Session Oversight Exam',
          type: ExamType.QUIZ,
          durationMinutes: 60,
          availableFrom: from,
          availableTo: to,
        });
      const examId = created.body.data.id;

      await request(app)
        .post(`/api/exams/${examId}/questions`)
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          type: QuestionType.TRUE_FALSE,
          prompt: 'Session Q',
          correctAnswer: true,
          points: 10,
        });

      await request(app)
        .patch(`/api/exams/${examId}/schedule`)
        .set('Authorization', `Bearer ${data.teacher1Token}`);

      // Student 1 starts session
      await request(app)
        .post(`/api/exams/${examId}/start-session`)
        .set('Authorization', `Bearer ${data.student1Token}`);

      // 401 Unauthenticated
      const noAuthRes = await request(app).get(`/api/exams/${examId}/sessions`);
      expect(noAuthRes.status).toBe(401);

      // 403 Teacher
      const teacherRes = await request(app)
        .get(`/api/exams/${examId}/sessions`)
        .set('Authorization', `Bearer ${data.teacher1Token}`);
      expect(teacherRes.status).toBe(403);

      // 403 Student
      const studentRes = await request(app)
        .get(`/api/exams/${examId}/sessions`)
        .set('Authorization', `Bearer ${data.student1Token}`);
      expect(studentRes.status).toBe(403);

      // 404 Non-existent exam
      const notFoundRes = await request(app)
        .get(`/api/exams/${new mongoose.Types.ObjectId()}/sessions`)
        .set('Authorization', `Bearer ${data.adminToken}`);
      expect(notFoundRes.status).toBe(404);

      // 200 Admin
      const sessionRes = await request(app)
        .get(`/api/exams/${examId}/sessions`)
        .set('Authorization', `Bearer ${data.adminToken}`);

      expect(sessionRes.status).toBe(200);
      expect(sessionRes.body.data.examId).toBe(examId);
      expect(sessionRes.body.data.total).toBe(1);
      expect(sessionRes.body.data.sessionStats.totalSessions).toBe(1);
      expect(sessionRes.body.data.sessionStats.activeSessions).toBe(1);

      const sessionItem = sessionRes.body.data.items[0];
      expect(sessionItem.student.name).toBe('Student One');
      expect(sessionItem.student.email).toBe('student1@university.edu');
      expect(sessionItem.student.studentFid).toMatch(/^FID-2026-/);
      expect(sessionItem.status).toBe(SessionStatus.ACTIVE);
      expect(sessionItem.answeredCount).toBe(0);
      expect(sessionItem.totalQuestions).toBe(1);

      // DATA PRIVACY: strictly ensure answers object or student raw answers are omitted
      expect(sessionItem.answers).toBeUndefined();
      expect(sessionItem.passwordHash).toBeUndefined();
    });

    it('handles missing or deleted related records safely on GET /api/exams/admin/oversight', async () => {
      const data = await seedAcademicHierarchy();
      const from = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const to = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();

      // Create an exam directly in MongoDB with orphaned ObjectIds for teacher and course
      const orphanedExam = await ExamModel.create({
        classId: data.classSection1._id,
        courseId: new mongoose.Types.ObjectId(), // Non-existent course
        termId: data.activeTerm._id,
        teacherId: new mongoose.Types.ObjectId(), // Non-existent teacher
        title: 'Orphaned Exam',
        type: ExamType.PRACTICE,
        durationMinutes: 30,
        totalMarks: 0,
        availableFrom: from,
        availableTo: to,
        status: ExamStatus.DRAFT,
      });

      const listRes = await request(app)
        .get('/api/exams/admin/oversight')
        .set('Authorization', `Bearer ${data.adminToken}`);

      expect(listRes.status).toBe(200);
      const found = listRes.body.data.items.find((e: { id: string }) => e.id === orphanedExam.id);
      expect(found).toBeDefined();
      expect(found.title).toBe('Orphaned Exam');
      expect(found.course).toBeUndefined();
      expect(found.teacher).toBeUndefined();
    });
  });

  describe('7. Admin Status Overrides, Emergency Closure & Audit History (Stage 3E.3C)', () => {
    it('enforces administrator-only authorization on PATCH /api/exams/:id/status', async () => {
      const data = await seedAcademicHierarchy();
      const exam = await ExamModel.create({
        classId: data.classSection1._id,
        courseId: data.course._id,
        termId: data.activeTerm._id,
        teacherId: data.teacher1._id,
        title: 'Auth Test Exam',
        type: ExamType.QUIZ,
        durationMinutes: 30,
        totalMarks: 10,
        availableFrom: new Date(Date.now() - 10000),
        availableTo: new Date(Date.now() + 3600000),
        status: ExamStatus.ACTIVE,
      });

      // 1. Unauthenticated -> 401
      const unauth = await request(app)
        .patch(`/api/exams/${exam.id}/status`)
        .send({
          status: ExamStatus.CLOSED,
          expectedCurrentStatus: ExamStatus.ACTIVE,
          reason: 'Emergency close by admin due to incident',
        });
      expect(unauth.status).toBe(401);

      // 2. Teacher role -> 403
      const teacherRes = await request(app)
        .patch(`/api/exams/${exam.id}/status`)
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({
          status: ExamStatus.CLOSED,
          expectedCurrentStatus: ExamStatus.ACTIVE,
          reason: 'Emergency close by admin due to incident',
        });
      expect(teacherRes.status).toBe(403);

      // 3. Student role -> 403
      const studentRes = await request(app)
        .patch(`/api/exams/${exam.id}/status`)
        .set('Authorization', `Bearer ${data.student1Token}`)
        .send({
          status: ExamStatus.CLOSED,
          expectedCurrentStatus: ExamStatus.ACTIVE,
          reason: 'Emergency close by admin due to incident',
        });
      expect(studentRes.status).toBe(403);
    });

    it('rejects missing expectedCurrentStatus or short reason (<10 chars) with 422 Unprocessable', async () => {
      const data = await seedAcademicHierarchy();
      const exam = await ExamModel.create({
        classId: data.classSection1._id,
        courseId: data.course._id,
        termId: data.activeTerm._id,
        teacherId: data.teacher1._id,
        title: 'Validation Test Exam',
        type: ExamType.QUIZ,
        durationMinutes: 30,
        totalMarks: 10,
        availableFrom: new Date(Date.now() - 10000),
        availableTo: new Date(Date.now() + 3600000),
        status: ExamStatus.ACTIVE,
      });

      // Missing expectedCurrentStatus
      const missingExpected = await request(app)
        .patch(`/api/exams/${exam.id}/status`)
        .set('Authorization', `Bearer ${data.adminToken}`)
        .send({
          status: ExamStatus.CLOSED,
          reason: 'Emergency close by administration due to storm',
        });
      expect(missingExpected.status).toBe(422);
      expect(missingExpected.body.error.code).toBe('VALIDATION_ERROR');

      // Reason too short (<10 chars)
      const shortReason = await request(app)
        .patch(`/api/exams/${exam.id}/status`)
        .set('Authorization', `Bearer ${data.adminToken}`)
        .send({
          status: ExamStatus.CLOSED,
          expectedCurrentStatus: ExamStatus.ACTIVE,
          reason: 'Short',
        });
      expect(shortReason.status).toBe(422);
      expect(shortReason.body.error.code).toBe('VALIDATION_ERROR');
      expect(shortReason.body.error.details?.reason?.[0]).toMatch(/at least 10 characters/i);
    });

    it('rejects whitespace-only reason with 422 Unprocessable and does not mutate exam or sessions', async () => {
      const data = await seedAcademicHierarchy();
      const exam = await ExamModel.create({
        classId: data.classSection1._id,
        courseId: data.course._id,
        termId: data.activeTerm._id,
        teacherId: data.teacher1._id,
        title: 'Whitespace Reason Exam',
        type: ExamType.QUIZ,
        durationMinutes: 30,
        totalMarks: 10,
        availableFrom: new Date(Date.now() - 10000),
        availableTo: new Date(Date.now() + 3600000),
        status: ExamStatus.ACTIVE,
      });

      const session = await ExamSessionModel.create({
        examId: exam._id,
        studentId: data.student1._id,
        classId: data.classSection1._id,
        status: SessionStatus.ACTIVE,
        startedAt: new Date(),
        expiresAt: new Date(Date.now() + 1800000),
      });

      const res = await request(app)
        .patch(`/api/exams/${exam.id}/status`)
        .set('Authorization', `Bearer ${data.adminToken}`)
        .send({
          status: ExamStatus.CLOSED,
          expectedCurrentStatus: ExamStatus.ACTIVE,
          reason: '               ', // 15 spaces
        });

      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.details?.reason?.[0]).toMatch(/at least 10 characters/i);

      // Verify exam was NOT mutated
      const examInDb = await ExamModel.findById(exam.id);
      expect(examInDb!.status).toBe(ExamStatus.ACTIVE);
      expect(examInDb!.statusHistory).toHaveLength(0);

      // Verify student session was NOT mutated
      const sessionInDb = await ExamSessionModel.findById(session.id);
      expect(sessionInDb!.status).toBe(SessionStatus.ACTIVE);
    });

    it('rejects reason longer than 1000 characters with 422 Unprocessable and does not mutate exam or sessions', async () => {
      const data = await seedAcademicHierarchy();
      const exam = await ExamModel.create({
        classId: data.classSection1._id,
        courseId: data.course._id,
        termId: data.activeTerm._id,
        teacherId: data.teacher1._id,
        title: 'Long Reason Exam',
        type: ExamType.QUIZ,
        durationMinutes: 30,
        totalMarks: 10,
        availableFrom: new Date(Date.now() - 10000),
        availableTo: new Date(Date.now() + 3600000),
        status: ExamStatus.ACTIVE,
      });

      const session = await ExamSessionModel.create({
        examId: exam._id,
        studentId: data.student1._id,
        classId: data.classSection1._id,
        status: SessionStatus.ACTIVE,
        startedAt: new Date(),
        expiresAt: new Date(Date.now() + 1800000),
      });

      const longReason = 'A'.repeat(1001);

      const res = await request(app)
        .patch(`/api/exams/${exam.id}/status`)
        .set('Authorization', `Bearer ${data.adminToken}`)
        .send({
          status: ExamStatus.CLOSED,
          expectedCurrentStatus: ExamStatus.ACTIVE,
          reason: longReason,
        });

      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.details?.reason?.[0]).toMatch(/cannot exceed 1000 characters/i);

      // Verify exam was NOT mutated
      const examInDb = await ExamModel.findById(exam.id);
      expect(examInDb!.status).toBe(ExamStatus.ACTIVE);
      expect(examInDb!.statusHistory).toHaveLength(0);

      // Verify student session was NOT mutated
      const sessionInDb = await ExamSessionModel.findById(session.id);
      expect(sessionInDb!.status).toBe(SessionStatus.ACTIVE);
    });

    it('enforces mandatory OCC: rejects with 409 Conflict when expectedCurrentStatus does not match database status', async () => {
      const data = await seedAcademicHierarchy();
      const exam = await ExamModel.create({
        classId: data.classSection1._id,
        courseId: data.course._id,
        termId: data.activeTerm._id,
        teacherId: data.teacher1._id,
        title: 'OCC Stale Test Exam',
        type: ExamType.QUIZ,
        durationMinutes: 30,
        totalMarks: 10,
        availableFrom: new Date(Date.now() - 10000),
        availableTo: new Date(Date.now() + 3600000),
        status: ExamStatus.SCHEDULED, // Actual status is SCHEDULED
      });

      // Admin expected status is ACTIVE, but DB is SCHEDULED
      const staleRes = await request(app)
        .patch(`/api/exams/${exam.id}/status`)
        .set('Authorization', `Bearer ${data.adminToken}`)
        .send({
          status: ExamStatus.CLOSED,
          expectedCurrentStatus: ExamStatus.ACTIVE,
          reason: 'Closing an exam that was thought to be active',
        });

      expect(staleRes.status).toBe(409);
      expect(staleRes.body.error.message).toMatch(/changed concurrently to 'scheduled'/i);

      // Verify exam in DB was NOT changed
      const unchanged = await ExamModel.findById(exam.id);
      expect(unchanged!.status).toBe(ExamStatus.SCHEDULED);
    });

    it('successfully executes emergency closure (ACTIVE -> CLOSED) in a transaction, auto-submitting active sessions with submissionType admin_force_submit and preserving previously saved answers and submitted sessions', async () => {
      const data = await seedAcademicHierarchy();
      const now = Date.now();
      const from = new Date(now - 10 * 60 * 1000);
      const to = new Date(now + 60 * 60 * 1000);

      const exam = await ExamModel.create({
        classId: data.classSection1._id,
        courseId: data.course._id,
        termId: data.activeTerm._id,
        teacherId: data.teacher1._id,
        title: 'Active Emergency Exam',
        type: ExamType.QUIZ,
        durationMinutes: 60,
        totalMarks: 20,
        availableFrom: from,
        availableTo: to,
        status: ExamStatus.ACTIVE,
      });

      // Create Question
      const question = await QuestionModel.create({
        examId: exam._id,
        order: 1,
        type: QuestionType.SHORT_ANSWER,
        prompt: 'Explain TCP handshake',
        correctAnswer: 'SYN, SYN-ACK, ACK',
        points: 20,
        difficulty: QuestionDifficulty.MEDIUM,
      });

      // Session 1: Student 1 is ACTIVE, has saved an answer
      const activeSession = await ExamSessionModel.create({
        examId: exam._id,
        studentId: data.student1._id,
        classId: data.classSection1._id,
        status: SessionStatus.ACTIVE,
        startedAt: from,
        expiresAt: to,
        answers: new Map([
          [
            question.id,
            {
              questionId: question.id,
              value: 'SYN, SYN-ACK, ACK handshake sequence',
              savedAt: new Date(now - 5 * 60 * 1000),
            },
          ],
        ]),
        activityLogs: [{ event: 'SESSION_STARTED', timestamp: from }],
      });

      // Session 2: Student 2 already manually submitted 10 mins ago
      const submittedTime = new Date(now - 10 * 60 * 1000);
      const priorSubmittedSession = await ExamSessionModel.create({
        examId: exam._id,
        studentId: data.student2._id,
        classId: data.classSection1._id,
        status: SessionStatus.SUBMITTED,
        startedAt: new Date(now - 30 * 60 * 1000),
        expiresAt: to,
        submittedAt: submittedTime,
        submissionType: SubmissionType.MANUAL,
        answers: new Map(),
      });

      // Admin executes emergency close
      const closeRes = await request(app)
        .patch(`/api/exams/${exam.id}/status`)
        .set('Authorization', `Bearer ${data.adminToken}`)
        .send({
          status: ExamStatus.CLOSED,
          expectedCurrentStatus: ExamStatus.ACTIVE,
          reason: 'Emergency closure ordered by dean due to server room power failure',
        });

      expect(closeRes.status).toBe(200);
      expect(closeRes.body.data.status).toBe(ExamStatus.CLOSED);
      expect(closeRes.body.data.previousStatus).toBe(ExamStatus.ACTIVE);

      // Verify exam in DB has status CLOSED and 1 audit history entry
      const updatedExam = await ExamModel.findById(exam.id);
      expect(updatedExam!.status).toBe(ExamStatus.CLOSED);
      expect(updatedExam!.statusHistory).toHaveLength(1);
      const historyEntry = updatedExam!.statusHistory?.[0];
      expect(historyEntry?.fromStatus).toBe(ExamStatus.ACTIVE);
      expect(historyEntry?.toStatus).toBe(ExamStatus.CLOSED);
      expect(historyEntry?.reason).toMatch(/server room power failure/i);

      // Verify active session was auto-submitted with ADMIN_FORCE_SUBMIT
      const updatedSession1 = await ExamSessionModel.findById(activeSession.id);
      expect(updatedSession1!.status).toBe(SessionStatus.SUBMITTED);
      expect(updatedSession1!.submissionType).toBe(SubmissionType.ADMIN_FORCE_SUBMIT);
      expect(updatedSession1!.submittedAt).toBeDefined();

      // Crucial: Verify student 1's saved answer is preserved intact
      expect(updatedSession1!.answers.size).toBe(1);
      const savedAns = updatedSession1!.answers.get(question.id);
      expect(savedAns?.value).toBe('SYN, SYN-ACK, ACK handshake sequence');

      // Verify activity logs appended closure event
      const lastLog = updatedSession1!.activityLogs[updatedSession1!.activityLogs.length - 1];
      expect(lastLog?.event).toBe('SESSION_ADMIN_FORCE_SUBMITTED');

      // Verify prior submitted session was untouched
      const updatedSession2 = await ExamSessionModel.findById(priorSubmittedSession.id);
      expect(updatedSession2!.status).toBe(SessionStatus.SUBMITTED);
      expect(updatedSession2!.submissionType).toBe(SubmissionType.MANUAL);
      expect(updatedSession2!.submittedAt!.getTime()).toBe(submittedTime.getTime());
    });

    it('rolls back completely when a failure occurs mid-transaction during emergency closure, keeping exam and active sessions unchanged', async () => {
      const data = await seedAcademicHierarchy();
      const now = Date.now();
      const from = new Date(now - 10 * 60 * 1000);
      const to = new Date(now + 60 * 60 * 1000);

      const exam = await ExamModel.create({
        classId: data.classSection1._id,
        courseId: data.course._id,
        termId: data.activeTerm._id,
        teacherId: data.teacher1._id,
        title: 'Rollback Test Exam',
        type: ExamType.QUIZ,
        durationMinutes: 60,
        totalMarks: 20,
        availableFrom: from,
        availableTo: to,
        status: ExamStatus.ACTIVE,
      });

      const question = await QuestionModel.create({
        examId: exam._id,
        order: 1,
        type: QuestionType.SHORT_ANSWER,
        prompt: 'State Ohm Law',
        correctAnswer: 'V = IR',
        points: 20,
        difficulty: QuestionDifficulty.EASY,
      });

      // Active student session with saved answer
      const activeSession = await ExamSessionModel.create({
        examId: exam._id,
        studentId: data.student1._id,
        classId: data.classSection1._id,
        status: SessionStatus.ACTIVE,
        startedAt: from,
        expiresAt: to,
        answers: new Map([
          [
            question.id,
            {
              questionId: question.id,
              value: 'Current is proportional to voltage',
              savedAt: new Date(now - 3 * 60 * 1000),
            },
          ],
        ]),
        activityLogs: [{ event: 'SESSION_STARTED', timestamp: from }],
      });

      // Already submitted session
      const submittedTime = new Date(now - 15 * 60 * 1000);
      const submittedSession = await ExamSessionModel.create({
        examId: exam._id,
        studentId: data.student2._id,
        classId: data.classSection1._id,
        status: SessionStatus.SUBMITTED,
        startedAt: new Date(now - 30 * 60 * 1000),
        expiresAt: to,
        submittedAt: submittedTime,
        submissionType: SubmissionType.MANUAL,
        answers: new Map(),
      });

      // Spy on ExamModel.prototype.save and reject once to simulate failure after updateMany has executed
      const saveSpy = jest
        .spyOn(ExamModel.prototype, 'save')
        .mockImplementationOnce(() => Promise.reject(new Error('Simulated write failure during emergency closure transaction')));

      try {
        const res = await request(app)
          .patch(`/api/exams/${exam.id}/status`)
          .set('Authorization', `Bearer ${data.adminToken}`)
          .send({
            status: ExamStatus.CLOSED,
            expectedCurrentStatus: ExamStatus.ACTIVE,
            reason: 'Emergency closure that encounters simulated write error',
          });

        expect(res.status).toBe(500);
        expect(res.body.error.code).toBe('INTERNAL_ERROR');

        // VERIFY COMPLETE ROLLBACK IN DATABASE:
        // 1. Exam status remains ACTIVE
        const examAfter = await ExamModel.findById(exam.id);
        expect(examAfter!.status).toBe(ExamStatus.ACTIVE);

        // 2. No emergency closure audit entry exists
        expect(examAfter!.statusHistory).toHaveLength(0);

        // 3. Previously active student session remains ACTIVE
        const activeSessionAfter = await ExamSessionModel.findById(activeSession.id);
        expect(activeSessionAfter!.status).toBe(SessionStatus.ACTIVE);
        expect(activeSessionAfter!.submissionType).toBeUndefined();
        expect(activeSessionAfter!.submittedAt).toBeUndefined();

        // 4. Previously saved answer is completely unchanged
        expect(activeSessionAfter!.answers.size).toBe(1);
        expect(activeSessionAfter!.answers.get(question.id)?.value).toBe('Current is proportional to voltage');

        // 5. Existing submitted session remains unchanged
        const submittedSessionAfter = await ExamSessionModel.findById(submittedSession.id);
        expect(submittedSessionAfter!.status).toBe(SessionStatus.SUBMITTED);
        expect(submittedSessionAfter!.submissionType).toBe(SubmissionType.MANUAL);
        expect(submittedSessionAfter!.submittedAt!.getTime()).toBe(submittedTime.getTime());
      } finally {
        saveSpy.mockRestore();
      }
    });

    it('handles concurrent admin status updates via Promise.all: only one succeeds, the other receives 409 Conflict, and exactly one audit record is saved', async () => {
      const data = await seedAcademicHierarchy();
      const exam = await ExamModel.create({
        classId: data.classSection1._id,
        courseId: data.course._id,
        termId: data.activeTerm._id,
        teacherId: data.teacher1._id,
        title: 'Concurrent Admin Updates Exam',
        type: ExamType.QUIZ,
        durationMinutes: 45,
        totalMarks: 10,
        availableFrom: new Date(Date.now() + 60 * 60 * 1000), // In future
        availableTo: new Date(Date.now() + 3 * 60 * 60 * 1000),
        status: ExamStatus.SCHEDULED,
      });

      await QuestionModel.create({
        examId: exam._id,
        order: 1,
        type: QuestionType.TRUE_FALSE,
        prompt: 'TCP guarantees ordered delivery',
        correctAnswer: true,
        points: 10,
      });

      // Admin 1 attempts early activation (SCHEDULED -> ACTIVE)
      // Admin 2 attempts scheduled cancellation (SCHEDULED -> CLOSED)
      // Both run concurrently via Promise.all
      const [res1, res2] = await Promise.all([
        request(app)
          .patch(`/api/exams/${exam.id}/status`)
          .set('Authorization', `Bearer ${data.adminToken}`)
          .send({
            status: ExamStatus.ACTIVE,
            expectedCurrentStatus: ExamStatus.SCHEDULED,
            reason: 'Concurrent request 1: early activation by Admin A',
          }),
        request(app)
          .patch(`/api/exams/${exam.id}/status`)
          .set('Authorization', `Bearer ${data.adminToken}`)
          .send({
            status: ExamStatus.CLOSED,
            expectedCurrentStatus: ExamStatus.SCHEDULED,
            reason: 'Concurrent request 2: cancellation by Admin B',
          }),
      ]);

      const statuses = [res1.status, res2.status];
      expect(statuses).toContain(200);
      expect(statuses).toContain(409);

      // Verify winning response and losing response
      const winningRes = res1.status === 200 ? res1 : res2;
      const losingRes = res1.status === 409 ? res1 : res2;

      expect(winningRes.body.success).toBe(true);
      expect(losingRes.body.error.code).toBe('CONFLICT');

      // Verify database state matches the winner
      const updatedExam = await ExamModel.findById(exam.id);
      expect(updatedExam!.status).toBe(winningRes.body.data.status);

      // Exactly ONE status history record exists
      expect(updatedExam!.statusHistory).toHaveLength(1);
      expect(updatedExam!.statusHistory?.[0]?.toStatus).toBe(winningRes.body.data.status);
    });

    it('allows early activation (SCHEDULED -> ACTIVE) updating availableFrom to now and permitting enrolled students to sit', async () => {
      const data = await seedAcademicHierarchy();
      const futureFrom = new Date(Date.now() + 2 * 60 * 60 * 1000); // 2 hours in future
      const futureTo = new Date(Date.now() + 4 * 60 * 60 * 1000);

      const exam = await ExamModel.create({
        classId: data.classSection1._id,
        courseId: data.course._id,
        termId: data.activeTerm._id,
        teacherId: data.teacher1._id,
        title: 'Early Activation Exam',
        type: ExamType.QUIZ,
        durationMinutes: 45,
        totalMarks: 10,
        availableFrom: futureFrom,
        availableTo: futureTo,
        status: ExamStatus.SCHEDULED,
      });

      await QuestionModel.create({
        examId: exam._id,
        order: 1,
        type: QuestionType.TRUE_FALSE,
        prompt: 'Ethernet operates at Data Link layer',
        correctAnswer: true,
        points: 10,
      });

      // Admin activates early
      const activateRes = await request(app)
        .patch(`/api/exams/${exam.id}/status`)
        .set('Authorization', `Bearer ${data.adminToken}`)
        .send({
          status: ExamStatus.ACTIVE,
          expectedCurrentStatus: ExamStatus.SCHEDULED,
          reason: 'Early activation approved for proctored lab session',
        });

      expect(activateRes.status).toBe(200);
      expect(activateRes.body.data.status).toBe(ExamStatus.ACTIVE);

      // Verify availableFrom was updated to now in DB
      const updatedExam = await ExamModel.findById(exam.id);
      expect(updatedExam!.status).toBe(ExamStatus.ACTIVE);
      expect(new Date(updatedExam!.availableFrom).getTime()).toBeLessThanOrEqual(Date.now());

      // Verify enrolled student can immediately start sitting
      const sitRes = await request(app)
        .post(`/api/exams/${exam.id}/start-session`)
        .set('Authorization', `Bearer ${data.student1Token}`);
      expect(sitRes.status).toBe(201);
      expect(sitRes.body.data.session.status).toBe(SessionStatus.ACTIVE);

      // Verify unenrolled student (student 2 is not enrolled in classSection1) is still strictly rejected (403 Forbidden)
      const unenrolledRes = await request(app)
        .post(`/api/exams/${exam.id}/start-session`)
        .set('Authorization', `Bearer ${data.student2Token}`);
      expect(unenrolledRes.status).toBe(403);
    });

    it('prevents returning to draft (SCHEDULED -> DRAFT) if any student session exists (409 Conflict)', async () => {
      const data = await seedAcademicHierarchy();
      const exam = await ExamModel.create({
        classId: data.classSection1._id,
        courseId: data.course._id,
        termId: data.activeTerm._id,
        teacherId: data.teacher1._id,
        title: 'Return to Draft Exam With Session',
        type: ExamType.QUIZ,
        durationMinutes: 30,
        totalMarks: 10,
        availableFrom: new Date(Date.now() - 10000),
        availableTo: new Date(Date.now() + 3600000),
        status: ExamStatus.SCHEDULED,
      });

      // Create an expired or submitted session
      await ExamSessionModel.create({
        examId: exam._id,
        studentId: data.student1._id,
        classId: data.classSection1._id,
        status: SessionStatus.EXPIRED,
        startedAt: new Date(Date.now() - 3600000),
        expiresAt: new Date(Date.now() - 1000),
      });

      // Attempt SCHEDULED -> DRAFT
      const res = await request(app)
        .patch(`/api/exams/${exam.id}/status`)
        .set('Authorization', `Bearer ${data.adminToken}`)
        .send({
          status: ExamStatus.DRAFT,
          expectedCurrentStatus: ExamStatus.SCHEDULED,
          reason: 'Attempting to return to draft after sitting exists',
        });

      expect(res.status).toBe(409);
      expect(res.body.error.message).toMatch(/cannot return examination to draft because.*student sitting session/i);

      // Verify status remains SCHEDULED
      const check = await ExamModel.findById(exam.id);
      expect(check!.status).toBe(ExamStatus.SCHEDULED);
    });

    it('allows returning to draft (SCHEDULED -> DRAFT) when zero student sessions exist and permits teacher to edit questions again', async () => {
      const data = await seedAcademicHierarchy();
      const exam = await ExamModel.create({
        classId: data.classSection1._id,
        courseId: data.course._id,
        termId: data.activeTerm._id,
        teacherId: data.teacher1._id,
        title: 'Zero Session Revert Exam',
        type: ExamType.QUIZ,
        durationMinutes: 30,
        totalMarks: 10,
        availableFrom: new Date(Date.now() + 3600000),
        availableTo: new Date(Date.now() + 7200000),
        status: ExamStatus.SCHEDULED,
      });

      const q = await QuestionModel.create({
        examId: exam._id,
        order: 1,
        type: QuestionType.TRUE_FALSE,
        prompt: 'Original prompt',
        correctAnswer: true,
        points: 10,
      });

      // Verify teacher cannot edit question while SCHEDULED
      const blockedEdit = await request(app)
        .patch(`/api/exams/${exam.id}/questions/${q.id}`)
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({ prompt: 'Modified prompt' });
      expect(blockedEdit.status).toBe(409);

      // Admin returns exam to DRAFT
      const revertRes = await request(app)
        .patch(`/api/exams/${exam.id}/status`)
        .set('Authorization', `Bearer ${data.adminToken}`)
        .send({
          status: ExamStatus.DRAFT,
          expectedCurrentStatus: ExamStatus.SCHEDULED,
          reason: 'Returned to draft for question revision requested by department chair',
        });

      expect(revertRes.status).toBe(200);
      expect(revertRes.body.data.status).toBe(ExamStatus.DRAFT);

      // Now teacher CAN edit the question
      const successfulEdit = await request(app)
        .patch(`/api/exams/${exam.id}/questions/${q.id}`)
        .set('Authorization', `Bearer ${data.teacher1Token}`)
        .send({ prompt: 'Modified prompt after draft reversion' });
      expect(successfulEdit.status).toBe(200);
      expect(successfulEdit.body.data.prompt).toBe('Modified prompt after draft reversion');
    });

    it('rejects scheduled cancellation (SCHEDULED -> CLOSED) if any active session exists (409 Conflict)', async () => {
      const data = await seedAcademicHierarchy();
      const exam = await ExamModel.create({
        classId: data.classSection1._id,
        courseId: data.course._id,
        termId: data.activeTerm._id,
        teacherId: data.teacher1._id,
        title: 'Scheduled Cancel Active Check',
        type: ExamType.QUIZ,
        durationMinutes: 30,
        totalMarks: 10,
        availableFrom: new Date(Date.now() - 10000),
        availableTo: new Date(Date.now() + 3600000),
        status: ExamStatus.SCHEDULED,
      });

      // Session in ACTIVE state
      await ExamSessionModel.create({
        examId: exam._id,
        studentId: data.student1._id,
        classId: data.classSection1._id,
        status: SessionStatus.ACTIVE,
        startedAt: new Date(),
        expiresAt: new Date(Date.now() + 1800000),
      });

      const res = await request(app)
        .patch(`/api/exams/${exam.id}/status`)
        .set('Authorization', `Bearer ${data.adminToken}`)
        .send({
          status: ExamStatus.CLOSED,
          expectedCurrentStatus: ExamStatus.SCHEDULED,
          reason: 'Trying to cancel scheduled exam with active sessions',
        });

      expect(res.status).toBe(409);
      expect(res.body.error.message).toMatch(/cannot cancel examination because.*active student sitting session/i);
    });

    it('rejects all forbidden status transitions (e.g. ACTIVE -> DRAFT, CLOSED -> ACTIVE, DRAFT -> ACTIVE) with 409 Conflict', async () => {
      const data = await seedAcademicHierarchy();
      const exam = await ExamModel.create({
        classId: data.classSection1._id,
        courseId: data.course._id,
        termId: data.activeTerm._id,
        teacherId: data.teacher1._id,
        title: 'Forbidden Transitions Exam',
        type: ExamType.QUIZ,
        durationMinutes: 30,
        totalMarks: 10,
        availableFrom: new Date(Date.now() - 10000),
        availableTo: new Date(Date.now() + 3600000),
        status: ExamStatus.ACTIVE,
      });

      // ACTIVE -> DRAFT
      const actToDraft = await request(app)
        .patch(`/api/exams/${exam.id}/status`)
        .set('Authorization', `Bearer ${data.adminToken}`)
        .send({
          status: ExamStatus.DRAFT,
          expectedCurrentStatus: ExamStatus.ACTIVE,
          reason: 'Attempting invalid transition',
        });
      expect(actToDraft.status).toBe(409);

      // ACTIVE -> SCHEDULED
      const actToSched = await request(app)
        .patch(`/api/exams/${exam.id}/status`)
        .set('Authorization', `Bearer ${data.adminToken}`)
        .send({
          status: ExamStatus.SCHEDULED,
          expectedCurrentStatus: ExamStatus.ACTIVE,
          reason: 'Attempting invalid transition',
        });
      expect(actToSched.status).toBe(409);

      // Target equals expectedCurrentStatus -> 422 Unprocessable
      const noOp = await request(app)
        .patch(`/api/exams/${exam.id}/status`)
        .set('Authorization', `Bearer ${data.adminToken}`)
        .send({
          status: ExamStatus.ACTIVE,
          expectedCurrentStatus: ExamStatus.ACTIVE,
          reason: 'No-op transition attempt',
        });
      expect(noOp.status).toBe(422);
    });

    it('enforces privacy-safe audit history on GET /api/exams/:id/audit-history, populating actors without leaking question keys or student answers', async () => {
      const data = await seedAcademicHierarchy();
      const exam = await ExamModel.create({
        classId: data.classSection1._id,
        courseId: data.course._id,
        termId: data.activeTerm._id,
        teacherId: data.teacher1._id,
        title: 'Audit History Privacy Exam',
        type: ExamType.QUIZ,
        durationMinutes: 30,
        totalMarks: 10,
        availableFrom: new Date(Date.now() - 10000),
        availableTo: new Date(Date.now() + 3600000),
        status: ExamStatus.ACTIVE,
        statusHistory: [
          {
            fromStatus: ExamStatus.DRAFT,
            toStatus: ExamStatus.SCHEDULED,
            changedBy: data.teacher1._id,
            changedAt: new Date(Date.now() - 100000),
            reason: 'Scheduled by faculty',
          },
          {
            fromStatus: ExamStatus.SCHEDULED,
            toStatus: ExamStatus.ACTIVE,
            changedBy: data.admin._id,
            changedAt: new Date(Date.now() - 50000),
            reason: 'Activated by administrator for test sitting',
          },
        ],
      });

      // Question with secret answers
      await QuestionModel.create({
        examId: exam._id,
        order: 1,
        type: QuestionType.MCQ_SINGLE,
        prompt: 'Secret prompt content',
        options: [
          { id: 'opt-a', text: 'Alpha' },
          { id: 'opt-b', text: 'Beta' },
        ],
        correctAnswer: 'opt-b',
        explanation: 'Top secret explanation never to leak',
        points: 10,
      });

      // 1. Admin accesses audit history
      const adminRes = await request(app)
        .get(`/api/exams/${exam.id}/audit-history`)
        .set('Authorization', `Bearer ${data.adminToken}`);

      expect(adminRes.status).toBe(200);
      expect(adminRes.body.data.examId).toBe(exam.id);
      expect(adminRes.body.data.history).toHaveLength(2);
      expect(adminRes.body.data.history[0].fromStatus).toBe(ExamStatus.DRAFT);
      expect(adminRes.body.data.history[0].toStatus).toBe(ExamStatus.SCHEDULED);
      expect(adminRes.body.data.history[0].changedByName).toBe('Teacher One');
      expect(adminRes.body.data.history[1].changedByName).toBe('Admin User');

      // CRITICAL DATA PRIVACY CHECKS:
      const resString = JSON.stringify(adminRes.body);
      expect(resString).not.toMatch(/"correctAnswer":/i);
      expect(resString).not.toMatch(/top secret explanation/i);
      expect(resString).not.toMatch(/secret prompt content/i);
      expect(resString).not.toMatch(/"questions":/i);
      expect(resString).not.toMatch(/"answers":/i);

      // 2. Owning Teacher accesses audit history -> 200
      const teacherRes = await request(app)
        .get(`/api/exams/${exam.id}/audit-history`)
        .set('Authorization', `Bearer ${data.teacher1Token}`);
      expect(teacherRes.status).toBe(200);

      // 3. Non-owning Teacher -> 403 Forbidden
      const otherTeacherRes = await request(app)
        .get(`/api/exams/${exam.id}/audit-history`)
        .set('Authorization', `Bearer ${data.teacher2Token}`);
      expect(otherTeacherRes.status).toBe(403);

      // 4. Student -> 403 Forbidden
      const studentRes = await request(app)
        .get(`/api/exams/${exam.id}/audit-history`)
        .set('Authorization', `Bearer ${data.student1Token}`);
      expect(studentRes.status).toBe(403);
    });

    it('prevents students from resuming sessions once an exam has been emergency-closed (403 Forbidden)', async () => {
      const data = await seedAcademicHierarchy();
      const from = new Date(Date.now() - 10000);
      const to = new Date(Date.now() + 3600000);

      const exam = await ExamModel.create({
        classId: data.classSection1._id,
        courseId: data.course._id,
        termId: data.activeTerm._id,
        teacherId: data.teacher1._id,
        title: 'Emergency Lockout Exam',
        type: ExamType.QUIZ,
        durationMinutes: 30,
        totalMarks: 10,
        availableFrom: from,
        availableTo: to,
        status: ExamStatus.ACTIVE,
      });

      await QuestionModel.create({
        examId: exam._id,
        order: 1,
        type: QuestionType.TRUE_FALSE,
        prompt: 'Lockout prompt',
        correctAnswer: true,
        points: 10,
      });

      // Student 1 starts session
      const startRes = await request(app)
        .post(`/api/exams/${exam.id}/start-session`)
        .set('Authorization', `Bearer ${data.student1Token}`);
      expect(startRes.status).toBe(201);
      expect(startRes.body.data.session.status).toBe(SessionStatus.ACTIVE);

      // Admin emergency-closes exam
      const closeRes = await request(app)
        .patch(`/api/exams/${exam.id}/status`)
        .set('Authorization', `Bearer ${data.adminToken}`)
        .send({
          status: ExamStatus.CLOSED,
          expectedCurrentStatus: ExamStatus.ACTIVE,
          reason: 'Emergency closed due to cheating incident detected',
        });
      expect(closeRes.status).toBe(200);

      // Student 1 tries to resume sitting -> 403 Forbidden
      const resumeRes = await request(app)
        .post(`/api/exams/${exam.id}/start-session`)
        .set('Authorization', `Bearer ${data.student1Token}`);
      expect(resumeRes.status).toBe(403);
      expect(resumeRes.body.error.message).toMatch(/not currently open for sitting/i);
    });
  });

  describe('8. Student Examination Discovery, Attempt Engine & Session Recovery (Stage 3F.1)', () => {
    it('enforces student-only role on GET /api/exams/student/my-exams and returns non-draft exams for enrolled classes', async () => {
      const data = await seedAcademicHierarchy();
      const from = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      const to = new Date(Date.now() + 60 * 60 * 1000).toISOString();

      // 1. Role enforcement: Teacher and Admin rejected with 403 Forbidden
      const teacherRes = await request(app)
        .get('/api/exams/student/my-exams')
        .set('Authorization', `Bearer ${data.teacher1Token}`);
      expect(teacherRes.status).toBe(403);

      const adminRes = await request(app)
        .get('/api/exams/student/my-exams')
        .set('Authorization', `Bearer ${data.adminToken}`);
      expect(adminRes.status).toBe(403);

      // 2. Unenrolled student (student2) has zero exams
      const unenrolledDiscovery = await request(app)
        .get('/api/exams/student/my-exams')
        .set('Authorization', `Bearer ${data.student2Token}`);
      expect(unenrolledDiscovery.status).toBe(200);
      expect(unenrolledDiscovery.body.data.items).toEqual([]);
      expect(unenrolledDiscovery.body.data.total).toBe(0);

      // 3. Teacher creates a DRAFT exam and a SCHEDULED exam in classSection1
      const draftExam = await ExamModel.create({
        classId: data.classSection1._id,
        courseId: data.course._id,
        termId: data.activeTerm._id,
        teacherId: data.teacher1._id,
        title: 'Draft Discovery Exam',
        type: ExamType.QUIZ,
        durationMinutes: 30,
        totalMarks: 10,
        availableFrom: from,
        availableTo: to,
        status: ExamStatus.DRAFT,
        showCorrectAnswers: ShowCorrectAnswers.NEVER,
        shuffleQuestions: false,
      });

      const scheduledExam = await ExamModel.create({
        classId: data.classSection1._id,
        courseId: data.course._id,
        termId: data.activeTerm._id,
        teacherId: data.teacher1._id,
        title: 'Scheduled Discovery Exam',
        type: ExamType.MIDTERM,
        durationMinutes: 60,
        totalMarks: 25,
        availableFrom: from,
        availableTo: to,
        status: ExamStatus.SCHEDULED,
        showCorrectAnswers: ShowCorrectAnswers.NEVER,
        shuffleQuestions: false,
      });

      // Add a question to scheduled exam
      await QuestionModel.create({
        examId: scheduledExam._id,
        order: 1,
        type: QuestionType.TRUE_FALSE,
        prompt: 'Discovery question prompt',
        correctAnswer: true,
        points: 5,
        difficulty: QuestionDifficulty.EASY,
      });

      // 4. Enrolled student (student1) calls discovery
      const studentDiscovery = await request(app)
        .get('/api/exams/student/my-exams')
        .set('Authorization', `Bearer ${data.student1Token}`);
      expect(studentDiscovery.status).toBe(200);
      expect(studentDiscovery.body.success).toBe(true);

      const items = studentDiscovery.body.data.items;
      expect(items.length).toBe(1);
      // DRAFT exam must NEVER be exposed
      expect(items.some((i: { id: string }) => i.id === draftExam.id)).toBe(false);

      // Scheduled exam is present
      const foundScheduled = items.find((i: { id: string }) => i.id === scheduledExam.id);
      expect(foundScheduled).toBeDefined();
      expect(foundScheduled.title).toBe('Scheduled Discovery Exam');
      expect(foundScheduled.sittingStatus).toBe('not_started');
      expect(foundScheduled.questionCount).toBe(1);
      expect(foundScheduled.class.sectionCode).toBe(data.classSection1.sectionCode);
      expect(foundScheduled.course.code).toBe(data.course.code);
      expect(foundScheduled.term.code).toBe(data.activeTerm.code);
      expect(foundScheduled.teacher.email).toBe(data.teacher1.email);
    });

    it('correctly maps sittingStatus to active, submitted, expired, and missed in discovery', async () => {
      const data = await seedAcademicHierarchy();
      const now = Date.now();
      const activeFrom = new Date(now - 10 * 60 * 1000).toISOString();
      const activeTo = new Date(now + 60 * 60 * 1000).toISOString();
      const pastFrom = new Date(now - 60 * 60 * 1000).toISOString();
      const pastTo = new Date(now - 10 * 60 * 1000).toISOString();

      // Exam 1: Active session
      const exam1 = await ExamModel.create({
        classId: data.classSection1._id,
        courseId: data.course._id,
        termId: data.activeTerm._id,
        teacherId: data.teacher1._id,
        title: 'Status Test - Active Session',
        type: ExamType.QUIZ,
        durationMinutes: 30,
        totalMarks: 10,
        availableFrom: activeFrom,
        availableTo: activeTo,
        status: ExamStatus.ACTIVE,
        showCorrectAnswers: ShowCorrectAnswers.NEVER,
        shuffleQuestions: false,
      });

      // Exam 2: Submitted session
      const exam2 = await ExamModel.create({
        classId: data.classSection1._id,
        courseId: data.course._id,
        termId: data.activeTerm._id,
        teacherId: data.teacher1._id,
        title: 'Status Test - Submitted Session',
        type: ExamType.QUIZ,
        durationMinutes: 30,
        totalMarks: 10,
        availableFrom: activeFrom,
        availableTo: activeTo,
        status: ExamStatus.ACTIVE,
        showCorrectAnswers: ShowCorrectAnswers.NEVER,
        shuffleQuestions: false,
      });

      // Exam 3: Expired session
      const exam3 = await ExamModel.create({
        classId: data.classSection1._id,
        courseId: data.course._id,
        termId: data.activeTerm._id,
        teacherId: data.teacher1._id,
        title: 'Status Test - Expired Session',
        type: ExamType.QUIZ,
        durationMinutes: 30,
        totalMarks: 10,
        availableFrom: activeFrom,
        availableTo: activeTo,
        status: ExamStatus.ACTIVE,
        showCorrectAnswers: ShowCorrectAnswers.NEVER,
        shuffleQuestions: false,
      });

      // Exam 4: Missed sitting (availability closed in past, no session started)
      const exam4 = await ExamModel.create({
        classId: data.classSection1._id,
        courseId: data.course._id,
        termId: data.activeTerm._id,
        teacherId: data.teacher1._id,
        title: 'Status Test - Missed Exam',
        type: ExamType.QUIZ,
        durationMinutes: 30,
        totalMarks: 10,
        availableFrom: pastFrom,
        availableTo: pastTo,
        status: ExamStatus.SCHEDULED,
        showCorrectAnswers: ShowCorrectAnswers.NEVER,
        shuffleQuestions: false,
      });

      // Create session for Exam 1 (active)
      await ExamSessionModel.create({
        examId: exam1._id,
        studentId: data.student1._id,
        classId: data.classSection1._id,
        status: SessionStatus.ACTIVE,
        startedAt: new Date(now - 5 * 60 * 1000),
        expiresAt: new Date(now + 25 * 60 * 1000),
      });

      // Create session for Exam 2 (submitted)
      await ExamSessionModel.create({
        examId: exam2._id,
        studentId: data.student1._id,
        classId: data.classSection1._id,
        status: SessionStatus.SUBMITTED,
        startedAt: new Date(now - 20 * 60 * 1000),
        expiresAt: new Date(now + 10 * 60 * 1000),
        submittedAt: new Date(now - 5 * 60 * 1000),
        submissionType: SubmissionType.MANUAL,
      });

      // Create session for Exam 3 (active in DB but expired by time)
      await ExamSessionModel.create({
        examId: exam3._id,
        studentId: data.student1._id,
        classId: data.classSection1._id,
        status: SessionStatus.ACTIVE,
        startedAt: new Date(now - 40 * 60 * 1000),
        expiresAt: new Date(now - 10 * 60 * 1000), // Expired 10 min ago
      });

      const discoveryRes = await request(app)
        .get('/api/exams/student/my-exams')
        .set('Authorization', `Bearer ${data.student1Token}`);

      expect(discoveryRes.status).toBe(200);
      const items = discoveryRes.body.data.items;

      const item1 = items.find((i: { id: string }) => i.id === exam1.id);
      expect(item1.sittingStatus).toBe('active');
      expect(item1.session.status).toBe(SessionStatus.ACTIVE);

      const item2 = items.find((i: { id: string }) => i.id === exam2.id);
      expect(item2.sittingStatus).toBe('submitted');
      expect(item2.session.status).toBe(SessionStatus.SUBMITTED);
      expect(item2.session.submissionType).toBe(SubmissionType.MANUAL);

      const item3 = items.find((i: { id: string }) => i.id === exam3.id);
      expect(item3.sittingStatus).toBe('expired');
      expect(item3.session.status).toBe(SessionStatus.EXPIRED);
      expect(item3.session.submissionType).toBe(SubmissionType.AUTO_TIMER);

      const item4 = items.find((i: { id: string }) => i.id === exam4.id);
      expect(item4.sittingStatus).toBe('missed');
      expect(item4.session).toBeUndefined();
    });

    it('persists deterministic questionOrder with shuffleQuestions: true and restores exact ordering upon session resumption', async () => {
      const data = await seedAcademicHierarchy();
      const from = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      const to = new Date(Date.now() + 60 * 60 * 1000).toISOString();

      const exam = await ExamModel.create({
        classId: data.classSection1._id,
        courseId: data.course._id,
        termId: data.activeTerm._id,
        teacherId: data.teacher1._id,
        title: 'Deterministic Shuffled Exam',
        type: ExamType.FINAL,
        durationMinutes: 45,
        totalMarks: 20,
        availableFrom: from,
        availableTo: to,
        status: ExamStatus.ACTIVE,
        showCorrectAnswers: ShowCorrectAnswers.NEVER,
        shuffleQuestions: true, // Shuffling enabled
      });

      // Create 5 questions
      const qDocs = [];
      for (let i = 1; i <= 5; i++) {
        const q = await QuestionModel.create({
          examId: exam._id,
          order: i,
          type: QuestionType.MCQ_SINGLE,
          prompt: `Question prompt number ${i}`,
          options: [
            { id: 'opt_1', text: `Option 1 for Q${i}` },
            { id: 'opt_2', text: `Option 2 for Q${i}` },
          ],
          correctAnswer: 'opt_1',
          explanation: `Teacher explanation for Q${i}`,
          points: 4,
          difficulty: QuestionDifficulty.MEDIUM,
        });
        qDocs.push(q);
      }

      // Student 1 starts session (POST /api/exams/:id/start-session)
      const startRes = await request(app)
        .post(`/api/exams/${exam.id}/start-session`)
        .set('Authorization', `Bearer ${data.student1Token}`);

      expect(startRes.status).toBe(201);
      expect(startRes.body.data.session.status).toBe(SessionStatus.ACTIVE);
      expect(startRes.body.data.session.totalQuestions).toBe(5);
      expect(startRes.body.data.session.answeredCount).toBe(0);
      expect(startRes.body.data.session.serverTime).toBeDefined();

      const questionsOrder1 = startRes.body.data.questions.map((q: { id: string }) => q.id);
      expect(questionsOrder1).toHaveLength(5);

      // Verify privacy: correctAnswer and explanation are stripped!
      for (const q of startRes.body.data.questions) {
        expect(q.correctAnswer).toBeUndefined();
        expect(q.explanation).toBeUndefined();
      }

      // Check DB persisted questionOrder
      const sessionInDb = await ExamSessionModel.findOne({
        examId: exam._id,
        studentId: data.student1._id,
      });
      expect(sessionInDb).toBeDefined();
      expect(sessionInDb!.questionOrder).toEqual(questionsOrder1);

      // Student 1 resumes session (POST /api/exams/:id/start-session) -> HTTP 200
      const resumeRes = await request(app)
        .post(`/api/exams/${exam.id}/start-session`)
        .set('Authorization', `Bearer ${data.student1Token}`);

      expect(resumeRes.status).toBe(200);
      const resumedQuestionsOrder = resumeRes.body.data.questions.map((q: { id: string }) => q.id);
      // Ordering MUST be identical to the initially established questionOrder
      expect(resumedQuestionsOrder).toEqual(questionsOrder1);

      // Recover via GET /api/exams/:id/my-session
      const recoveryRes = await request(app)
        .get(`/api/exams/${exam.id}/my-session`)
        .set('Authorization', `Bearer ${data.student1Token}`);

      expect(recoveryRes.status).toBe(200);
      const recoveryQuestionsOrder = recoveryRes.body.data.questions.map((q: { id: string }) => q.id);
      expect(recoveryQuestionsOrder).toEqual(questionsOrder1);
    });

    it('safely recovers active and submitted sessions via GET /api/exams/:id/my-session and restores previously saved answers', async () => {
      const data = await seedAcademicHierarchy();
      const from = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      const to = new Date(Date.now() + 60 * 60 * 1000).toISOString();

      const exam = await ExamModel.create({
        classId: data.classSection1._id,
        courseId: data.course._id,
        termId: data.activeTerm._id,
        teacherId: data.teacher1._id,
        title: 'Answers Restoration Recovery Exam',
        type: ExamType.QUIZ,
        durationMinutes: 30,
        totalMarks: 10,
        availableFrom: from,
        availableTo: to,
        status: ExamStatus.ACTIVE,
        showCorrectAnswers: ShowCorrectAnswers.NEVER,
        shuffleQuestions: false,
      });

      const q1 = await QuestionModel.create({
        examId: exam._id,
        order: 1,
        type: QuestionType.MCQ_SINGLE,
        prompt: 'Recovery question 1',
        options: [
          { id: 'opt_a', text: 'Option A' },
          { id: 'opt_b', text: 'Option B' },
        ],
        correctAnswer: 'opt_a',
        points: 5,
        difficulty: QuestionDifficulty.EASY,
      });

      // Student 1 starts session
      const startRes = await request(app)
        .post(`/api/exams/${exam.id}/start-session`)
        .set('Authorization', `Bearer ${data.student1Token}`);
      expect(startRes.status).toBe(201);
      const sessionId = startRes.body.data.session.id;

      // Simulate student saving an answer in the database
      const savedDate = new Date();
      await ExamSessionModel.updateOne(
        { _id: sessionId },
        {
          $set: {
            [`answers.${q1._id.toString()}`]: {
              questionId: q1._id.toString(),
              value: 'opt_a',
              savedAt: savedDate,
              flaggedForReview: true,
            },
          },
        },
      );

      // Student 1 calls GET /api/exams/:id/my-session to recover state
      const recoveryRes = await request(app)
        .get(`/api/exams/${exam.id}/my-session`)
        .set('Authorization', `Bearer ${data.student1Token}`);

      expect(recoveryRes.status).toBe(200);
      expect(recoveryRes.body.success).toBe(true);
      expect(recoveryRes.body.data.session.id).toBe(sessionId);
      expect(recoveryRes.body.data.session.status).toBe(SessionStatus.ACTIVE);
      expect(recoveryRes.body.data.session.answeredCount).toBe(1);

      // Restored saved answers
      const answersMap = recoveryRes.body.data.answers;
      expect(answersMap[q1._id.toString()]).toBeDefined();
      expect(answersMap[q1._id.toString()].value).toBe('opt_a');
      expect(answersMap[q1._id.toString()].flaggedForReview).toBe(true);

      // Student 2 (no session) calls GET /api/exams/:id/my-session -> 404 Not Found
      const student2Res = await request(app)
        .get(`/api/exams/${exam.id}/my-session`)
        .set('Authorization', `Bearer ${data.student2Token}`);
      expect(student2Res.status).toBe(404);
      expect(student2Res.body.error.message).toMatch(/no examination session found/i);

      // Admin emergency-closes the examination
      const closeRes = await request(app)
        .patch(`/api/exams/${exam.id}/status`)
        .set('Authorization', `Bearer ${data.adminToken}`)
        .send({
          status: ExamStatus.CLOSED,
          expectedCurrentStatus: ExamStatus.ACTIVE,
          reason: 'Emergency closed for proctoring audit',
        });
      expect(closeRes.status).toBe(200);

      // Student 1 calls recovery on emergency-closed exam: returns 200 with SUBMITTED and admin_force_submit
      const forceClosedRecovery = await request(app)
        .get(`/api/exams/${exam.id}/my-session`)
        .set('Authorization', `Bearer ${data.student1Token}`);
      expect(forceClosedRecovery.status).toBe(200);
      expect(forceClosedRecovery.body.data.session.status).toBe(SessionStatus.SUBMITTED);
      expect(forceClosedRecovery.body.data.session.submissionType).toBe(SubmissionType.ADMIN_FORCE_SUBMIT);
      // Saved answers are still intact
      expect(forceClosedRecovery.body.data.answers[q1._id.toString()].value).toBe('opt_a');
    });

    it('locks out expired sessions past time limit, atomically marking them EXPIRED with AUTO_TIMER and rejecting resumption with 403', async () => {
      const data = await seedAcademicHierarchy();
      const from = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      const to = new Date(Date.now() + 60 * 60 * 1000).toISOString();

      const exam = await ExamModel.create({
        classId: data.classSection1._id,
        courseId: data.course._id,
        termId: data.activeTerm._id,
        teacherId: data.teacher1._id,
        title: 'Expiry Lockout Exam',
        type: ExamType.QUIZ,
        durationMinutes: 30,
        totalMarks: 10,
        availableFrom: from,
        availableTo: to,
        status: ExamStatus.ACTIVE,
        showCorrectAnswers: ShowCorrectAnswers.NEVER,
        shuffleQuestions: false,
      });

      // Student starts session
      const startRes = await request(app)
        .post(`/api/exams/${exam.id}/start-session`)
        .set('Authorization', `Bearer ${data.student1Token}`);
      expect(startRes.status).toBe(201);
      const sessionId = startRes.body.data.session.id;

      // Force session timer into the past (started 30 minutes + 5 seconds ago)
      const pastStartedAt = new Date(Date.now() - 30 * 60 * 1000 - 5000);
      const pastExpiresAt = new Date(pastStartedAt.getTime() + 30 * 60 * 1000);
      await ExamSessionModel.updateOne(
        { _id: sessionId },
        { $set: { startedAt: pastStartedAt, expiresAt: pastExpiresAt } },
      );

      // Student attempts to resume session via start-session endpoint -> 403 Forbidden
      const resumeRes = await request(app)
        .post(`/api/exams/${exam.id}/start-session`)
        .set('Authorization', `Bearer ${data.student1Token}`);
      expect(resumeRes.status).toBe(403);
      expect(resumeRes.body.error.message).toMatch(/expired and cannot be resumed/i);

      // Verify in DB that session was transitioned to EXPIRED with AUTO_TIMER
      const sessionInDb = await ExamSessionModel.findById(sessionId);
      expect(sessionInDb!.status).toBe(SessionStatus.EXPIRED);
      expect(sessionInDb!.submissionType).toBe(SubmissionType.AUTO_TIMER);

      // Student checks session recovery via GET /api/exams/:id/my-session
      const recoveryRes = await request(app)
        .get(`/api/exams/${exam.id}/my-session`)
        .set('Authorization', `Bearer ${data.student1Token}`);
      expect(recoveryRes.status).toBe(200);
      expect(recoveryRes.body.data.session.status).toBe(SessionStatus.EXPIRED);
      expect(recoveryRes.body.data.session.submissionType).toBe(SubmissionType.AUTO_TIMER);
    });
  });

  describe('9. Stage 3F.2 Exam Session Attempt Engine: Autosave, OCC, Manual Submission, Expiry & Concurrency', () => {
    async function createStandardActiveExamWithQuestions(
      data: Awaited<ReturnType<typeof seedAcademicHierarchy>>,
      options: { durationMinutes?: number; availableMinutes?: number; availableFromMinutesAgo?: number } = {},
    ) {
      const fromMinutesAgo = options.availableFromMinutesAgo ?? 10;
      const durationMinutes = options.durationMinutes ?? 45;
      const availableMinutes = options.availableMinutes ?? 60;

      const from = new Date(Date.now() - fromMinutesAgo * 60 * 1000).toISOString();
      const to = new Date(Date.now() + availableMinutes * 60 * 1000).toISOString();

      const exam = await ExamModel.create({
        classId: data.classSection1._id,
        courseId: data.course._id,
        termId: data.activeTerm._id,
        teacherId: data.teacher1._id,
        title: 'Attempt Engine Comprehensive Exam',
        type: ExamType.MIDTERM,
        durationMinutes,
        totalMarks: 30,
        availableFrom: from,
        availableTo: to,
        status: ExamStatus.ACTIVE,
        showCorrectAnswers: ShowCorrectAnswers.NEVER,
        shuffleQuestions: false,
      });

      const qMcqSingle = await QuestionModel.create({
        examId: exam._id,
        order: 1,
        type: QuestionType.MCQ_SINGLE,
        prompt: 'Which planet is known as the Red Planet?',
        options: [
          { id: 'opt-1', text: 'Venus' },
          { id: 'opt-2', text: 'Mars' },
          { id: 'opt-3', text: 'Jupiter' },
          { id: 'opt-4', text: 'Saturn' },
        ],
        correctAnswer: 'opt-2',
        explanation: 'Mars appears red due to iron oxide.',
        points: 5,
        difficulty: QuestionDifficulty.EASY,
      });

      const qMcqMulti = await QuestionModel.create({
        examId: exam._id,
        order: 2,
        type: QuestionType.MCQ_MULTI,
        prompt: 'Select all prime numbers below 10:',
        options: [
          { id: 'opt-m1', text: '2' },
          { id: 'opt-m2', text: '3' },
          { id: 'opt-m3', text: '4' },
          { id: 'opt-m4', text: '5' },
        ],
        correctAnswer: ['opt-m1', 'opt-m2', 'opt-m4'],
        explanation: '2, 3, and 5 are prime numbers.',
        points: 5,
        difficulty: QuestionDifficulty.MEDIUM,
      });

      const qTrueFalse = await QuestionModel.create({
        examId: exam._id,
        order: 3,
        type: QuestionType.TRUE_FALSE,
        prompt: 'Water boils at 100 degrees Celsius at standard atmospheric pressure.',
        correctAnswer: true,
        explanation: 'Standard atmospheric boiling point is 100C.',
        points: 5,
        difficulty: QuestionDifficulty.EASY,
      });

      const qShortAnswer = await QuestionModel.create({
        examId: exam._id,
        order: 4,
        type: QuestionType.SHORT_ANSWER,
        prompt: 'Define polymorphism in object-oriented programming.',
        correctAnswer: 'Ability of different types to respond to the same interface.',
        points: 5,
        difficulty: QuestionDifficulty.MEDIUM,
      });

      const qEssay = await QuestionModel.create({
        examId: exam._id,
        order: 5,
        type: QuestionType.ESSAY,
        prompt: 'Discuss the architectural implications of ACID transactions in distributed systems.',
        correctAnswer: 'Detailed rubric on distributed ACID transactions...',
        points: 10,
        difficulty: QuestionDifficulty.HARD,
      });

      return {
        exam,
        qMcqSingle,
        qMcqMulti,
        qTrueFalse,
        qShortAnswer,
        qEssay,
      };
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 9.1 Security, Authentication, Authorization, Enrollment & Ownership
    // ─────────────────────────────────────────────────────────────────────────
    describe('9.1 Security, Authentication, Authorization, Enrollment & Ownership', () => {
      it('rejects unauthenticated requests on all attempt engine endpoints (401 Unauthorized)', async () => {
        const data = await seedAcademicHierarchy();
        const { exam } = await createStandardActiveExamWithQuestions(data);

        const resAnswers = await request(app).post(`/api/exams/${exam.id}/my-session/answers`).send({ answers: [] });
        expect(resAnswers.status).toBe(401);

        const resSubmit = await request(app).post(`/api/exams/${exam.id}/my-session/submit`).send({});
        expect(resSubmit.status).toBe(401);

        const resSync = await request(app).get(`/api/exams/${exam.id}/my-session/sync`);
        expect(resSync.status).toBe(401);
      });

      it('rejects non-student roles (TEACHER, ADMIN) with 403 Forbidden', async () => {
        const data = await seedAcademicHierarchy();
        const { exam } = await createStandardActiveExamWithQuestions(data);

        const resTeacher = await request(app)
          .post(`/api/exams/${exam.id}/my-session/answers`)
          .set('Authorization', `Bearer ${data.teacher1Token}`)
          .send({ answers: [] });
        expect(resTeacher.status).toBe(403);

        const resAdmin = await request(app)
          .post(`/api/exams/${exam.id}/my-session/submit`)
          .set('Authorization', `Bearer ${data.adminToken}`)
          .send({});
        expect(resAdmin.status).toBe(403);

        const resTeacherSync = await request(app)
          .get(`/api/exams/${exam.id}/my-session/sync`)
          .set('Authorization', `Bearer ${data.teacher1Token}`);
        expect(resTeacherSync.status).toBe(403);
      });

      it('rejects student accounts that are inactive or unapproved (403 Forbidden)', async () => {
        const data = await seedAcademicHierarchy();
        const { exam } = await createStandardActiveExamWithQuestions(data);

        const bcrypt = await import('bcryptjs');
        await User.create({
          name: 'Deactivated Student',
          email: 'deactivated.student@university.edu',
          passwordHash: await bcrypt.hash('Password123!', 4),
          role: UserRole.STUDENT,
          status: UserStatus.DEACTIVATED,
          applicationStatus: ApplicationStatus.APPROVED,
          studentFid: 'FID-2026-888001',
        });
        const deactivatedToken = await getAccessToken('deactivated.student@university.edu');

        await User.create({
          name: 'Unapproved Student',
          email: 'unapproved.student@university.edu',
          passwordHash: await bcrypt.hash('Password123!', 4),
          role: UserRole.STUDENT,
          status: UserStatus.ACTIVE,
          applicationStatus: ApplicationStatus.PENDING,
          studentFid: 'FID-2026-888002',
        });
        const unapprovedToken = await getAccessToken('unapproved.student@university.edu');

        const resDeactivated = await request(app)
          .post(`/api/exams/${exam.id}/my-session/answers`)
          .set('Authorization', `Bearer ${deactivatedToken}`)
          .send({ answers: [] });
        expect([401, 403]).toContain(resDeactivated.status);

        const resUnapproved = await request(app)
          .post(`/api/exams/${exam.id}/my-session/submit`)
          .set('Authorization', `Bearer ${unapprovedToken}`)
          .send({});
        expect([401, 403]).toContain(resUnapproved.status);
      });

      it('rejects unenrolled and withdrawn students with 403 Forbidden', async () => {
        const data = await seedAcademicHierarchy();
        const { exam } = await createStandardActiveExamWithQuestions(data);

        // student2 is not enrolled in classSection1
        const resUnenrolled = await request(app)
          .post(`/api/exams/${exam.id}/my-session/answers`)
          .set('Authorization', `Bearer ${data.student2Token}`)
          .send({ answers: [] });
        expect(resUnenrolled.status).toBe(403);
        expect(resUnenrolled.body.error.message).toMatch(/not actively enrolled/i);

        // studentWithdrawn has EnrollmentStatus.WITHDRAWN
        const resWithdrawn = await request(app)
          .post(`/api/exams/${exam.id}/my-session/submit`)
          .set('Authorization', `Bearer ${data.studentWithdrawnToken}`)
          .send({});
        expect(resWithdrawn.status).toBe(403);
        expect(resWithdrawn.body.error.message).toMatch(/not actively enrolled/i);
      });

      it('strictly enforces session ownership: student cannot access another student sitting', async () => {
        const data = await seedAcademicHierarchy();
        const { exam, qMcqSingle } = await createStandardActiveExamWithQuestions(data);

        // Also enroll student2 in classSection1
        await EnrollmentModel.create({
          classId: data.classSection1._id,
          studentId: data.student2._id,
          status: EnrollmentStatus.ENROLLED,
          enrolledAt: new Date(),
        });

        // Student 1 starts session
        const startRes = await request(app)
          .post(`/api/exams/${exam.id}/start-session`)
          .set('Authorization', `Bearer ${data.student1Token}`);
        expect(startRes.status).toBe(201);

        // Student 2 attempts to autosave to Student 1's exam without starting own sitting
        const resAnswers = await request(app)
          .post(`/api/exams/${exam.id}/my-session/answers`)
          .set('Authorization', `Bearer ${data.student2Token}`)
          .send({
            answers: [{ questionId: qMcqSingle.id, value: 'opt-1', clientVersion: 1 }],
          });
        // Student 2 has no sitting -> 404
        expect(resAnswers.status).toBe(404);
        expect(resAnswers.body.error.message).toMatch(/no examination session found/i);
      });

      it('CRITICAL SECURITY: never exposes correctAnswer, explanation, or rubrics in student responses across all sitting endpoints', async () => {
        const data = await seedAcademicHierarchy();
        const { exam, qMcqSingle } = await createStandardActiveExamWithQuestions(data);

        // Start session
        const startRes = await request(app)
          .post(`/api/exams/${exam.id}/start-session`)
          .set('Authorization', `Bearer ${data.student1Token}`);
        expect(startRes.status).toBe(201);
        expect(JSON.stringify(startRes.body)).not.toMatch(/iron oxide|rubric/i);
        expect(startRes.body.data.questions[0].correctAnswer).toBeUndefined();
        expect(startRes.body.data.questions[0].explanation).toBeUndefined();

        // Autosave
        const saveRes = await request(app)
          .post(`/api/exams/${exam.id}/my-session/answers`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({
            answers: [{ questionId: qMcqSingle.id, value: 'opt-2', clientVersion: 1 }],
          });
        expect(saveRes.status).toBe(200);
        expect(JSON.stringify(saveRes.body)).not.toMatch(/iron oxide|rubric/i);

        // Sync
        const syncRes = await request(app)
          .get(`/api/exams/${exam.id}/my-session/sync`)
          .set('Authorization', `Bearer ${data.student1Token}`);
        expect(syncRes.status).toBe(200);
        expect(JSON.stringify(syncRes.body)).not.toMatch(/iron oxide|rubric/i);

        // Submit
        const submitRes = await request(app)
          .post(`/api/exams/${exam.id}/my-session/submit`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({});
        expect(submitRes.status).toBe(200);
        expect(JSON.stringify(submitRes.body)).not.toMatch(/iron oxide|rubric/i);
      });
    });

    // ─────────────────────────────────────────────────────────────────────────
    // 9.2 Batch Autosave Across All Five Question Types & Validation
    // ─────────────────────────────────────────────────────────────────────────
    describe('9.2 Batch Autosave Across All Five Question Types & Validation', () => {
      it('autosaves valid answers across all five question types in a single batch (HTTP 200)', async () => {
        const data = await seedAcademicHierarchy();
        const { exam, qMcqSingle, qMcqMulti, qTrueFalse, qShortAnswer, qEssay } =
          await createStandardActiveExamWithQuestions(data);

        await request(app)
          .post(`/api/exams/${exam.id}/start-session`)
          .set('Authorization', `Bearer ${data.student1Token}`);

        const payload = {
          answers: [
            { questionId: qMcqSingle.id, value: 'opt-2', clientVersion: 1 },
            { questionId: qMcqMulti.id, value: ['opt-m1', 'opt-m2'], clientVersion: 1 },
            { questionId: qTrueFalse.id, value: true, clientVersion: 1 },
            { questionId: qShortAnswer.id, value: 'Polymorphism enables uniform interface execution', clientVersion: 1 },
            { questionId: qEssay.id, value: 'ACID transactions guarantee atomicity, consistency, isolation, and durability.', clientVersion: 1 },
          ],
        };

        const saveRes = await request(app)
          .post(`/api/exams/${exam.id}/my-session/answers`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send(payload);

        expect(saveRes.status).toBe(200);
        expect(saveRes.body.success).toBe(true);
        expect(saveRes.body.data.answeredCount).toBe(5);
        expect(saveRes.body.data.results).toHaveLength(5);
        for (const item of saveRes.body.data.results) {
          expect(item.status).toBe('saved');
          expect(item.version).toBe(1);
          expect(item.savedAt).toBeDefined();
        }

        // Verify database persistence
        const sessionInDb = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student1._id });
        expect(sessionInDb!.answeredCount).toBe(5);
        expect(sessionInDb!.answers.get(qMcqSingle.id)?.value).toBe('opt-2');
        expect(sessionInDb!.answers.get(qMcqMulti.id)?.value).toEqual(['opt-m1', 'opt-m2']);
        expect(sessionInDb!.answers.get(qTrueFalse.id)?.value).toBe(true);
        expect(sessionInDb!.answers.get(qShortAnswer.id)?.value).toBe('Polymorphism enables uniform interface execution');
        expect(sessionInDb!.answers.get(qEssay.id)?.value).toBe('ACID transactions guarantee atomicity, consistency, isolation, and durability.');
      });

      it('autosaves approved clearing values for each question type and updates answeredCount to 0', async () => {
        const data = await seedAcademicHierarchy();
        const { exam, qMcqSingle, qMcqMulti, qTrueFalse, qShortAnswer, qEssay } =
          await createStandardActiveExamWithQuestions(data);

        await request(app)
          .post(`/api/exams/${exam.id}/start-session`)
          .set('Authorization', `Bearer ${data.student1Token}`);

        // Initial save: answeredCount becomes 5
        await request(app)
          .post(`/api/exams/${exam.id}/my-session/answers`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({
            answers: [
              { questionId: qMcqSingle.id, value: 'opt-2', clientVersion: 1 },
              { questionId: qMcqMulti.id, value: ['opt-m1'], clientVersion: 1 },
              { questionId: qTrueFalse.id, value: false, clientVersion: 1 },
              { questionId: qShortAnswer.id, value: 'Answer text', clientVersion: 1 },
              { questionId: qEssay.id, value: 'Essay text', clientVersion: 1 },
            ],
          });

        // Clearing payload: V1 -> V2
        const clearPayload = {
          answers: [
            { questionId: qMcqSingle.id, value: null, clientVersion: 2 },
            { questionId: qMcqMulti.id, value: [], clientVersion: 2 },
            { questionId: qTrueFalse.id, value: null, clientVersion: 2 },
            { questionId: qShortAnswer.id, value: '', clientVersion: 2 },
            { questionId: qEssay.id, value: '', clientVersion: 2 },
          ],
        };

        const clearRes = await request(app)
          .post(`/api/exams/${exam.id}/my-session/answers`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send(clearPayload);

        expect(clearRes.status).toBe(200);
        expect(clearRes.body.data.answeredCount).toBe(0);
        for (const item of clearRes.body.data.results) {
          expect(item.status).toBe('saved');
          expect(item.version).toBe(2);
        }

        const sessionInDb = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student1._id });
        expect(sessionInDb!.answeredCount).toBe(0);
        expect(sessionInDb!.answers.get(qMcqSingle.id)?.value).toBeNull();
        expect(sessionInDb!.answers.get(qMcqMulti.id)?.value).toEqual([]);
        expect(sessionInDb!.answers.get(qTrueFalse.id)?.value).toBeNull();
        expect(sessionInDb!.answers.get(qShortAnswer.id)?.value).toBe('');
        expect(sessionInDb!.answers.get(qEssay.id)?.value).toBe('');
      });

      it('rejects duplicate question IDs within a single batch with HTTP 422 Unprocessable', async () => {
        const data = await seedAcademicHierarchy();
        const { exam, qMcqSingle } = await createStandardActiveExamWithQuestions(data);

        await request(app)
          .post(`/api/exams/${exam.id}/start-session`)
          .set('Authorization', `Bearer ${data.student1Token}`);

        const duplicatePayload = {
          answers: [
            { questionId: qMcqSingle.id, value: 'opt-1', clientVersion: 1 },
            { questionId: qMcqSingle.id, value: 'opt-2', clientVersion: 1 },
          ],
        };

        const res = await request(app)
          .post(`/api/exams/${exam.id}/my-session/answers`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send(duplicatePayload);

        expect(res.status).toBe(422);
        expect(res.body.error.message).toMatch(/duplicate questionId/i);

        // Verify zero mutations in database
        const sessionInDb = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student1._id });
        expect(sessionInDb!.answers.size).toBe(0);
      });

      it(`enforces maximum batch limit of ${MAX_BATCH_SAVE_ANSWERS} items with HTTP 422`, async () => {
        const data = await seedAcademicHierarchy();
        const { exam } = await createStandardActiveExamWithQuestions(data);

        await request(app)
          .post(`/api/exams/${exam.id}/start-session`)
          .set('Authorization', `Bearer ${data.student1Token}`);

        const oversizedPayload = {
          answers: Array.from({ length: 51 }, (_, i) => ({
            questionId: new mongoose.Types.ObjectId().toString(),
            value: `Answer ${i}`,
            clientVersion: 1,
          })),
        };

        const res = await request(app)
          .post(`/api/exams/${exam.id}/my-session/answers`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send(oversizedPayload);

        expect(res.status).toBe(422);
        expect(res.body.error.message).toMatch(/Invalid batch save answers payload/i);
        expect(JSON.stringify(res.body.error)).toMatch(/cannot save more than 50 answers/i);
      });

      it('preserves submitted text exactly without trimming, but whitespace-only text does not count as answered', async () => {
        const data = await seedAcademicHierarchy();
        const { exam, qShortAnswer, qEssay } = await createStandardActiveExamWithQuestions(data);

        await request(app)
          .post(`/api/exams/${exam.id}/start-session`)
          .set('Authorization', `Bearer ${data.student1Token}`);

        const untrimmedText = '   Exact text with leading and trailing whitespace   ';
        const whitespaceOnly = '   \t\n   ';

        const res = await request(app)
          .post(`/api/exams/${exam.id}/my-session/answers`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({
            answers: [
              { questionId: qShortAnswer.id, value: untrimmedText, clientVersion: 1 },
              { questionId: qEssay.id, value: whitespaceOnly, clientVersion: 1 },
            ],
          });

        expect(res.status).toBe(200);
        // Only untrimmedText has non-whitespace characters -> answeredCount is 1
        expect(res.body.data.answeredCount).toBe(1);

        const sessionInDb = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student1._id });
        expect(sessionInDb!.answers.get(qShortAnswer.id)?.value).toBe(untrimmedText);
        expect(sessionInDb!.answers.get(qEssay.id)?.value).toBe(whitespaceOnly);
        expect(sessionInDb!.answeredCount).toBe(1);
      });

      it('enforces maximum character limits: SHORT_ANSWER (1,000) and ESSAY (50,000)', async () => {
        const data = await seedAcademicHierarchy();
        const { exam, qShortAnswer, qEssay } = await createStandardActiveExamWithQuestions(data);

        await request(app)
          .post(`/api/exams/${exam.id}/start-session`)
          .set('Authorization', `Bearer ${data.student1Token}`);

        const res = await request(app)
          .post(`/api/exams/${exam.id}/my-session/answers`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({
            answers: [
              { questionId: qShortAnswer.id, value: 'a'.repeat(1001), clientVersion: 1 },
              { questionId: qEssay.id, value: 'b'.repeat(50001), clientVersion: 1 },
            ],
          });

        expect(res.status).toBe(200);
        expect(res.body.data.results[0].status).toBe('rejected');
        expect(res.body.data.results[0].error).toMatch(/exceeds maximum length of 1,000 characters/i);
        expect(res.body.data.results[1].status).toBe('rejected');
        expect(res.body.data.results[1].error).toMatch(/exceeds maximum length of 50,000 characters/i);
      });

      it('rejects invalid options, duplicate multi selections, and incorrect types', async () => {
        const data = await seedAcademicHierarchy();
        const { exam, qMcqSingle, qMcqMulti, qTrueFalse } = await createStandardActiveExamWithQuestions(data);

        await request(app)
          .post(`/api/exams/${exam.id}/start-session`)
          .set('Authorization', `Bearer ${data.student1Token}`);

        const randomQId = new mongoose.Types.ObjectId().toString();

        const res = await request(app)
          .post(`/api/exams/${exam.id}/my-session/answers`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({
            answers: [
              { questionId: qMcqSingle.id, value: 'opt-nonexistent', clientVersion: 1 },
              { questionId: qMcqMulti.id, value: ['opt-m1', 'opt-m1'], clientVersion: 1 },
              { questionId: qTrueFalse.id, value: 'true', clientVersion: 1 }, // string instead of boolean
              { questionId: randomQId, value: 'some answer', clientVersion: 1 },
            ],
          });

        expect(res.status).toBe(200);
        expect(res.body.data.results[0].status).toBe('rejected');
        expect(res.body.data.results[0].error).toMatch(/does not belong/i);
        expect(res.body.data.results[1].status).toBe('rejected');
        expect(res.body.data.results[1].error).toMatch(/duplicate.*selections/i);
        expect(res.body.data.results[2].status).toBe('rejected');
        expect(res.body.data.results[2].error).toMatch(/boolean/i);
        expect(res.body.data.results[3].status).toBe('rejected');
        expect(res.body.data.results[3].error).toMatch(/does not belong/i);
      });
    });

    // ─────────────────────────────────────────────────────────────────────────
    // 9.3 Optimistic Concurrency Control (OCC) & Partial Batch Handling
    // ─────────────────────────────────────────────────────────────────────────
    describe('9.3 Optimistic Concurrency Control (OCC) & Partial Batch Handling', () => {
      it('advances answer version sequentially from N to N+1', async () => {
        const data = await seedAcademicHierarchy();
        const { exam, qMcqSingle } = await createStandardActiveExamWithQuestions(data);

        await request(app)
          .post(`/api/exams/${exam.id}/start-session`)
          .set('Authorization', `Bearer ${data.student1Token}`);

        // V1
        const res1 = await request(app)
          .post(`/api/exams/${exam.id}/my-session/answers`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({ answers: [{ questionId: qMcqSingle.id, value: 'opt-1', clientVersion: 1 }] });
        expect(res1.body.data.results[0].status).toBe('saved');
        expect(res1.body.data.results[0].version).toBe(1);

        // V2
        const res2 = await request(app)
          .post(`/api/exams/${exam.id}/my-session/answers`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({ answers: [{ questionId: qMcqSingle.id, value: 'opt-2', clientVersion: 2 }] });
        expect(res2.body.data.results[0].status).toBe('saved');
        expect(res2.body.data.results[0].version).toBe(2);

        const sessionInDb = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student1._id });
        expect(sessionInDb!.answers.get(qMcqSingle.id)?.version).toBe(2);
        expect(sessionInDb!.answers.get(qMcqSingle.id)?.value).toBe('opt-2');
      });

      it('detects stale version conflicts (C <= N): returns status "conflict" and preserves server answer', async () => {
        const data = await seedAcademicHierarchy();
        const { exam, qMcqSingle } = await createStandardActiveExamWithQuestions(data);

        await request(app)
          .post(`/api/exams/${exam.id}/start-session`)
          .set('Authorization', `Bearer ${data.student1Token}`);

        // Advance to V2
        await request(app)
          .post(`/api/exams/${exam.id}/my-session/answers`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({ answers: [{ questionId: qMcqSingle.id, value: 'opt-1', clientVersion: 1 }] });

        await request(app)
          .post(`/api/exams/${exam.id}/my-session/answers`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({ answers: [{ questionId: qMcqSingle.id, value: 'opt-2', clientVersion: 2 }] });

        // Stale V1 attempt
        const resStale1 = await request(app)
          .post(`/api/exams/${exam.id}/my-session/answers`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({ answers: [{ questionId: qMcqSingle.id, value: 'opt-3', clientVersion: 1 }] });

        expect(resStale1.status).toBe(200);
        expect(resStale1.body.data.results[0].status).toBe('conflict');
        expect(resStale1.body.data.results[0].currentVersion).toBe(2);

        // Stale V2 attempt (duplicate version)
        const resStale2 = await request(app)
          .post(`/api/exams/${exam.id}/my-session/answers`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({ answers: [{ questionId: qMcqSingle.id, value: 'opt-3', clientVersion: 2 }] });

        expect(resStale2.status).toBe(200);
        expect(resStale2.body.data.results[0].status).toBe('conflict');
        expect(resStale2.body.data.results[0].currentVersion).toBe(2);

        // Value in database must remain 'opt-2' at version 2
        const sessionInDb = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student1._id });
        expect(sessionInDb!.answers.get(qMcqSingle.id)?.version).toBe(2);
        expect(sessionInDb!.answers.get(qMcqSingle.id)?.value).toBe('opt-2');
      });

      it('detects version gaps (C > N+1): returns status "rejected" and preserves server answer', async () => {
        const data = await seedAcademicHierarchy();
        const { exam, qMcqSingle } = await createStandardActiveExamWithQuestions(data);

        await request(app)
          .post(`/api/exams/${exam.id}/start-session`)
          .set('Authorization', `Bearer ${data.student1Token}`);

        // Current version is 0 (unanswered). Client submits version 3.
        const resGap = await request(app)
          .post(`/api/exams/${exam.id}/my-session/answers`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({ answers: [{ questionId: qMcqSingle.id, value: 'opt-1', clientVersion: 3 }] });

        expect(resGap.status).toBe(200);
        expect(resGap.body.data.results[0].status).toBe('rejected');
        expect(resGap.body.data.results[0].currentVersion).toBe(0);
        expect(resGap.body.data.results[0].error).toMatch(/version gap detected/i);

        const sessionInDb = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student1._id });
        expect(sessionInDb!.answers.has(qMcqSingle.id)).toBe(false);
      });

      it('handles mixed partial batch in transaction: saves valid items while returning conflict and rejection statuses', async () => {
        const data = await seedAcademicHierarchy();
        const { exam, qMcqSingle, qMcqMulti, qTrueFalse } = await createStandardActiveExamWithQuestions(data);

        await request(app)
          .post(`/api/exams/${exam.id}/start-session`)
          .set('Authorization', `Bearer ${data.student1Token}`);

        // Q1 at V1, Q2 at V2, Q3 unanswered (V0)
        await request(app)
          .post(`/api/exams/${exam.id}/my-session/answers`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({ answers: [{ questionId: qMcqSingle.id, value: 'opt-1', clientVersion: 1 }] });

        await request(app)
          .post(`/api/exams/${exam.id}/my-session/answers`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({ answers: [{ questionId: qMcqMulti.id, value: ['opt-m1'], clientVersion: 1 }] });
        await request(app)
          .post(`/api/exams/${exam.id}/my-session/answers`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({ answers: [{ questionId: qMcqMulti.id, value: ['opt-m2'], clientVersion: 2 }] });

        // Mixed batch:
        // Q1: V2 (valid N+1) -> 'saved'
        // Q2: V1 (stale C <= N) -> 'conflict'
        // Q3: V5 (gap C > N+1) -> 'rejected'
        const mixedRes = await request(app)
          .post(`/api/exams/${exam.id}/my-session/answers`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({
            answers: [
              { questionId: qMcqSingle.id, value: 'opt-2', clientVersion: 2 },
              { questionId: qMcqMulti.id, value: ['opt-m3'], clientVersion: 1 },
              { questionId: qTrueFalse.id, value: true, clientVersion: 5 },
            ],
          });

        expect(mixedRes.status).toBe(200);
        const resultMap = new Map(mixedRes.body.data.results.map((r: { questionId: string }) => [r.questionId, r]));

        expect((resultMap.get(qMcqSingle.id) as { status: string }).status).toBe('saved');
        expect((resultMap.get(qMcqMulti.id) as { status: string }).status).toBe('conflict');
        expect((resultMap.get(qTrueFalse.id) as { status: string }).status).toBe('rejected');

        // Check DB state
        const sessionInDb = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student1._id });
        expect(sessionInDb!.answers.get(qMcqSingle.id)?.version).toBe(2);
        expect(sessionInDb!.answers.get(qMcqSingle.id)?.value).toBe('opt-2');
        expect(sessionInDb!.answers.get(qMcqMulti.id)?.version).toBe(2);
        expect(sessionInDb!.answers.get(qMcqMulti.id)?.value).toEqual(['opt-m2']);
        expect(sessionInDb!.answers.has(qTrueFalse.id)).toBe(false);
      });
    });

    // ─────────────────────────────────────────────────────────────────────────
    // 9.4 Manual Examination Submission & Idempotency
    // ─────────────────────────────────────────────────────────────────────────
    describe('9.4 Manual Examination Submission & Idempotency', () => {
      it('submits session without finalAnswers: atomically transitions ACTIVE -> SUBMITTED with MANUAL submissionType', async () => {
        const data = await seedAcademicHierarchy();
        const { exam, qMcqSingle } = await createStandardActiveExamWithQuestions(data);

        await request(app)
          .post(`/api/exams/${exam.id}/start-session`)
          .set('Authorization', `Bearer ${data.student1Token}`);

        await request(app)
          .post(`/api/exams/${exam.id}/my-session/answers`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({ answers: [{ questionId: qMcqSingle.id, value: 'opt-2', clientVersion: 1 }] });

        const submitRes = await request(app)
          .post(`/api/exams/${exam.id}/my-session/submit`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({});

        expect(submitRes.status).toBe(200);
        expect(submitRes.body.success).toBe(true);
        expect(submitRes.body.data.status).toBe(SessionStatus.SUBMITTED);
        expect(submitRes.body.data.submissionType).toBe(SubmissionType.MANUAL);
        expect(submitRes.body.data.submittedAt).toBeDefined();
        expect(submitRes.body.data.answeredCount).toBe(1);

        const sessionInDb = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student1._id });
        expect(sessionInDb!.status).toBe(SessionStatus.SUBMITTED);
        expect(sessionInDb!.submissionType).toBe(SubmissionType.MANUAL);
        expect(sessionInDb!.submittedAt).toBeDefined();

        const submitLog = sessionInDb!.activityLogs.find((l) => l.event === 'SESSION_SUBMITTED');
        expect(submitLog).toBeDefined();
      });

      it('submits session with valid finalAnswers (N+1): updates answers and transitions to SUBMITTED', async () => {
        const data = await seedAcademicHierarchy();
        const { exam, qMcqSingle, qTrueFalse } = await createStandardActiveExamWithQuestions(data);

        await request(app)
          .post(`/api/exams/${exam.id}/start-session`)
          .set('Authorization', `Bearer ${data.student1Token}`);

        const submitRes = await request(app)
          .post(`/api/exams/${exam.id}/my-session/submit`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({
            finalAnswers: [
              { questionId: qMcqSingle.id, value: 'opt-2', clientVersion: 1 },
              { questionId: qTrueFalse.id, value: true, clientVersion: 1 },
            ],
          });

        expect(submitRes.status).toBe(200);
        expect(submitRes.body.data.status).toBe(SessionStatus.SUBMITTED);
        expect(submitRes.body.data.answeredCount).toBe(2);

        const sessionInDb = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student1._id });
        expect(sessionInDb!.status).toBe(SessionStatus.SUBMITTED);
        expect(sessionInDb!.answers.get(qMcqSingle.id)?.value).toBe('opt-2');
        expect(sessionInDb!.answers.get(qTrueFalse.id)?.value).toBe(true);
      });

      it('preserves existing answers when finalAnswers contains stale versions (C <= N)', async () => {
        const data = await seedAcademicHierarchy();
        const { exam, qMcqSingle } = await createStandardActiveExamWithQuestions(data);

        await request(app)
          .post(`/api/exams/${exam.id}/start-session`)
          .set('Authorization', `Bearer ${data.student1Token}`);

        // Save V1 -> V2
        await request(app)
          .post(`/api/exams/${exam.id}/my-session/answers`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({ answers: [{ questionId: qMcqSingle.id, value: 'opt-2', clientVersion: 1 }] });
        await request(app)
          .post(`/api/exams/${exam.id}/my-session/answers`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({ answers: [{ questionId: qMcqSingle.id, value: 'opt-3', clientVersion: 2 }] });

        // Submit with stale V1
        const submitRes = await request(app)
          .post(`/api/exams/${exam.id}/my-session/submit`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({
            finalAnswers: [{ questionId: qMcqSingle.id, value: 'opt-1', clientVersion: 1 }],
          });

        expect(submitRes.status).toBe(200);
        const sessionInDb = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student1._id });
        expect(sessionInDb!.status).toBe(SessionStatus.SUBMITTED);
        // Must preserve V2
        expect(sessionInDb!.answers.get(qMcqSingle.id)?.version).toBe(2);
        expect(sessionInDb!.answers.get(qMcqSingle.id)?.value).toBe('opt-3');
      });

      it('aborts submission transaction with HTTP 422 when finalAnswers contains a version gap (C > N+1)', async () => {
        const data = await seedAcademicHierarchy();
        const { exam, qMcqSingle } = await createStandardActiveExamWithQuestions(data);

        await request(app)
          .post(`/api/exams/${exam.id}/start-session`)
          .set('Authorization', `Bearer ${data.student1Token}`);

        // Current version is 0. Submit sends version 3.
        const submitRes = await request(app)
          .post(`/api/exams/${exam.id}/my-session/submit`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({
            finalAnswers: [{ questionId: qMcqSingle.id, value: 'opt-1', clientVersion: 3 }],
          });

        expect(submitRes.status).toBe(422);
        expect(submitRes.body.error.message).toMatch(/version gap detected/i);

        // Entire transaction rolls back: session remains ACTIVE
        const sessionInDb = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student1._id });
        expect(sessionInDb!.status).toBe(SessionStatus.ACTIVE);
        expect(sessionInDb!.answers.size).toBe(0);
      });

      it('aborts submission transaction with HTTP 422 when finalAnswers contains duplicate question IDs', async () => {
        const data = await seedAcademicHierarchy();
        const { exam, qMcqSingle } = await createStandardActiveExamWithQuestions(data);

        await request(app)
          .post(`/api/exams/${exam.id}/start-session`)
          .set('Authorization', `Bearer ${data.student1Token}`);

        const submitRes = await request(app)
          .post(`/api/exams/${exam.id}/my-session/submit`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({
            finalAnswers: [
              { questionId: qMcqSingle.id, value: 'opt-1', clientVersion: 1 },
              { questionId: qMcqSingle.id, value: 'opt-2', clientVersion: 1 },
            ],
          });

        expect(submitRes.status).toBe(422);
        expect(submitRes.body.error.message).toMatch(/duplicate questionId/i);

        const sessionInDb = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student1._id });
        expect(sessionInDb!.status).toBe(SessionStatus.ACTIVE);
      });

      it('idempotent repeated submission: subsequent submit returns HTTP 200 with unchanged submittedAt and zero duplicate logs', async () => {
        const data = await seedAcademicHierarchy();
        const { exam } = await createStandardActiveExamWithQuestions(data);

        await request(app)
          .post(`/api/exams/${exam.id}/start-session`)
          .set('Authorization', `Bearer ${data.student1Token}`);

        // Initial submission
        const res1 = await request(app)
          .post(`/api/exams/${exam.id}/my-session/submit`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({});
        expect(res1.status).toBe(200);
        const originalSubmittedAt = res1.body.data.submittedAt;

        // Second submission
        const res2 = await request(app)
          .post(`/api/exams/${exam.id}/my-session/submit`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({});
        expect(res2.status).toBe(200);
        expect(res2.body.message).toMatch(/already submitted/i);
        expect(res2.body.data.submittedAt).toBe(originalSubmittedAt);

        // Verify activity logs: exactly one submission log
        const sessionInDb = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student1._id });
        const submitLogs = sessionInDb!.activityLogs.filter((l) => l.event === 'SESSION_SUBMITTED');
        expect(submitLogs).toHaveLength(1);
      });

      it('submission after expiry: atomically commits EXPIRED transition with AUTO_TIMER/AUTO_DEADLINE and returns 403 Forbidden', async () => {
        const data = await seedAcademicHierarchy();
        const { exam } = await createStandardActiveExamWithQuestions(data, { durationMinutes: 30 });

        const startRes = await request(app)
          .post(`/api/exams/${exam.id}/start-session`)
          .set('Authorization', `Bearer ${data.student1Token}`);
        const sessionId = startRes.body.data.session.id;

        // Simulate timer expiry: started 30 min + 5 sec ago
        const pastStartedAt = new Date(Date.now() - 30 * 60 * 1000 - 5000);
        const pastExpiresAt = new Date(pastStartedAt.getTime() + 30 * 60 * 1000);
        await ExamSessionModel.updateOne(
          { _id: sessionId },
          { $set: { startedAt: pastStartedAt, expiresAt: pastExpiresAt } },
        );

        const submitRes = await request(app)
          .post(`/api/exams/${exam.id}/my-session/submit`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({});

        expect(submitRes.status).toBe(403);
        expect(submitRes.body.error.message).toMatch(/expired and cannot be manually submitted/i);

        // Verify session in DB was committed as EXPIRED with AUTO_TIMER
        const sessionInDb = await ExamSessionModel.findById(sessionId);
        expect(sessionInDb!.status).toBe(SessionStatus.EXPIRED);
        expect(sessionInDb!.submissionType).toBe(SubmissionType.AUTO_TIMER);
        expect(sessionInDb!.submittedAt).toBeDefined();
      });
    });

    // ─────────────────────────────────────────────────────────────────────────
    // 9.5 Session Synchronization & Authoritative Timing
    // ─────────────────────────────────────────────────────────────────────────
    describe('9.5 Session Synchronization & Authoritative Timing', () => {
      it('sync returns MongoDB cluster serverTime, active status, effective deadline, and answeredCount', async () => {
        const data = await seedAcademicHierarchy();
        const { exam, qMcqSingle } = await createStandardActiveExamWithQuestions(data);

        await request(app)
          .post(`/api/exams/${exam.id}/start-session`)
          .set('Authorization', `Bearer ${data.student1Token}`);

        await request(app)
          .post(`/api/exams/${exam.id}/my-session/answers`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({ answers: [{ questionId: qMcqSingle.id, value: 'opt-2', clientVersion: 1 }] });

        const syncRes = await request(app)
          .get(`/api/exams/${exam.id}/my-session/sync`)
          .set('Authorization', `Bearer ${data.student1Token}`);

        expect(syncRes.status).toBe(200);
        expect(syncRes.body.success).toBe(true);
        expect(syncRes.body.data.status).toBe(SessionStatus.ACTIVE);
        expect(syncRes.body.data.answeredCount).toBe(1);
        expect(syncRes.body.data.serverTime).toBeDefined();
        expect(new Date(syncRes.body.data.serverTime).getTime()).not.toBeNaN();
        expect(syncRes.body.data.expiresAt).toBeDefined();
      });

      it('sync computes dynamic effective deadline: duration timer vs window deadline vs tie rule', async () => {
        const data = await seedAcademicHierarchy();

        // Exam A: duration (30 min) < availableTo (2 hours) -> AUTO_TIMER
        const { exam: examA } = await createStandardActiveExamWithQuestions(data, {
          durationMinutes: 30,
          availableMinutes: 120,
        });
        const startResA = await request(app)
          .post(`/api/exams/${examA.id}/start-session`)
          .set('Authorization', `Bearer ${data.student1Token}`);
        const syncResA = await request(app)
          .get(`/api/exams/${examA.id}/my-session/sync`)
          .set('Authorization', `Bearer ${data.student1Token}`);
        const startedAtA = new Date(startResA.body.data.session.startedAt).getTime();
        const expectedExpiresAtA = new Date(startedAtA + 30 * 60 * 1000).toISOString();
        expect(syncResA.body.data.expiresAt).toBe(expectedExpiresAtA);

        // Exam B: availableTo (15 min) < duration (60 min) -> AUTO_DEADLINE
        const { exam: examB } = await createStandardActiveExamWithQuestions(data, {
          durationMinutes: 60,
          availableMinutes: 15,
        });
        await request(app)
          .post(`/api/exams/${examB.id}/start-session`)
          .set('Authorization', `Bearer ${data.student1Token}`);
        const syncResB = await request(app)
          .get(`/api/exams/${examB.id}/my-session/sync`)
          .set('Authorization', `Bearer ${data.student1Token}`);
        expect(syncResB.body.data.expiresAt).toBe(examB.availableTo.toISOString());
      });

      it('sync preserves terminal states (SUBMITTED, EXPIRED) without reactivation', async () => {
        const data = await seedAcademicHierarchy();
        const { exam } = await createStandardActiveExamWithQuestions(data);

        await request(app)
          .post(`/api/exams/${exam.id}/start-session`)
          .set('Authorization', `Bearer ${data.student1Token}`);

        await request(app)
          .post(`/api/exams/${exam.id}/my-session/submit`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({});

        const syncRes = await request(app)
          .get(`/api/exams/${exam.id}/my-session/sync`)
          .set('Authorization', `Bearer ${data.student1Token}`);

        expect(syncRes.status).toBe(200);
        expect(syncRes.body.data.status).toBe(SessionStatus.SUBMITTED);
        expect(syncRes.body.data.submissionType).toBe(SubmissionType.MANUAL);

        // DB state is still strictly SUBMITTED
        const sessionInDb = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student1._id });
        expect(sessionInDb!.status).toBe(SessionStatus.SUBMITTED);
      });

      it('sync detects deadline arrival in transaction, commits EXPIRED transition, and returns status "expired"', async () => {
        const data = await seedAcademicHierarchy();
        const { exam } = await createStandardActiveExamWithQuestions(data, { durationMinutes: 20 });

        const startRes = await request(app)
          .post(`/api/exams/${exam.id}/start-session`)
          .set('Authorization', `Bearer ${data.student1Token}`);
        const sessionId = startRes.body.data.session.id;

        // Force timer into the past: started 25 minutes ago
        const pastStartedAt = new Date(Date.now() - 25 * 60 * 1000);
        await ExamSessionModel.updateOne(
          { _id: sessionId },
          { $set: { startedAt: pastStartedAt } },
        );

        const syncRes = await request(app)
          .get(`/api/exams/${exam.id}/my-session/sync`)
          .set('Authorization', `Bearer ${data.student1Token}`);

        expect(syncRes.status).toBe(200);
        expect(syncRes.body.data.status).toBe(SessionStatus.EXPIRED);
        expect(syncRes.body.data.submissionType).toBe(SubmissionType.AUTO_TIMER);

        const sessionInDb = await ExamSessionModel.findById(sessionId);
        expect(sessionInDb!.status).toBe(SessionStatus.EXPIRED);
        expect(sessionInDb!.submissionType).toBe(SubmissionType.AUTO_TIMER);
      });
    });

    // ─────────────────────────────────────────────────────────────────────────
    // 9.6 Concurrency & Race Condition Scenarios
    // ─────────────────────────────────────────────────────────────────────────
    describe('9.6 Concurrency & Race Condition Scenarios', () => {
      it('Concurrency 1: Parallel autosaves to distinct questions both succeed and commit without lost updates', async () => {
        const data = await seedAcademicHierarchy();
        const { exam, qMcqSingle, qTrueFalse } = await createStandardActiveExamWithQuestions(data);

        await request(app)
          .post(`/api/exams/${exam.id}/start-session`)
          .set('Authorization', `Bearer ${data.student1Token}`);

        const [resA, resB] = await Promise.all([
          request(app)
            .post(`/api/exams/${exam.id}/my-session/answers`)
            .set('Authorization', `Bearer ${data.student1Token}`)
            .send({ answers: [{ questionId: qMcqSingle.id, value: 'opt-2', clientVersion: 1 }] }),
          request(app)
            .post(`/api/exams/${exam.id}/my-session/answers`)
            .set('Authorization', `Bearer ${data.student1Token}`)
            .send({ answers: [{ questionId: qTrueFalse.id, value: true, clientVersion: 1 }] }),
        ]);

        expect(resA.status).toBe(200);
        expect(resB.status).toBe(200);

        const sessionInDb = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student1._id });
        expect(sessionInDb!.answers.has(qMcqSingle.id)).toBe(true);
        expect(sessionInDb!.answers.has(qTrueFalse.id)).toBe(true);
        expect(sessionInDb!.answers.get(qMcqSingle.id)?.value).toBe('opt-2');
        expect(sessionInDb!.answers.get(qTrueFalse.id)?.value).toBe(true);
        expect(sessionInDb!.answeredCount).toBe(2);
      });

      it('Concurrency 2: Parallel autosaves to the same question and version enforce OCC', async () => {
        const data = await seedAcademicHierarchy();
        const { exam, qMcqSingle } = await createStandardActiveExamWithQuestions(data);

        await request(app)
          .post(`/api/exams/${exam.id}/start-session`)
          .set('Authorization', `Bearer ${data.student1Token}`);

        // Set initial V1
        await request(app)
          .post(`/api/exams/${exam.id}/my-session/answers`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({ answers: [{ questionId: qMcqSingle.id, value: 'opt-1', clientVersion: 1 }] });

        // Concurrent V2 saves with different values
        const [resA, resB] = await Promise.all([
          request(app)
            .post(`/api/exams/${exam.id}/my-session/answers`)
            .set('Authorization', `Bearer ${data.student1Token}`)
            .send({ answers: [{ questionId: qMcqSingle.id, value: 'opt-2', clientVersion: 2 }] }),
          request(app)
            .post(`/api/exams/${exam.id}/my-session/answers`)
            .set('Authorization', `Bearer ${data.student1Token}`)
            .send({ answers: [{ questionId: qMcqSingle.id, value: 'opt-3', clientVersion: 2 }] }),
        ]);

        // One must succeed with 'saved' (version 2), the other must return 'conflict' (version 2)
        const statuses = [resA.body.data.results[0].status, resB.body.data.results[0].status];
        expect(statuses).toContain('saved');
        expect(statuses).toContain('conflict');

        const sessionInDb = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student1._id });
        expect(sessionInDb!.answers.get(qMcqSingle.id)?.version).toBe(2);
        expect(['opt-2', 'opt-3']).toContain(sessionInDb!.answers.get(qMcqSingle.id)?.value);
      });

      it('Concurrency 3: Multiple simultaneous submissions resolve safely and idempotently', async () => {
        const data = await seedAcademicHierarchy();
        const { exam } = await createStandardActiveExamWithQuestions(data);

        await request(app)
          .post(`/api/exams/${exam.id}/start-session`)
          .set('Authorization', `Bearer ${data.student1Token}`);

        const [res1, res2, res3] = await Promise.all([
          request(app).post(`/api/exams/${exam.id}/my-session/submit`).set('Authorization', `Bearer ${data.student1Token}`).send({}),
          request(app).post(`/api/exams/${exam.id}/my-session/submit`).set('Authorization', `Bearer ${data.student1Token}`).send({}),
          request(app).post(`/api/exams/${exam.id}/my-session/submit`).set('Authorization', `Bearer ${data.student1Token}`).send({}),
        ]);

        expect(res1.status).toBe(200);
        expect(res2.status).toBe(200);
        expect(res3.status).toBe(200);

        const sessionInDb = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student1._id });
        expect(sessionInDb!.status).toBe(SessionStatus.SUBMITTED);
        expect(sessionInDb!.submissionType).toBe(SubmissionType.MANUAL);

        const submitLogs = sessionInDb!.activityLogs.filter((l) => l.event === 'SESSION_SUBMITTED');
        expect(submitLogs).toHaveLength(1);
      });

      it('Concurrency 4: Autosave racing with manual submission', async () => {
        const data = await seedAcademicHierarchy();
        const { exam, qMcqSingle } = await createStandardActiveExamWithQuestions(data);

        await request(app)
          .post(`/api/exams/${exam.id}/start-session`)
          .set('Authorization', `Bearer ${data.student1Token}`);

        const [resSave, resSubmit] = await Promise.all([
          request(app)
            .post(`/api/exams/${exam.id}/my-session/answers`)
            .set('Authorization', `Bearer ${data.student1Token}`)
            .send({ answers: [{ questionId: qMcqSingle.id, value: 'opt-2', clientVersion: 1 }] }),
          request(app)
            .post(`/api/exams/${exam.id}/my-session/submit`)
            .set('Authorization', `Bearer ${data.student1Token}`)
            .send({}),
        ]);

        // Submit always succeeds (200). Save either succeeds (200) before submit, or is rejected (403) after submit.
        expect(resSubmit.status).toBe(200);
        expect([200, 403]).toContain(resSave.status);

        const sessionInDb = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student1._id });
        expect(sessionInDb!.status).toBe(SessionStatus.SUBMITTED);
      });

      it('Concurrency 5: Expiry racing with autosave', async () => {
        const data = await seedAcademicHierarchy();
        const { exam, qMcqSingle } = await createStandardActiveExamWithQuestions(data, { durationMinutes: 10 });

        const startRes = await request(app)
          .post(`/api/exams/${exam.id}/start-session`)
          .set('Authorization', `Bearer ${data.student1Token}`);
        const sessionId = startRes.body.data.session.id;

        // Force startedAt past duration: 15 minutes ago
        const pastStartedAt = new Date(Date.now() - 15 * 60 * 1000);
        await ExamSessionModel.updateOne(
          { _id: sessionId },
          { $set: { startedAt: pastStartedAt } },
        );

        // Autosave attempt after expiry has arrived
        const saveRes = await request(app)
          .post(`/api/exams/${exam.id}/my-session/answers`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({ answers: [{ questionId: qMcqSingle.id, value: 'opt-2', clientVersion: 1 }] });

        expect(saveRes.status).toBe(403);
        expect(saveRes.body.error.message).toMatch(/expired and cannot accept new answers/i);

        const sessionInDb = await ExamSessionModel.findById(sessionId);
        expect(sessionInDb!.status).toBe(SessionStatus.EXPIRED);
        expect(sessionInDb!.submissionType).toBe(SubmissionType.AUTO_TIMER);
      });

      it('Concurrency 6: Expiry racing with manual submission', async () => {
        const data = await seedAcademicHierarchy();
        const { exam } = await createStandardActiveExamWithQuestions(data, { durationMinutes: 10 });

        const startRes = await request(app)
          .post(`/api/exams/${exam.id}/start-session`)
          .set('Authorization', `Bearer ${data.student1Token}`);
        const sessionId = startRes.body.data.session.id;

        // Force startedAt past duration: 15 minutes ago
        const pastStartedAt = new Date(Date.now() - 15 * 60 * 1000);
        await ExamSessionModel.updateOne(
          { _id: sessionId },
          { $set: { startedAt: pastStartedAt } },
        );

        // Submit attempt after expiry has arrived
        const submitRes = await request(app)
          .post(`/api/exams/${exam.id}/my-session/submit`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({});

        expect(submitRes.status).toBe(403);
        expect(submitRes.body.error.message).toMatch(/expired and cannot be manually submitted/i);

        const sessionInDb = await ExamSessionModel.findById(sessionId);
        expect(sessionInDb!.status).toBe(SessionStatus.EXPIRED);
        expect(sessionInDb!.submissionType).toBe(SubmissionType.AUTO_TIMER);
      });

      it('Concurrency 7: Admin emergency closure racing with manual submission', async () => {
        const data = await seedAcademicHierarchy();
        const { exam } = await createStandardActiveExamWithQuestions(data);

        await request(app)
          .post(`/api/exams/${exam.id}/start-session`)
          .set('Authorization', `Bearer ${data.student1Token}`);

        // Admin emergency closure and student submit racing
        const [adminRes, studentRes] = await Promise.all([
          request(app)
            .patch(`/api/exams/${exam.id}/status`)
            .set('Authorization', `Bearer ${data.adminToken}`)
            .send({
              expectedCurrentStatus: ExamStatus.ACTIVE,
              status: ExamStatus.CLOSED,
              reason: 'Severe weather alert - campus network shutdown.',
            }),
          request(app)
            .post(`/api/exams/${exam.id}/my-session/submit`)
            .set('Authorization', `Bearer ${data.student1Token}`)
            .send({}),
        ]);

        expect(adminRes.status).toBe(200);
        expect(studentRes.status).toBe(200);

        // DB state: Exam must be CLOSED, session must be SUBMITTED
        const examInDb = await ExamModel.findById(exam._id);
        expect(examInDb!.status).toBe(ExamStatus.CLOSED);

        const sessionInDb = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student1._id });
        expect(sessionInDb!.status).toBe(SessionStatus.SUBMITTED);
        expect([SubmissionType.MANUAL, SubmissionType.ADMIN_FORCE_SUBMIT]).toContain(sessionInDb!.submissionType);
      });

      it('Concurrency 8: Admin emergency closure racing with student autosave', async () => {
        const data = await seedAcademicHierarchy();
        const { exam, qMcqSingle } = await createStandardActiveExamWithQuestions(data);

        await request(app)
          .post(`/api/exams/${exam.id}/start-session`)
          .set('Authorization', `Bearer ${data.student1Token}`);

        // Admin emergency closure and student autosave racing
        const [adminRes, saveRes] = await Promise.all([
          request(app)
            .patch(`/api/exams/${exam.id}/status`)
            .set('Authorization', `Bearer ${data.adminToken}`)
            .send({
              expectedCurrentStatus: ExamStatus.ACTIVE,
              status: ExamStatus.CLOSED,
              reason: 'Administrative test termination due to power outage.',
            }),
          request(app)
            .post(`/api/exams/${exam.id}/my-session/answers`)
            .set('Authorization', `Bearer ${data.student1Token}`)
            .send({ answers: [{ questionId: qMcqSingle.id, value: 'opt-2', clientVersion: 1 }] }),
        ]);

        expect(adminRes.status).toBe(200);
        // Save either completed before closure (200) or was blocked after closure (403)
        expect([200, 403]).toContain(saveRes.status);

        const examInDb = await ExamModel.findById(exam._id);
        expect(examInDb!.status).toBe(ExamStatus.CLOSED);

        const sessionInDb = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student1._id });
        expect(sessionInDb!.status).toBe(SessionStatus.SUBMITTED);

        // Subsequent autosave after exam is CLOSED must be rejected with 403
        const postCloseSave = await request(app)
          .post(`/api/exams/${exam.id}/my-session/answers`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({ answers: [{ questionId: qMcqSingle.id, value: 'opt-3', clientVersion: 2 }] });
        expect(postCloseSave.status).toBe(403);
      });
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // 10. Stage 3F.2 Checkpoint 7 Defect Verifications (DEF-01 & DEF-02)
  // ═══════════════════════════════════════════════════════════════════════════
  describe('10. Stage 3F.2 Checkpoint 7 Defect Verifications (DEF-01 & DEF-02)', () => {
    async function createExamWithAllFiveQuestions(
      data: Awaited<ReturnType<typeof seedAcademicHierarchy>>,
      options: { durationMinutes?: number; availableMinutes?: number; availableFromMinutesAgo?: number } = {},
    ) {
      const fromMinutesAgo = options.availableFromMinutesAgo ?? 10;
      const durationMinutes = options.durationMinutes ?? 45;
      const availableMinutes = options.availableMinutes ?? 60;

      const from = new Date(Date.now() - fromMinutesAgo * 60 * 1000).toISOString();
      const to = new Date(Date.now() + availableMinutes * 60 * 1000).toISOString();

      const exam = await ExamModel.create({
        classId: data.classSection1._id,
        courseId: data.course._id,
        termId: data.activeTerm._id,
        teacherId: data.teacher1._id,
        title: 'Comprehensive Five-Question Test Exam',
        type: ExamType.MIDTERM,
        durationMinutes,
        totalMarks: 30,
        passingMarks: 15,
        availableFrom: new Date(from),
        availableTo: new Date(to),
        status: ExamStatus.ACTIVE,
        showCorrectAnswers: ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED,
        shuffleQuestions: false,
      });

      const qMcqSingle = await QuestionModel.create({
        examId: exam._id,
        order: 1,
        type: QuestionType.MCQ_SINGLE,
        prompt: 'What is the capital of France?',
        options: [
          { id: 'opt-1', text: 'Paris' },
          { id: 'opt-2', text: 'London' },
        ],
        correctAnswer: 'opt-1',
        points: 5,
        difficulty: QuestionDifficulty.EASY,
      });

      const qMcqMulti = await QuestionModel.create({
        examId: exam._id,
        order: 2,
        type: QuestionType.MCQ_MULTI,
        prompt: 'Select all prime numbers below 5:',
        options: [
          { id: 'opt-m1', text: '2' },
          { id: 'opt-m2', text: '3' },
          { id: 'opt-m3', text: '4' },
        ],
        correctAnswer: ['opt-m1', 'opt-m2'],
        points: 5,
        difficulty: QuestionDifficulty.MEDIUM,
      });

      const qTrueFalse = await QuestionModel.create({
        examId: exam._id,
        order: 3,
        type: QuestionType.TRUE_FALSE,
        prompt: 'Earth is the third planet from the sun.',
        correctAnswer: true,
        points: 5,
        difficulty: QuestionDifficulty.EASY,
      });

      const qShortAnswer = await QuestionModel.create({
        examId: exam._id,
        order: 4,
        type: QuestionType.SHORT_ANSWER,
        prompt: 'Define encapsulation.',
        correctAnswer: 'Bundling of data and methods.',
        points: 5,
        difficulty: QuestionDifficulty.MEDIUM,
      });

      const qEssay = await QuestionModel.create({
        examId: exam._id,
        order: 5,
        type: QuestionType.ESSAY,
        prompt: 'Explain database normalization and its benefits.',
        correctAnswer: 'Normalization reduces redundancy...',
        points: 10,
        difficulty: QuestionDifficulty.HARD,
      });

      return {
        exam,
        qMcqSingle,
        qMcqMulti,
        qTrueFalse,
        qShortAnswer,
        qEssay,
      };
    }

    // ── DEF-01: Student Discovery Expiry & Concurrency ────────────────────────

    it('10.1 Discovery of active session returns active sittingStatus and triggers zero database mutations', async () => {
      const data = await seedAcademicHierarchy();
      const { exam } = await createExamWithAllFiveQuestions(data, { durationMinutes: 60, availableMinutes: 120 });

      const startRes = await request(app)
        .post(`/api/exams/${exam.id}/start-session`)
        .set('Authorization', `Bearer ${data.student1Token}`);
      expect(startRes.status).toBe(201);

      const discoveryRes = await request(app)
        .get('/api/exams/student/my-exams')
        .set('Authorization', `Bearer ${data.student1Token}`);

      expect(discoveryRes.status).toBe(200);
      const item = discoveryRes.body.data.items.find((i: { id: string }) => i.id === exam.id);
      expect(item).toBeDefined();
      expect(item.sittingStatus).toBe('active');
      expect(item.session.status).toBe(SessionStatus.ACTIVE);
      expect(item.session.answeredCount).toBe(0);

      const sessionInDb = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student1._id });
      expect(sessionInDb!.status).toBe(SessionStatus.ACTIVE);
      expect(sessionInDb!.submissionType).toBeUndefined();
    });

    it('10.2 Discovery after effective deadline atomically commits EXPIRED transition with MongoDB-authoritative time', async () => {
      const data = await seedAcademicHierarchy();
      const { exam } = await createExamWithAllFiveQuestions(data, { durationMinutes: 15 });

      const startRes = await request(app)
        .post(`/api/exams/${exam.id}/start-session`)
        .set('Authorization', `Bearer ${data.student1Token}`);
      const sessionId = startRes.body.data.session.id;

      // Force startedAt past duration: 20 minutes ago
      const pastStartedAt = new Date(Date.now() - 20 * 60 * 1000);
      await ExamSessionModel.updateOne(
        { _id: sessionId },
        { $set: { startedAt: pastStartedAt } },
      );

      const discoveryRes = await request(app)
        .get('/api/exams/student/my-exams')
        .set('Authorization', `Bearer ${data.student1Token}`);

      expect(discoveryRes.status).toBe(200);
      const item = discoveryRes.body.data.items.find((i: { id: string }) => i.id === exam.id);
      expect(item).toBeDefined();
      expect(item.sittingStatus).toBe('expired');
      expect(item.session.status).toBe(SessionStatus.EXPIRED);
      expect(item.session.submissionType).toBe(SubmissionType.AUTO_TIMER);

      const sessionInDb = await ExamSessionModel.findById(sessionId);
      expect(sessionInDb!.status).toBe(SessionStatus.EXPIRED);
      expect(sessionInDb!.submissionType).toBe(SubmissionType.AUTO_TIMER);
      expect(sessionInDb!.submittedAt).toBeDefined();
    });

    it('10.3 Concurrency: Discovery racing with manual submission never overwrites SUBMITTED state', async () => {
      const data = await seedAcademicHierarchy();
      const { exam } = await createExamWithAllFiveQuestions(data, { durationMinutes: 60 });

      await request(app)
        .post(`/api/exams/${exam.id}/start-session`)
        .set('Authorization', `Bearer ${data.student1Token}`);

      // Fire concurrent discovery and submission via Promise.all
      const [discoveryRes, submitRes] = await Promise.all([
        request(app)
          .get('/api/exams/student/my-exams')
          .set('Authorization', `Bearer ${data.student1Token}`),
        request(app)
          .post(`/api/exams/${exam.id}/my-session/submit`)
          .set('Authorization', `Bearer ${data.student1Token}`)
          .send({}),
      ]);

      expect(discoveryRes.status).toBe(200);
      expect(submitRes.status).toBe(200);

      // Persisted state in MongoDB MUST be SUBMITTED
      const sessionInDb = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student1._id });
      expect(sessionInDb!.status).toBe(SessionStatus.SUBMITTED);
      expect(sessionInDb!.submissionType).toBe(SubmissionType.MANUAL);

      // Subsequent discovery call reflects SUBMITTED
      const postDiscoveryRes = await request(app)
        .get('/api/exams/student/my-exams')
        .set('Authorization', `Bearer ${data.student1Token}`);
      const item = postDiscoveryRes.body.data.items.find((i: { id: string }) => i.id === exam.id);
      expect(item.sittingStatus).toBe('submitted');
      expect(item.session.status).toBe(SessionStatus.SUBMITTED);
      expect(item.session.submissionType).toBe(SubmissionType.MANUAL);
    });

    it('10.4 Concurrency: Discovery racing with admin emergency closure preserves ADMIN_FORCE_SUBMIT', async () => {
      const data = await seedAcademicHierarchy();
      const { exam } = await createExamWithAllFiveQuestions(data, { durationMinutes: 60 });

      await request(app)
        .post(`/api/exams/${exam.id}/start-session`)
        .set('Authorization', `Bearer ${data.student1Token}`);

      // Fire concurrent discovery and admin emergency closure via Promise.all
      const [discoveryRes, adminRes] = await Promise.all([
        request(app)
          .get('/api/exams/student/my-exams')
          .set('Authorization', `Bearer ${data.student1Token}`),
        request(app)
          .patch(`/api/exams/${exam.id}/status`)
          .set('Authorization', `Bearer ${data.adminToken}`)
          .send({
            expectedCurrentStatus: ExamStatus.ACTIVE,
            status: ExamStatus.CLOSED,
            reason: 'Severe weather alert - campus closing immediately.',
          }),
      ]);

      expect(discoveryRes.status).toBe(200);
      expect(adminRes.status).toBe(200);

      // Database state in MongoDB MUST be SUBMITTED with ADMIN_FORCE_SUBMIT
      const sessionInDb = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student1._id });
      expect(sessionInDb!.status).toBe(SessionStatus.SUBMITTED);
      expect(sessionInDb!.submissionType).toBe(SubmissionType.ADMIN_FORCE_SUBMIT);

      // Discovery query did not overwrite with EXPIRED
      const verifyDiscoveryRes = await request(app)
        .get('/api/exams/student/my-exams')
        .set('Authorization', `Bearer ${data.student1Token}`);
      const item = verifyDiscoveryRes.body.data.items.find((i: { id: string }) => i.id === exam.id);
      expect(item.sittingStatus).toBe('submitted');
      expect(item.session.status).toBe(SessionStatus.SUBMITTED);
      expect(item.session.submissionType).toBe(SubmissionType.ADMIN_FORCE_SUBMIT);
    });

    it('10.5 Already SUBMITTED and EXPIRED sessions remain terminal during discovery', async () => {
      const data = await seedAcademicHierarchy();
      const { exam: examA } = await createExamWithAllFiveQuestions(data);
      const { exam: examB } = await createExamWithAllFiveQuestions(data, { durationMinutes: 10 });

      // Session A -> SUBMITTED
      await request(app)
        .post(`/api/exams/${examA.id}/start-session`)
        .set('Authorization', `Bearer ${data.student1Token}`);
      const submitRes = await request(app)
        .post(`/api/exams/${examA.id}/my-session/submit`)
        .set('Authorization', `Bearer ${data.student1Token}`)
        .send({});
      expect(submitRes.status).toBe(200);
      const submittedAtA = submitRes.body.data.submittedAt;

      // Session B -> EXPIRED
      const startResB = await request(app)
        .post(`/api/exams/${examB.id}/start-session`)
        .set('Authorization', `Bearer ${data.student1Token}`);
      const pastStartedAt = new Date(Date.now() - 20 * 60 * 1000);
      await ExamSessionModel.updateOne(
        { _id: startResB.body.data.session.id },
        { $set: { status: SessionStatus.EXPIRED, submissionType: SubmissionType.AUTO_TIMER, submittedAt: pastStartedAt } },
      );

      const discoveryRes = await request(app)
        .get('/api/exams/student/my-exams')
        .set('Authorization', `Bearer ${data.student1Token}`);

      expect(discoveryRes.status).toBe(200);
      const itemA = discoveryRes.body.data.items.find((i: { id: string }) => i.id === examA.id);
      expect(itemA.sittingStatus).toBe('submitted');
      expect(itemA.session.status).toBe(SessionStatus.SUBMITTED);
      expect(itemA.session.submittedAt).toBe(submittedAtA);

      const itemB = discoveryRes.body.data.items.find((i: { id: string }) => i.id === examB.id);
      expect(itemB.sittingStatus).toBe('expired');
      expect(itemB.session.status).toBe(SessionStatus.EXPIRED);
      expect(itemB.session.submissionType).toBe(SubmissionType.AUTO_TIMER);
    });

    it('10.6 Discovery does not overwrite newer database state or autosaved answers', async () => {
      const data = await seedAcademicHierarchy();
      const { exam, qMcqSingle } = await createExamWithAllFiveQuestions(data);

      await request(app)
        .post(`/api/exams/${exam.id}/start-session`)
        .set('Authorization', `Bearer ${data.student1Token}`);

      // Advance answer to version 1
      const saveRes = await request(app)
        .post(`/api/exams/${exam.id}/my-session/answers`)
        .set('Authorization', `Bearer ${data.student1Token}`)
        .send({ answers: [{ questionId: qMcqSingle.id, value: 'opt-1', clientVersion: 1 }] });
      expect(saveRes.status).toBe(200);

      // Call discovery
      const discoveryRes = await request(app)
        .get('/api/exams/student/my-exams')
        .set('Authorization', `Bearer ${data.student1Token}`);
      expect(discoveryRes.status).toBe(200);

      // Verify answers in DB are completely untouched
      const sessionInDb = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student1._id });
      expect(sessionInDb!.answers.get(qMcqSingle.id)?.value).toBe('opt-1');
      expect(sessionInDb!.answers.get(qMcqSingle.id)?.version).toBe(1);
      expect(sessionInDb!.answeredCount).toBe(1);
    });

    // ── DEF-02: Admin Oversight Answered Count & Fallbacks ───────────────────

    it('10.7 Admin oversight correctly calculates answeredCount across all 5 question types and excludes cleared answers', async () => {
      const data = await seedAcademicHierarchy();
      const { exam, qMcqSingle, qMcqMulti, qTrueFalse, qShortAnswer, qEssay } =
        await createExamWithAllFiveQuestions(data);

      await request(app)
        .post(`/api/exams/${exam.id}/start-session`)
        .set('Authorization', `Bearer ${data.student1Token}`);

      // Save valid answers for all 5 questions
      await request(app)
        .post(`/api/exams/${exam.id}/my-session/answers`)
        .set('Authorization', `Bearer ${data.student1Token}`)
        .send({
          answers: [
            { questionId: qMcqSingle.id, value: 'opt-1', clientVersion: 1 },
            { questionId: qMcqMulti.id, value: ['opt-m1', 'opt-m2'], clientVersion: 1 },
            { questionId: qTrueFalse.id, value: true, clientVersion: 1 },
            { questionId: qShortAnswer.id, value: 'Polymorphism', clientVersion: 1 },
            { questionId: qEssay.id, value: 'ACID guarantees consistency...', clientVersion: 1 },
          ],
        });

      // Clear MCQ_SINGLE to null and MCQ_MULTI to []
      await request(app)
        .post(`/api/exams/${exam.id}/my-session/answers`)
        .set('Authorization', `Bearer ${data.student1Token}`)
        .send({
          answers: [
            { questionId: qMcqSingle.id, value: null, clientVersion: 2 },
            { questionId: qMcqMulti.id, value: [], clientVersion: 2 },
          ],
        });

      // Admin checks session oversight
      const sessionRes = await request(app)
        .get(`/api/exams/${exam.id}/sessions`)
        .set('Authorization', `Bearer ${data.adminToken}`);

      expect(sessionRes.status).toBe(200);
      expect(sessionRes.body.data.total).toBe(1);
      const sessionItem = sessionRes.body.data.items[0];
      // 3 answered questions remaining (True/False, Short Answer, Essay); Cleared MCQ_SINGLE & MCQ_MULTI must not be counted
      expect(sessionItem.answeredCount).toBe(3);
      expect(sessionItem.totalQuestions).toBe(5);
    });

    it('10.8 Admin oversight excludes whitespace-only text answers from answeredCount', async () => {
      const data = await seedAcademicHierarchy();
      const { exam, qShortAnswer, qEssay } = await createExamWithAllFiveQuestions(data);

      await request(app)
        .post(`/api/exams/${exam.id}/start-session`)
        .set('Authorization', `Bearer ${data.student1Token}`);

      // Save whitespace-only text answers
      await request(app)
        .post(`/api/exams/${exam.id}/my-session/answers`)
        .set('Authorization', `Bearer ${data.student1Token}`)
        .send({
          answers: [
            { questionId: qShortAnswer.id, value: '     ', clientVersion: 1 },
            { questionId: qEssay.id, value: '\n\t   \n', clientVersion: 1 },
          ],
        });

      const sessionRes = await request(app)
        .get(`/api/exams/${exam.id}/sessions`)
        .set('Authorization', `Bearer ${data.adminToken}`);

      expect(sessionRes.status).toBe(200);
      const sessionItem = sessionRes.body.data.items[0];
      expect(sessionItem.answeredCount).toBe(0);
    });

    it('10.9 Admin oversight uses safe dynamic fallback for legacy sessions missing persisted answeredCount', async () => {
      const data = await seedAcademicHierarchy();
      const { exam, qMcqSingle, qTrueFalse, qShortAnswer } = await createExamWithAllFiveQuestions(data);

      // Create a legacy session directly without answeredCount field (simulating pre-3F.2 document)
      const answersMap = new Map();
      answersMap.set(qMcqSingle.id, {
        questionId: qMcqSingle.id,
        value: 'opt-1', // Valid answered
        savedAt: new Date(),
        version: 1,
      });
      answersMap.set(qTrueFalse.id, {
        questionId: qTrueFalse.id,
        value: null, // Cleared
        savedAt: new Date(),
        version: 1,
      });
      answersMap.set(qShortAnswer.id, {
        questionId: qShortAnswer.id,
        value: 'Valid answer', // Valid answered
        savedAt: new Date(),
        version: 1,
      });

      const legacySession = await ExamSessionModel.create({
        examId: exam._id,
        studentId: data.student1._id,
        classId: data.classSection1._id,
        status: SessionStatus.ACTIVE,
        startedAt: new Date(),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        answers: answersMap,
        // answeredCount explicitly omitted / undefined
      });

      // Verify DB document has undefined answeredCount
      const rawInDb = await ExamSessionModel.findById(legacySession._id).lean();
      expect(rawInDb!.answeredCount).toBeUndefined();

      const sessionRes = await request(app)
        .get(`/api/exams/${exam.id}/sessions`)
        .set('Authorization', `Bearer ${data.adminToken}`);

      expect(sessionRes.status).toBe(200);
      const sessionItem = sessionRes.body.data.items[0];
      // Dynamic fallback computes 2 (qMcqSingle and qShortAnswer, excluding cleared qTrueFalse)
      expect(sessionItem.answeredCount).toBe(2);
      expect(sessionItem.totalQuestions).toBe(5);
    });

    it('10.10 Admin oversight response structure strictly conforms to AdminExamSessionsResponseDto contract', async () => {
      const data = await seedAcademicHierarchy();
      const { exam } = await createExamWithAllFiveQuestions(data);

      await request(app)
        .post(`/api/exams/${exam.id}/start-session`)
        .set('Authorization', `Bearer ${data.student1Token}`);

      const sessionRes = await request(app)
        .get(`/api/exams/${exam.id}/sessions`)
        .set('Authorization', `Bearer ${data.adminToken}`);

      expect(sessionRes.status).toBe(200);
      expect(sessionRes.body.success).toBe(true);
      const dataPayload = sessionRes.body.data;
      expect(dataPayload.examId).toBe(exam.id);
      expect(dataPayload.examTitle).toBe(exam.title);
      expect(Array.isArray(dataPayload.items)).toBe(true);
      expect(dataPayload.total).toBe(1);
      expect(dataPayload.page).toBe(1);
      expect(dataPayload.limit).toBe(50);
      expect(dataPayload.totalPages).toBe(1);
      expect(dataPayload.sessionStats).toMatchObject({
        totalSessions: 1,
        activeSessions: 1,
        submittedSessions: 0,
        expiredSessions: 0,
      });

      const item = dataPayload.items[0];
      expect(item.id).toBeDefined();
      expect(item.examId).toBe(exam.id);
      expect(item.studentId).toBe(data.student1._id.toString());
      expect(item.status).toBe(SessionStatus.ACTIVE);
      expect(typeof item.answeredCount).toBe('number');
      expect(typeof item.totalQuestions).toBe('number');
      expect(item.startedAt).toBeDefined();
      expect(item.expiresAt).toBeDefined();
      expect(item.answers).toBeUndefined(); // Zero answers leak
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // Stage 5 Checkpoint 3 — Question Bank Examination Paper Import/Export Tests
  // ═══════════════════════════════════════════════════════════════════════════

  describe('Stage 5 Checkpoint 3 — Question Bank Import and Export Integration', () => {
    async function setupBankTestContext() {
      const data = await seedAcademicHierarchy();
      const teacherToken = await getAccessToken(data.teacher1.email);
      const teacher2Token = await getAccessToken(data.teacher2.email);
      const studentToken = await getAccessToken(data.student1.email);
      const adminToken = await getAccessToken(data.admin.email);

      // Create a draft exam for teacher1 in classSection1 (Course CSE-101)
      const exam = await ExamModel.create({
        classId: data.classSection1._id,
        courseId: data.course._id,
        termId: data.activeTerm._id,
        teacherId: data.teacher1._id,
        title: 'CS101 Midterm Examination',
        type: ExamType.MIDTERM,
        durationMinutes: 60,
        passingMarks: 50,
        status: ExamStatus.DRAFT,
        totalMarks: 0,
        availableFrom: new Date(Date.now() + 86400000),
        availableTo: new Date(Date.now() + 172800000),
      });

      // Second course for cross-course validation
      const otherCourse = await Course.create({
        code: 'MATH-201',
        title: 'Calculus II',
        credits: 4,
        department: 'Mathematics',
        status: AcademicStatus.ACTIVE,
      });

      // Question bank items for CSE-101
      const bankItem1 = await QuestionBankItemModel.create({
        courseId: data.course._id,
        authorTeacherId: data.teacher1._id,
        type: QuestionType.MCQ_SINGLE,
        prompt: 'What is the time complexity of binary search?',
        options: [
          { id: 'opt_1', text: 'O(log n)' },
          { id: 'opt_2', text: 'O(n)' },
        ],
        correctAnswer: 'opt_1',
        explanation: 'Binary search halves the search space each step.',
        defaultPoints: 5,
        difficulty: QuestionDifficulty.EASY,
        tags: ['algorithms', 'complexity'],
        status: QuestionBankItemStatus.ACTIVE,
        version: 1,
        usageCount: 0,
      });

      const bankItem2 = await QuestionBankItemModel.create({
        courseId: data.course._id,
        authorTeacherId: data.teacher1._id,
        type: QuestionType.TRUE_FALSE,
        prompt: 'Recursion requires a base case to terminate.',
        correctAnswer: true,
        explanation: 'Without a base case, recursion leads to stack overflow.',
        defaultPoints: 3,
        difficulty: QuestionDifficulty.EASY,
        tags: ['recursion'],
        status: QuestionBankItemStatus.ACTIVE,
        version: 1,
        usageCount: 0,
      });

      const bankItem3 = await QuestionBankItemModel.create({
        courseId: data.course._id,
        authorTeacherId: data.teacher1._id,
        type: QuestionType.SHORT_ANSWER,
        prompt: 'Define polymorphism in object-oriented programming.',
        correctAnswer: 'Ability of different classes to respond to the same message.',
        explanation: 'Core OOP concept.',
        defaultPoints: 4,
        difficulty: QuestionDifficulty.MEDIUM,
        tags: ['oop'],
        status: QuestionBankItemStatus.ACTIVE,
        version: 1,
        usageCount: 0,
      });

      // Inactive / Archived item
      const archivedBankItem = await QuestionBankItemModel.create({
        courseId: data.course._id,
        authorTeacherId: data.teacher1._id,
        type: QuestionType.TRUE_FALSE,
        prompt: 'Old archived question prompt',
        correctAnswer: false,
        defaultPoints: 2,
        difficulty: QuestionDifficulty.EASY,
        tags: ['legacy'],
        status: QuestionBankItemStatus.ARCHIVED,
        version: 1,
        usageCount: 0,
      });

      // Bank item in other course
      const otherCourseBankItem = await QuestionBankItemModel.create({
        courseId: otherCourse._id,
        authorTeacherId: data.teacher2._id,
        type: QuestionType.MCQ_SINGLE,
        prompt: 'What is the derivative of x^2?',
        options: [
          { id: 'opt_a', text: '2x' },
          { id: 'opt_b', text: 'x' },
        ],
        correctAnswer: 'opt_a',
        defaultPoints: 5,
        difficulty: QuestionDifficulty.EASY,
        tags: ['calculus'],
        status: QuestionBankItemStatus.ACTIVE,
        version: 1,
        usageCount: 0,
      });

      return {
        ...data,
        teacherToken,
        teacher2Token,
        studentToken,
        adminToken,
        exam,
        otherCourse,
        bankItem1,
        bankItem2,
        bankItem3,
        archivedBankItem,
        otherCourseBankItem,
      };
    }

    // ── Import Tests ─────────────────────────────────────────────────────────

    it('1. Successfully imports multiple Question Bank items into a draft examination', async () => {
      const ctx = await setupBankTestContext();

      const res = await request(app)
        .post(`/api/exams/${ctx.exam._id}/questions/import-bank`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`)
        .send({
          bankItemIds: [ctx.bankItem1._id.toString(), ctx.bankItem2._id.toString()],
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.importedCount).toBe(2);
      expect(res.body.data.questions).toHaveLength(2);

      const [q1, q2] = res.body.data.questions;
      expect(q1.order).toBe(1);
      expect(q1.prompt).toBe(ctx.bankItem1.prompt);
      expect(q1.type).toBe(ctx.bankItem1.type);
      expect(q1.points).toBe(5);
      expect(q1.questionBankItemId).toBe(ctx.bankItem1._id.toString());

      expect(q2.order).toBe(2);
      expect(q2.prompt).toBe(ctx.bankItem2.prompt);
      expect(q2.type).toBe(ctx.bankItem2.type);
      expect(q2.points).toBe(3);
      expect(q2.questionBankItemId).toBe(ctx.bankItem2._id.toString());

      // Verify QuestionBankItem usageCounts were incremented
      const item1Reloaded = await QuestionBankItemModel.findById(ctx.bankItem1._id);
      const item2Reloaded = await QuestionBankItemModel.findById(ctx.bankItem2._id);
      expect(item1Reloaded?.usageCount).toBe(1);
      expect(item2Reloaded?.usageCount).toBe(1);
    });

    it('2. Correctly increments exam totalMarks when importing questions', async () => {
      const ctx = await setupBankTestContext();

      expect(ctx.exam.totalMarks).toBe(0);

      const res = await request(app)
        .post(`/api/exams/${ctx.exam._id}/questions/import-bank`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`)
        .send({
          bankItemIds: [ctx.bankItem1._id.toString(), ctx.bankItem2._id.toString()],
        });

      expect(res.status).toBe(201);

      const examReloaded = await ExamModel.findById(ctx.exam._id);
      expect(examReloaded?.totalMarks).toBe(8); // 5 + 3 = 8
    });

    it('3. Rejects import when examination is not in DRAFT status', async () => {
      const ctx = await setupBankTestContext();

      // Transition exam to PUBLISHED
      ctx.exam.status = ExamStatus.PUBLISHED;
      await ctx.exam.save();

      const res = await request(app)
        .post(`/api/exams/${ctx.exam._id}/questions/import-bank`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`)
        .send({
          bankItemIds: [ctx.bankItem1._id.toString()],
        });

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.error.message).toMatch(/draft/i);

      const count = await QuestionModel.countDocuments({ examId: ctx.exam._id });
      expect(count).toBe(0);
    });

    it('4. Rejects import when bank items belong to another course', async () => {
      const ctx = await setupBankTestContext();

      const res = await request(app)
        .post(`/api/exams/${ctx.exam._id}/questions/import-bank`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`)
        .send({
          bankItemIds: [ctx.otherCourseBankItem._id.toString()],
        });

      expect(res.status).toBe(422);
      expect(res.body.success).toBe(false);

      const count = await QuestionModel.countDocuments({ examId: ctx.exam._id });
      expect(count).toBe(0);
    });

    it('5. Rejects import when bank item is inactive or archived', async () => {
      const ctx = await setupBankTestContext();

      const res = await request(app)
        .post(`/api/exams/${ctx.exam._id}/questions/import-bank`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`)
        .send({
          bankItemIds: [ctx.archivedBankItem._id.toString()],
        });

      expect(res.status).toBe(422);
      expect(res.body.success).toBe(false);

      const count = await QuestionModel.countDocuments({ examId: ctx.exam._id });
      expect(count).toBe(0);
    });

    it('6. Rejects duplicate import of bank items already imported into the same exam', async () => {
      const ctx = await setupBankTestContext();

      // First import succeeds
      const res1 = await request(app)
        .post(`/api/exams/${ctx.exam._id}/questions/import-bank`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`)
        .send({
          bankItemIds: [ctx.bankItem1._id.toString()],
        });
      expect(res1.status).toBe(201);

      // Second import with same item fails with 409
      const res2 = await request(app)
        .post(`/api/exams/${ctx.exam._id}/questions/import-bank`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`)
        .send({
          bankItemIds: [ctx.bankItem1._id.toString()],
        });

      expect(res2.status).toBe(409);
      expect(res2.body.success).toBe(false);
      expect(res2.body.error.message).toContain('already imported');

      // Question count remains exactly 1
      const count = await QuestionModel.countDocuments({ examId: ctx.exam._id });
      expect(count).toBe(1);
    });

    it('7. Preserves the exact request selection order regardless of MongoDB retrieval order', async () => {
      const ctx = await setupBankTestContext();

      // Request order: bankItem3, then bankItem1, then bankItem2
      const requestedIds = [
        ctx.bankItem3._id.toString(),
        ctx.bankItem1._id.toString(),
        ctx.bankItem2._id.toString(),
      ];

      const res = await request(app)
        .post(`/api/exams/${ctx.exam._id}/questions/import-bank`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`)
        .send({ bankItemIds: requestedIds });

      expect(res.status).toBe(201);
      expect(res.body.data.questions).toHaveLength(3);

      const [q1, q2, q3] = res.body.data.questions;
      expect(q1.order).toBe(1);
      expect(q1.prompt).toBe(ctx.bankItem3.prompt);
      expect(q1.questionBankItemId).toBe(ctx.bankItem3._id.toString());

      expect(q2.order).toBe(2);
      expect(q2.prompt).toBe(ctx.bankItem1.prompt);
      expect(q2.questionBankItemId).toBe(ctx.bankItem1._id.toString());

      expect(q3.order).toBe(3);
      expect(q3.prompt).toBe(ctx.bankItem2.prompt);
      expect(q3.questionBankItemId).toBe(ctx.bankItem2._id.toString());
    });

    it('8. Rejects import by unauthorized teacher', async () => {
      const ctx = await setupBankTestContext();

      const res = await request(app)
        .post(`/api/exams/${ctx.exam._id}/questions/import-bank`)
        .set('Authorization', `Bearer ${ctx.teacher2Token}`)
        .send({
          bankItemIds: [ctx.bankItem1._id.toString()],
        });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
    });

    it('9. Rejects import by student access', async () => {
      const ctx = await setupBankTestContext();

      const res = await request(app)
        .post(`/api/exams/${ctx.exam._id}/questions/import-bank`)
        .set('Authorization', `Bearer ${ctx.studentToken}`)
        .send({
          bankItemIds: [ctx.bankItem1._id.toString()],
        });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
    });

    it('10. Rolls back the transaction when usageCount update does not match requested count', async () => {
      const ctx = await setupBankTestContext();

      // Mock updateMany to simulate concurrent deactivation/mismatch
      const updateManySpy = jest.spyOn(QuestionBankItemModel, 'updateMany').mockResolvedValueOnce({
        acknowledged: true,
        matchedCount: 1, // Mismatch: 1 matched instead of 2!
        modifiedCount: 1,
        upsertedCount: 0,
        upsertedId: null,
      } as unknown as Awaited<ReturnType<typeof QuestionBankItemModel.updateMany>>);

      const res = await request(app)
        .post(`/api/exams/${ctx.exam._id}/questions/import-bank`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`)
        .send({
          bankItemIds: [ctx.bankItem1._id.toString(), ctx.bankItem2._id.toString()],
        });

      updateManySpy.mockRestore();

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.error.message).toContain('concurrently modified, deactivated, or deleted');

      // Verify atomic rollback: 0 questions created
      const count = await QuestionModel.countDocuments({ examId: ctx.exam._id });
      expect(count).toBe(0);

      const examReloaded = await ExamModel.findById(ctx.exam._id);
      expect(examReloaded?.totalMarks).toBe(0);
    });

    it('11. Rejects malformed IDs, duplicate request IDs, empty batches, and batches above 50', async () => {
      const ctx = await setupBankTestContext();

      // Empty batch
      const resEmpty = await request(app)
        .post(`/api/exams/${ctx.exam._id}/questions/import-bank`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`)
        .send({ bankItemIds: [] });
      expect([400, 422]).toContain(resEmpty.status);

      // Duplicate request IDs
      const resDup = await request(app)
        .post(`/api/exams/${ctx.exam._id}/questions/import-bank`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`)
        .send({
          bankItemIds: [ctx.bankItem1._id.toString(), ctx.bankItem1._id.toString()],
        });
      expect([400, 422]).toContain(resDup.status);

      // Malformed ID
      const resMalformed = await request(app)
        .post(`/api/exams/${ctx.exam._id}/questions/import-bank`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`)
        .send({ bankItemIds: ['not-an-object-id'] });
      expect([400, 422]).toContain(resMalformed.status);

      // Batch > 50
      const largeBatch = Array.from({ length: 51 }, () => new mongoose.Types.ObjectId().toString());
      const resLarge = await request(app)
        .post(`/api/exams/${ctx.exam._id}/questions/import-bank`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`)
        .send({ bankItemIds: largeBatch });
      expect([400, 422]).toContain(resLarge.status);
    });

    it('12. Handles concurrent requests importing the same item: exactly one succeeds and the other receives a controlled 409', async () => {
      const ctx = await setupBankTestContext();

      const [res1, res2] = await Promise.all([
        request(app)
          .post(`/api/exams/${ctx.exam._id}/questions/import-bank`)
          .set('Authorization', `Bearer ${ctx.teacherToken}`)
          .send({ bankItemIds: [ctx.bankItem1._id.toString()] }),
        request(app)
          .post(`/api/exams/${ctx.exam._id}/questions/import-bank`)
          .set('Authorization', `Bearer ${ctx.teacherToken}`)
          .send({ bankItemIds: [ctx.bankItem1._id.toString()] }),
      ]);

      const statuses = [res1.status, res2.status].sort();
      expect(statuses).toEqual([201, 409]);

      const conflictRes = res1.status === 409 ? res1 : res2;
      expect(conflictRes.body.success).toBe(false);
      expect(conflictRes.body.error.message).toMatch(/(already imported|concurrency conflict)/i);

      // Database integrity assertions
      const questions = await QuestionModel.find({ examId: ctx.exam._id });
      expect(questions).toHaveLength(1);
      expect(questions[0]?.order).toBe(1);

      const examReloaded = await ExamModel.findById(ctx.exam._id);
      expect(examReloaded?.totalMarks).toBe(5);

      const bankItemReloaded = await QuestionBankItemModel.findById(ctx.bankItem1._id);
      expect(bankItemReloaded?.usageCount).toBe(1);
    });

    // ── Export Tests ─────────────────────────────────────────────────────────

    it('13. Successfully exports a manual exam question to the Question Bank with source link', async () => {
      const ctx = await setupBankTestContext();

      // Create a manual question in draft exam
      const manualQuestion = await QuestionModel.create({
        examId: ctx.exam._id,
        order: 1,
        type: QuestionType.MCQ_SINGLE,
        prompt: 'Which data structure uses LIFO order?',
        options: [
          { id: 'opt_1', text: 'Queue' },
          { id: 'opt_2', text: 'Stack' },
        ],
        correctAnswer: 'opt_2',
        explanation: 'Stack uses Last-In, First-Out.',
        points: 4,
        difficulty: QuestionDifficulty.EASY,
      });

      const res = await request(app)
        .post(`/api/exams/${ctx.exam._id}/questions/${manualQuestion._id}/export-bank`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`)
        .send({ tags: ['data-structures', 'stack'] });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.prompt).toBe(manualQuestion.prompt);
      expect(res.body.data.defaultPoints).toBe(4);
      expect(res.body.data.tags).toEqual(['data-structures', 'stack']);
      expect(res.body.data.usageCount).toBe(1);
      expect(res.body.data.sourceExamId).toBe(ctx.exam._id.toString());
      expect(res.body.data.sourceQuestionId).toBe(manualQuestion._id.toString());

      // Verify Question document now has questionBankItemId set
      const qReloaded = await QuestionModel.findById(manualQuestion._id);
      expect(qReloaded?.questionBankItemId).toBeDefined();
      expect(qReloaded?.questionBankItemId?.toString()).toBe(res.body.data.id);
    });

    it('14. Rejects export of a question that belongs to another exam', async () => {
      const ctx = await setupBankTestContext();

      // Create a question belonging to another exam
      const otherExam = await ExamModel.create({
        classId: ctx.classSection1._id,
        courseId: ctx.course._id,
        termId: ctx.activeTerm._id,
        teacherId: ctx.teacher1._id,
        title: 'Other Exam',
        type: ExamType.FINAL,
        durationMinutes: 90,
        passingMarks: 50,
        status: ExamStatus.DRAFT,
        availableFrom: new Date(Date.now() + 86400000),
        availableTo: new Date(Date.now() + 172800000),
      });

      const questionInOtherExam = await QuestionModel.create({
        examId: otherExam._id,
        order: 1,
        type: QuestionType.TRUE_FALSE,
        prompt: 'Question in other exam',
        correctAnswer: true,
        points: 2,
        difficulty: QuestionDifficulty.EASY,
      });

      const res = await request(app)
        .post(`/api/exams/${ctx.exam._id}/questions/${questionInOtherExam._id}/export-bank`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`)
        .send({});

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
    });

    it('15. Rejects export of an already-linked question (including dangling references)', async () => {
      const ctx = await setupBankTestContext();

      const linkedQuestion = await QuestionModel.create({
        examId: ctx.exam._id,
        order: 1,
        type: QuestionType.TRUE_FALSE,
        prompt: 'Already linked question',
        correctAnswer: true,
        points: 2,
        difficulty: QuestionDifficulty.EASY,
        questionBankItemId: new mongoose.Types.ObjectId(), // Dangling or existing reference
      });

      const res = await request(app)
        .post(`/api/exams/${ctx.exam._id}/questions/${linkedQuestion._id}/export-bank`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`)
        .send({});

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.error.message).toContain('already linked');
    });

    it('16. Rejects duplicate export when bank item already exists for sourceQuestionId in course', async () => {
      const ctx = await setupBankTestContext();

      const manualQuestion = await QuestionModel.create({
        examId: ctx.exam._id,
        order: 1,
        type: QuestionType.SHORT_ANSWER,
        prompt: 'Unlinked question with existing bank item',
        correctAnswer: 'ans',
        points: 3,
        difficulty: QuestionDifficulty.MEDIUM,
      });

      // Existing bank item already recorded for this sourceQuestionId
      await QuestionBankItemModel.create({
        courseId: ctx.course._id,
        authorTeacherId: ctx.teacher1._id,
        type: QuestionType.SHORT_ANSWER,
        prompt: manualQuestion.prompt,
        correctAnswer: manualQuestion.correctAnswer,
        defaultPoints: 3,
        difficulty: QuestionDifficulty.MEDIUM,
        status: QuestionBankItemStatus.ACTIVE,
        version: 1,
        usageCount: 1,
        sourceExamId: ctx.exam._id,
        sourceQuestionId: manualQuestion._id,
      });

      const res = await request(app)
        .post(`/api/exams/${ctx.exam._id}/questions/${manualQuestion._id}/export-bank`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`)
        .send({});

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.error.message).toContain('already been exported');
    });

    it('17. Rejects export by unauthorized teacher and student', async () => {
      const ctx = await setupBankTestContext();

      const manualQuestion = await QuestionModel.create({
        examId: ctx.exam._id,
        order: 1,
        type: QuestionType.TRUE_FALSE,
        prompt: 'Auth test question',
        correctAnswer: false,
        points: 1,
        difficulty: QuestionDifficulty.EASY,
      });

      const resTeacher2 = await request(app)
        .post(`/api/exams/${ctx.exam._id}/questions/${manualQuestion._id}/export-bank`)
        .set('Authorization', `Bearer ${ctx.teacher2Token}`)
        .send({});
      expect(resTeacher2.status).toBe(403);

      const resStudent = await request(app)
        .post(`/api/exams/${ctx.exam._id}/questions/${manualQuestion._id}/export-bank`)
        .set('Authorization', `Bearer ${ctx.studentToken}`)
        .send({});
      expect(resStudent.status).toBe(403);
    });

    it('18. Safely aborts export transaction when source question is concurrently modified', async () => {
      const ctx = await setupBankTestContext();

      const manualQuestion = await QuestionModel.create({
        examId: ctx.exam._id,
        order: 1,
        type: QuestionType.SHORT_ANSWER,
        prompt: 'Concurrency test question',
        correctAnswer: 'ans',
        points: 4,
        difficulty: QuestionDifficulty.MEDIUM,
      });

      // Simulate concurrent update on the question by returning matchedCount 0 on updateOne
      const updateOneSpy = jest.spyOn(QuestionModel, 'updateOne').mockResolvedValueOnce({
        acknowledged: true,
        matchedCount: 0,
        modifiedCount: 0,
        upsertedCount: 0,
        upsertedId: null,
      } as unknown as Awaited<ReturnType<typeof QuestionModel.updateOne>>);

      const res = await request(app)
        .post(`/api/exams/${ctx.exam._id}/questions/${manualQuestion._id}/export-bank`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`)
        .send({ tags: ['concurrency'] });

      updateOneSpy.mockRestore();

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.error.message).toContain('concurrently modified, deleted, or linked');

      // Verify no bank item persisted due to transaction abort
      const bankItems = await QuestionBankItemModel.find({ sourceQuestionId: manualQuestion._id });
      expect(bankItems).toHaveLength(0);
    });

    it('19. Safely aborts export transaction when source question is concurrently deleted', async () => {
      const ctx = await setupBankTestContext();

      const manualQuestion = await QuestionModel.create({
        examId: ctx.exam._id,
        order: 1,
        type: QuestionType.TRUE_FALSE,
        prompt: 'Question to be deleted',
        correctAnswer: true,
        points: 2,
        difficulty: QuestionDifficulty.EASY,
      });

      const updateOneSpy = jest.spyOn(QuestionModel, 'updateOne').mockResolvedValueOnce({
        acknowledged: true,
        matchedCount: 0,
        modifiedCount: 0,
        upsertedCount: 0,
        upsertedId: null,
      } as unknown as Awaited<ReturnType<typeof QuestionModel.updateOne>>);

      const res = await request(app)
        .post(`/api/exams/${ctx.exam._id}/questions/${manualQuestion._id}/export-bank`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`)
        .send({});

      updateOneSpy.mockRestore();

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);

      const bankItems = await QuestionBankItemModel.find({ sourceQuestionId: manualQuestion._id });
      expect(bankItems).toHaveLength(0);
    });

    // ── Deletion Safeguard Test ──────────────────────────────────────────────

    it('20. Verifies double-check deletion safeguard archives rather than hard-deletes an imported bank item', async () => {
      const ctx = await setupBankTestContext();

      // 1. Import bank item into draft examination
      const importRes = await request(app)
        .post(`/api/exams/${ctx.exam._id}/questions/import-bank`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`)
        .send({ bankItemIds: [ctx.bankItem1._id.toString()] });
      expect(importRes.status).toBe(201);

      // Verify question is linked in exam
      const importedQuestion = await QuestionModel.findOne({
        examId: ctx.exam._id,
        questionBankItemId: ctx.bankItem1._id,
      });
      expect(importedQuestion).not.toBeNull();

      // 2. Call DELETE /api/question-bank/:id on bankItem1
      const deleteRes = await request(app)
        .delete(`/api/question-bank/${ctx.bankItem1._id}`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`);

      expect(deleteRes.status).toBe(200);
      expect(deleteRes.body.success).toBe(true);
      expect(deleteRes.body.data.status).toBe(QuestionBankItemStatus.ARCHIVED);

      // 3. Verify item remains in database with ARCHIVED status
      const itemInDb = await QuestionBankItemModel.findById(ctx.bankItem1._id);
      expect(itemInDb).not.toBeNull();
      expect(itemInDb?.status).toBe(QuestionBankItemStatus.ARCHIVED);

      // 4. Verify exam Question document remains intact
      const qAfter = await QuestionModel.findOne({
        examId: ctx.exam._id,
        questionBankItemId: ctx.bankItem1._id,
      });
      expect(qAfter).not.toBeNull();
      expect(qAfter?.prompt).toBe(ctx.bankItem1.prompt);
    });
  });
});
