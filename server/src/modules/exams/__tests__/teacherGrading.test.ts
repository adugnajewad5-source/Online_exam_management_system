import type { Express } from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { MongoServerError } from 'mongodb';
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
  type GradeSessionAnswersDto,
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

function createDeferredWithTimeout<T = void>(timeoutMs: number, label: string) {
  let resolve!: (val: T) => void;
  let reject!: (err: any) => void;
  let timer: NodeJS.Timeout;

  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
    timer = setTimeout(() => {
      rej(new Error(`[BarrierTimeout] ${label} exceeded ${timeoutMs}ms`));
    }, timeoutMs);
  });

  return {
    promise,
    resolve: (val: T) => {
      clearTimeout(timer);
      resolve(val);
    },
    reject: (err: any) => {
      clearTimeout(timer);
      reject(err);
    },
  };
}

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
  const baseUri = memory.getUri('teacher_grading_test');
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
}, 120000);

afterEach(async () => {
  studentFidCounter = 100;
  jest.restoreAllMocks();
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

describe('Stage 4 Checkpoint 3: Teacher Manual Grading & Grading Completeness', () => {
  async function seedGradingContext() {
    const term = await AcademicTerm.create({
      code: 'TERM2026',
      name: 'Spring 2026',
      startDate: new Date('2026-01-10'),
      endDate: new Date('2026-06-15'),
      isCurrent: true,
      status: AcademicStatus.ACTIVE,
    });

    const teacher = await createTeacherUser('lead.teacher@university.edu', 'Lead Teacher');
    const otherTeacher = await createTeacherUser('other.teacher@university.edu', 'Other Teacher');
    const admin = await createAdminUser('exam.admin@university.edu');
    const student1 = await createStudentUser('student1@university.edu', 'Alice Student');
    const student2 = await createStudentUser('student2@university.edu', 'Bob Student');

    const teacherToken = await getAccessToken(teacher.email);
    const otherTeacherToken = await getAccessToken(otherTeacher.email);
    const adminToken = await getAccessToken(admin.email);
    const student1Token = await getAccessToken(student1.email);
    const student2Token = await getAccessToken(student2.email);

    const course = await Course.create({
      code: 'CS401',
      title: 'Advanced Operating Systems',
      department: 'Computer Science',
      credits: 4,
      status: AcademicStatus.ACTIVE,
    });

    const cls = await ClassModel.create({
      courseId: course._id,
      termId: term._id,
      teacherId: teacher._id,
      sectionCode: '01',
      capacity: 50,
      enrolledCount: 2,
      status: AcademicStatus.ACTIVE,
    });

    await EnrollmentModel.create([
      { classId: cls._id, studentId: student1._id, status: EnrollmentStatus.ENROLLED },
      { classId: cls._id, studentId: student2._id, status: EnrollmentStatus.ENROLLED },
    ]);

    const exam = await ExamModel.create({
      classId: cls._id,
      courseId: course._id,
      termId: term._id,
      teacherId: teacher._id,
      title: 'Operating Systems Final Assessment',
      type: ExamType.FINAL,
      durationMinutes: 60,
      totalMarks: 30,
      passingMarks: 15,
      availableFrom: new Date(Date.now() - 3600000),
      availableTo: new Date(Date.now() + 3600000),
      status: ExamStatus.CLOSED,
      showCorrectAnswers: ShowCorrectAnswers.AFTER_SUBMISSION,
      shuffleQuestions: false,
    });

    // Seed 1 objective question (10 pts) and 2 subjective questions (10 pts each) = 30 pts total
    const q1 = await QuestionModel.create({
      examId: exam._id,
      order: 1,
      type: QuestionType.MCQ_SINGLE,
      prompt: 'What is a semaphore?',
      options: [
        { id: 'opt_a', text: 'A synchronization variable' },
        { id: 'opt_b', text: 'A network packet' },
      ],
      correctAnswer: 'opt_a',
      explanation: 'Semaphores synchronize concurrent processes.',
      points: 10,
      difficulty: QuestionDifficulty.MEDIUM,
    });

    const q2 = await QuestionModel.create({
      examId: exam._id,
      order: 2,
      type: QuestionType.SHORT_ANSWER,
      prompt: 'Explain the difference between a process and a thread.',
      correctAnswer: 'Processes have separate address spaces; threads share them.',
      explanation: 'Must mention memory address space isolation.',
      points: 10,
      difficulty: QuestionDifficulty.MEDIUM,
    });

    const q3 = await QuestionModel.create({
      examId: exam._id,
      order: 3,
      type: QuestionType.ESSAY,
      prompt: 'Discuss deadlock conditions and prevention strategies.',
      correctAnswer: 'Mutual exclusion, hold and wait, no preemption, circular wait.',
      explanation: 'Look for the 4 Coffman conditions.',
      points: 10,
      difficulty: QuestionDifficulty.HARD,
    });

    // Seed student 1 session in SUBMITTED status
    const session1 = await ExamSessionModel.create({
      examId: exam._id,
      studentId: student1._id,
      classId: cls._id,
      status: SessionStatus.SUBMITTED,
      startedAt: new Date(Date.now() - 3000000),
      submittedAt: new Date(Date.now() - 1000000),
      expiresAt: new Date(Date.now() + 600000),
      submissionType: SubmissionType.MANUAL,
      questionOrder: [q1._id.toString(), q2._id.toString(), q3._id.toString()],
      answeredCount: 3,
      answers: new Map([
        [
          q1._id.toString(),
          {
            questionId: q1._id.toString(),
            value: 'opt_a',
            savedAt: new Date(Date.now() - 2500000),
            version: 1,
            autoGraded: true,
            isCorrect: true,
            marksAwarded: 10,
            gradedVersion: 0,
          },
        ],
        [
          q2._id.toString(),
          {
            questionId: q2._id.toString(),
            value: 'Processes do not share memory while threads share process memory.',
            savedAt: new Date(Date.now() - 2000000),
            version: 1,
            autoGraded: false,
            requiresFacultyReview: true,
            gradedVersion: 0,
          },
        ],
        [
          q3._id.toString(),
          {
            questionId: q3._id.toString(),
            value: 'Deadlock requires mutual exclusion, hold and wait, circular wait, and no preemption.',
            savedAt: new Date(Date.now() - 1500000),
            version: 1,
            autoGraded: false,
            requiresFacultyReview: true,
            gradedVersion: 0,
          },
        ],
      ]),
      activityLogs: [
        {
          event: 'SESSION_SUBMITTED',
          timestamp: new Date(Date.now() - 1000000),
          details: 'Student submitted sitting',
        },
      ],
    });

    return {
      teacher,
      otherTeacher,
      admin,
      student1,
      student2,
      teacherToken,
      otherTeacherToken,
      adminToken,
      student1Token,
      student2Token,
      course,
      cls,
      exam,
      q1,
      q2,
      q3,
      session1,
    };
  }

  // ── 1. Grading Roster & Session Details ───────────────────────────────────────

  describe('Grading Roster & Session Details API', () => {
    it('retrieves grading roster for assigned teacher and withholds student email', async () => {
      const ctx = await seedGradingContext();

      const res = await request(app)
        .get(`/api/exams/${ctx.exam.id}/grading-roster`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const data = res.body.data;
      expect(data.examId).toBe(ctx.exam.id);
      expect(data.totalSessions).toBe(1);
      expect(data.gradedSessionsCount).toBe(0);
      expect(data.pendingSessionsCount).toBe(1);
      expect(data.isGradingComplete).toBe(false);

      expect(data.items).toHaveLength(1);
      const item = data.items[0];
      expect(item.studentFid).toBe(ctx.student1.studentFid);
      expect(item.studentName).toBe('Alice Student');
      expect((item as any).email).toBeUndefined();
      expect(item.objectiveScore).toBe(10);
      expect(item.pendingSubjectiveCount).toBe(2);
      expect(item.isFullyGraded).toBe(false);
    });

    it('permits administrator to access grading roster for any exam', async () => {
      const ctx = await seedGradingContext();

      const res = await request(app)
        .get(`/api/exams/${ctx.exam.id}/grading-roster`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.items).toHaveLength(1);
    });

    it('rejects unauthorized teacher trying to view another teacher roster (403)', async () => {
      const ctx = await seedGradingContext();

      const res = await request(app)
        .get(`/api/exams/${ctx.exam.id}/grading-roster`)
        .set('Authorization', `Bearer ${ctx.otherTeacherToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error?.message || res.body.message).toMatch(
        /not authorized to view grading records/i,
      );
    });

    it('retrieves session grading details with rubric and student FID, omitting email', async () => {
      const ctx = await seedGradingContext();

      const res = await request(app)
        .get(`/api/exams/grading/sessions/${ctx.session1.id}`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const data = res.body.data;
      expect(data.sessionId).toBe(ctx.session1.id);
      expect(data.studentFid).toBe(ctx.student1.studentFid);
      expect(data.studentName).toBe('Alice Student');
      expect((data as any).email).toBeUndefined();

      expect(data.questions).toHaveLength(3);
      const subjQ = data.questions.find((q: any) => q.questionId === ctx.q2.id);
      expect(subjQ).toBeDefined();
      expect(subjQ.correctAnswer).toBe(ctx.q2.correctAnswer);
      expect(subjQ.explanation).toBe(ctx.q2.explanation);
      expect(subjQ.studentAnswer).toContain('Processes do not share memory');
      expect(subjQ.gradedVersion).toBe(0);
    });

    it('rejects student attempting to access teacher grading details (403)', async () => {
      const ctx = await seedGradingContext();

      const res = await request(app)
        .get(`/api/exams/grading/sessions/${ctx.session1.id}`)
        .set('Authorization', `Bearer ${ctx.student1Token}`);

      expect(res.status).toBe(403);
    });
  });

  // ── 2. Manual Grade Submission & OCC Protection ──────────────────────────────

  describe('Manual Grade Submission (PATCH /api/exams/grading/sessions/:sessionId)', () => {
    it('successfully updates manual grades with valid expectedGradedVersion and advances version', async () => {
      const ctx = await seedGradingContext();

      const payload: GradeSessionAnswersDto = {
        grades: [
          {
            questionId: ctx.q2.id,
            marksAwarded: 8.5,
            feedback: 'Good explanation of address space isolation.',
            expectedGradedVersion: 0,
          },
          {
            questionId: ctx.q3.id,
            marksAwarded: 9,
            feedback: 'Identified all 4 Coffman deadlock conditions accurately.',
            expectedGradedVersion: 0,
          },
        ],
      };

      const res = await request(app)
        .patch(`/api/exams/grading/sessions/${ctx.session1.id}`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`)
        .send(payload);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.updatedAnswers).toHaveLength(2);
      expect(res.body.data.isFullyGraded).toBe(true);
      expect(res.body.data.totalScore).toBe(27.5); // 10 + 8.5 + 9

      const dbSession = await ExamSessionModel.findById(ctx.session1.id);
      const ans2 = dbSession!.answers.get(ctx.q2.id)!;
      expect(ans2.marksAwarded).toBe(8.5);
      expect(ans2.feedback).toBe('Good explanation of address space isolation.');
      expect(ans2.gradedVersion).toBe(1);
      expect(ans2.gradedBy?.toString()).toBe(ctx.teacher.id);
      expect(ans2.requiresFacultyReview).toBe(false);

      // Student-owned fields preserved
      expect(ans2.value).toContain('Processes do not share memory');
      expect(ans2.version).toBe(1);
      expect((ans2 as any).isCorrect).toBeUndefined();

      // Activity log verified
      const gradingLogs = dbSession!.activityLogs.filter(
        (l) => l.event === 'ANSWER_GRADED_BY_TEACHER',
      );
      expect(gradingLogs).toHaveLength(1);
    });

    it('rejects stale grade update with HTTP 409 Conflict when expectedGradedVersion does not match', async () => {
      const ctx = await seedGradingContext();

      // Advance version to 1 in database
      await ExamSessionModel.updateOne(
        { _id: ctx.session1._id },
        {
          $set: {
            [`answers.${ctx.q2.id}.marksAwarded`]: 7,
            [`answers.${ctx.q2.id}.gradedVersion`]: 1,
            [`answers.${ctx.q2.id}.gradedBy`]: ctx.otherTeacher._id,
          },
        },
      );

      // Submit with stale expectedGradedVersion = 0
      const payload: GradeSessionAnswersDto = {
        grades: [
          {
            questionId: ctx.q2.id,
            marksAwarded: 9,
            feedback: 'Stale update',
            expectedGradedVersion: 0,
          },
        ],
      };

      const res = await request(app)
        .patch(`/api/exams/grading/sessions/${ctx.session1.id}`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`)
        .send(payload);

      expect(res.status).toBe(409);
      expect(res.body.error?.message || res.body.message).toMatch(
        /Grading conflict.*current version: 1, expected: 0/i,
      );

      // Database state unchanged
      const dbSession = await ExamSessionModel.findById(ctx.session1.id);
      expect(dbSession!.answers.get(ctx.q2.id)!.marksAwarded).toBe(7);
      expect(dbSession!.answers.get(ctx.q2.id)!.gradedVersion).toBe(1);
    });

    it('rejects manual grading on objective question IDs (422 Unprocessable)', async () => {
      const ctx = await seedGradingContext();

      const payload: GradeSessionAnswersDto = {
        grades: [
          {
            questionId: ctx.q1.id, // objective MCQ question!
            marksAwarded: 10,
            expectedGradedVersion: 0,
          },
        ],
      };

      const res = await request(app)
        .patch(`/api/exams/grading/sessions/${ctx.session1.id}`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`)
        .send(payload);

      expect(res.status).toBe(422);
      expect(res.body.error?.message || res.body.message).toMatch(
        /objective question.*cannot be manually graded/i,
      );
    });

    it('rejects duplicate question IDs in grading submission batch (422)', async () => {
      const ctx = await seedGradingContext();

      const payload: GradeSessionAnswersDto = {
        grades: [
          { questionId: ctx.q2.id, marksAwarded: 5, expectedGradedVersion: 0 },
          { questionId: ctx.q2.id, marksAwarded: 8, expectedGradedVersion: 0 },
        ],
      };

      const res = await request(app)
        .patch(`/api/exams/grading/sessions/${ctx.session1.id}`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`)
        .send(payload);

      expect(res.status).toBe(422);
      expect(res.body.error?.message || res.body.message).toMatch(/duplicate question ids/i);
    });

    it('rejects marksAwarded exceeding maximum question points (422)', async () => {
      const ctx = await seedGradingContext();

      const payload: GradeSessionAnswersDto = {
        grades: [
          { questionId: ctx.q2.id, marksAwarded: 15, expectedGradedVersion: 0 }, // max points is 10!
        ],
      };

      const res = await request(app)
        .patch(`/api/exams/grading/sessions/${ctx.session1.id}`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`)
        .send(payload);

      expect(res.status).toBe(422);
      expect(res.body.error?.message || res.body.message).toMatch(
        /must be between 0 and maximum points \(10\)/i,
      );
    });
  });

  // ── 3. Real Driver Retry & OCC Isolation Test ────────────────────────────────

  describe('Driver Transaction Retry & OCC Isolation Test', () => {
    it('verifies real driver withTransaction retry loop on transient conflict and rejects on Attempt 2', async () => {
      const ctx = await seedGradingContext();
      let callbackAttempts = 0;
      const observedAnswerGradedVersions: number[] = [];

      const originalFindById = ExamSessionModel.findById.bind(ExamSessionModel);
      jest.spyOn(ExamSessionModel, 'findById').mockImplementation((...args: any[]) => {
        const query = (originalFindById as any)(...args);
        const originalExec = query.exec.bind(query);

        query.exec = async function () {
          const doc = await originalExec();

          if (doc && String((doc as any)._id) === String(ctx.session1.id)) {
            callbackAttempts++;
            const currentVer = (doc as any).answers.get(ctx.q2.id)?.gradedVersion ?? 0;
            observedAnswerGradedVersions.push(currentVer);

            if (callbackAttempts === 1) {
              // Attempt 1: Concurrently update session in DB simulating competing Teacher A's commit
              await ExamSessionModel.updateOne(
                { _id: ctx.session1._id },
                {
                  $set: {
                    [`answers.${ctx.q2.id}.marksAwarded`]: 9.5,
                    [`answers.${ctx.q2.id}.feedback`]: 'Winning teacher feedback',
                    [`answers.${ctx.q2.id}.gradedBy`]: ctx.otherTeacher._id,
                    [`answers.${ctx.q2.id}.gradedAt`]: new Date(),
                    [`answers.${ctx.q2.id}.gradedVersion`]: 1,
                    [`answers.${ctx.q2.id}.requiresFacultyReview`]: false,
                  },
                  $push: {
                    activityLogs: {
                      event: 'ANSWER_GRADED_BY_TEACHER',
                      timestamp: new Date(),
                      details: `Question ${ctx.q2.id} graded by competing teacher`,
                    },
                  },
                },
              );

              // Inject controlled transient error to exercise real driver withTransaction retry loop
              const transientErr = new MongoServerError({ message: 'WriteConflict' });
              transientErr.addErrorLabel('TransientTransactionError');
              throw transientErr;
            }
          }
          return doc;
        };
        return query;
      });

      const payload: GradeSessionAnswersDto = {
        grades: [
          {
            questionId: ctx.q2.id,
            marksAwarded: 6,
            feedback: 'Losing teacher feedback',
            expectedGradedVersion: 0,
          },
        ],
      };

      const res = await request(app)
        .patch(`/api/exams/grading/sessions/${ctx.session1.id}`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`)
        .send(payload);

      // Assertions
      expect(callbackAttempts).toBe(2);
      expect(observedAnswerGradedVersions).toEqual([0, 1]);
      expect(res.status).toBe(409);
      expect(res.body.error?.message || res.body.message).toMatch(
        /conflict|modified concurrently/i,
      );

      // Verify winning marks, grader, and version are preserved
      const finalDbSession = await ExamSessionModel.findById(ctx.session1.id);
      const ans2 = finalDbSession!.answers.get(ctx.q2.id)!;
      expect(ans2.marksAwarded).toBe(9.5);
      expect(ans2.feedback).toBe('Winning teacher feedback');
      expect(ans2.gradedBy?.toString()).toBe(ctx.otherTeacher.id);
      expect(ans2.gradedVersion).toBe(1);

      // Exactly 1 winning activity log exists
      const gradingLogs = finalDbSession!.activityLogs.filter(
        (l) => l.event === 'ANSWER_GRADED_BY_TEACHER',
      );
      expect(gradingLogs).toHaveLength(1);
      expect(gradingLogs[0]?.details).toContain('competing teacher');
    });
  });

  // ── 4. Grading Completeness & Submission for Publication ────────────────────

  describe('Grading Completeness (POST /api/exams/:id/submit-grading)', () => {
    it('successfully completes grading when all subjective items are graded and points match', async () => {
      const ctx = await seedGradingContext();

      // Grade both subjective questions in session 1
      await request(app)
        .patch(`/api/exams/grading/sessions/${ctx.session1.id}`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`)
        .send({
          grades: [
            { questionId: ctx.q2.id, marksAwarded: 9, expectedGradedVersion: 0 },
            { questionId: ctx.q3.id, marksAwarded: 8, expectedGradedVersion: 0 },
          ],
        });

      // Submit grading for publication
      const res = await request(app)
        .post(`/api/exams/${ctx.exam.id}/submit-grading`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe(ExamStatus.GRADING_COMPLETE);
      expect(res.body.data.previousStatus).toBe(ExamStatus.CLOSED);

      const dbExam = await ExamModel.findById(ctx.exam.id);
      expect(dbExam!.status).toBe(ExamStatus.GRADING_COMPLETE);
      const completionEntry = dbExam!.statusHistory?.find(
        (h) => h.toStatus === ExamStatus.GRADING_COMPLETE,
      );
      expect(completionEntry).toBeDefined();
      expect(completionEntry!.fromStatus).toBe(ExamStatus.CLOSED);
      expect(completionEntry!.changedBy.toString()).toBe(ctx.teacher.id);
    });

    it('rejects submission for publication when subjective questions remain ungraded (409)', async () => {
      const ctx = await seedGradingContext();

      // Try to submit without grading q2 and q3
      const res = await request(app)
        .post(`/api/exams/${ctx.exam.id}/submit-grading`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`);

      expect(res.status).toBe(409);
      expect(res.body.error?.message || res.body.message).toMatch(
        /Cannot complete grading.*(ungraded subjective question|Requires faculty review)/i,
      );
    });

    it('rejects submission for publication when exam has zero sessions (409)', async () => {
      const ctx = await seedGradingContext();
      await ExamSessionModel.deleteMany({}); // Delete all sessions

      const res = await request(app)
        .post(`/api/exams/${ctx.exam.id}/submit-grading`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`);

      expect(res.status).toBe(409);
      expect(res.body.error?.message || res.body.message).toMatch(/zero student sessions/i);
    });

    it('rejects submission for publication when authoritative points mismatch exam total marks (409)', async () => {
      const ctx = await seedGradingContext();

      // Mutate exam totalMarks to 50 (sum of questions is 30)
      await ExamModel.updateOne({ _id: ctx.exam._id }, { $set: { totalMarks: 50 } });

      const res = await request(app)
        .post(`/api/exams/${ctx.exam.id}/submit-grading`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`);

      expect(res.status).toBe(409);
      expect(res.body.error?.message || res.body.message).toMatch(
        /Authoritative exam points validation failed/i,
      );
    });
  });

  // ── 5. Concurrency Scenario A: Student Wins, Admin Emergency Close Auto-Submits ──

  describe('Concurrency Scenario A: Student Session Creation Wins', () => {
    it('Scenario A: Student transaction commits first -> Admin emergency closure auto-submits active session', async () => {
      const ctx = await seedGradingContext();
      // Set exam to ACTIVE
      await ExamModel.updateOne({ _id: ctx.exam._id }, { $set: { status: ExamStatus.ACTIVE } });
      await ExamSessionModel.deleteMany({}); // Start clean with 0 sessions

      const studentInsertCompleted = createDeferredWithTimeout(15000, 'Student insert timed out');
      const adminCommandObserved = createDeferredWithTimeout(15000, 'Admin command timed out');

      let studentPausedBeforeCommit = false;
      let adminDispatchedWhileStudentOpen = false;
      let studentLsid: string | null = null;
      let adminLsid: string | null = null;

      const originalCreate = ExamSessionModel.create;
      jest.spyOn(ExamSessionModel, 'create').mockImplementation(async function (
        this: any,
        docs: any,
        options?: any,
      ) {
        const createdDocs = await originalCreate.apply(this, arguments as any);

        studentLsid = options?.session?.id?.id?.toString('hex') || null;
        studentPausedBeforeCommit = true;
        studentInsertCompleted.resolve();

        try {
          // Pause student transaction before commit until admin command is dispatched
          await adminCommandObserved.promise;
        } finally {
          studentPausedBeforeCommit = false;
        }

        return createdDocs;
      });

      // 2. Hook Exam.findOneAndUpdate (student's authoritative conditional write)
      const originalFindOneAndUpdate = ExamModel.findOneAndUpdate.bind(ExamModel);
      jest.spyOn(ExamModel, 'findOneAndUpdate').mockImplementation((...args: any[]) => {
        const options = args[2];
        if (options?.session) {
          studentLsid = options.session.id?.id?.toString('hex') || null;
        }
        return (originalFindOneAndUpdate as any)(...args);
      });

      const client = mongoose.connection.getClient();
      const commandListener = (event: any) => {
        if (event.databaseName !== mongoose.connection.name) return;

        const isExamsCommand =
          (event.commandName === 'find' && event.command.find === 'exams') ||
          (event.commandName === 'update' && event.command.update === 'exams') ||
          (event.commandName === 'findAndModify' && event.command.findAndModify === 'exams');

        const currentLsid = event.command?.lsid?.id?.toString('hex');

        if (isExamsCommand && currentLsid && currentLsid !== studentLsid) {
          adminLsid = currentLsid;

          if (studentPausedBeforeCommit) {
            adminDispatchedWhileStudentOpen = true;
            adminCommandObserved.resolve();
          }
        }
      };
      client.on('commandStarted', commandListener);

      try {
        const [studentRes, adminRes] = await Promise.all([
          request(app)
            .post(`/api/exams/${ctx.exam.id}/start-session`)
            .set('Authorization', `Bearer ${ctx.student1Token}`),
          (async () => {
            // Wait until student insert resolves in MongoDB
            await studentInsertCompleted.promise;
            // Dispatch admin emergency closure
            return request(app)
              .patch(`/api/exams/${ctx.exam.id}/status`)
              .set('Authorization', `Bearer ${ctx.adminToken}`)
              .send({
                status: ExamStatus.CLOSED,
                expectedCurrentStatus: ExamStatus.ACTIVE,
                reason: 'Emergency closure during student sitting',
              });
          })(),
        ]);

        expect(adminDispatchedWhileStudentOpen).toBe(true);
        expect(studentLsid).not.toEqual(adminLsid);

        expect(studentRes.status).toBe(201);
        expect(adminRes.status).toBe(200);

        // Database assertions: exactly 1 session exists, auto-submitted by emergency closure
        const sessions = await ExamSessionModel.find({ examId: ctx.exam._id });
        expect(sessions).toHaveLength(1);
        expect(sessions[0]?.status).toBe(SessionStatus.SUBMITTED);
        expect(sessions[0]?.submissionType).toBe(SubmissionType.ADMIN_FORCE_SUBMIT);

        // 1. Verify objective answer exists and was auto-graded with 0 marks
        const q1Answer = sessions[0]?.answers.get(ctx.q1.id);
        expect(q1Answer).toBeDefined();
        expect(q1Answer?.marksAwarded).toBe(0);
        expect(q1Answer?.autoGraded).toBe(true);
        expect(q1Answer?.isCorrect).toBe(false);
        expect(q1Answer?.isUnanswered).toBe(true);

        // 2. Verify SESSION_ADMIN_FORCE_SUBMITTED event exists exactly once with closure reason
        const forceSubmitLogs = (sessions[0]?.activityLogs || []).filter(
          (log) => log.event === 'SESSION_ADMIN_FORCE_SUBMITTED',
        );
        expect(forceSubmitLogs).toHaveLength(1);
        expect(forceSubmitLogs[0]?.details).toBe(
          'Session auto-submitted due to emergency exam closure: Emergency closure during student sitting',
        );

        const finalExam = await ExamModel.findById(ctx.exam._id);
        expect(finalExam!.status).toBe(ExamStatus.CLOSED);

        // 3. Verify exactly one ACTIVE -> CLOSED status transition occurred
        const emergencyCloseTransitions = (finalExam!.statusHistory || []).filter(
          (entry) =>
            entry.fromStatus === ExamStatus.ACTIVE &&
            entry.toStatus === ExamStatus.CLOSED,
        );
        expect(emergencyCloseTransitions).toHaveLength(1);
        expect(emergencyCloseTransitions[0]?.reason).toBe(
          'Emergency closure during student sitting',
        );
        expect(emergencyCloseTransitions[0]?.changedBy.toString()).toBe(ctx.admin.id);

        // Subsequent zero-student decision must be rejected with 409 because 1 session exists!
        const zeroStudentRes = await request(app)
          .patch(`/api/exams/${ctx.exam.id}/status`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({
            status: ExamStatus.CLOSED,
            expectedCurrentStatus: ExamStatus.CLOSED,
            reason: 'NO_STUDENT_ATTENDEES',
          });

        expect(zeroStudentRes.status).toBe(409);
        expect(zeroStudentRes.body.error?.message || zeroStudentRes.body.message).toMatch(
          /1 student sitting session\(s\) exist/i,
        );
      } finally {
        client.removeListener('commandStarted', commandListener);
        studentInsertCompleted.resolve();
        adminCommandObserved.resolve();
        jest.restoreAllMocks();
      }
    });
  });

  // ── 6. Concurrency Scenario B: Admin Wins, Student Write Rejects ────────────

  describe('Concurrency Scenario B: Admin Emergency Closure Wins', () => {
    it('Scenario B: Student observes ACTIVE during preliminary read, but Admin emergency closure commits first -> Student authoritative write rejects with 403', async () => {
      const ctx = await seedGradingContext();
      // Set exam to ACTIVE
      await ExamModel.updateOne({ _id: ctx.exam._id }, { $set: { status: ExamStatus.ACTIVE } });
      await ExamSessionModel.deleteMany({}); // Start clean with 0 sessions

      const studentPrepCompleted = createDeferredWithTimeout(15000, 'Student prep timed out');
      const adminWriteSaved = createDeferredWithTimeout(15000, 'Admin write timed out');
      const studentStartedSession = createDeferredWithTimeout(15000, 'Student start sitting timed out');

      let studentPreliminaryReadPassed = false;
      let studentLsid: string | null = null;
      let adminLsid: string | null = null;

      // 1. Hook Question.find (the final step of student prep before entering transaction)
      const originalQuestionFind = QuestionModel.find.bind(QuestionModel);
      jest.spyOn(QuestionModel, 'find').mockImplementation((...args: any[]) => {
        const query = (originalQuestionFind as any)(...args);
        const originalExec = query.exec.bind(query);

        query.exec = async function () {
          const docs = await originalExec();
          const filter = args[0];
          if (filter && String(filter.examId) === String(ctx.exam.id)) {
            studentPreliminaryReadPassed = true;
            studentPrepCompleted.resolve();
            // Await admin write save before proceeding into transaction
            await adminWriteSaved.promise;
          }
          return docs;
        };
        return query;
      });

      // 2. Hook Exam.prototype.save (admin emergency closure write)
      const originalSave = ExamModel.prototype.save;
      jest.spyOn(ExamModel.prototype, 'save').mockImplementation(async function (
        this: any,
        options?: any,
      ) {
        if (
          String(this._id) === String(ctx.exam.id) &&
          this.status === ExamStatus.CLOSED &&
          options?.session
        ) {
          adminLsid = options.session.id?.id?.toString('hex') || null;
          const res = await originalSave.apply(this, arguments as any);
          adminWriteSaved.resolve();
          // Keep admin session active until student acquires its session from pool
          await studentStartedSession.promise;
          return res;
        }
        return originalSave.apply(this, arguments as any);
      });

      // 3. Hook Exam.findOneAndUpdate (student's authoritative conditional write)
      const originalFindOneAndUpdate = ExamModel.findOneAndUpdate.bind(ExamModel);
      jest.spyOn(ExamModel, 'findOneAndUpdate').mockImplementation((...args: any[]) => {
        const options = args[2];
        if (options?.session) {
          studentLsid = options.session.id?.id?.toString('hex') || null;
          studentStartedSession.resolve();
        }
        return (originalFindOneAndUpdate as any)(...args);
      });

      const client = mongoose.connection.getClient();
      const commandListener = (event: any) => {
        if (event.databaseName !== mongoose.connection.name) return;

        if (
          event.commandName === 'findAndModify' &&
          event.command.findAndModify === 'exams'
        ) {
          studentLsid = event.command.lsid?.id?.toString('hex') || studentLsid;
        }

        if (
          event.command?.lsid &&
          event.commandName === 'update' &&
          event.command.update === 'exams'
        ) {
          adminLsid = event.command.lsid?.id?.toString('hex') || adminLsid;
        }
      };
      client.on('commandStarted', commandListener);

      try {
        const [studentRes, adminRes] = await Promise.all([
          request(app)
            .post(`/api/exams/${ctx.exam.id}/start-session`)
            .set('Authorization', `Bearer ${ctx.student1Token}`),
          (async () => {
            // Guarantee student preliminary read passes FIRST against ACTIVE status
            await studentPrepCompleted.promise;
            // Dispatch admin emergency closure
            return request(app)
              .patch(`/api/exams/${ctx.exam.id}/status`)
              .set('Authorization', `Bearer ${ctx.adminToken}`)
              .send({
                status: ExamStatus.CLOSED,
                expectedCurrentStatus: ExamStatus.ACTIVE,
                reason: 'Administrative emergency closure before student sits',
              });
          })(),
        ]);

        expect(studentPreliminaryReadPassed).toBe(true);
        expect(studentLsid).toBeDefined();
        expect(adminLsid).toBeDefined();
        expect(studentLsid).not.toEqual(adminLsid);

        expect(adminRes.status).toBe(200);
        expect(studentRes.status).toBe(403);
        // Specifically verify the authoritative conditional-write rejection message:
        expect(studentRes.body.error?.message || studentRes.body.message).toBe(
          'Examination is no longer open for sitting (it may have been closed or cancelled concurrently).',
        );

        // Crucial persisted database state: NO session was created after closure!
        const sessionCount = await ExamSessionModel.countDocuments({ examId: ctx.exam._id });
        expect(sessionCount).toBe(0);

        const finalExam = await ExamModel.findById(ctx.exam._id);
        expect(finalExam!.status).toBe(ExamStatus.CLOSED);

        // 4. Verify exactly one ACTIVE -> CLOSED transition occurred and student added none
        const adminClosureTransitions = (finalExam!.statusHistory || []).filter(
          (entry) =>
            entry.fromStatus === ExamStatus.ACTIVE &&
            entry.toStatus === ExamStatus.CLOSED,
        );
        expect(adminClosureTransitions).toHaveLength(1);
        expect(adminClosureTransitions[0]?.reason).toBe(
          'Administrative emergency closure before student sits',
        );
        expect(adminClosureTransitions[0]?.changedBy.toString()).toBe(ctx.admin.id);

        // Confirm rejected student transaction added no status history entries
        const studentTransitions = (finalExam!.statusHistory || []).filter(
          (entry) => entry.changedBy.toString() === ctx.student1.id,
        );
        expect(studentTransitions).toHaveLength(0);
      } finally {
        client.removeListener('commandStarted', commandListener);
        studentPrepCompleted.resolve();
        adminWriteSaved.resolve();
        studentStartedSession.resolve();
        jest.restoreAllMocks();
      }
    });
  });

  // ── 7. Independent Zero-Student Audit Tests (CLOSED -> CLOSED) ──────────────

  describe('Independent Zero-Student Audit (CLOSED -> CLOSED)', () => {
    it('rejects zero-student audit when an ACTIVE session exists (409 Conflict)', async () => {
      const ctx = await seedGradingContext();
      await ExamSessionModel.updateOne(
        { _id: ctx.session1._id },
        { $set: { status: SessionStatus.ACTIVE } },
      );

      const res = await request(app)
        .patch(`/api/exams/${ctx.exam.id}/status`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({
          status: ExamStatus.CLOSED,
          expectedCurrentStatus: ExamStatus.CLOSED,
          reason: 'NO_STUDENT_ATTENDEES',
        });

      expect(res.status).toBe(409);
      expect(res.body.error?.message || res.body.message).toMatch(
        /1 student sitting session\(s\) exist/i,
      );

      const dbExam = await ExamModel.findById(ctx.exam.id);
      expect(
        dbExam!.statusHistory?.filter((h) => h.reason === 'NO_STUDENT_ATTENDEES'),
      ).toHaveLength(0);
    });

    it('rejects zero-student audit when a SUBMITTED session exists (409 Conflict)', async () => {
      const ctx = await seedGradingContext();
      // ctx.session1 is SUBMITTED

      const res = await request(app)
        .patch(`/api/exams/${ctx.exam.id}/status`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({
          status: ExamStatus.CLOSED,
          expectedCurrentStatus: ExamStatus.CLOSED,
          reason: 'NO_STUDENT_ATTENDEES',
        });

      expect(res.status).toBe(409);
      expect(res.body.error?.message || res.body.message).toMatch(
        /1 student sitting session\(s\) exist/i,
      );
    });

    it('rejects zero-student audit when an EXPIRED session exists (409 Conflict)', async () => {
      const ctx = await seedGradingContext();
      await ExamSessionModel.updateOne(
        { _id: ctx.session1._id },
        { $set: { status: SessionStatus.EXPIRED } },
      );

      const res = await request(app)
        .patch(`/api/exams/${ctx.exam.id}/status`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({
          status: ExamStatus.CLOSED,
          expectedCurrentStatus: ExamStatus.CLOSED,
          reason: 'NO_STUDENT_ATTENDEES',
        });

      expect(res.status).toBe(409);
      expect(res.body.error?.message || res.body.message).toMatch(
        /1 student sitting session\(s\) exist/i,
      );
    });

    it('successfully appends zero-student audit entry when exactly zero sessions exist (200 OK)', async () => {
      const ctx = await seedGradingContext();
      await ExamSessionModel.deleteMany({}); // Delete all sessions

      const res = await request(app)
        .patch(`/api/exams/${ctx.exam.id}/status`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({
          status: ExamStatus.CLOSED,
          expectedCurrentStatus: ExamStatus.CLOSED,
          reason: 'NO_STUDENT_ATTENDEES',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const dbExam = await ExamModel.findById(ctx.exam.id);
      expect(dbExam!.status).toBe(ExamStatus.CLOSED);
      const auditEntries = dbExam!.statusHistory?.filter(
        (h) => h.reason === 'NO_STUDENT_ATTENDEES',
      );
      expect(auditEntries).toHaveLength(1);
      expect(auditEntries?.[0]?.fromStatus).toBe(ExamStatus.CLOSED);
      expect(auditEntries?.[0]?.toStatus).toBe(ExamStatus.CLOSED);
    });
  });
});
