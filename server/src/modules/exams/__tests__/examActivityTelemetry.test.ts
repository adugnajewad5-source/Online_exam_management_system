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
    studentFid: `FID-TEL-${String(studentCounter++).padStart(4, '0')}`,
  });
}

async function getAccessToken(email: string): Promise<string> {
  const { randomUUID } = await import('crypto');
  const user = await User.findOne({ email });
  if (!user) throw new Error(`User not found: ${email}`);

  const session = await AuthSession.create({
    userId: user._id,
    refreshTokenHash: randomUUID(),
    userAgent: 'telemetry-test-agent',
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
    process.env.JWT_SECRET || 'exam-telemetry-test-secret-at-least-32-chars-long',
    { expiresIn: '15m' },
  );
}

interface TelemetryTestContext {
  teacherToken: string;
  teacherId: string;
  student1Token: string;
  student1Id: string;
  student2Token: string;
  student2Id: string;
  examId: string;
  classId: string;
}

async function seedTelemetryTest(): Promise<TelemetryTestContext> {
  const teacher = await createTeacherUser('teacher-tel@university.edu', 'Prof. Telemetry');
  const student1 = await createStudentUser('student1-tel@university.edu', 'Student Alice');
  const student2 = await createStudentUser('student2-tel@university.edu', 'Student Bob');

  const teacherToken = await getAccessToken(teacher.email);
  const student1Token = await getAccessToken(student1.email);
  const student2Token = await getAccessToken(student2.email);

  const term = await AcademicTerm.create({
    code: 'TERM-TEL-2026',
    name: 'Telemetry Term 2026',
    startDate: new Date('2026-01-01'),
    endDate: new Date('2026-12-31'),
    status: AcademicStatus.ACTIVE,
    isCurrent: true,
  });

  const course = await Course.create({
    code: 'CS-TEL',
    title: 'Operating Systems & Concurrency',
    department: 'Computer Science',
    creditHours: 3,
    status: AcademicStatus.ACTIVE,
  });

  const cls = await ClassModel.create({
    courseId: course._id,
    termId: term._id,
    sectionCode: 'TEL-01',
    teacherId: teacher._id,
    capacity: 50,
    status: AcademicStatus.ACTIVE,
  });

  await EnrollmentModel.create({
    classId: cls._id,
    studentId: student1._id,
    status: EnrollmentStatus.ENROLLED,
  });

  await EnrollmentModel.create({
    classId: cls._id,
    studentId: student2._id,
    status: EnrollmentStatus.ENROLLED,
  });

  const now = new Date();
  const exam = await ExamModel.create({
    classId: cls._id,
    courseId: course._id,
    termId: term._id,
    teacherId: teacher._id,
    title: 'Telemetry Security Examination',
    type: ExamType.MIDTERM,
    durationMinutes: 60,
    totalMarks: 10,
    passingMarks: 5,
    availableFrom: new Date(now.getTime() - 3600 * 1000),
    availableTo: new Date(now.getTime() + 3600 * 1000),
    status: ExamStatus.ACTIVE,
    showCorrectAnswers: ShowCorrectAnswers.NEVER,
    shuffleQuestions: false,
  });

  await QuestionModel.create({
    examId: exam._id,
    order: 1,
    type: QuestionType.SHORT_ANSWER,
    prompt: 'What is telemetry?',
    correctAnswer: 'Monitoring data',
    points: 10,
    difficulty: 'easy',
  });

  return {
    teacherToken,
    teacherId: teacher._id.toString(),
    student1Token,
    student1Id: student1._id.toString(),
    student2Token,
    student2Id: student2._id.toString(),
    examId: exam._id.toString(),
    classId: cls._id.toString(),
  };
}

describe('Stage 8 — Task 5: Exam Browser Activity Telemetry', () => {
  let ctx: TelemetryTestContext;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = 'exam-telemetry-test-secret-at-least-32-chars-long';
    process.env.JWT_ACCESS_EXPIRES = '15m';
    process.env.JWT_REFRESH_EXPIRES = '7d';
    process.env.UNIVERSITY_EMAIL_DOMAIN = 'university.edu';
    process.env.INITIAL_ADMIN_EMAIL_EXCEPTION = 'adugna5@gmail.com';

    memory = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    const baseUri = memory.getUri('exam_telemetry_test');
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

    ctx = await seedTelemetryTest();
  }, 60000);

  afterAll(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close();
    }
    if (memory) {
      await memory.stop();
    }
  }, 30000);

  describe('POST /api/exams/:id/my-session/activity', () => {
    it('records valid TAB_HIDDEN and WINDOW_BLUR events with server-side timestamps', async () => {
      // 1. Start session for student 1
      await request(app)
        .post(`/api/exams/${ctx.examId}/start-session`)
        .set('Authorization', `Bearer ${ctx.student1Token}`)
        .expect(201);

      // 2. Post telemetry events
      const res1 = await request(app)
        .post(`/api/exams/${ctx.examId}/my-session/activity`)
        .set('Authorization', `Bearer ${ctx.student1Token}`)
        .send({
          eventType: 'TAB_HIDDEN',
          details: 'Browser tab switched to background',
        });

      expect(res1.status).toBe(200);
      expect(res1.body.success).toBe(true);
      expect(res1.body.data.recordedCount).toBe(1);
      expect(res1.body.data.totalActivityCount).toBe(1);
      expect(res1.body.data.serverTime).toBeDefined();

      const res2 = await request(app)
        .post(`/api/exams/${ctx.examId}/my-session/activity`)
        .set('Authorization', `Bearer ${ctx.student1Token}`)
        .send({
          eventType: 'WINDOW_BLUR',
          details: 'Examination window lost focus',
        });

      expect(res2.status).toBe(200);
      expect(res2.body.data.recordedCount).toBe(1);
      expect(res2.body.data.totalActivityCount).toBe(2);

      // Verify in DB
      const session = await ExamSessionModel.findOne({
        examId: ctx.examId,
        studentId: ctx.student1Id,
      });
      expect(session).toBeDefined();
      // Contains SESSION_STARTED from start-session + 2 telemetry events
      expect(session!.activityLogs).toHaveLength(3);
      expect(session!.activityLogs[0]!.event).toBe('SESSION_STARTED');
      expect(session!.activityLogs[1]!.event).toBe('TAB_HIDDEN');
      expect(session!.activityLogs[1]!.details).toBe('Browser tab switched to background');
      expect(session!.activityLogs[2]!.event).toBe('WINDOW_BLUR');
    });

    it('records WINDOW_FOCUS event when student regains window focus', async () => {
      const res = await request(app)
        .post(`/api/exams/${ctx.examId}/my-session/activity`)
        .set('Authorization', `Bearer ${ctx.student1Token}`)
        .send({
          eventType: 'WINDOW_FOCUS',
          details: 'Examination window regained focus',
        });

      expect(res.status).toBe(200);
      expect(res.body.data.recordedCount).toBe(1);

      const session = await ExamSessionModel.findOne({
        examId: ctx.examId,
        studentId: ctx.student1Id,
      });
      expect(session!.activityLogs).toHaveLength(4);
      expect(session!.activityLogs[3]!.event).toBe('WINDOW_FOCUS');
    });

    it('deduplicates rapid consecutive duplicate events within 500ms', async () => {
      // Send identical event twice immediately
      const res = await request(app)
        .post(`/api/exams/${ctx.examId}/my-session/activity`)
        .set('Authorization', `Bearer ${ctx.student1Token}`)
        .send({
          events: [
            { eventType: 'WINDOW_FOCUS', details: 'Immediate repeat 1' },
            { eventType: 'WINDOW_FOCUS', details: 'Immediate repeat 2' },
          ],
        });

      expect(res.status).toBe(200);
      // The second consecutive WINDOW_FOCUS should be safely skipped
      expect(res.body.data.recordedCount).toBe(0);
    });

    it('rejects invalid event types with 422 Unprocessable', async () => {
      const res = await request(app)
        .post(`/api/exams/${ctx.examId}/my-session/activity`)
        .set('Authorization', `Bearer ${ctx.student1Token}`)
        .send({
          eventType: 'SCREENSHOT_CAPTURED', // unsupported / unallowed
        });

      expect(res.status).toBe(422);
    });

    it('strictly isolates students and prevents student from modifying another student records', async () => {
      // Start session for student 2
      await request(app)
        .post(`/api/exams/${ctx.examId}/start-session`)
        .set('Authorization', `Bearer ${ctx.student2Token}`)
        .expect(201);

      // Student 2 records telemetry
      await request(app)
        .post(`/api/exams/${ctx.examId}/my-session/activity`)
        .set('Authorization', `Bearer ${ctx.student2Token}`)
        .send({
          eventType: 'TAB_HIDDEN',
          details: 'Student 2 tab switch',
        })
        .expect(200);

      // Verify student 1 session still has exactly 4 logs (1 session_start + 3 telemetry), student 2 has 2 logs (1 start + 1 telemetry)
      const s1 = await ExamSessionModel.findOne({ examId: ctx.examId, studentId: ctx.student1Id });
      const s2 = await ExamSessionModel.findOne({ examId: ctx.examId, studentId: ctx.student2Id });
      expect(s1!.activityLogs).toHaveLength(4);
      expect(s2!.activityLogs).toHaveLength(2);
    });

    it('gracefully handles telemetry for submitted sessions without throwing error', async () => {
      // Submit student 2 session
      await ExamSessionModel.updateOne(
        { examId: ctx.examId, studentId: ctx.student2Id },
        { status: SessionStatus.SUBMITTED, submittedAt: new Date() },
      );

      const res = await request(app)
        .post(`/api/exams/${ctx.examId}/my-session/activity`)
        .set('Authorization', `Bearer ${ctx.student2Token}`)
        .send({
          eventType: 'WINDOW_BLUR',
          details: 'Post-submission blur',
        });

      expect(res.status).toBe(200);
      expect(res.body.data.recordedCount).toBe(0);
      expect(res.body.data.message).toContain('Session is no longer active');
    });

    it('rejects unauthenticated requests with 401 Unauthorized', async () => {
      const res = await request(app)
        .post(`/api/exams/${ctx.examId}/my-session/activity`)
        .send({ eventType: 'TAB_HIDDEN' });

      expect(res.status).toBe(401);
    });

    it('rejects teacher requests with 403 Forbidden (student-only endpoint)', async () => {
      const res = await request(app)
        .post(`/api/exams/${ctx.examId}/my-session/activity`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`)
        .send({ eventType: 'TAB_HIDDEN' });

      expect(res.status).toBe(403);
    });
  });

  describe('Teacher Grading Interface Telemetry Integration', () => {
    it('returns activityCount in GET /api/exams/:id/grading-roster', async () => {
      const res = await request(app)
        .get(`/api/exams/${ctx.examId}/grading-roster`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      const items = res.body.data.items;
      expect(items.length).toBeGreaterThanOrEqual(2);

      const aliceItem = items.find((i: any) => i.studentId === ctx.student1Id);
      expect(aliceItem).toBeDefined();
      expect(aliceItem.activityCount).toBe(3);

      const bobItem = items.find((i: any) => i.studentId === ctx.student2Id);
      expect(bobItem).toBeDefined();
      expect(bobItem.activityCount).toBe(1);
    });

    it('returns activityCount and activityLogs in GET /api/exams/grading/sessions/:sessionId', async () => {
      const s1 = await ExamSessionModel.findOne({ examId: ctx.examId, studentId: ctx.student1Id });

      const res = await request(app)
        .get(`/api/exams/grading/sessions/${s1!._id.toString()}`)
        .set('Authorization', `Bearer ${ctx.teacherToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.activityCount).toBe(3);
      expect(res.body.data.activityLogs).toHaveLength(4);
      expect(res.body.data.activityLogs[0].event).toBe('SESSION_STARTED');
      expect(res.body.data.activityLogs[1].event).toBe('TAB_HIDDEN');
      expect(res.body.data.activityLogs[2].event).toBe('WINDOW_BLUR');
      expect(res.body.data.activityLogs[3].event).toBe('WINDOW_FOCUS');
      expect(res.body.data.activityLogs[0].timestamp).toBeDefined();
    });
  });
});
