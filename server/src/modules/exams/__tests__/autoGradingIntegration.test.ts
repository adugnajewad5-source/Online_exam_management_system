import { randomUUID } from 'crypto';
import jwt from 'jsonwebtoken';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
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

let memory: MongoMemoryReplSet;
let app: any;
let User: any;
let AuthSession: any;
let AcademicTerm: any;
let Course: any;
let ClassModel: any;
let EnrollmentModel: any;
let ExamModel: any;
let QuestionModel: any;
let ExamSessionModel: any;
let runExpirySweepPassFn: any;
let expireSingleCandidateFn: any;
let checkAndExpireSessionInTransactionFn: any;
let calculateExamSessionTotalsFn: any;

let studentFidCounter = 100;

async function createAdminUser(email = 'admin@university.edu') {
  return User.create({
    email,
    passwordHash: '$2b$10$abcdefghijklmnopqrstuv',
    role: UserRole.ADMIN,
    name: 'Admin User',
    status: UserStatus.ACTIVE,
    applicationStatus: ApplicationStatus.APPROVED,
    emailVerified: true,
  });
}

async function createTeacherUser(email: string, name = 'Teacher User') {
  return User.create({
    email,
    passwordHash: '$2b$10$abcdefghijklmnopqrstuv',
    role: UserRole.TEACHER,
    name,
    status: UserStatus.ACTIVE,
    applicationStatus: ApplicationStatus.APPROVED,
    emailVerified: true,
  });
}

async function createStudentUser(email: string, name = 'Student User') {
  studentFidCounter++;
  return User.create({
    email,
    passwordHash: '$2b$10$abcdefghijklmnopqrstuv',
    role: UserRole.STUDENT,
    name,
    studentIdNumber: `STU-2026-${studentFidCounter}`,
    status: UserStatus.ACTIVE,
    applicationStatus: ApplicationStatus.APPROVED,
    emailVerified: true,
  });
}

async function getAccessToken(email: string): Promise<string> {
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
  process.env.MONGODB_URI = memory.getUri('exams_auto_grading_test');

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
  const expiryModule = await import('../examExpiry.service');
  runExpirySweepPassFn = expiryModule.runExpirySweepPass;
  expireSingleCandidateFn = expiryModule.expireSingleCandidate;
  checkAndExpireSessionInTransactionFn = expiryModule.checkAndExpireSessionInTransaction;
  const gradingModule = await import('../autoGrading.service');
  calculateExamSessionTotalsFn = gradingModule.calculateExamSessionTotals;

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

describe('Stage 4 Checkpoint 2: Auto-Grading Integration', () => {
  async function seedAcademicHierarchy() {
    const activeTerm = await AcademicTerm.create({
      code: 'FALL2026',
      name: 'Fall Semester 2026',
      startDate: new Date('2026-09-01'),
      endDate: new Date('2026-12-31'),
      status: AcademicStatus.ACTIVE,
    });

    const course = await Course.create({
      code: 'CSE-101',
      title: 'Introduction to Computer Science',
      credits: 3,
      department: 'Computer Science',
      status: AcademicStatus.ACTIVE,
    });

    const teacher1 = await createTeacherUser('teacher1@university.edu', 'Teacher One');
    const student1 = await createStudentUser('student1@university.edu', 'Student One');
    const student2 = await createStudentUser('student2@university.edu', 'Student Two');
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

    await EnrollmentModel.create({
      classId: classSection1._id,
      studentId: student1._id,
      status: EnrollmentStatus.ENROLLED,
      enrolledAt: new Date(),
    });

    await EnrollmentModel.create({
      classId: classSection1._id,
      studentId: student2._id,
      status: EnrollmentStatus.ENROLLED,
      enrolledAt: new Date(),
    });

    const teacher1Token = await getAccessToken('teacher1@university.edu');
    const student1Token = await getAccessToken('student1@university.edu');
    const student2Token = await getAccessToken('student2@university.edu');
    const adminToken = await getAccessToken('admin@university.edu');

    return {
      activeTerm,
      course,
      teacher1,
      student1,
      student2,
      admin,
      classSection1,
      teacher1Token,
      student1Token,
      student2Token,
      adminToken,
    };
  }

  async function createComprehensiveExam(
    data: Awaited<ReturnType<typeof seedAcademicHierarchy>>,
    options: { durationMinutes?: number; availableMinutes?: number; availableFromMinutesAgo?: number } = {},
  ) {
    const fromMinutesAgo = options.availableFromMinutesAgo ?? 10;
    const durationMinutes = options.durationMinutes ?? 60;
    const availableMinutes = options.availableMinutes ?? 120;

    const from = new Date(Date.now() - fromMinutesAgo * 60 * 1000).toISOString();
    const to = new Date(Date.now() + availableMinutes * 60 * 1000).toISOString();

    const exam = await ExamModel.create({
      classId: data.classSection1._id,
      courseId: data.course._id,
      termId: data.activeTerm._id,
      teacherId: data.teacher1._id,
      title: 'Stage 4 Auto-Grading Comprehensive Exam',
      type: ExamType.FINAL,
      durationMinutes,
      totalMarks: 35,
      passingMarks: 20,
      availableFrom: from,
      availableTo: to,
      status: ExamStatus.ACTIVE,
      showCorrectAnswers: ShowCorrectAnswers.NEVER,
      shuffleQuestions: false,
    });

    // 1. MCQ Single (5 pts)
    const qMcqSingle = await QuestionModel.create({
      examId: exam._id,
      order: 1,
      type: QuestionType.MCQ_SINGLE,
      prompt: 'Which planet is the Red Planet?',
      options: [
        { id: 'opt-1', text: 'Venus' },
        { id: 'opt-2', text: 'Mars' },
        { id: 'opt-3', text: 'Jupiter' },
      ],
      correctAnswer: 'opt-2',
      points: 5,
      difficulty: QuestionDifficulty.EASY,
    });

    // 2. MCQ Multi (5 pts)
    const qMcqMulti = await QuestionModel.create({
      examId: exam._id,
      order: 2,
      type: QuestionType.MCQ_MULTI,
      prompt: 'Select prime numbers below 5:',
      options: [
        { id: 'opt-m1', text: '2' },
        { id: 'opt-m2', text: '3' },
        { id: 'opt-m3', text: '4' },
      ],
      correctAnswer: ['opt-m1', 'opt-m2'],
      points: 5,
      difficulty: QuestionDifficulty.MEDIUM,
    });

    // 3. True/False (5 pts)
    const qTrueFalse = await QuestionModel.create({
      examId: exam._id,
      order: 3,
      type: QuestionType.TRUE_FALSE,
      prompt: 'Water boils at 100C at standard pressure.',
      correctAnswer: true,
      points: 5,
      difficulty: QuestionDifficulty.EASY,
    });

    // 4. Short Answer (10 pts) - Subjective
    const qShortAnswer = await QuestionModel.create({
      examId: exam._id,
      order: 4,
      type: QuestionType.SHORT_ANSWER,
      prompt: 'Explain encapsulation in OOP.',
      correctAnswer: 'Bundling data and methods that operate on that data.',
      points: 10,
      difficulty: QuestionDifficulty.MEDIUM,
    });

    // 5. Essay (10 pts) - Subjective
    const qEssay = await QuestionModel.create({
      examId: exam._id,
      order: 5,
      type: QuestionType.ESSAY,
      prompt: 'Discuss database normalization up to 3NF.',
      correctAnswer: 'Detailed criteria for 1NF, 2NF, 3NF...',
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

  // ─────────────────────────────────────────────────────────────────────────────
  // 1 & 2 & 3 & 4. Manual Submission Auto-Grading & Answer Preservation
  // ─────────────────────────────────────────────────────────────────────────────
  it('1-4. Manual submission auto-grades objective questions, awards 0 to unanswered objective, leaves subjective pending, and preserves answer revision metadata', async () => {
    const data = await seedAcademicHierarchy();
    const { exam, qMcqSingle, qMcqMulti, qTrueFalse, qShortAnswer, qEssay } =
      await createComprehensiveExam(data);

    // Start session
    const startRes = await request(app)
      .post(`/api/exams/${exam.id}/start-session`)
      .set('Authorization', `Bearer ${data.student1Token}`);
    expect([200, 201]).toContain(startRes.status);

    // Autosave qMcqSingle: V1 -> V2
    await request(app)
      .post(`/api/exams/${exam.id}/my-session/answers`)
      .set('Authorization', `Bearer ${data.student1Token}`)
      .send({
        answers: [
          { questionId: qMcqSingle.id, value: 'opt-1', clientVersion: 1 },
        ],
      });
    await request(app)
      .post(`/api/exams/${exam.id}/my-session/answers`)
      .set('Authorization', `Bearer ${data.student1Token}`)
      .send({
        answers: [
          { questionId: qMcqSingle.id, value: 'opt-2', clientVersion: 2, flaggedForReview: true },
        ],
      });

    // Submit with finalAnswers:
    // qMcqMulti: correct ['opt-m1', 'opt-m2']
    // qTrueFalse: left UNANSWERED
    // qShortAnswer: 'Encapsulation restricts direct access to components'
    // qEssay: left UNANSWERED
    const submitRes = await request(app)
      .post(`/api/exams/${exam.id}/my-session/submit`)
      .set('Authorization', `Bearer ${data.student1Token}`)
      .send({
        finalAnswers: [
          { questionId: qMcqMulti.id, value: ['opt-m1', 'opt-m2'], clientVersion: 1 },
          { questionId: qShortAnswer.id, value: 'Encapsulation restricts direct access to components', clientVersion: 1 },
        ],
      });

    expect(submitRes.status).toBe(200);
    expect(submitRes.body.success).toBe(true);
    expect(submitRes.body.data.status).toBe(SessionStatus.SUBMITTED);
    expect(submitRes.body.data.submissionType).toBe(SubmissionType.MANUAL);
    expect(submitRes.body.data.answeredCount).toBe(3); // qMcqSingle, qMcqMulti, qShortAnswer

    // Inspect persisted session in database
    const sessionInDb = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student1._id });
    expect(sessionInDb).toBeDefined();
    expect(sessionInDb!.status).toBe(SessionStatus.SUBMITTED);
    expect(sessionInDb!.submissionType).toBe(SubmissionType.MANUAL);
    expect(sessionInDb!.answeredCount).toBe(3);

    // 1. Correct MCQ Single (answered via autosave):
    const mcqSingleAns = sessionInDb!.answers.get(qMcqSingle.id);
    expect(mcqSingleAns).toBeDefined();
    expect(mcqSingleAns!.value).toBe('opt-2'); // Preserved value
    expect(mcqSingleAns!.version).toBe(2); // Preserved version
    expect(mcqSingleAns!.flaggedForReview).toBe(true); // Preserved flaggedForReview
    expect(mcqSingleAns!.marksAwarded).toBe(5); // Full points
    expect(mcqSingleAns!.autoGraded).toBe(true);
    expect(mcqSingleAns!.isCorrect).toBe(true);
    expect(mcqSingleAns!.isUnanswered).toBe(false);
    expect(mcqSingleAns!.gradedVersion).toBe(1);
    expect(mcqSingleAns!.gradedAt).toBeDefined();

    // 2. Correct MCQ Multi (answered via finalAnswers):
    const mcqMultiAns = sessionInDb!.answers.get(qMcqMulti.id);
    expect(mcqMultiAns).toBeDefined();
    expect(mcqMultiAns!.value).toEqual(['opt-m1', 'opt-m2']);
    expect(mcqMultiAns!.version).toBe(1);
    expect(mcqMultiAns!.marksAwarded).toBe(5);
    expect(mcqMultiAns!.autoGraded).toBe(true);
    expect(mcqMultiAns!.isCorrect).toBe(true);
    expect(mcqMultiAns!.isUnanswered).toBe(false);

    // 3. Unanswered True/False:
    const tfAns = sessionInDb!.answers.get(qTrueFalse.id);
    expect(tfAns).toBeDefined();
    expect(tfAns!.value).toBeNull();
    expect(tfAns!.marksAwarded).toBe(0); // Zero score
    expect(tfAns!.autoGraded).toBe(true);
    expect(tfAns!.isCorrect).toBe(false);
    expect(tfAns!.isUnanswered).toBe(true); // Unanswered
    expect(tfAns!.gradedVersion).toBe(1);

    // 4. Answered Subjective Short Answer:
    const saAns = sessionInDb!.answers.get(qShortAnswer.id);
    expect(saAns).toBeDefined();
    expect(saAns!.value).toBe('Encapsulation restricts direct access to components');
    expect(saAns!.marksAwarded).toBeUndefined(); // Pending teacher grading
    expect(saAns!.autoGraded).toBe(false);
    expect(saAns!.isUnanswered).toBe(false);
    expect(saAns!.requiresFacultyReview).toBe(false);

    // 5. Unanswered Subjective Essay:
    const essayAns = sessionInDb!.answers.get(qEssay.id);
    expect(essayAns).toBeDefined();
    expect(essayAns!.value).toBeNull();
    expect(essayAns!.marksAwarded).toBeUndefined(); // Pending teacher grading
    expect(essayAns!.autoGraded).toBe(false);
    expect(essayAns!.isUnanswered).toBe(true);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 5. Timer Expiry Integration
  // ─────────────────────────────────────────────────────────────────────────────
  it('5. Timer expiry automatically grades the session with AUTO_TIMER', async () => {
    const data = await seedAcademicHierarchy();
    const { exam, qMcqSingle, qTrueFalse } = await createComprehensiveExam(data, { durationMinutes: 30 });

    const startRes = await request(app)
      .post(`/api/exams/${exam.id}/start-session`)
      .set('Authorization', `Bearer ${data.student1Token}`);
    const sessionId = startRes.body.data.session.id;

    // Save one answer
    await request(app)
      .post(`/api/exams/${exam.id}/my-session/answers`)
      .set('Authorization', `Bearer ${data.student1Token}`)
      .send({
        answers: [{ questionId: qMcqSingle.id, value: 'opt-2', clientVersion: 1 }],
      });

    // Simulate duration timer expiry (started 31 minutes ago)
    const pastStartedAt = new Date(Date.now() - 31 * 60 * 1000);
    const pastExpiresAt = new Date(pastStartedAt.getTime() + 30 * 60 * 1000);
    await ExamSessionModel.updateOne(
      { _id: sessionId },
      { $set: { startedAt: pastStartedAt, expiresAt: pastExpiresAt } },
    );

    // Student attempts to sync or submit -> triggers request-time expiry
    const syncRes = await request(app)
      .get(`/api/exams/${exam.id}/my-session/sync`)
      .set('Authorization', `Bearer ${data.student1Token}`);

    expect(syncRes.status).toBe(200);
    expect(syncRes.body.data.status).toBe(SessionStatus.EXPIRED);

    // Check DB session: status is EXPIRED, submissionType is AUTO_TIMER, objective questions auto-graded
    const sessionInDb = await ExamSessionModel.findById(sessionId);
    expect(sessionInDb!.status).toBe(SessionStatus.EXPIRED);
    expect(sessionInDb!.submissionType).toBe(SubmissionType.AUTO_TIMER);
    expect(sessionInDb!.answers.get(qMcqSingle.id)?.marksAwarded).toBe(5);
    expect(sessionInDb!.answers.get(qMcqSingle.id)?.autoGraded).toBe(true);
    expect(sessionInDb!.answers.get(qTrueFalse.id)?.marksAwarded).toBe(0);
    expect(sessionInDb!.answers.get(qTrueFalse.id)?.isUnanswered).toBe(true);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 6. Exam Deadline Expiry Integration
  // ─────────────────────────────────────────────────────────────────────────────
  it('6. Exam window deadline expiry automatically grades the session with AUTO_DEADLINE', async () => {
    const data = await seedAcademicHierarchy();
    // Exam availableTo was 5 minutes ago, duration 60 minutes
    const from = new Date(Date.now() - 40 * 60 * 1000);
    const to = new Date(Date.now() - 5 * 60 * 1000);

    const exam = await ExamModel.create({
      classId: data.classSection1._id,
      courseId: data.course._id,
      termId: data.activeTerm._id,
      teacherId: data.teacher1._id,
      title: 'Window Expiry Exam',
      type: ExamType.QUIZ,
      durationMinutes: 60,
      totalMarks: 5,
      availableFrom: from,
      availableTo: to,
      status: ExamStatus.ACTIVE,
      showCorrectAnswers: ShowCorrectAnswers.NEVER,
    });

    const q = await QuestionModel.create({
      examId: exam._id,
      order: 1,
      type: QuestionType.TRUE_FALSE,
      prompt: 'Sky is blue',
      correctAnswer: true,
      points: 5,
    });

    // Create session started 15 min ago (so duration deadline would be +45 min, but window ended 5 min ago)
    const session = await ExamSessionModel.create({
      examId: exam._id,
      studentId: data.student1._id,
      classId: data.classSection1._id,
      status: SessionStatus.ACTIVE,
      startedAt: new Date(Date.now() - 15 * 60 * 1000),
      expiresAt: to,
      answers: new Map([[q.id, { questionId: q.id, value: true, version: 1, savedAt: new Date() }]]),
    });

    // Trigger checkAndExpireSessionInTransaction
    const mongoSession = await mongoose.startSession();
    try {
      await mongoSession.withTransaction(async () => {
        const res = await checkAndExpireSessionInTransactionFn(session._id, mongoSession);
        expect(res.outcome).toBe('expired_now');
        expect(res.submissionType).toBe(SubmissionType.AUTO_DEADLINE);
      });
    } finally {
      await mongoSession.endSession();
    }

    const sessionInDb = await ExamSessionModel.findById(session._id);
    expect(sessionInDb!.status).toBe(SessionStatus.EXPIRED);
    expect(sessionInDb!.submissionType).toBe(SubmissionType.AUTO_DEADLINE);
    expect(sessionInDb!.answers.get(q.id)?.marksAwarded).toBe(5);
    expect(sessionInDb!.answers.get(q.id)?.autoGraded).toBe(true);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 7. Background Expiry Sweeper Integration
  // ─────────────────────────────────────────────────────────────────────────────
  it('7. Background expiry sweeper grades eligible candidate sessions', async () => {
    const data = await seedAcademicHierarchy();
    const { exam, qMcqSingle } = await createComprehensiveExam(data, { durationMinutes: 10 });

    const pastStart = new Date(Date.now() - 15 * 60 * 1000);
    const pastExpire = new Date(pastStart.getTime() + 10 * 60 * 1000);

    const session = await ExamSessionModel.create({
      examId: exam._id,
      studentId: data.student1._id,
      classId: data.classSection1._id,
      status: SessionStatus.ACTIVE,
      startedAt: pastStart,
      expiresAt: pastExpire,
      answers: new Map([[qMcqSingle.id, { questionId: qMcqSingle.id, value: 'opt-2', version: 1, savedAt: pastStart }]]),
    });

    // Run sweep pass
    const stats = await runExpirySweepPassFn({ batchSize: 10, maxBatches: 1 });
    expect(stats.expiredCount).toBe(1);

    const sessionInDb = await ExamSessionModel.findById(session._id);
    expect(sessionInDb!.status).toBe(SessionStatus.EXPIRED);
    expect(sessionInDb!.submissionType).toBe(SubmissionType.AUTO_TIMER);
    expect(sessionInDb!.answers.get(qMcqSingle.id)?.marksAwarded).toBe(5);
    expect(sessionInDb!.answers.get(qMcqSingle.id)?.autoGraded).toBe(true);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 8. Administrator Emergency Closure Integration
  // ─────────────────────────────────────────────────────────────────────────────
  it('8. Emergency closure grades every active session with ADMIN_FORCE_SUBMIT', async () => {
    const data = await seedAcademicHierarchy();
    const { exam, qMcqSingle } = await createComprehensiveExam(data);

    // Student 1 starts session and answers correctly
    await request(app)
      .post(`/api/exams/${exam.id}/start-session`)
      .set('Authorization', `Bearer ${data.student1Token}`);
    await request(app)
      .post(`/api/exams/${exam.id}/my-session/answers`)
      .set('Authorization', `Bearer ${data.student1Token}`)
      .send({
        answers: [{ questionId: qMcqSingle.id, value: 'opt-2', clientVersion: 1 }],
      });

    // Student 2 starts session and leaves it empty
    await request(app)
      .post(`/api/exams/${exam.id}/start-session`)
      .set('Authorization', `Bearer ${data.student2Token}`);

    // Admin emergency close: ACTIVE -> CLOSED
    const closeRes = await request(app)
      .patch(`/api/exams/${exam.id}/status`)
      .set('Authorization', `Bearer ${data.adminToken}`)
      .send({
        expectedCurrentStatus: ExamStatus.ACTIVE,
        status: ExamStatus.CLOSED,
        reason: 'Emergency campus-wide network outage reported',
      });

    expect(closeRes.status).toBe(200);

    // Both student sessions must be SUBMITTED with ADMIN_FORCE_SUBMIT and auto-graded
    const session1InDb = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student1._id });
    expect(session1InDb!.status).toBe(SessionStatus.SUBMITTED);
    expect(session1InDb!.submissionType).toBe(SubmissionType.ADMIN_FORCE_SUBMIT);
    expect(session1InDb!.answers.get(qMcqSingle.id)?.marksAwarded).toBe(5);
    expect(session1InDb!.answers.get(qMcqSingle.id)?.autoGraded).toBe(true);

    const session2InDb = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student2._id });
    expect(session2InDb!.status).toBe(SessionStatus.SUBMITTED);
    expect(session2InDb!.submissionType).toBe(SubmissionType.ADMIN_FORCE_SUBMIT);
    expect(session2InDb!.answers.get(qMcqSingle.id)?.marksAwarded).toBe(0);
    expect(session2InDb!.answers.get(qMcqSingle.id)?.isUnanswered).toBe(true);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 9. Administrator Emergency Closure Atomicity
  // ─────────────────────────────────────────────────────────────────────────────
  it('9. Emergency closure remains atomic if a failure occurs mid-transaction', async () => {
    const data = await seedAcademicHierarchy();
    const { exam } = await createComprehensiveExam(data);

    // Active session
    await request(app)
      .post(`/api/exams/${exam.id}/start-session`)
      .set('Authorization', `Bearer ${data.student1Token}`);

    // Try status update with mismatching expectedCurrentStatus (triggers 409 Conflict rollback)
    const closeRes = await request(app)
      .patch(`/api/exams/${exam.id}/status`)
      .set('Authorization', `Bearer ${data.adminToken}`)
      .send({
        expectedCurrentStatus: ExamStatus.SCHEDULED, // Wrong status!
        status: ExamStatus.CLOSED,
        reason: 'Emergency campus-wide network outage reported',
      });

    expect(closeRes.status).toBe(409);

    // Exam remains ACTIVE
    const examInDb = await ExamModel.findById(exam._id);
    expect(examInDb!.status).toBe(ExamStatus.ACTIVE);

    // Session remains ACTIVE with zero auto-grading mutations
    const sessionInDb = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student1._id });
    expect(sessionInDb!.status).toBe(SessionStatus.ACTIVE);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 10. Repeated Submission Idempotency
  // ─────────────────────────────────────────────────────────────────────────────
  it('10. Repeated submission does not overwrite grading, change timestamps, or duplicate activity logs', async () => {
    const data = await seedAcademicHierarchy();
    const { exam, qMcqSingle } = await createComprehensiveExam(data);

    await request(app)
      .post(`/api/exams/${exam.id}/start-session`)
      .set('Authorization', `Bearer ${data.student1Token}`);

    // Submit #1
    const res1 = await request(app)
      .post(`/api/exams/${exam.id}/my-session/submit`)
      .set('Authorization', `Bearer ${data.student1Token}`)
      .send({
        finalAnswers: [{ questionId: qMcqSingle.id, value: 'opt-2', clientVersion: 1 }],
      });
    expect(res1.status).toBe(200);
    const submittedAt1 = res1.body.data.submittedAt;

    const sessionAfter1 = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student1._id });
    const gradeTimestamp1 = sessionAfter1!.answers.get(qMcqSingle.id)?.gradedAt;
    const logCount1 = sessionAfter1!.activityLogs.filter((l: any) => l.event === 'SESSION_SUBMITTED').length;
    expect(logCount1).toBe(1);

    // Submit #2 (Repeated submit with different answer attempt)
    const res2 = await request(app)
      .post(`/api/exams/${exam.id}/my-session/submit`)
      .set('Authorization', `Bearer ${data.student1Token}`)
      .send({
        finalAnswers: [{ questionId: qMcqSingle.id, value: 'opt-1', clientVersion: 2 }],
      });
    expect(res2.status).toBe(200);
    expect(res2.body.message).toMatch(/already submitted/i);
    expect(res2.body.data.submittedAt).toBe(submittedAt1);

    const sessionAfter2 = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student1._id });
    // Grade and answer value are unchanged
    expect(sessionAfter2!.answers.get(qMcqSingle.id)?.value).toBe('opt-2');
    expect(sessionAfter2!.answers.get(qMcqSingle.id)?.marksAwarded).toBe(5);
    expect(sessionAfter2!.answers.get(qMcqSingle.id)?.gradedAt?.toISOString()).toBe(gradeTimestamp1?.toISOString());

    // Activity logs not duplicated
    const logCount2 = sessionAfter2!.activityLogs.filter((l: any) => l.event === 'SESSION_SUBMITTED').length;
    expect(logCount2).toBe(1);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 11. Expired Sessions Cannot Be Manually Graded
  // ─────────────────────────────────────────────────────────────────────────────
  it('11. Expired sessions are not graded again and reject manual submission with 403', async () => {
    const data = await seedAcademicHierarchy();
    const { exam, qMcqSingle } = await createComprehensiveExam(data, { durationMinutes: 10 });

    const startRes = await request(app)
      .post(`/api/exams/${exam.id}/start-session`)
      .set('Authorization', `Bearer ${data.student1Token}`);
    const sessionId = startRes.body.data.session.id;

    // Simulate timer expiry
    const pastStart = new Date(Date.now() - 20 * 60 * 1000);
    const pastExpire = new Date(pastStart.getTime() + 10 * 60 * 1000);
    await ExamSessionModel.updateOne(
      { _id: sessionId },
      {
        $set: {
          status: SessionStatus.EXPIRED,
          submissionType: SubmissionType.AUTO_TIMER,
          submittedAt: pastExpire,
          answers: new Map([[qMcqSingle.id, { questionId: qMcqSingle.id, value: 'opt-2', marksAwarded: 5, autoGraded: true, version: 1, savedAt: pastStart }]]),
        },
      },
    );

    // Attempt submit
    const submitRes = await request(app)
      .post(`/api/exams/${exam.id}/my-session/submit`)
      .set('Authorization', `Bearer ${data.student1Token}`)
      .send({});

    expect(submitRes.status).toBe(403);
    expect(submitRes.body.error.message).toMatch(/expired and cannot be manually submitted/i);

    // Session remains EXPIRED with AUTO_TIMER
    const sessionInDb = await ExamSessionModel.findById(sessionId);
    expect(sessionInDb!.status).toBe(SessionStatus.EXPIRED);
    expect(sessionInDb!.submissionType).toBe(SubmissionType.AUTO_TIMER);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 12. Student DTOs Privacy Seclusion
  // ─────────────────────────────────────────────────────────────────────────────
  it('12. Student DTOs across submission and details endpoints never expose marks or grading metadata', async () => {
    const data = await seedAcademicHierarchy();
    const { exam, qMcqSingle } = await createComprehensiveExam(data);

    await request(app)
      .post(`/api/exams/${exam.id}/start-session`)
      .set('Authorization', `Bearer ${data.student1Token}`);

    const submitRes = await request(app)
      .post(`/api/exams/${exam.id}/my-session/submit`)
      .set('Authorization', `Bearer ${data.student1Token}`)
      .send({
        finalAnswers: [{ questionId: qMcqSingle.id, value: 'opt-2', clientVersion: 1 }],
      });

    // 1. SubmitExamSessionResponseDto check
    expect(submitRes.status).toBe(200);
    const submitData = submitRes.body.data;
    expect(submitData.marksAwarded).toBeUndefined();
    expect(submitData.autoGraded).toBeUndefined();
    expect(submitData.isCorrect).toBeUndefined();
    expect(submitData.requiresFacultyReview).toBeUndefined();
    expect(submitData.gradingError).toBeUndefined();

    // 2. StudentSessionDetailsDto check
    const detailsRes = await request(app)
      .get(`/api/exams/${exam.id}/my-session`)
      .set('Authorization', `Bearer ${data.student1Token}`);

    expect(detailsRes.status).toBe(200);
    const answersMap = detailsRes.body.data.answers;
    const ansDto = answersMap[qMcqSingle.id];
    expect(ansDto).toBeDefined();
    expect(ansDto.value).toBe('opt-2');
    expect(ansDto.version).toBe(1);
    expect(ansDto.marksAwarded).toBeUndefined();
    expect(ansDto.autoGraded).toBeUndefined();
    expect(ansDto.isCorrect).toBeUndefined();
    expect(ansDto.gradingError).toBeUndefined();
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 13. Student-Injected Grading Fields Are Strictly Ignored
  // ─────────────────────────────────────────────────────────────────────────────
  it('13. Student-injected grading fields in submission payload are ignored and evaluated genuinely', async () => {
    const data = await seedAcademicHierarchy();
    const { exam, qMcqSingle } = await createComprehensiveExam(data);

    await request(app)
      .post(`/api/exams/${exam.id}/start-session`)
      .set('Authorization', `Bearer ${data.student1Token}`);

    // Student attempts to inject fraudulent grading fields with an INCORRECT answer
    const submitRes = await request(app)
      .post(`/api/exams/${exam.id}/my-session/submit`)
      .set('Authorization', `Bearer ${data.student1Token}`)
      .send({
        finalAnswers: [
          {
            questionId: qMcqSingle.id,
            value: 'opt-1', // Incorrect option (opt-2 is correct)
            clientVersion: 1,
            marksAwarded: 999, // Injected!
            autoGraded: true,
            isCorrect: true, // Injected!
          },
        ],
      });

    expect(submitRes.status).toBe(200);

    const sessionInDb = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student1._id });
    const ansInDb = sessionInDb!.answers.get(qMcqSingle.id);
    expect(ansInDb!.value).toBe('opt-1');
    expect(ansInDb!.marksAwarded).toBe(0); // Server genuinely scored it as 0!
    expect(ansInDb!.isCorrect).toBe(false); // Server marked it false!
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 14. Duplicate Question Identifiers Prevent Scoring
  // ─────────────────────────────────────────────────────────────────────────────
  it('14. Duplicate question identifiers prevent scoring and are flagged for review', async () => {
    const data = await seedAcademicHierarchy();
    const from = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const to = new Date(Date.now() + 60 * 60 * 1000).toISOString();

    const exam = await ExamModel.create({
      classId: data.classSection1._id,
      courseId: data.course._id,
      termId: data.activeTerm._id,
      teacherId: data.teacher1._id,
      title: 'Duplicate ID Exam',
      type: ExamType.QUIZ,
      durationMinutes: 30,
      totalMarks: 10,
      passingMarks: 5,
      availableFrom: from,
      availableTo: to,
      status: ExamStatus.ACTIVE,
      showCorrectAnswers: ShowCorrectAnswers.NEVER,
    });

    const dupMongoId = new mongoose.Types.ObjectId();
    const q1 = await QuestionModel.create({
      _id: dupMongoId,
      examId: exam._id,
      order: 1,
      type: QuestionType.MCQ_SINGLE,
      prompt: 'Prompt 1',
      options: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }],
      correctAnswer: 'a',
      points: 5,
    });

    // Second question with duplicate order/id simulation in questions array
    const qQuestions = [
      q1.toObject(),
      {
        ...q1.toObject(),
        order: 2,
        prompt: 'Prompt 2 (duplicate ID)',
      },
    ];

    // Seed session with student answer
    const session = await ExamSessionModel.create({
      examId: exam._id,
      studentId: data.student1._id,
      classId: data.classSection1._id,
      status: SessionStatus.ACTIVE,
      startedAt: new Date(),
      expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      answers: new Map([[dupMongoId.toString(), { questionId: dupMongoId.toString(), value: 'a', version: 1, savedAt: new Date() }]]),
    });

    // Evaluate answers
    const gradingModule = await import('../autoGrading.service');
    const evalRes = gradingModule.evaluateSessionAnswers(qQuestions, session.answers, new Date());

    expect(evalRes.hasIntegrityErrors).toBe(true);
    const dupRec = evalRes.evaluatedAnswers.get(dupMongoId.toString())!;
    expect(dupRec).toBeDefined();
    expect(dupRec.value).toBe('a'); // Preserved answer
    expect(dupRec.isUnanswered).toBe(false); // Student answered
    expect(dupRec.marksAwarded).toBeUndefined(); // Zero marks awarded
    expect(dupRec.autoGraded).toBe(false);
    expect(dupRec.requiresFacultyReview).toBe(true);

    // Totals calculation strictly blocked
    const totals = calculateExamSessionTotalsFn(qQuestions, evalRes.evaluatedAnswers, 5);
    expect(totals.hasIntegrityErrors).toBe(true);
    expect(totals.totalScore).toBeNull();
    expect(totals.isFullyGraded).toBe(false);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 15. Orphaned Answers Are Preserved
  // ─────────────────────────────────────────────────────────────────────────────
  it('15. Orphaned answers in session are preserved without contributing to marks', async () => {
    const data = await seedAcademicHierarchy();
    const { exam, qMcqSingle } = await createComprehensiveExam(data);

    const orphanId = new mongoose.Types.ObjectId().toString();

    // Start session
    const startRes = await request(app)
      .post(`/api/exams/${exam.id}/start-session`)
      .set('Authorization', `Bearer ${data.student1Token}`);
    const sessionId = startRes.body.data.session.id;

    // Manually inject an orphaned answer into DB
    await ExamSessionModel.updateOne(
      { _id: sessionId },
      {
        $set: {
          [`answers.${orphanId}`]: {
            questionId: orphanId,
            value: 'student orphaned answer text',
            version: 3,
            flaggedForReview: true,
            savedAt: new Date(),
          },
        },
      },
    );

    // Submit session
    const submitRes = await request(app)
      .post(`/api/exams/${exam.id}/my-session/submit`)
      .set('Authorization', `Bearer ${data.student1Token}`)
      .send({
        finalAnswers: [{ questionId: qMcqSingle.id, value: 'opt-2', clientVersion: 1 }],
      });

    expect(submitRes.status).toBe(200);

    const sessionInDb = await ExamSessionModel.findById(sessionId);
    const orphanRecord = sessionInDb!.answers.get(orphanId);
    expect(orphanRecord).toBeDefined();
    expect(orphanRecord!.value).toBe('student orphaned answer text');
    expect(orphanRecord!.version).toBe(3);
    expect(orphanRecord!.flaggedForReview).toBe(true);
    expect(orphanRecord!.isOrphaned).toBe(true);
    expect(orphanRecord!.requiresFacultyReview).toBe(true);
    expect(orphanRecord!.marksAwarded).toBeUndefined();
    expect(orphanRecord!.autoGraded).toBe(false);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 16. Transaction Failure Does Not Persist Partial Grading
  // ─────────────────────────────────────────────────────────────────────────────
  it('16. Client version gap aborts submit transaction and prevents partial grading persistence', async () => {
    const data = await seedAcademicHierarchy();
    const { exam, qMcqSingle } = await createComprehensiveExam(data);

    await request(app)
      .post(`/api/exams/${exam.id}/start-session`)
      .set('Authorization', `Bearer ${data.student1Token}`);

    // Send clientVersion 5 when current is 0 (gap C > N+1)
    const submitRes = await request(app)
      .post(`/api/exams/${exam.id}/my-session/submit`)
      .set('Authorization', `Bearer ${data.student1Token}`)
      .send({
        finalAnswers: [{ questionId: qMcqSingle.id, value: 'opt-2', clientVersion: 5 }],
      });

    expect(submitRes.status).toBe(422);
    expect(submitRes.body.error.message).toMatch(/version gap detected/i);

    // Session remains ACTIVE with 0 answers graded in DB
    const sessionInDb = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student1._id });
    expect(sessionInDb!.status).toBe(SessionStatus.ACTIVE);
    expect(sessionInDb!.answers.size).toBe(0);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 17. Existing Activity Logs Are Not Duplicated
  // ─────────────────────────────────────────────────────────────────────────────
  it('17. Existing activity logs are not duplicated on repeated submission', async () => {
    const data = await seedAcademicHierarchy();
    const { exam, qMcqSingle } = await createComprehensiveExam(data);

    await request(app)
      .post(`/api/exams/${exam.id}/start-session`)
      .set('Authorization', `Bearer ${data.student1Token}`);

    // First submit
    await request(app)
      .post(`/api/exams/${exam.id}/my-session/submit`)
      .set('Authorization', `Bearer ${data.student1Token}`)
      .send({
        finalAnswers: [{ questionId: qMcqSingle.id, value: 'opt-2', clientVersion: 1 }],
      });

    // Second submit
    await request(app)
      .post(`/api/exams/${exam.id}/my-session/submit`)
      .set('Authorization', `Bearer ${data.student1Token}`)
      .send({});

    const sessionInDb = await ExamSessionModel.findOne({ examId: exam._id, studentId: data.student1._id });
    const submitLogs = sessionInDb!.activityLogs.filter((l: any) => l.event === 'SESSION_SUBMITTED');
    expect(submitLogs).toHaveLength(1);
  });
});
