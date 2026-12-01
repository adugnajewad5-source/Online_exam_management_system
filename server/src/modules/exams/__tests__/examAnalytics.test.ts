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
  QuestionDifficulty,
  QuestionType,
  SessionStatus,
  ShowCorrectAnswers,
  SubmissionType,
  UserRole,
  UserStatus,
} from '@exam-system/shared';
import { computeExamAnalytics } from '../examAnalytics.service';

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

async function createTeacherUser(email: string, name: string) {
  const bcrypt = await import('bcryptjs');
  return User.create({
    name,
    email,
    passwordHash: await bcrypt.hash('Password123!@#', 4),
    role: UserRole.TEACHER,
    status: UserStatus.ACTIVE,
  });
}

let studentCounter = 1;
async function createStudentUser(email: string, name: string) {
  const bcrypt = await import('bcryptjs');
  return User.create({
    name,
    email,
    passwordHash: await bcrypt.hash('Password123!@#', 4),
    role: UserRole.STUDENT,
    status: UserStatus.ACTIVE,
    applicationStatus: ApplicationStatus.APPROVED,
    studentFid: `FID-ANA-${String(studentCounter++).padStart(4, '0')}`,
  });
}

async function getAccessToken(email: string): Promise<string> {
  const { randomUUID } = await import('crypto');
  const user = await User.findOne({ email });
  if (!user) throw new Error(`User not found: ${email}`);

  const session = await AuthSession.create({
    userId: user._id,
    refreshTokenHash: randomUUID(),
    userAgent: 'analytics-test-agent',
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
    process.env.JWT_SECRET || 'exam-analytics-test-secret-at-least-32-chars-long',
    { expiresIn: '15m' },
  );
}

interface AnalyticsTestContext {
  teacher1: any;
  teacher2: any;
  student1: any;
  student2: any;
  student3: any;
  exam: any;
  questions: any[];
}

async function seedAnalyticsTest(): Promise<AnalyticsTestContext> {
  const teacher1 = await createTeacherUser('teacher1.analytics@university.edu', 'Teacher Alpha');
  const teacher2 = await createTeacherUser('teacher2.analytics@university.edu', 'Teacher Beta');
  const student1 = await createStudentUser('student1.analytics@university.edu', 'Student One');
  const student2 = await createStudentUser('student2.analytics@university.edu', 'Student Two');
  const student3 = await createStudentUser('student3.analytics@university.edu', 'Student Three');

  const term = await AcademicTerm.create({
    name: 'Fall 2026 Analytics',
    code: 'F26-ANA',
    startDate: new Date('2026-09-01'),
    endDate: new Date('2026-12-31'),
    status: AcademicStatus.ACTIVE,
  });

  const course = await Course.create({
    code: 'CS-401-ANA',
    title: 'Advanced Analytics',
    department: 'Computer Science',
    creditHours: 3,
    status: AcademicStatus.ACTIVE,
  });

  const classSection = await ClassModel.create({
    courseId: course._id,
    termId: term._id,
    teacherId: teacher1._id,
    sectionCode: 'SEC-ANA-01',
    capacity: 40,
    status: AcademicStatus.ACTIVE,
  });

  await EnrollmentModel.create([
    {
      studentId: student1._id,
      classId: classSection._id,
      status: EnrollmentStatus.ENROLLED,
      enrolledAt: new Date(),
    },
    {
      studentId: student2._id,
      classId: classSection._id,
      status: EnrollmentStatus.ENROLLED,
      enrolledAt: new Date(),
    },
    {
      studentId: student3._id,
      classId: classSection._id,
      status: EnrollmentStatus.ENROLLED,
      enrolledAt: new Date(),
    },
  ]);

  const exam = await ExamModel.create({
    classId: classSection._id,
    courseId: course._id,
    termId: term._id,
    teacherId: teacher1._id,
    title: 'CS 401 Midterm Examination',
    type: ExamType.MIDTERM,
    durationMinutes: 60,
    totalMarks: 30,
    passingMarks: 18, // 60% pass threshold configured
    availableFrom: new Date(Date.now() - 3600000),
    availableTo: new Date(Date.now() + 3600000),
    status: ExamStatus.CLOSED,
    showCorrectAnswers: ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED,
    shuffleQuestions: false,
  });

  const q1 = await QuestionModel.create({
    examId: exam._id,
    order: 1,
    type: QuestionType.MCQ_SINGLE,
    prompt: 'What is the primary key in relational databases?',
    options: [
      { id: 'opt_1', text: 'Unique record identifier' },
      { id: 'opt_2', text: 'Foreign index pointer' },
    ],
    correctAnswer: 'opt_1',
    points: 10,
    difficulty: QuestionDifficulty.EASY,
  });

  const q2 = await QuestionModel.create({
    examId: exam._id,
    order: 2,
    type: QuestionType.TRUE_FALSE,
    prompt: 'Transactions guarantee ACID properties.',
    correctAnswer: true,
    points: 10,
    difficulty: QuestionDifficulty.MEDIUM,
  });

  const q3 = await QuestionModel.create({
    examId: exam._id,
    order: 3,
    type: QuestionType.SHORT_ANSWER,
    prompt: 'Explain eventual consistency in distributed systems.',
    correctAnswer: 'Replicas converge after no new updates',
    points: 10,
    difficulty: QuestionDifficulty.HARD,
  });

  // Student 1: 30/30 (100% -> Grade A, Passed)
  const answers1 = new Map<string, any>();
  answers1.set(q1._id.toString(), {
    questionId: q1._id.toString(),
    value: 'opt_1',
    marksAwarded: 10,
    isCorrect: true,
    autoGraded: true,
    savedAt: new Date(),
    version: 1,
  });
  answers1.set(q2._id.toString(), {
    questionId: q2._id.toString(),
    value: true,
    marksAwarded: 10,
    isCorrect: true,
    autoGraded: true,
    savedAt: new Date(),
    version: 1,
  });
  answers1.set(q3._id.toString(), {
    questionId: q3._id.toString(),
    value: 'Replicas converge eventually',
    marksAwarded: 10,
    isCorrect: true,
    autoGraded: false,
    gradedBy: teacher1._id,
    gradedAt: new Date(),
    savedAt: new Date(),
    version: 1,
  });

  await ExamSessionModel.create({
    examId: exam._id,
    studentId: student1._id,
    classId: classSection._id,
    status: SessionStatus.SUBMITTED,
    startedAt: new Date(Date.now() - 3000000),
    expiresAt: new Date(Date.now() + 600000),
    submittedAt: new Date(Date.now() - 2000000),
    submissionType: SubmissionType.MANUAL,
    answers: answers1,
  });

  // Student 2: 20/30 (66.67% -> Grade D, Passed since 20 >= 18)
  const answers2 = new Map<string, any>();
  answers2.set(q1._id.toString(), {
    questionId: q1._id.toString(),
    value: 'opt_1',
    marksAwarded: 10,
    isCorrect: true,
    autoGraded: true,
    savedAt: new Date(),
    version: 1,
  });
  answers2.set(q2._id.toString(), {
    questionId: q2._id.toString(),
    value: false,
    marksAwarded: 0,
    isCorrect: false,
    autoGraded: true,
    savedAt: new Date(),
    version: 1,
  });
  answers2.set(q3._id.toString(), {
    questionId: q3._id.toString(),
    value: 'Partial explanation',
    marksAwarded: 10,
    isCorrect: true,
    autoGraded: false,
    gradedBy: teacher1._id,
    gradedAt: new Date(),
    savedAt: new Date(),
    version: 1,
  });

  await ExamSessionModel.create({
    examId: exam._id,
    studentId: student2._id,
    classId: classSection._id,
    status: SessionStatus.SUBMITTED,
    startedAt: new Date(Date.now() - 3000000),
    expiresAt: new Date(Date.now() + 600000),
    submittedAt: new Date(Date.now() - 1500000),
    submissionType: SubmissionType.MANUAL,
    answers: answers2,
  });

  // Student 3: 10/30 (33.33% -> Grade F, Failed since 10 < 18)
  const answers3 = new Map<string, any>();
  answers3.set(q1._id.toString(), {
    questionId: q1._id.toString(),
    value: 'opt_1',
    marksAwarded: 10,
    isCorrect: true,
    autoGraded: true,
    savedAt: new Date(),
    version: 1,
  });
  answers3.set(q2._id.toString(), {
    questionId: q2._id.toString(),
    value: false,
    marksAwarded: 0,
    isCorrect: false,
    autoGraded: true,
    savedAt: new Date(),
    version: 1,
  });
  answers3.set(q3._id.toString(), {
    questionId: q3._id.toString(),
    value: 'Incorrect explanation',
    marksAwarded: 0,
    isCorrect: false,
    autoGraded: false,
    gradedBy: teacher1._id,
    gradedAt: new Date(),
    savedAt: new Date(),
    version: 1,
  });

  await ExamSessionModel.create({
    examId: exam._id,
    studentId: student3._id,
    classId: classSection._id,
    status: SessionStatus.SUBMITTED,
    startedAt: new Date(Date.now() - 3000000),
    expiresAt: new Date(Date.now() + 600000),
    submittedAt: new Date(Date.now() - 1000000),
    submissionType: SubmissionType.MANUAL,
    answers: answers3,
  });

  return {
    teacher1,
    teacher2,
    student1,
    student2,
    student3,
    exam,
    questions: [q1, q2, q3],
  };
}

describe('Stage 8 — Task 6: Teacher Class Performance Analytics', () => {
  let ctx: AnalyticsTestContext;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = 'exam-analytics-test-secret-at-least-32-chars-long';
    process.env.JWT_ACCESS_EXPIRES = '15m';
    process.env.JWT_REFRESH_EXPIRES = '7d';
    process.env.UNIVERSITY_EMAIL_DOMAIN = 'university.edu';
    process.env.INITIAL_ADMIN_EMAIL_EXCEPTION = 'adugna5@gmail.com';

    memory = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    const baseUri = memory.getUri('exam_analytics_test');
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

    ctx = await seedAnalyticsTest();
  }, 60000);

  afterAll(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close();
    }
    if (memory) {
      await memory.stop();
    }
  });

  describe('Pure Statistical Calculations (examAnalytics.service)', () => {
    it('computes accurate mean, median, standard deviation, and bounds for scored sessions', () => {
      // 3 students: 30, 20, 10
      // Mean: (30 + 20 + 10) / 3 = 20
      // Median: 20
      // Variance: ((30-20)^2 + (20-20)^2 + (10-20)^2) / 3 = (100 + 0 + 100) / 3 = 66.67
      // StdDev: sqrt(66.67) = 8.16
      const mockExam = {
        id: 'exam_1',
        title: 'Midterm',
        totalMarks: 30,
        passingMarks: 18,
      };
      const mockQuestions = [
        { id: 'q1', order: 1, prompt: 'Q1', type: QuestionType.MCQ_SINGLE, difficulty: QuestionDifficulty.EASY, points: 10 },
        { id: 'q2', order: 2, prompt: 'Q2', type: QuestionType.TRUE_FALSE, difficulty: QuestionDifficulty.MEDIUM, points: 10 },
        { id: 'q3', order: 3, prompt: 'Q3', type: QuestionType.SHORT_ANSWER, difficulty: QuestionDifficulty.HARD, points: 10 },
      ];

      const mockTeacherId = new mongoose.Types.ObjectId();
      const mockGradedAt = new Date();

      const s1Answers = new Map<string, any>([
        ['q1', { questionId: 'q1', marksAwarded: 10 }],
        ['q2', { questionId: 'q2', marksAwarded: 10 }],
        ['q3', { questionId: 'q3', marksAwarded: 10, gradedBy: mockTeacherId, gradedAt: mockGradedAt }],
      ]);
      const s2Answers = new Map<string, any>([
        ['q1', { questionId: 'q1', marksAwarded: 10 }],
        ['q2', { questionId: 'q2', marksAwarded: 0 }],
        ['q3', { questionId: 'q3', marksAwarded: 10, gradedBy: mockTeacherId, gradedAt: mockGradedAt }],
      ]);
      const s3Answers = new Map<string, any>([
        ['q1', { questionId: 'q1', marksAwarded: 10 }],
        ['q2', { questionId: 'q2', marksAwarded: 0 }],
        ['q3', { questionId: 'q3', marksAwarded: 0, gradedBy: mockTeacherId, gradedAt: mockGradedAt }],
      ]);

      const analytics = computeExamAnalytics({
        exam: mockExam,
        questions: mockQuestions,
        sessions: [
          { answers: s1Answers },
          { answers: s2Answers },
          { answers: s3Answers },
        ],
        enrolledStudentsCount: 5,
      });

      expect(analytics.enrolledStudentsCount).toBe(5);
      expect(analytics.totalSubmissionsCount).toBe(3);
      expect(analytics.gradedSubmissionsCount).toBe(3);
      expect(analytics.pendingSubmissionsCount).toBe(0);

      // Score Stats
      expect(analytics.scoreStats.mean).toBe(20);
      expect(analytics.scoreStats.median).toBe(20);
      expect(analytics.scoreStats.standardDeviation).toBe(8.16);
      expect(analytics.scoreStats.highest).toBe(30);
      expect(analytics.scoreStats.lowest).toBe(10);

      // Passing Threshold
      expect(analytics.passingThreshold.configured).toBe(true);
      expect(analytics.passingThreshold.passingMarks).toBe(18);
      expect(analytics.passingThreshold.passingPercentage).toBe(60);
      expect(analytics.passingThreshold.passedCount).toBe(2); // 30 and 20 >= 18
      expect(analytics.passingThreshold.failedCount).toBe(1); // 10 < 18
      expect(analytics.passingThreshold.passRate).toBe(66.67);
    });

    it('accurately identifies hardest questions sorted by accuracy percentage ascending', () => {
      const mockExam = { id: 'exam_2', title: 'Midterm', totalMarks: 30, passingMarks: 15 };
      const mockQuestions = [
        { id: 'q1', order: 1, prompt: 'Q1', type: QuestionType.MCQ_SINGLE, difficulty: QuestionDifficulty.EASY, points: 10 },
        { id: 'q2', order: 2, prompt: 'Q2', type: QuestionType.TRUE_FALSE, difficulty: QuestionDifficulty.MEDIUM, points: 10 },
        { id: 'q3', order: 3, prompt: 'Q3', type: QuestionType.SHORT_ANSWER, difficulty: QuestionDifficulty.HARD, points: 10 },
      ];

      // Q1: all 3 scored 10 -> 30/30 = 100%
      // Q2: 1 scored 10, 2 scored 0 -> 10/30 = 33.33%
      // Q3: 2 scored 10, 1 scored 0 -> 20/30 = 66.67%
      const mockTeacherId = new mongoose.Types.ObjectId();
      const mockGradedAt = new Date();

      const s1 = new Map<string, any>([
        ['q1', { questionId: 'q1', marksAwarded: 10 }],
        ['q2', { questionId: 'q2', marksAwarded: 0 }],
        ['q3', { questionId: 'q3', marksAwarded: 10, gradedBy: mockTeacherId, gradedAt: mockGradedAt }],
      ]);
      const s2 = new Map<string, any>([
        ['q1', { questionId: 'q1', marksAwarded: 10 }],
        ['q2', { questionId: 'q2', marksAwarded: 0 }],
        ['q3', { questionId: 'q3', marksAwarded: 10, gradedBy: mockTeacherId, gradedAt: mockGradedAt }],
      ]);
      const s3 = new Map<string, any>([
        ['q1', { questionId: 'q1', marksAwarded: 10 }],
        ['q2', { questionId: 'q2', marksAwarded: 10 }],
        ['q3', { questionId: 'q3', marksAwarded: 0, gradedBy: mockTeacherId, gradedAt: mockGradedAt }],
      ]);

      const analytics = computeExamAnalytics({
        exam: mockExam,
        questions: mockQuestions,
        sessions: [{ answers: s1 }, { answers: s2 }, { answers: s3 }],
        enrolledStudentsCount: 3,
      });

      expect(analytics.hardestQuestions.length).toBe(3);
      // Q2 had 33.33% accuracy -> should be first in hardestQuestions
      expect(analytics.hardestQuestions[0]!.questionId).toBe('q2');
      expect(analytics.hardestQuestions[0]!.accuracyPercentage).toBe(33.33);

      // Q3 had 66.67% accuracy -> second
      expect(analytics.hardestQuestions[1]!.questionId).toBe('q3');
      expect(analytics.hardestQuestions[1]!.accuracyPercentage).toBe(66.67);

      // Q1 had 100% accuracy -> third
      expect(analytics.hardestQuestions[2]!.questionId).toBe('q1');
      expect(analytics.hardestQuestions[2]!.accuracyPercentage).toBe(100);
    });

    it('flags passingThreshold.configured = false and leaves passRate null when no passing threshold exists', () => {
      const mockExamWithoutPass = {
        id: 'exam_no_pass',
        title: 'Quiz Without Pass Threshold',
        totalMarks: 20,
        passingMarks: undefined, // Not configured
      };
      const mockQuestions = [
        { id: 'q1', order: 1, prompt: 'Q1', type: QuestionType.MCQ_SINGLE, difficulty: QuestionDifficulty.EASY, points: 20 },
      ];
      const s1 = new Map<string, any>([
        ['q1', { questionId: 'q1', marksAwarded: 15, autoGraded: true }],
      ]);

      const analytics = computeExamAnalytics({
        exam: mockExamWithoutPass,
        questions: mockQuestions,
        sessions: [{ answers: s1 }],
        enrolledStudentsCount: 1,
      });

      expect(analytics.passingThreshold.configured).toBe(false);
      expect(analytics.passingThreshold.passRate).toBeNull();
      expect(analytics.passingThreshold.passingMarks).toBeNull();
      expect(analytics.passingThreshold.passedCount).toBeNull();
      expect(analytics.passingThreshold.failedCount).toBeNull();
    });

    it('safely handles empty datasets (0 sessions) without throwing or returning NaN', () => {
      const mockExam = { id: 'exam_empty', title: 'Empty Sitting', totalMarks: 50 };
      const mockQuestions = [
        { id: 'q1', order: 1, prompt: 'Q1', type: QuestionType.MCQ_SINGLE, difficulty: QuestionDifficulty.MEDIUM, points: 50 },
      ];

      const analytics = computeExamAnalytics({
        exam: mockExam,
        questions: mockQuestions,
        sessions: [],
        enrolledStudentsCount: 10,
      });

      expect(analytics.totalSubmissionsCount).toBe(0);
      expect(analytics.gradedSubmissionsCount).toBe(0);
      expect(analytics.pendingSubmissionsCount).toBe(0);
      expect(analytics.scoreStats.mean).toBe(0);
      expect(analytics.scoreStats.median).toBe(0);
      expect(analytics.scoreStats.standardDeviation).toBe(0);
      expect(analytics.hardestQuestions).toEqual([]);
      expect(analytics.questionMetrics[0]!.attemptsCount).toBe(0);
      expect(analytics.questionMetrics[0]!.accuracyPercentage).toBe(0);
    });
  });

  describe('HTTP API Endpoint: GET /api/exams/:id/analytics', () => {
    it('returns complete aggregated analytics for the authorized teacher of the exam', async () => {
      const teacherToken = await getAccessToken('teacher1.analytics@university.edu');

      const res = await request(app)
        .get(`/api/exams/${ctx.exam._id}/analytics`)
        .set('Authorization', `Bearer ${teacherToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const data = res.body.data;
      expect(data.examId).toBe(ctx.exam._id.toString());
      expect(data.examTitle).toBe('CS 401 Midterm Examination');
      expect(data.totalMarks).toBe(30);
      expect(data.enrolledStudentsCount).toBe(3);
      expect(data.totalSubmissionsCount).toBe(3);
      expect(data.gradedSubmissionsCount).toBe(3);
      expect(data.pendingSubmissionsCount).toBe(0);

      // Score stats
      expect(data.scoreStats.mean).toBe(20);
      expect(data.scoreStats.median).toBe(20);
      expect(data.scoreStats.highest).toBe(30);
      expect(data.scoreStats.lowest).toBe(10);

      // Passing threshold
      expect(data.passingThreshold.configured).toBe(true);
      expect(data.passingThreshold.passingMarks).toBe(18);
      expect(data.passingThreshold.passedCount).toBe(2);
      expect(data.passingThreshold.failedCount).toBe(1);
      expect(data.passingThreshold.passRate).toBe(66.67);

      // Score distribution buckets
      expect(Array.isArray(data.scoreDistribution)).toBe(true);
      expect(data.scoreDistribution.length).toBe(6);

      // Question accuracy metrics
      expect(data.questionMetrics.length).toBe(3);
      expect(data.hardestQuestions.length).toBe(3);

      // PRIVACY SAFEGUARD: Verify NO student PII or correct answers leaked
      expect(res.text).not.toContain('student1.analytics@university.edu');
      expect(res.text).not.toContain('Student One');
      expect(res.text).not.toContain('FID-ANA-');
      expect(res.text).not.toContain('correctAnswer');
    });

    it('rejects another teacher who is not assigned to the exam with 403 Forbidden', async () => {
      const teacher2Token = await getAccessToken('teacher2.analytics@university.edu');

      const res = await request(app)
        .get(`/api/exams/${ctx.exam._id}/analytics`)
        .set('Authorization', `Bearer ${teacher2Token}`);

      expect(res.status).toBe(403);
      expect(res.body.error.message).toContain('not authorized to view performance analytics');
    });

    it('strictly forbids students from accessing exam analytics with 403 Forbidden', async () => {
      const studentToken = await getAccessToken('student1.analytics@university.edu');

      const res = await request(app)
        .get(`/api/exams/${ctx.exam._id}/analytics`)
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(403);
    });

    it('rejects unauthenticated requests with 401 Unauthorized', async () => {
      const res = await request(app).get(`/api/exams/${ctx.exam._id}/analytics`);
      expect(res.status).toBe(401);
    });

    it('returns 404 Not Found for non-existent exam ID', async () => {
      const teacherToken = await getAccessToken('teacher1.analytics@university.edu');
      const fakeId = new mongoose.Types.ObjectId();

      const res = await request(app)
        .get(`/api/exams/${fakeId}/analytics`)
        .set('Authorization', `Bearer ${teacherToken}`);

      expect(res.status).toBe(404);
    });
  });
});
