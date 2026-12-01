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
  QuestionType,
  SessionStatus,
  ShowCorrectAnswers,
  SubmissionType,
  UserRole,
  UserStatus,
} from '@exam-system/shared';

let memory: MongoMemoryReplSet | undefined;
let app: Express;
let User: typeof import('../../auth/user.model').User;
let AuthSession: typeof import('../../auth/session.model').AuthSession;
let AcademicTerm: typeof import('../../academic/academicTerm.model').AcademicTerm;
let Course: typeof import('../../academic/course.model').Course;
let ClassModel: typeof import('../../academic/class.model').Class;
let EnrollmentModel: typeof import('../../academic/enrollment.model').Enrollment;
let ExamModel: typeof import('../exam.model').Exam;
let QuestionModel: typeof import('../question.model').Question;
let ExamSessionModel: typeof import('../examSession.model').ExamSession;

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

async function createTeacherUser(
  email = 'teacher@university.edu',
  name = 'Teacher User',
  password = 'Password123!@#',
) {
  const bcrypt = await import('bcryptjs');
  return User.create({
    name,
    email,
    passwordHash: await bcrypt.hash(password, 4),
    role: UserRole.TEACHER,
    status: UserStatus.ACTIVE,
  });
}

let studentFidCounter = 500;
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
  const baseUri = memory.getUri('student_results_test');
  process.env.MONGODB_URI = baseUri.includes('?')
    ? `${baseUri}&monitorCommands=true`
    : `${baseUri}?monitorCommands=true`;

  const database = await import('../../../config/database');
  const application = await import('../../../app');
  ({ User } = await import('../../auth/user.model'));
  ({ AuthSession } = await import('../../auth/session.model'));
  ({ AcademicTerm } = await import('../../academic/academicTerm.model'));
  ({ Course } = await import('../../academic/course.model'));
  ({ Class: ClassModel } = await import('../../academic/class.model'));
  ({ Enrollment: EnrollmentModel } = await import('../../academic/enrollment.model'));
  ({ Exam: ExamModel } = await import('../exam.model'));
  ({ Question: QuestionModel } = await import('../question.model'));
  ({ ExamSession: ExamSessionModel } = await import('../examSession.model'));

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
  ]);
});

afterAll(async () => {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  if (memory) {
    await memory.stop();
  }
});

beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}),
    AuthSession.deleteMany({}),
    AcademicTerm.deleteMany({}),
    Course.deleteMany({}),
    ClassModel.deleteMany({}),
    EnrollmentModel.deleteMany({}),
    ExamModel.deleteMany({}),
    QuestionModel.deleteMany({}),
    ExamSessionModel.deleteMany({}),
  ]);
});

async function createStandardAcademicFixture() {
  const admin = await createAdminUser();
  const teacher = await createTeacherUser();
  const student1 = await createStudentUser('student1@university.edu', 'Student One');
  const student2 = await createStudentUser('student2@university.edu', 'Student Two');

  const term = await AcademicTerm.create({
    code: 'TERM-2026-F',
    name: 'Fall 2026',
    startDate: new Date('2026-09-01'),
    endDate: new Date('2026-12-31'),
    status: AcademicStatus.ACTIVE,
  });

  const course = await Course.create({
    code: 'CS-401',
    title: 'Distributed Systems',
    department: 'Computer Science',
    credits: 4,
    status: AcademicStatus.ACTIVE,
  });

  const classSection = await ClassModel.create({
    termId: term._id,
    courseId: course._id,
    sectionCode: 'SEC-01',
    teacherId: teacher._id,
    capacity: 40,
    status: AcademicStatus.ACTIVE,
  });

  const enrollment1 = await EnrollmentModel.create({
    studentId: student1._id,
    classId: classSection._id,
    termId: term._id,
    status: EnrollmentStatus.ENROLLED,
  });

  const enrollment2 = await EnrollmentModel.create({
    studentId: student2._id,
    classId: classSection._id,
    termId: term._id,
    status: EnrollmentStatus.ENROLLED,
  });

  return { admin, teacher, student1, student2, term, course, classSection, enrollment1, enrollment2 };
}

describe('Stage 4 — Checkpoint 4: Admin Result Publication and Student Official Result Access', () => {
  describe('Admin Result Publication (GRADING_COMPLETE → PUBLISHED)', () => {
    it('successfully publishes results when all subjective grading is complete and records statusHistory', async () => {
      const fx = await createStandardAcademicFixture();
      const adminToken = await getAccessToken(fx.admin.email);
      const teacherToken = await getAccessToken(fx.teacher.email);

      const exam = await ExamModel.create({
        classId: fx.classSection._id,
        courseId: fx.course._id,
        termId: fx.term._id,
        teacherId: fx.teacher._id,
        title: 'Midterm Exam - Final',
        type: ExamType.MIDTERM,
        durationMinutes: 60,
        totalMarks: 30,
        passingMarks: 15,
        availableFrom: new Date(Date.now() - 3600000),
        availableTo: new Date(Date.now() + 3600000),
        status: ExamStatus.GRADING_COMPLETE,
        showCorrectAnswers: ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED,
        statusHistory: [
          {
            fromStatus: ExamStatus.ACTIVE,
            toStatus: ExamStatus.CLOSED,
            changedBy: fx.teacher._id,
            changedAt: new Date(Date.now() - 7200000),
            reason: 'Exam period concluded',
          },
          {
            fromStatus: ExamStatus.CLOSED,
            toStatus: ExamStatus.GRADING_COMPLETE,
            changedBy: fx.teacher._id,
            changedAt: new Date(Date.now() - 3600000),
            reason: 'All grading finished',
          },
        ],
      });

      const q1 = await QuestionModel.create({
        examId: exam._id,
        order: 1,
        type: QuestionType.MCQ_SINGLE,
        prompt: 'What is CAP theorem?',
        points: 10,
        options: [
          { id: 'opt1', text: 'Consistency, Availability, Partition tolerance' },
          { id: 'opt2', text: 'Cache, Array, Pointer' },
        ],
        correctAnswer: 'opt1',
        explanation: 'CAP stands for Consistency, Availability, Partition tolerance.',
      });

      const q2 = await QuestionModel.create({
        examId: exam._id,
        order: 2,
        type: QuestionType.SHORT_ANSWER,
        prompt: 'Explain partition tolerance in 1 sentence.',
        points: 20,
        correctAnswer: 'Arbitrary message loss is tolerated',
        explanation: 'The system continues to operate despite arbitrary message loss.',
      });

      // Sitting session 1: fully graded
      await ExamSessionModel.create({
        examId: exam._id,
        studentId: fx.student1._id,
        classId: fx.classSection._id,
        expiresAt: new Date(Date.now() + 3600000),
        status: SessionStatus.SUBMITTED,
        startedAt: new Date(Date.now() - 5000000),
        submittedAt: new Date(Date.now() - 4000000),
        answers: new Map<string, any>([
          [
            q1._id.toString(),
            {
              questionId: q1._id.toString(),
              value: 'opt1',
              marksAwarded: 10,
              autoGraded: true,
              isCorrect: true,
              isUnanswered: false,
            },
          ],
          [
            q2._id.toString(),
            {
              questionId: q2._id.toString(),
              value: 'System continues despite network partitions',
              marksAwarded: 18,
              autoGraded: false,
              isCorrect: true,
              isUnanswered: false,
              gradedBy: fx.teacher._id,
              gradedAt: new Date(Date.now() - 3600000),
              feedback: 'Very good explanation',
            },
          ],
        ]),
      });

      // 1. Teacher cannot publish (Admin role required)
      const teacherRes = await request(app)
        .patch(`/api/exams/${exam._id}/status`)
        .set('Authorization', `Bearer ${teacherToken}`)
        .send({
          status: ExamStatus.PUBLISHED,
          expectedCurrentStatus: ExamStatus.GRADING_COMPLETE,
          reason: 'Teacher attempting to publish official results',
        });
      expect(teacherRes.status).toBe(403);

      // 2. Admin publishes successfully
      const publishRes = await request(app)
        .patch(`/api/exams/${exam._id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          status: ExamStatus.PUBLISHED,
          expectedCurrentStatus: ExamStatus.GRADING_COMPLETE,
          reason: 'Official publication after faculty verification',
        });

      expect(publishRes.status).toBe(200);
      expect(publishRes.body.success).toBe(true);
      expect(publishRes.body.data.status).toBe(ExamStatus.PUBLISHED);

      // Verify persisted exam in DB
      const updatedExam = await ExamModel.findById(exam._id);
      expect(updatedExam!.status).toBe(ExamStatus.PUBLISHED);
      expect(updatedExam!.statusHistory).toHaveLength(3);
      const lastEntry = updatedExam!.statusHistory![2]!;
      expect(lastEntry.fromStatus).toBe(ExamStatus.GRADING_COMPLETE);
      expect(lastEntry.toStatus).toBe(ExamStatus.PUBLISHED);
      expect(lastEntry.changedBy.toString()).toBe(fx.admin._id.toString());
      expect(lastEntry.reason).toBe('Official publication after faculty verification');
    });

    it('rejects publication if subjective questions are still pending review', async () => {
      const fx = await createStandardAcademicFixture();
      const adminToken = await getAccessToken(fx.admin.email);

      const exam = await ExamModel.create({
        classId: fx.classSection._id,
        courseId: fx.course._id,
        termId: fx.term._id,
        teacherId: fx.teacher._id,
        title: 'Midterm with Pending Grading',
        type: ExamType.MIDTERM,
        durationMinutes: 60,
        totalMarks: 20,
        availableFrom: new Date(Date.now() - 3600000),
        availableTo: new Date(Date.now() + 3600000),
        status: ExamStatus.GRADING_COMPLETE,
      });

      const essayQ = await QuestionModel.create({
        examId: exam._id,
        order: 1,
        type: QuestionType.ESSAY,
        prompt: 'Describe Raft consensus.',
        points: 20,
        correctAnswer: 'Leader election, log replication, safety',
      });

      // Sitting session has ungraded essay question (marksAwarded undefined)
      await ExamSessionModel.create({
        examId: exam._id,
        studentId: fx.student1._id,
        classId: fx.classSection._id,
        expiresAt: new Date(Date.now() + 3600000),
        status: SessionStatus.SUBMITTED,
        startedAt: new Date(Date.now() - 5000000),
        submittedAt: new Date(Date.now() - 4000000),
        answers: new Map<string, any>([
          [
            essayQ._id.toString(),
            {
              questionId: essayQ._id.toString(),
              value: 'Leader election, log replication, safety',
              // marksAwarded is undefined -> pending
              autoGraded: false,
              isUnanswered: false,
            },
          ],
        ]),
      });

      const res = await request(app)
        .patch(`/api/exams/${exam._id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          status: ExamStatus.PUBLISHED,
          expectedCurrentStatus: ExamStatus.GRADING_COMPLETE,
          reason: 'Attempting publish with pending subjective questions',
        });

      expect(res.status).toBe(409);
      expect(res.body.error?.message || res.body.message).toMatch(/subjective/i);

      // Exam remains GRADING_COMPLETE
      const checkExam = await ExamModel.findById(exam._id);
      expect(checkExam!.status).toBe(ExamStatus.GRADING_COMPLETE);
    });

    it('rejects publication if active exam sessions still exist', async () => {
      const fx = await createStandardAcademicFixture();
      const adminToken = await getAccessToken(fx.admin.email);

      const exam = await ExamModel.create({
        classId: fx.classSection._id,
        courseId: fx.course._id,
        termId: fx.term._id,
        teacherId: fx.teacher._id,
        title: 'Midterm with Active Session',
        type: ExamType.MIDTERM,
        durationMinutes: 60,
        totalMarks: 10,
        availableFrom: new Date(Date.now() - 3600000),
        availableTo: new Date(Date.now() + 3600000),
        status: ExamStatus.GRADING_COMPLETE,
      });

      await ExamSessionModel.create({
        examId: exam._id,
        studentId: fx.student1._id,
        classId: fx.classSection._id,
        expiresAt: new Date(Date.now() + 3600000),
        status: SessionStatus.ACTIVE,
        startedAt: new Date(),
      });

      const res = await request(app)
        .patch(`/api/exams/${exam._id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          status: ExamStatus.PUBLISHED,
          expectedCurrentStatus: ExamStatus.GRADING_COMPLETE,
          reason: 'Publish while session active in progress',
        });

      expect(res.status).toBe(409);
      expect(res.body.error?.message || res.body.message).toMatch(/active student sitting sessions/i);
    });

    it('rejects publication when zero sitting sessions exist', async () => {
      const fx = await createStandardAcademicFixture();
      const adminToken = await getAccessToken(fx.admin.email);

      const exam = await ExamModel.create({
        classId: fx.classSection._id,
        courseId: fx.course._id,
        termId: fx.term._id,
        teacherId: fx.teacher._id,
        title: 'Exam With Zero Sessions',
        type: ExamType.QUIZ,
        durationMinutes: 30,
        totalMarks: 10,
        availableFrom: new Date(Date.now() - 3600000),
        availableTo: new Date(Date.now() + 3600000),
        status: ExamStatus.GRADING_COMPLETE,
      });

      await QuestionModel.create({
        examId: exam._id,
        order: 1,
        type: QuestionType.MCQ_SINGLE,
        prompt: 'Question 1',
        points: 10,
        options: [
          { id: 'opt1', text: 'Opt 1' },
          { id: 'opt2', text: 'Opt 2' },
        ],
        correctAnswer: 'opt1',
      });

      // No sessions exist for this exam
      const res = await request(app)
        .patch(`/api/exams/${exam._id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          status: ExamStatus.PUBLISHED,
          expectedCurrentStatus: ExamStatus.GRADING_COMPLETE,
          reason: 'Attempting publish with zero sessions',
        });

      expect(res.status).toBe(409);
      expect(res.body.error?.message || res.body.message).toMatch(/zero student sessions/i);

      const checkExam = await ExamModel.findById(exam._id);
      expect(checkExam!.status).toBe(ExamStatus.GRADING_COMPLETE);
    });

    it('rejects publication when authoritative question points mismatch total marks', async () => {
      const fx = await createStandardAcademicFixture();
      const adminToken = await getAccessToken(fx.admin.email);

      const exam = await ExamModel.create({
        classId: fx.classSection._id,
        courseId: fx.course._id,
        termId: fx.term._id,
        teacherId: fx.teacher._id,
        title: 'Exam Points Mismatch',
        type: ExamType.MIDTERM,
        durationMinutes: 60,
        totalMarks: 30, // Total marks is 30, but question points sum to 20
        availableFrom: new Date(Date.now() - 3600000),
        availableTo: new Date(Date.now() + 3600000),
        status: ExamStatus.GRADING_COMPLETE,
      });

      const q1 = await QuestionModel.create({
        examId: exam._id,
        order: 1,
        type: QuestionType.MCQ_SINGLE,
        prompt: 'Question 1',
        points: 20, // Sum of questions = 20 != 30
        options: [
          { id: 'opt1', text: 'Opt 1' },
          { id: 'opt2', text: 'Opt 2' },
        ],
        correctAnswer: 'opt1',
      });

      await ExamSessionModel.create({
        examId: exam._id,
        studentId: fx.student1._id,
        classId: fx.classSection._id,
        expiresAt: new Date(Date.now() + 3600000),
        status: SessionStatus.SUBMITTED,
        startedAt: new Date(Date.now() - 5000000),
        submittedAt: new Date(Date.now() - 4000000),
        answers: new Map<string, any>([
          [
            q1._id.toString(),
            {
              questionId: q1._id.toString(),
              value: 'opt1',
              marksAwarded: 20,
              autoGraded: true,
              isCorrect: true,
              isUnanswered: false,
            },
          ],
        ]),
      });

      const res = await request(app)
        .patch(`/api/exams/${exam._id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          status: ExamStatus.PUBLISHED,
          expectedCurrentStatus: ExamStatus.GRADING_COMPLETE,
          reason: 'Attempting publish with points mismatch',
        });

      expect(res.status).toBe(409);
      expect(res.body.error?.message || res.body.message).toMatch(/points validation failed/i);

      const checkExam = await ExamModel.findById(exam._id);
      expect(checkExam!.status).toBe(ExamStatus.GRADING_COMPLETE);
    });

    it('rejects publication when a session contains integrity errors', async () => {
      const fx = await createStandardAcademicFixture();
      const adminToken = await getAccessToken(fx.admin.email);

      const exam = await ExamModel.create({
        classId: fx.classSection._id,
        courseId: fx.course._id,
        termId: fx.term._id,
        teacherId: fx.teacher._id,
        title: 'Exam With Integrity Errors',
        type: ExamType.QUIZ,
        durationMinutes: 30,
        totalMarks: 10,
        availableFrom: new Date(Date.now() - 3600000),
        availableTo: new Date(Date.now() + 3600000),
        status: ExamStatus.GRADING_COMPLETE,
      });

      const q1 = await QuestionModel.create({
        examId: exam._id,
        order: 1,
        type: QuestionType.MCQ_SINGLE,
        prompt: 'Question 1',
        points: 10,
        options: [
          { id: 'opt1', text: 'Opt 1' },
          { id: 'opt2', text: 'Opt 2' },
        ],
        correctAnswer: 'opt1',
      });

      // Session has marksAwarded: 50 which exceeds question.points: 10
      await ExamSessionModel.create({
        examId: exam._id,
        studentId: fx.student1._id,
        classId: fx.classSection._id,
        expiresAt: new Date(Date.now() + 3600000),
        status: SessionStatus.SUBMITTED,
        startedAt: new Date(Date.now() - 5000000),
        submittedAt: new Date(Date.now() - 4000000),
        answers: new Map<string, any>([
          [
            q1._id.toString(),
            {
              questionId: q1._id.toString(),
              value: 'opt1',
              marksAwarded: 50,
              autoGraded: true,
              isCorrect: true,
              isUnanswered: false,
            },
          ],
        ]),
      });

      const res = await request(app)
        .patch(`/api/exams/${exam._id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          status: ExamStatus.PUBLISHED,
          expectedCurrentStatus: ExamStatus.GRADING_COMPLETE,
          reason: 'Attempting publish with corrupted session marks',
        });

      expect(res.status).toBe(409);
      expect(res.body.error?.message || res.body.message).toMatch(/contains integrity errors/i);

      const checkExam = await ExamModel.findById(exam._id);
      expect(checkExam!.status).toBe(ExamStatus.GRADING_COMPLETE);
    });
  });

  describe('Student Published Results List (GET /api/exams/student/my-results)', () => {
    it('returns official results preserving historical records even if section enrollment changed', async () => {
      const fx = await createStandardAcademicFixture();
      const student1Token = await getAccessToken(fx.student1.email);

      // Create an exam in PUBLISHED status
      const exam = await ExamModel.create({
        classId: fx.classSection._id,
        courseId: fx.course._id,
        termId: fx.term._id,
        teacherId: fx.teacher._id,
        title: 'CS-401 Final Exam',
        type: ExamType.FINAL,
        durationMinutes: 120,
        totalMarks: 50,
        passingMarks: 25,
        availableFrom: new Date(Date.now() - 7200000),
        availableTo: new Date(Date.now() - 3600000),
        status: ExamStatus.PUBLISHED,
        showCorrectAnswers: ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED,
        statusHistory: [
          {
            fromStatus: ExamStatus.GRADING_COMPLETE,
            toStatus: ExamStatus.PUBLISHED,
            changedBy: fx.admin._id,
            changedAt: new Date('2026-11-01T12:00:00.000Z'),
            reason: 'Official release',
          },
        ],
      });

      const q1 = await QuestionModel.create({
        examId: exam._id,
        order: 1,
        type: QuestionType.MCQ_SINGLE,
        prompt: 'Question 1',
        points: 25,
        options: [
          { id: 'a', text: 'Option A' },
          { id: 'b', text: 'Option B' },
        ],
        correctAnswer: 'a',
      });

      const q2 = await QuestionModel.create({
        examId: exam._id,
        order: 2,
        type: QuestionType.MCQ_SINGLE,
        prompt: 'Question 2',
        points: 25,
        options: [
          { id: 'a', text: 'Option A' },
          { id: 'b', text: 'Option B' },
        ],
        correctAnswer: 'b',
      });

      // Student 1 submitted session
      await ExamSessionModel.create({
        examId: exam._id,
        studentId: fx.student1._id,
        classId: fx.classSection._id,
        expiresAt: new Date(Date.now() + 3600000),
        status: SessionStatus.SUBMITTED,
        startedAt: new Date(Date.now() - 6000000),
        submittedAt: new Date(Date.now() - 4000000),
        submissionType: SubmissionType.MANUAL,
        answers: new Map<string, any>([
          [
            q1._id.toString(),
            {
              questionId: q1._id.toString(),
              value: 'a',
              marksAwarded: 25,
              autoGraded: true,
              isCorrect: true,
              isUnanswered: false,
            },
          ],
          [
            q2._id.toString(),
            {
              questionId: q2._id.toString(),
              value: 'a', // incorrect
              marksAwarded: 0,
              autoGraded: true,
              isCorrect: false,
              isUnanswered: false,
            },
          ],
        ]),
      });

      // Simulate enrollment status change to COMPLETED
      await EnrollmentModel.findByIdAndUpdate(fx.enrollment1._id, {
        status: EnrollmentStatus.COMPLETED,
      });

      const res = await request(app)
        .get('/api/exams/student/my-results')
        .set('Authorization', `Bearer ${student1Token}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.items).toHaveLength(1);

      const item = res.body.data.items[0];
      expect(item.examId).toBe(exam._id.toString());
      expect(item.examTitle).toBe('CS-401 Final Exam');
      expect(item.courseCode).toBe('CS-401');
      expect(item.courseTitle).toBe('Distributed Systems');
      expect(item.sectionCode).toBe('SEC-01');
      expect(item.totalScore).toBe(25);
      expect(item.totalPossibleMarks).toBe(50);
      expect(item.percentage).toBe(50);
      expect(item.passed).toBe(true); // 25 >= passingMarks (25)
      expect(item.passingMarks).toBe(25);
      expect(item.publishedAt).toBe('2026-11-01T12:00:00.000Z');
      expect(item.submissionType).toBe(SubmissionType.MANUAL);
    });

    it('withholds unpublished examinations from student result list', async () => {
      const fx = await createStandardAcademicFixture();
      const student1Token = await getAccessToken(fx.student1.email);

      // Exam in GRADING_COMPLETE (not PUBLISHED)
      const exam = await ExamModel.create({
        classId: fx.classSection._id,
        courseId: fx.course._id,
        termId: fx.term._id,
        teacherId: fx.teacher._id,
        title: 'Unpublished Exam',
        type: ExamType.QUIZ,
        durationMinutes: 30,
        totalMarks: 10,
        availableFrom: new Date(Date.now() - 3600000),
        availableTo: new Date(Date.now() + 3600000),
        status: ExamStatus.GRADING_COMPLETE,
      });

      const q = await QuestionModel.create({
        examId: exam._id,
        order: 1,
        type: QuestionType.MCQ_SINGLE,
        prompt: 'Q',
        points: 10,
        correctAnswer: 'test',
      });

      await ExamSessionModel.create({
        examId: exam._id,
        studentId: fx.student1._id,
        classId: fx.classSection._id,
        expiresAt: new Date(Date.now() + 3600000),
        status: SessionStatus.SUBMITTED,
        startedAt: new Date(),
        submittedAt: new Date(),
        answers: new Map<string, any>([
          [
            q._id.toString(),
            {
              questionId: q._id.toString(),
              value: 'test',
              marksAwarded: 10,
              autoGraded: true,
              isCorrect: true,
              isUnanswered: false,
            },
          ],
        ]),
      });

      const res = await request(app)
        .get('/api/exams/student/my-results')
        .set('Authorization', `Bearer ${student1Token}`);

      expect(res.status).toBe(200);
      expect(res.body.data.items).toHaveLength(0);
    });

    it('returns passed: null when passingMarks is not configured', async () => {
      const fx = await createStandardAcademicFixture();
      const student1Token = await getAccessToken(fx.student1.email);

      const exam = await ExamModel.create({
        classId: fx.classSection._id,
        courseId: fx.course._id,
        termId: fx.term._id,
        teacherId: fx.teacher._id,
        title: 'Survey Quiz (No Pass Threshold)',
        type: ExamType.QUIZ,
        durationMinutes: 20,
        totalMarks: 10,
        // passingMarks omitted
        availableFrom: new Date(Date.now() - 3600000),
        availableTo: new Date(Date.now() + 3600000),
        status: ExamStatus.PUBLISHED,
        statusHistory: [
          {
            fromStatus: ExamStatus.GRADING_COMPLETE,
            toStatus: ExamStatus.PUBLISHED,
            changedBy: fx.admin._id,
            changedAt: new Date('2026-11-02T10:00:00.000Z'),
            reason: 'Published',
          },
        ],
      });

      const q = await QuestionModel.create({
        examId: exam._id,
        order: 1,
        type: QuestionType.MCQ_SINGLE,
        prompt: 'Q',
        points: 10,
        correctAnswer: 'test',
      });

      await ExamSessionModel.create({
        examId: exam._id,
        studentId: fx.student1._id,
        classId: fx.classSection._id,
        expiresAt: new Date(Date.now() + 3600000),
        status: SessionStatus.SUBMITTED,
        startedAt: new Date(),
        submittedAt: new Date(),
        answers: new Map<string, any>([
          [
            q._id.toString(),
            {
              questionId: q._id.toString(),
              value: 'test',
              marksAwarded: 8,
              autoGraded: true,
              isCorrect: true,
              isUnanswered: false,
            },
          ],
        ]),
      });

      const res = await request(app)
        .get('/api/exams/student/my-results')
        .set('Authorization', `Bearer ${student1Token}`);

      expect(res.status).toBe(200);
      const item = res.body.data.items[0];
      expect(item.totalScore).toBe(8);
      expect(item.totalPossibleMarks).toBe(10);
      expect(item.percentage).toBe(80);
      expect(item.passed).toBeNull();
      expect(item.passingMarks).toBeUndefined();
    });

    it('enforces student isolation (student cannot see another student results)', async () => {
      const fx = await createStandardAcademicFixture();
      const student1Token = await getAccessToken(fx.student1.email);
      const student2Token = await getAccessToken(fx.student2.email);

      const exam = await ExamModel.create({
        classId: fx.classSection._id,
        courseId: fx.course._id,
        termId: fx.term._id,
        teacherId: fx.teacher._id,
        title: 'Isolated Exam',
        type: ExamType.QUIZ,
        durationMinutes: 30,
        totalMarks: 10,
        availableFrom: new Date(Date.now() - 3600000),
        availableTo: new Date(Date.now() + 3600000),
        status: ExamStatus.PUBLISHED,
        statusHistory: [
          {
            fromStatus: ExamStatus.GRADING_COMPLETE,
            toStatus: ExamStatus.PUBLISHED,
            changedBy: fx.admin._id,
            changedAt: new Date(),
            reason: 'Published',
          },
        ],
      });

      const q = await QuestionModel.create({
        examId: exam._id,
        order: 1,
        type: QuestionType.MCQ_SINGLE,
        prompt: 'Q',
        points: 10,
        correctAnswer: 'test',
      });

      // Only student1 sat the exam
      await ExamSessionModel.create({
        examId: exam._id,
        studentId: fx.student1._id,
        classId: fx.classSection._id,
        expiresAt: new Date(Date.now() + 3600000),
        status: SessionStatus.SUBMITTED,
        startedAt: new Date(),
        submittedAt: new Date(),
        answers: new Map<string, any>([
          [
            q._id.toString(),
            {
              questionId: q._id.toString(),
              marksAwarded: 10,
              autoGraded: true,
              isCorrect: true,
              isUnanswered: false,
            },
          ],
        ]),
      });

      const resStudent1 = await request(app)
        .get('/api/exams/student/my-results')
        .set('Authorization', `Bearer ${student1Token}`);
      expect(resStudent1.body.data.items).toHaveLength(1);

      const resStudent2 = await request(app)
        .get('/api/exams/student/my-results')
        .set('Authorization', `Bearer ${student2Token}`);
      expect(resStudent2.body.data.items).toHaveLength(0);
    });

    it('fails closed with 409 when duplicate sessions are detected by GET /api/exams/student/my-results', async () => {
      const fx = await createStandardAcademicFixture();
      const student1Token = await getAccessToken(fx.student1.email);

      const exam = await ExamModel.create({
        classId: fx.classSection._id,
        courseId: fx.course._id,
        termId: fx.term._id,
        teacherId: fx.teacher._id,
        title: 'Exam Duplicate Check List',
        type: ExamType.QUIZ,
        durationMinutes: 30,
        totalMarks: 10,
        availableFrom: new Date(Date.now() - 3600000),
        availableTo: new Date(Date.now() + 3600000),
        status: ExamStatus.PUBLISHED,
        statusHistory: [
          {
            fromStatus: ExamStatus.GRADING_COMPLETE,
            toStatus: ExamStatus.PUBLISHED,
            changedBy: fx.admin._id,
            changedAt: new Date(),
            reason: 'Published',
          },
        ],
      });

      const q = await QuestionModel.create({
        examId: exam._id,
        order: 1,
        type: QuestionType.MCQ_SINGLE,
        prompt: 'Q',
        points: 10,
        correctAnswer: 'test',
      });

      const session = await ExamSessionModel.create({
        examId: exam._id,
        studentId: fx.student1._id,
        classId: fx.classSection._id,
        expiresAt: new Date(Date.now() + 3600000),
        status: SessionStatus.SUBMITTED,
        startedAt: new Date(),
        submittedAt: new Date(),
        answers: new Map<string, any>([
          [
            q._id.toString(),
            {
              questionId: q._id.toString(),
              value: 'test',
              marksAwarded: 10,
              autoGraded: true,
              isCorrect: true,
              isUnanswered: false,
            },
          ],
        ]),
      });

      // Isolate duplicate session simulation without weakening unique compound index
      const mockQuery = {
        sort: jest.fn().mockReturnThis(),
        then: (onResolve: any, onReject: any) => Promise.resolve([session, session]).then(onResolve, onReject),
      };
      const findSpy = jest.spyOn(ExamSessionModel, 'find').mockReturnValue(mockQuery as any);

      try {
        const res = await request(app)
          .get('/api/exams/student/my-results')
          .set('Authorization', `Bearer ${student1Token}`);

        expect(res.status).toBe(409);
        expect(res.body.error?.message || res.body.message).toMatch(/multiple sitting sessions detected/i);
      } finally {
        findSpy.mockRestore();
      }
    });
  });

  describe('Student Detailed Result (GET /api/exams/:id/my-result)', () => {
    it('returns detailed result with answer key when ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED', async () => {
      const fx = await createStandardAcademicFixture();
      const student1Token = await getAccessToken(fx.student1.email);

      const exam = await ExamModel.create({
        classId: fx.classSection._id,
        courseId: fx.course._id,
        termId: fx.term._id,
        teacherId: fx.teacher._id,
        title: 'Midterm with Published Answer Key',
        type: ExamType.MIDTERM,
        durationMinutes: 60,
        totalMarks: 20,
        passingMarks: 10,
        availableFrom: new Date(Date.now() - 3600000),
        availableTo: new Date(Date.now() + 3600000),
        status: ExamStatus.PUBLISHED,
        showCorrectAnswers: ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED,
        statusHistory: [
          {
            fromStatus: ExamStatus.GRADING_COMPLETE,
            toStatus: ExamStatus.PUBLISHED,
            changedBy: fx.admin._id,
            changedAt: new Date('2026-11-03T15:00:00.000Z'),
            reason: 'Published',
          },
        ],
      });

      const q1 = await QuestionModel.create({
        examId: exam._id,
        order: 1,
        type: QuestionType.MCQ_SINGLE,
        prompt: 'Select TCP feature',
        points: 10,
        options: [
          { id: 'opt_a', text: 'Reliable transmission' },
          { id: 'opt_b', text: 'Unreliable datagram' },
        ],
        correctAnswer: 'opt_a',
        explanation: 'TCP guarantees delivery and ordering.',
      });

      const q2 = await QuestionModel.create({
        examId: exam._id,
        order: 2,
        type: QuestionType.SHORT_ANSWER,
        prompt: 'What is three-way handshake?',
        points: 10,
        correctAnswer: 'SYN, SYN-ACK, ACK sequence',
        explanation: 'SYN, SYN-ACK, ACK sequence to establish connection.',
      });

      // Sitting order reversed: q2, q1
      await ExamSessionModel.create({
        examId: exam._id,
        studentId: fx.student1._id,
        classId: fx.classSection._id,
        expiresAt: new Date(Date.now() + 3600000),
        status: SessionStatus.SUBMITTED,
        startedAt: new Date(Date.now() - 5000000),
        submittedAt: new Date(Date.now() - 4000000),
        submissionType: SubmissionType.MANUAL,
        questionOrder: [q2._id.toString(), q1._id.toString()],
        answers: new Map<string, any>([
          [
            q1._id.toString(),
            {
              questionId: q1._id.toString(),
              value: 'opt_a',
              marksAwarded: 10,
              autoGraded: true,
              isCorrect: true,
              isUnanswered: false,
            },
          ],
          [
            q2._id.toString(),
            {
              questionId: q2._id.toString(),
              value: 'SYN -> SYN-ACK -> ACK',
              marksAwarded: 9,
              autoGraded: false,
              isCorrect: true,
              isUnanswered: false,
              gradedBy: fx.teacher._id,
              gradedAt: new Date(Date.now() - 3600000),
              feedback: 'Concise and correct.',
            },
          ],
        ]),
      });

      const res = await request(app)
        .get(`/api/exams/${exam._id}/my-result`)
        .set('Authorization', `Bearer ${student1Token}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      const data = res.body.data;

      expect(data.examId).toBe(exam._id.toString());
      expect(data.canViewAnswerKey).toBe(true);
      expect(data.totalScore).toBe(19);
      expect(data.totalPossibleMarks).toBe(20);
      expect(data.percentage).toBe(95);
      expect(data.passed).toBe(true);
      expect(data.publishedAt).toBe('2026-11-03T15:00:00.000Z');

      // Verify questions preserved student's unique sitting order: q2, then q1
      expect(data.questions).toHaveLength(2);
      expect(data.questions[0].questionId).toBe(q2._id.toString());
      expect(data.questions[0].marksAwarded).toBe(9);
      expect(data.questions[0].feedback).toBe('Concise and correct.');
      expect(data.questions[0].explanation).toBe('SYN, SYN-ACK, ACK sequence to establish connection.');

      expect(data.questions[1].questionId).toBe(q1._id.toString());
      expect(data.questions[1].marksAwarded).toBe(10);
      expect(data.questions[1].correctAnswer).toBe('opt_a');
      expect(data.questions[1].explanation).toBe('TCP guarantees delivery and ordering.');
    });

    it('masks correctAnswer and explanation when ShowCorrectAnswers.NEVER', async () => {
      const fx = await createStandardAcademicFixture();
      const student1Token = await getAccessToken(fx.student1.email);

      const exam = await ExamModel.create({
        classId: fx.classSection._id,
        courseId: fx.course._id,
        termId: fx.term._id,
        teacherId: fx.teacher._id,
        title: 'Exam with NEVER Policy',
        type: ExamType.FINAL,
        durationMinutes: 60,
        totalMarks: 10,
        availableFrom: new Date(Date.now() - 3600000),
        availableTo: new Date(Date.now() + 3600000),
        status: ExamStatus.PUBLISHED,
        showCorrectAnswers: ShowCorrectAnswers.NEVER,
        statusHistory: [
          {
            fromStatus: ExamStatus.GRADING_COMPLETE,
            toStatus: ExamStatus.PUBLISHED,
            changedBy: fx.admin._id,
            changedAt: new Date('2026-11-03T15:00:00.000Z'),
            reason: 'Published',
          },
        ],
      });

      const q = await QuestionModel.create({
        examId: exam._id,
        order: 1,
        type: QuestionType.MCQ_SINGLE,
        prompt: 'Secret question',
        points: 10,
        correctAnswer: 'secret_answer',
        explanation: 'Top secret explanation',
      });

      await ExamSessionModel.create({
        examId: exam._id,
        studentId: fx.student1._id,
        classId: fx.classSection._id,
        expiresAt: new Date(Date.now() + 3600000),
        status: SessionStatus.SUBMITTED,
        startedAt: new Date(),
        submittedAt: new Date(),
        answers: new Map<string, any>([
          [
            q._id.toString(),
            {
              questionId: q._id.toString(),
              value: 'wrong_guess',
              marksAwarded: 0,
              autoGraded: true,
              isCorrect: false,
              isUnanswered: false,
            },
          ],
        ]),
      });

      const res = await request(app)
        .get(`/api/exams/${exam._id}/my-result`)
        .set('Authorization', `Bearer ${student1Token}`);

      expect(res.status).toBe(200);
      expect(res.body.data.canViewAnswerKey).toBe(false);
      expect(res.body.data.questions[0].correctAnswer).toBeUndefined();
      expect(res.body.data.questions[0].explanation).toBeUndefined();
    });

    it('forbids access if exam is not in PUBLISHED status', async () => {
      const fx = await createStandardAcademicFixture();
      const student1Token = await getAccessToken(fx.student1.email);

      const exam = await ExamModel.create({
        classId: fx.classSection._id,
        courseId: fx.course._id,
        termId: fx.term._id,
        teacherId: fx.teacher._id,
        title: 'Closed But Not Published Exam',
        type: ExamType.QUIZ,
        durationMinutes: 30,
        totalMarks: 10,
        availableFrom: new Date(Date.now() - 3600000),
        availableTo: new Date(Date.now() + 3600000),
        status: ExamStatus.CLOSED,
      });

      const res = await request(app)
        .get(`/api/exams/${exam._id}/my-result`)
        .set('Authorization', `Bearer ${student1Token}`);

      expect(res.status).toBe(403);
      expect(res.body.error?.message || res.body.message).toMatch(/published/i);
    });

    it('returns 404 if student has no examination submission', async () => {
      const fx = await createStandardAcademicFixture();
      const student2Token = await getAccessToken(fx.student2.email);

      const exam = await ExamModel.create({
        classId: fx.classSection._id,
        courseId: fx.course._id,
        termId: fx.term._id,
        teacherId: fx.teacher._id,
        title: 'Exam Student Did Not Take',
        type: ExamType.QUIZ,
        durationMinutes: 30,
        totalMarks: 10,
        availableFrom: new Date(Date.now() - 3600000),
        availableTo: new Date(Date.now() + 3600000),
        status: ExamStatus.PUBLISHED,
      });

      const res = await request(app)
        .get(`/api/exams/${exam._id}/my-result`)
        .set('Authorization', `Bearer ${student2Token}`);

      expect(res.status).toBe(404);
      expect(res.body.error?.message || res.body.message).toMatch(/no examination submission found/i);
    });

    it('fails closed with 409 when duplicate sessions are detected by GET /api/exams/:id/my-result', async () => {
      const fx = await createStandardAcademicFixture();
      const student1Token = await getAccessToken(fx.student1.email);

      const exam = await ExamModel.create({
        classId: fx.classSection._id,
        courseId: fx.course._id,
        termId: fx.term._id,
        teacherId: fx.teacher._id,
        title: 'Exam Duplicate Check Detail',
        type: ExamType.QUIZ,
        durationMinutes: 30,
        totalMarks: 10,
        availableFrom: new Date(Date.now() - 3600000),
        availableTo: new Date(Date.now() + 3600000),
        status: ExamStatus.PUBLISHED,
        statusHistory: [
          {
            fromStatus: ExamStatus.GRADING_COMPLETE,
            toStatus: ExamStatus.PUBLISHED,
            changedBy: fx.admin._id,
            changedAt: new Date(),
            reason: 'Published',
          },
        ],
      });

      const q = await QuestionModel.create({
        examId: exam._id,
        order: 1,
        type: QuestionType.MCQ_SINGLE,
        prompt: 'Q',
        points: 10,
        correctAnswer: 'test',
      });

      const session = await ExamSessionModel.create({
        examId: exam._id,
        studentId: fx.student1._id,
        classId: fx.classSection._id,
        expiresAt: new Date(Date.now() + 3600000),
        status: SessionStatus.SUBMITTED,
        startedAt: new Date(),
        submittedAt: new Date(),
        answers: new Map<string, any>([
          [
            q._id.toString(),
            {
              questionId: q._id.toString(),
              value: 'test',
              marksAwarded: 10,
              autoGraded: true,
              isCorrect: true,
              isUnanswered: false,
            },
          ],
        ]),
      });

      // Isolate duplicate session simulation without weakening unique compound index
      const mockQuery = {
        sort: jest.fn().mockReturnThis(),
        then: (onResolve: any, onReject: any) => Promise.resolve([session, session]).then(onResolve, onReject),
      };
      const findSpy = jest.spyOn(ExamSessionModel, 'find').mockReturnValue(mockQuery as any);

      try {
        const res = await request(app)
          .get(`/api/exams/${exam._id}/my-result`)
          .set('Authorization', `Bearer ${student1Token}`);

        expect(res.status).toBe(409);
        expect(res.body.error?.message || res.body.message).toMatch(/multiple sitting sessions detected/i);
      } finally {
        findSpy.mockRestore();
      }
    });

    it('releases correctAnswer and explanation under ShowCorrectAnswers.AFTER_SUBMISSION', async () => {
      const fx = await createStandardAcademicFixture();
      const student1Token = await getAccessToken(fx.student1.email);

      const exam = await ExamModel.create({
        classId: fx.classSection._id,
        courseId: fx.course._id,
        termId: fx.term._id,
        teacherId: fx.teacher._id,
        title: 'Exam with AFTER_SUBMISSION Policy',
        type: ExamType.QUIZ,
        durationMinutes: 30,
        totalMarks: 10,
        availableFrom: new Date(Date.now() - 3600000),
        availableTo: new Date(Date.now() + 3600000),
        status: ExamStatus.PUBLISHED,
        showCorrectAnswers: ShowCorrectAnswers.AFTER_SUBMISSION,
        statusHistory: [
          {
            fromStatus: ExamStatus.GRADING_COMPLETE,
            toStatus: ExamStatus.PUBLISHED,
            changedBy: fx.admin._id,
            changedAt: new Date('2026-11-04T10:00:00.000Z'),
            reason: 'Published',
          },
        ],
      });

      const q = await QuestionModel.create({
        examId: exam._id,
        order: 1,
        type: QuestionType.MCQ_SINGLE,
        prompt: 'What is 2 + 2?',
        points: 10,
        options: [
          { id: 'opt1', text: '3' },
          { id: 'opt2', text: '4' },
        ],
        correctAnswer: 'opt2',
        explanation: '2 + 2 = 4 by definition of arithmetic',
      });

      await ExamSessionModel.create({
        examId: exam._id,
        studentId: fx.student1._id,
        classId: fx.classSection._id,
        expiresAt: new Date(Date.now() + 3600000),
        status: SessionStatus.SUBMITTED,
        startedAt: new Date(),
        submittedAt: new Date(),
        answers: new Map<string, any>([
          [
            q._id.toString(),
            {
              questionId: q._id.toString(),
              value: 'opt2',
              marksAwarded: 10,
              autoGraded: true,
              isCorrect: true,
              isUnanswered: false,
            },
          ],
        ]),
      });

      const res = await request(app)
        .get(`/api/exams/${exam._id}/my-result`)
        .set('Authorization', `Bearer ${student1Token}`);

      expect(res.status).toBe(200);
      expect(res.body.data.canViewAnswerKey).toBe(true);
      expect(res.body.data.questions[0].correctAnswer).toBe('opt2');
      expect(res.body.data.questions[0].explanation).toBe('2 + 2 = 4 by definition of arithmetic');
    });
  });

  describe('Publication Timestamp and Status History Fail-Closed Validation', () => {
    it('fails closed with HTTP 409 when publication history record is missing', async () => {
      const fx = await createStandardAcademicFixture();
      const student1Token = await getAccessToken(fx.student1.email);

      // Exam is PUBLISHED, but statusHistory has no PUBLISHED entry
      const exam = await ExamModel.create({
        classId: fx.classSection._id,
        courseId: fx.course._id,
        termId: fx.term._id,
        teacherId: fx.teacher._id,
        title: 'Exam Missing Publication History',
        type: ExamType.QUIZ,
        durationMinutes: 30,
        totalMarks: 10,
        availableFrom: new Date(Date.now() - 3600000),
        availableTo: new Date(Date.now() + 3600000),
        status: ExamStatus.PUBLISHED,
        statusHistory: [
          {
            fromStatus: ExamStatus.ACTIVE,
            toStatus: ExamStatus.CLOSED,
            changedBy: fx.teacher._id,
            changedAt: new Date(),
            reason: 'Closed',
          },
        ],
      });

      const q = await QuestionModel.create({
        examId: exam._id,
        order: 1,
        type: QuestionType.MCQ_SINGLE,
        prompt: 'Q',
        points: 10,
        correctAnswer: 'test',
      });

      await ExamSessionModel.create({
        examId: exam._id,
        studentId: fx.student1._id,
        classId: fx.classSection._id,
        expiresAt: new Date(Date.now() + 3600000),
        status: SessionStatus.SUBMITTED,
        startedAt: new Date(),
        submittedAt: new Date(),
        answers: new Map<string, any>([
          [
            q._id.toString(),
            {
              questionId: q._id.toString(),
              value: 'test',
              marksAwarded: 10,
              autoGraded: true,
              isCorrect: true,
              isUnanswered: false,
            },
          ],
        ]),
      });

      // 1. GET /api/exams/student/my-results fails closed with 409
      const listRes = await request(app)
        .get('/api/exams/student/my-results')
        .set('Authorization', `Bearer ${student1Token}`);

      expect(listRes.status).toBe(409);
      expect(listRes.body.error?.message || listRes.body.message).toMatch(
        /Authoritative publication history record from GRADING_COMPLETE is missing/i,
      );

      // 2. GET /api/exams/:id/my-result fails closed with 409
      const detailRes = await request(app)
        .get(`/api/exams/${exam._id}/my-result`)
        .set('Authorization', `Bearer ${student1Token}`);

      expect(detailRes.status).toBe(409);
      expect(detailRes.body.error?.message || detailRes.body.message).toMatch(
        /Authoritative publication history record from GRADING_COMPLETE is missing/i,
      );
    });

    it('fails closed with HTTP 409 when publication timestamp is corrupted or invalid', async () => {
      const fx = await createStandardAcademicFixture();
      const student1Token = await getAccessToken(fx.student1.email);

      const exam = await ExamModel.create({
        classId: fx.classSection._id,
        courseId: fx.course._id,
        termId: fx.term._id,
        teacherId: fx.teacher._id,
        title: 'Exam Corrupt Publication Timestamp',
        type: ExamType.QUIZ,
        durationMinutes: 30,
        totalMarks: 10,
        availableFrom: new Date(Date.now() - 3600000),
        availableTo: new Date(Date.now() + 3600000),
        status: ExamStatus.PUBLISHED,
        showCorrectAnswers: ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED,
        statusHistory: [
          {
            fromStatus: ExamStatus.GRADING_COMPLETE,
            toStatus: ExamStatus.PUBLISHED,
            changedBy: fx.admin._id,
            changedAt: new Date(),
            reason: 'Published',
          },
        ],
      });

      const q = await QuestionModel.create({
        examId: exam._id,
        order: 1,
        type: QuestionType.MCQ_SINGLE,
        prompt: 'Q',
        points: 10,
        correctAnswer: 'test',
      });

      await ExamSessionModel.create({
        examId: exam._id,
        studentId: fx.student1._id,
        classId: fx.classSection._id,
        expiresAt: new Date(Date.now() + 3600000),
        status: SessionStatus.SUBMITTED,
        startedAt: new Date(),
        submittedAt: new Date(),
        answers: new Map<string, any>([
          [
            q._id.toString(),
            {
              questionId: q._id.toString(),
              value: 'test',
              marksAwarded: 10,
              autoGraded: true,
              isCorrect: true,
              isUnanswered: false,
            },
          ],
        ]),
      });

      // Intercept hydrated documents to simulate corrupted/invalid publication timestamp (new Date(NaN))
      const interceptExam = (e: any) => {
        if (!e) return e;
        const entry = (e.statusHistory || []).find(
          (h: any) => h.toStatus === ExamStatus.PUBLISHED,
        );
        if (entry) {
          Object.defineProperty(entry, 'changedAt', {
            value: new Date(NaN),
            configurable: true,
            enumerable: true,
            writable: true,
          });
        }
        return e;
      };

      const originalFind = ExamModel.find.bind(ExamModel);
      const findSpy = jest.spyOn(ExamModel, 'find').mockImplementation(((...args: any[]) => {
        const query = (originalFind as any)(...args);
        const originalExec = query.exec ? query.exec.bind(query) : undefined;
        if (originalExec) {
          query.exec = async function (...execArgs: any[]) {
            const res = await originalExec(...execArgs);
            if (Array.isArray(res)) {
              res.forEach(interceptExam);
            }
            return res;
          };
        }
        const originalThen = query.then.bind(query);
        query.then = function (onResolve?: any, onReject?: any) {
          return originalThen((exams: any[]) => {
            if (Array.isArray(exams)) {
              exams.forEach(interceptExam);
            }
            return exams;
          }).then(onResolve, onReject);
        };
        return query;
      }) as any);

      const originalFindById = ExamModel.findById.bind(ExamModel);
      const findByIdSpy = jest.spyOn(ExamModel, 'findById').mockImplementation(((...args: any[]) => {
        const query = (originalFindById as any)(...args);
        const originalExec = query.exec ? query.exec.bind(query) : undefined;
        if (originalExec) {
          query.exec = async function (...execArgs: any[]) {
            const res = await originalExec(...execArgs);
            return interceptExam(res);
          };
        }
        const originalThen = query.then.bind(query);
        query.then = function (onResolve?: any, onReject?: any) {
          return originalThen((e: any) => {
            return interceptExam(e);
          }).then(onResolve, onReject);
        };
        return query;
      }) as any);

      try {
        // 1. GET /api/exams/student/my-results fails closed with 409
        const listRes = await request(app)
          .get('/api/exams/student/my-results')
          .set('Authorization', `Bearer ${student1Token}`);

        expect(listRes.status).toBe(409);
        expect(listRes.body.error?.message || listRes.body.message).toMatch(
          /Authoritative publication timestamp is corrupted/i,
        );

        // 2. GET /api/exams/:id/my-result fails closed with 409
        const detailRes = await request(app)
          .get(`/api/exams/${exam._id}/my-result`)
          .set('Authorization', `Bearer ${student1Token}`);

        expect(detailRes.status).toBe(409);
        expect(detailRes.body.error?.message || detailRes.body.message).toMatch(
          /Authoritative publication timestamp is corrupted/i,
        );
      } finally {
        findSpy.mockRestore();
        findByIdSpy.mockRestore();
      }
    });

    it('fails closed with HTTP 409 when PUBLISHED entry did not transition from GRADING_COMPLETE', async () => {
      const fx = await createStandardAcademicFixture();
      const student1Token = await getAccessToken(fx.student1.email);

      // Exam is PUBLISHED, but fromStatus is CLOSED instead of GRADING_COMPLETE
      const exam = await ExamModel.create({
        classId: fx.classSection._id,
        courseId: fx.course._id,
        termId: fx.term._id,
        teacherId: fx.teacher._id,
        title: 'Exam Invalid From Status',
        type: ExamType.QUIZ,
        durationMinutes: 30,
        totalMarks: 10,
        availableFrom: new Date(Date.now() - 3600000),
        availableTo: new Date(Date.now() + 3600000),
        status: ExamStatus.PUBLISHED,
        statusHistory: [
          {
            fromStatus: ExamStatus.CLOSED,
            toStatus: ExamStatus.PUBLISHED,
            changedBy: fx.admin._id,
            changedAt: new Date(),
            reason: 'Bypassed grading complete',
          },
        ],
      });

      const q = await QuestionModel.create({
        examId: exam._id,
        order: 1,
        type: QuestionType.MCQ_SINGLE,
        prompt: 'Q',
        points: 10,
        correctAnswer: 'test',
      });

      await ExamSessionModel.create({
        examId: exam._id,
        studentId: fx.student1._id,
        classId: fx.classSection._id,
        expiresAt: new Date(Date.now() + 3600000),
        status: SessionStatus.SUBMITTED,
        startedAt: new Date(),
        submittedAt: new Date(),
        answers: new Map<string, any>([
          [
            q._id.toString(),
            {
              questionId: q._id.toString(),
              value: 'test',
              marksAwarded: 10,
              autoGraded: true,
              isCorrect: true,
              isUnanswered: false,
            },
          ],
        ]),
      });

      // 1. GET /api/exams/student/my-results fails closed with 409
      const listRes = await request(app)
        .get('/api/exams/student/my-results')
        .set('Authorization', `Bearer ${student1Token}`);

      expect(listRes.status).toBe(409);
      expect(listRes.body.error?.message || listRes.body.message).toMatch(
        /Authoritative publication history record from GRADING_COMPLETE is missing/i,
      );

      // 2. GET /api/exams/:id/my-result fails closed with 409
      const detailRes = await request(app)
        .get(`/api/exams/${exam._id}/my-result`)
        .set('Authorization', `Bearer ${student1Token}`);

      expect(detailRes.status).toBe(409);
      expect(detailRes.body.error?.message || detailRes.body.message).toMatch(
        /Authoritative publication history record from GRADING_COMPLETE is missing/i,
      );
    });
  });
});
