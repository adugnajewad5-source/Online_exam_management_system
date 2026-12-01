import type { Express } from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import {
  AcademicStatus,
  ApplicationStatus,
  AuditAction,
  EnrollmentStatus,
  ExamStatus,
  ExamType,
  NotificationType,
  QuestionType,
  SessionStatus,
  ShowCorrectAnswers,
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
let AuditLog: typeof import('../../../models/auditLog.model').AuditLog;
let Notification: typeof import('../../../models/notification.model').Notification;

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
  name = 'Prof. Teacher',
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

let studentFidCounter = 300;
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
  const baseUri = memory.getUri('admin_results_approval_test');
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
  ({ AuditLog } = await import('../../../models/auditLog.model'));
  ({ Notification } = await import('../../../models/notification.model'));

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
    AuditLog.init(),
    Notification.init(),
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
    AuditLog.deleteMany({}),
    Notification.deleteMany({}),
  ]);
});

async function createGradedExamFixture() {
  const admin = await createAdminUser();
  const teacher = await createTeacherUser();
  const student = await createStudentUser('student1@university.edu', 'Student One');

  const term = await AcademicTerm.create({
    code: 'FALL2026',
    name: 'Fall 2026',
    startDate: new Date('2026-09-01'),
    endDate: new Date('2026-12-31'),
    status: AcademicStatus.ACTIVE,
  });

  const course = await Course.create({
    code: 'CS-301',
    title: 'Operating Systems',
    department: 'Computer Science',
    credits: 4,
    status: AcademicStatus.ACTIVE,
  });

  const classSection = await ClassModel.create({
    termId: term._id,
    courseId: course._id,
    sectionCode: 'SEC-A1',
    teacherId: teacher._id,
    capacity: 35,
    status: AcademicStatus.ACTIVE,
  });

  await EnrollmentModel.create({
    studentId: student._id,
    classId: classSection._id,
    termId: term._id,
    status: EnrollmentStatus.ENROLLED,
  });

  const exam = await ExamModel.create({
    classId: classSection._id,
    courseId: course._id,
    termId: term._id,
    teacherId: teacher._id,
    title: 'OS Midterm Examination',
    type: ExamType.MIDTERM,
    durationMinutes: 60,
    totalMarks: 20,
    passingMarks: 10,
    availableFrom: new Date(Date.now() - 7200000),
    availableTo: new Date(Date.now() - 3600000),
    status: ExamStatus.GRADING_COMPLETE,
    showCorrectAnswers: ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED,
    statusHistory: [
      {
        fromStatus: ExamStatus.SCHEDULED,
        toStatus: ExamStatus.ACTIVE,
        changedBy: admin._id,
        changedAt: new Date(Date.now() - 7200000),
        reason: 'Exam scheduled activation',
      },
      {
        fromStatus: ExamStatus.ACTIVE,
        toStatus: ExamStatus.CLOSED,
        changedBy: teacher._id,
        changedAt: new Date(Date.now() - 3600000),
        reason: 'Exam time window concluded',
      },
      {
        fromStatus: ExamStatus.CLOSED,
        toStatus: ExamStatus.GRADING_COMPLETE,
        changedBy: teacher._id,
        changedAt: new Date(Date.now() - 1800000),
        reason: 'Teacher completed manual grading and submitted assessment for publication',
      },
    ],
  });

  const q1 = await QuestionModel.create({
    examId: exam._id,
    order: 1,
    type: QuestionType.MCQ_SINGLE,
    prompt: 'What is a process?',
    points: 10,
    options: [
      { id: 'opt1', text: 'A program in execution' },
      { id: 'opt2', text: 'A file on disk' },
    ],
    correctAnswer: 'opt1',
  });

  const q2 = await QuestionModel.create({
    examId: exam._id,
    order: 2,
    type: QuestionType.SHORT_ANSWER,
    prompt: 'Explain virtual memory in one sentence.',
    points: 10,
    correctAnswer: 'Memory management capability allowing execution of processes not completely in memory',
  });

  const session = await ExamSessionModel.create({
    examId: exam._id,
    studentId: student._id,
    classId: classSection._id,
    status: SessionStatus.SUBMITTED,
    startedAt: new Date(Date.now() - 6000000),
    submittedAt: new Date(Date.now() - 5000000),
    expiresAt: new Date(Date.now() + 1000000),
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
          value: 'Virtual memory allows addressing beyond physical RAM',
          marksAwarded: 8,
          autoGraded: false,
          isCorrect: true,
          isUnanswered: false,
          gradedBy: teacher._id,
          gradedAt: new Date(Date.now() - 1800000),
          feedback: 'Accurate description',
        },
      ],
    ]),
  });

  return { admin, teacher, student, term, course, classSection, exam, q1, q2, session };
}

describe('Stage 8 — Task 2: Dedicated Admin Results Approval Queue', () => {
  describe('Results Oversight Queue (GET /api/exams/admin/oversight?status=grading_complete)', () => {
    it('retrieves only examinations with status GRADING_COMPLETE for authenticated administrators', async () => {
      const fx = await createGradedExamFixture();
      const adminToken = await getAccessToken(fx.admin.email);

      // Create a second exam in ACTIVE status that should NOT appear in results approval queue
      await ExamModel.create({
        classId: fx.classSection._id,
        courseId: fx.course._id,
        termId: fx.term._id,
        teacherId: fx.teacher._id,
        title: 'Active Quiz (Not Ready)',
        type: ExamType.QUIZ,
        durationMinutes: 30,
        totalMarks: 10,
        passingMarks: 5,
        availableFrom: new Date(),
        availableTo: new Date(Date.now() + 3600000),
        status: ExamStatus.ACTIVE,
      });

      const res = await request(app)
        .get('/api/exams/admin/oversight?status=grading_complete')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.items).toHaveLength(1);

      const item = res.body.data.items[0];
      expect(item.id).toBe(fx.exam._id.toString());
      expect(item.title).toBe('OS Midterm Examination');
      expect(item.status).toBe(ExamStatus.GRADING_COMPLETE);
      expect(item.course.code).toBe('CS-301');
      expect(item.class.sectionCode).toBe('SEC-A1');
      expect(item.teacher.email).toBe(fx.teacher.email);
      expect(item.term.name).toBe('Fall 2026');
      expect(item.sessionStats.totalSessions).toBe(1);
      expect(item.sessionStats.submittedSessions).toBe(1);
      expect(item.sessionStats.gradedSessions).toBe(1);
    });

    it('rejects unauthenticated requests and non-admin roles with 401 and 403', async () => {
      const fx = await createGradedExamFixture();
      const teacherToken = await getAccessToken(fx.teacher.email);
      const studentToken = await getAccessToken(fx.student.email);

      // Unauthenticated
      const unauthRes = await request(app).get('/api/exams/admin/oversight?status=grading_complete');
      expect(unauthRes.status).toBe(401);

      // Teacher (Forbidden)
      const teacherRes = await request(app)
        .get('/api/exams/admin/oversight?status=grading_complete')
        .set('Authorization', `Bearer ${teacherToken}`);
      expect(teacherRes.status).toBe(403);

      // Student (Forbidden)
      const studentRes = await request(app)
        .get('/api/exams/admin/oversight?status=grading_complete')
        .set('Authorization', `Bearer ${studentToken}`);
      expect(studentRes.status).toBe(403);
    });
  });

  describe('Results Publication & Concurrency Safety (PATCH /api/exams/:id/status)', () => {
    it('approves and publishes results with OCC atomic match, auditing, and notifications', async () => {
      const fx = await createGradedExamFixture();
      const adminToken = await getAccessToken(fx.admin.email);

      const publishRes = await request(app)
        .patch(`/api/exams/${fx.exam._id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          status: ExamStatus.PUBLISHED,
          expectedCurrentStatus: ExamStatus.GRADING_COMPLETE,
          reason: 'Administrative results approval and official publication to student cohort',
        });

      expect(publishRes.status).toBe(200);
      expect(publishRes.body.success).toBe(true);
      expect(publishRes.body.data.status).toBe(ExamStatus.PUBLISHED);

      // Verify database state
      const updatedExam = await ExamModel.findById(fx.exam._id);
      expect(updatedExam!.status).toBe(ExamStatus.PUBLISHED);
      const lastHistory = updatedExam!.statusHistory![updatedExam!.statusHistory!.length - 1]!;
      expect(lastHistory.fromStatus).toBe(ExamStatus.GRADING_COMPLETE);
      expect(lastHistory.toStatus).toBe(ExamStatus.PUBLISHED);
      expect(lastHistory.changedBy.toString()).toBe(fx.admin._id.toString());
      expect(lastHistory.reason).toBe(
        'Administrative results approval and official publication to student cohort',
      );

      // Verify audit logs: EXAM_RESULTS_PUBLISHED and EXAM_STATUS_CHANGED
      const auditLogs = await AuditLog.find({
        'target.id': fx.exam._id.toString(),
      });
      const publishedAudit = auditLogs.find(
        (log) => log.action === AuditAction.EXAM_RESULTS_PUBLISHED,
      );
      expect(publishedAudit).toBeDefined();
      expect(publishedAudit!.actor.id).toBe(fx.admin._id.toString());

      const statusChangedAudit = auditLogs.find(
        (log) => log.action === AuditAction.EXAM_STATUS_CHANGED,
      );
      expect(statusChangedAudit).toBeDefined();

      // Verify notifications: Student received EXAM_RESULTS_PUBLISHED and Teacher received FACULTY_RESULTS_PUBLISHED
      const studentNotif = await Notification.findOne({
        recipientId: fx.student._id,
        type: NotificationType.EXAM_RESULTS_PUBLISHED,
      });
      expect(studentNotif).toBeDefined();
      expect(studentNotif!.title).toBe('Exam Results Published');

      const teacherNotif = await Notification.findOne({
        recipientId: fx.teacher._id,
        type: NotificationType.FACULTY_RESULTS_PUBLISHED,
      });
      expect(teacherNotif).toBeDefined();
      expect(teacherNotif!.title).toBe('Results Published');
    });

    it('enforces OCC and prevents concurrent double publication with 409 Conflict', async () => {
      const fx = await createGradedExamFixture();
      const adminToken = await getAccessToken(fx.admin.email);

      // First publication succeeds
      const firstRes = await request(app)
        .patch(`/api/exams/${fx.exam._id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          status: ExamStatus.PUBLISHED,
          expectedCurrentStatus: ExamStatus.GRADING_COMPLETE,
          reason: 'First admin approving publication',
        });
      expect(firstRes.status).toBe(200);

      // Second publication attempt fails OCC check because status is now PUBLISHED, not GRADING_COMPLETE
      const secondRes = await request(app)
        .patch(`/api/exams/${fx.exam._id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          status: ExamStatus.PUBLISHED,
          expectedCurrentStatus: ExamStatus.GRADING_COMPLETE,
          reason: 'Second admin attempting concurrent publication',
        });

      expect(secondRes.status).toBe(409);
      const errMsg = secondRes.body.error?.message || secondRes.body.message;
      expect(errMsg).toContain(
        "Examination status was changed concurrently to 'published'",
      );
    });

    it('rejects publication when expectedCurrentStatus does not match', async () => {
      const fx = await createGradedExamFixture();
      const adminToken = await getAccessToken(fx.admin.email);

      const invalidExpectedRes = await request(app)
        .patch(`/api/exams/${fx.exam._id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          status: ExamStatus.PUBLISHED,
          expectedCurrentStatus: ExamStatus.CLOSED,
          reason: 'Attempting publish with invalid expected status',
        });

      expect(invalidExpectedRes.status).toBe(409);
    });

    it('rejects publication when reason is shorter than 10 characters', async () => {
      const fx = await createGradedExamFixture();
      const adminToken = await getAccessToken(fx.admin.email);

      const shortReasonRes = await request(app)
        .patch(`/api/exams/${fx.exam._id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          status: ExamStatus.PUBLISHED,
          expectedCurrentStatus: ExamStatus.GRADING_COMPLETE,
          reason: 'Too short',
        });

      expect(shortReasonRes.status).toBe(422);
    });
  });

  describe('Student Result Isolation (Unpublished vs Published)', () => {
    it('withholds results from students while exam is in GRADING_COMPLETE status', async () => {
      const fx = await createGradedExamFixture();
      const studentToken = await getAccessToken(fx.student.email);

      // Student calls /my-results while exam is GRADING_COMPLETE -> empty
      const myResultsRes = await request(app)
        .get('/api/exams/student/my-results')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(myResultsRes.status).toBe(200);
      expect(myResultsRes.body.data.items).toHaveLength(0);

      // Student calls /:id/my-result while exam is GRADING_COMPLETE -> 403 Forbidden
      const singleResultRes = await request(app)
        .get(`/api/exams/${fx.exam._id}/my-result`)
        .set('Authorization', `Bearer ${studentToken}`);

      expect(singleResultRes.status).toBe(403);
      const singleErrMsg = singleResultRes.body.error?.message || singleResultRes.body.message;
      expect(singleErrMsg).toBe(
        'Official results have not been published for this examination',
      );
    });

    it('allows student result access immediately after admin approval and publication', async () => {
      const fx = await createGradedExamFixture();
      const adminToken = await getAccessToken(fx.admin.email);
      const studentToken = await getAccessToken(fx.student.email);

      // 1. Admin approves results
      await request(app)
        .patch(`/api/exams/${fx.exam._id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          status: ExamStatus.PUBLISHED,
          expectedCurrentStatus: ExamStatus.GRADING_COMPLETE,
          reason: 'Official publication after faculty verification',
        });

      // 2. Student calls /my-results -> result is now returned
      const myResultsRes = await request(app)
        .get('/api/exams/student/my-results')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(myResultsRes.status).toBe(200);
      expect(myResultsRes.body.data.items).toHaveLength(1);
      const studentResult = myResultsRes.body.data.items[0];
      expect(studentResult.examTitle).toBe('OS Midterm Examination');
      expect(studentResult.totalScore).toBe(18); // 10 (q1) + 8 (q2)
      expect(studentResult.totalPossibleMarks).toBe(20);
      expect(studentResult.passed).toBe(true);

      // 3. Student calls /:id/my-result -> 200 OK with full question-level answers and feedback
      const singleResultRes = await request(app)
        .get(`/api/exams/${fx.exam._id}/my-result`)
        .set('Authorization', `Bearer ${studentToken}`);

      expect(singleResultRes.status).toBe(200);
      expect(singleResultRes.body.data.totalScore).toBe(18);
    });
  });
});
