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
import { sanitizeCsvField, buildExamGradebookCsv } from '../csvUtils';
import { generateResultSlipPdf, calculateLetterGrade } from '../pdfGenerator';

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
    name: 'Admin Director',
    email,
    passwordHash: await bcrypt.hash(password, 4),
    role: UserRole.ADMIN,
    status: UserStatus.ACTIVE,
  });
}

async function createTeacherUser(
  email = 'teacher@university.edu',
  name = 'Prof. Turing',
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
  const baseUri = memory.getUri('export_grades_and_slip_test');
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
  const teacher = await createTeacherUser('teacher1@university.edu', 'Prof. Alice');
  const otherTeacher = await createTeacherUser('teacher2@university.edu', 'Prof. Bob');
  const student1 = await createStudentUser('student1@university.edu', 'Charlie Student');
  const student2 = await createStudentUser('student2@university.edu', 'Dana Student');

  const term = await AcademicTerm.create({
    code: 'FALL2026',
    name: 'Fall 2026',
    startDate: new Date('2026-09-01'),
    endDate: new Date('2026-12-31'),
    status: AcademicStatus.ACTIVE,
  });

  const course = await Course.create({
    code: 'CS-501',
    title: 'Cloud Computing Systems',
    department: 'Computer Science',
    credits: 3,
    status: AcademicStatus.ACTIVE,
  });

  const classSection = await ClassModel.create({
    termId: term._id,
    courseId: course._id,
    sectionCode: 'SEC-01',
    teacherId: teacher._id,
    capacity: 30,
    status: AcademicStatus.ACTIVE,
  });

  await EnrollmentModel.create({
    studentId: student1._id,
    classId: classSection._id,
    termId: term._id,
    status: EnrollmentStatus.ENROLLED,
  });

  const exam = await ExamModel.create({
    classId: classSection._id,
    courseId: course._id,
    termId: term._id,
    teacherId: teacher._id,
    title: 'Cloud Midterm Examination',
    type: ExamType.MIDTERM,
    durationMinutes: 60,
    totalMarks: 20,
    passingMarks: 10,
    availableFrom: new Date(Date.now() - 7200000),
    availableTo: new Date(Date.now() - 3600000),
    status: ExamStatus.PUBLISHED,
    showCorrectAnswers: ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED,
    statusHistory: [
      {
        fromStatus: ExamStatus.CLOSED,
        toStatus: ExamStatus.GRADING_COMPLETE,
        changedBy: teacher._id,
        changedAt: new Date(Date.now() - 1800000),
        reason: 'Teacher finished grading',
      },
      {
        fromStatus: ExamStatus.GRADING_COMPLETE,
        toStatus: ExamStatus.PUBLISHED,
        changedBy: admin._id,
        changedAt: new Date(Date.now() - 900000),
        reason: 'Official publication by administration',
      },
    ],
  });

  const q1 = await QuestionModel.create({
    examId: exam._id,
    order: 1,
    type: QuestionType.MCQ_SINGLE,
    prompt: 'What is elasticity in cloud computing?',
    points: 10,
    options: [
      { id: 'opt1', text: 'Dynamic resource adaptation' },
      { id: 'opt2', text: 'Fixed capacity' },
    ],
    correctAnswer: 'opt1',
  });

  const q2 = await QuestionModel.create({
    examId: exam._id,
    order: 2,
    type: QuestionType.SHORT_ANSWER,
    prompt: 'Define multi-tenancy.',
    points: 10,
    correctAnswer: 'Sharing of computing resources among multiple customers',
  });

  const session1 = await ExamSessionModel.create({
    examId: exam._id,
    studentId: student1._id,
    classId: classSection._id,
    status: SessionStatus.SUBMITTED,
    startedAt: new Date(Date.now() - 6000000),
    submittedAt: new Date(Date.now() - 5000000),
    expiresAt: new Date(Date.now() + 1000000),
    submissionType: SubmissionType.MANUAL,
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
          value: 'Resource sharing across multiple tenants',
          marksAwarded: 9,
          autoGraded: false,
          isCorrect: true,
          isUnanswered: false,
          gradedBy: teacher._id,
          gradedAt: new Date(Date.now() - 1800000),
          feedback: 'Well explained',
        },
      ],
    ]),
  });

  return {
    admin,
    teacher,
    otherTeacher,
    student1,
    student2,
    term,
    course,
    classSection,
    exam,
    q1,
    q2,
    session1,
  };
}

describe('Stage 8 — Task 3: Gradebook and Examination Results Export', () => {
  describe('CSV Sanitization & Formula Injection Defense Unit Tests', () => {
    it('prepends single quote to values starting with formula trigger characters (=, +, -, @, \\t, \\r)', () => {
      expect(sanitizeCsvField('=SUM(A1:A10)')).toBe("'=SUM(A1:A10)");
      expect(sanitizeCsvField('+12345')).toBe("'+12345");
      expect(sanitizeCsvField('-100')).toBe("'-100");
      expect(sanitizeCsvField('@malicious')).toBe("'@malicious");
      expect(sanitizeCsvField('\tCMD')).toBe("'\tCMD");
      expect(sanitizeCsvField('\rPAYLOAD')).toBe(`"'\rPAYLOAD"`);
      expect(sanitizeCsvField('=SUM(A1, B1)')).toBe(`"'=SUM(A1, B1)"`);
    });

    it('escapes internal quotes and wraps values with commas in quotes', () => {
      expect(sanitizeCsvField('Doe, John')).toBe('"Doe, John"');
      expect(sanitizeCsvField('He said "Hello"')).toBe('"He said ""Hello"""');
      expect(sanitizeCsvField('Line 1\nLine 2')).toBe('"Line 1\nLine 2"');
    });

    it('safely handles null and undefined values', () => {
      expect(sanitizeCsvField(null)).toBe('');
      expect(sanitizeCsvField(undefined)).toBe('');
      expect(sanitizeCsvField('')).toBe('');
    });

    it('builds CSV header and rows accurately with correct column ordering', () => {
      const csv = buildExamGradebookCsv([
        {
          studentName: 'Alice Smith',
          studentFid: 'FID-1001',
          studentEmail: 'alice@university.edu',
          submissionType: 'MANUAL',
          totalMarks: 19,
          totalPossibleMarks: 20,
          percentage: 95.0,
          passed: true,
          status: 'submitted',
        },
      ]);

      const lines = csv.split('\r\n');
      expect(lines).toHaveLength(2);
      expect(lines[0]).toBe(
        'Student Name,FID,University Email,Submission Type,Total Marks,Percentage,Letter Grade,Status',
      );
      expect(lines[1]).toBe(
        'Alice Smith,FID-1001,alice@university.edu,MANUAL,19 / 20,95.00%,A,PASSED',
      );
    });
  });

  describe('Standard Letter Grade Mapping Unit Tests', () => {
    it('maps percentages to standard academic letter grades', () => {
      expect(calculateLetterGrade(95)).toBe('A');
      expect(calculateLetterGrade(90)).toBe('A');
      expect(calculateLetterGrade(89.9)).toBe('B');
      expect(calculateLetterGrade(80)).toBe('B');
      expect(calculateLetterGrade(75)).toBe('C');
      expect(calculateLetterGrade(65)).toBe('D');
      expect(calculateLetterGrade(59.9)).toBe('F');
      expect(calculateLetterGrade(0)).toBe('F');
      expect(calculateLetterGrade(null)).toBe('N/A');
      expect(calculateLetterGrade(undefined)).toBe('N/A');
    });
  });

  describe('Teacher and Admin CSV Export (GET /api/exams/:id/export-grades)', () => {
    it('allows authorized teacher to export gradebook CSV for their assigned exam', async () => {
      const fx = await createStandardAcademicFixture();
      const teacherToken = await getAccessToken(fx.teacher.email);

      const res = await request(app)
        .get(`/api/exams/${fx.exam._id}/export-grades?format=csv`)
        .set('Authorization', `Bearer ${teacherToken}`);

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('text/csv');
      expect(res.headers['content-disposition']).toContain('attachment; filename=');
      expect(res.headers['content-disposition']).toContain('.csv');

      const lines = res.text.split('\r\n');
      expect(lines[0]).toBe(
        'Student Name,FID,University Email,Submission Type,Total Marks,Percentage,Letter Grade,Status',
      );
      expect(lines[1]).toContain('Charlie Student');
      expect(lines[1]).toContain('student1@university.edu');
      expect(lines[1]).toContain('19 / 20');
      expect(lines[1]).toContain('95.00%');
      expect(lines[1]).toContain('A');
      expect(lines[1]).toContain('PASSED');
    });

    it('allows administrator to export gradebook CSV for any exam', async () => {
      const fx = await createStandardAcademicFixture();
      const adminToken = await getAccessToken(fx.admin.email);

      const res = await request(app)
        .get(`/api/exams/${fx.exam._id}/export-grades?format=csv`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('text/csv');
      expect(res.text).toContain('Charlie Student');
    });

    it('rejects unauthorized teacher from exporting another teacher exam with 403 Forbidden', async () => {
      const fx = await createStandardAcademicFixture();
      const otherTeacherToken = await getAccessToken(fx.otherTeacher.email);

      const res = await request(app)
        .get(`/api/exams/${fx.exam._id}/export-grades?format=csv`)
        .set('Authorization', `Bearer ${otherTeacherToken}`);

      expect(res.status).toBe(403);
      const errMsg = res.body.error?.message || res.body.message;
      expect(errMsg).toContain('not authorized to export grades');
    });

    it('rejects student requests with 403 Forbidden and unauthenticated requests with 401', async () => {
      const fx = await createStandardAcademicFixture();
      const studentToken = await getAccessToken(fx.student1.email);

      // Student attempt -> 403
      const studentRes = await request(app)
        .get(`/api/exams/${fx.exam._id}/export-grades?format=csv`)
        .set('Authorization', `Bearer ${studentToken}`);
      expect(studentRes.status).toBe(403);

      // Unauthenticated -> 401
      const unauthRes = await request(app).get(`/api/exams/${fx.exam._id}/export-grades?format=csv`);
      expect(unauthRes.status).toBe(401);
    });

    it('rejects export if grading has not been finalized (e.g. status is ACTIVE or CLOSED)', async () => {
      const fx = await createStandardAcademicFixture();
      const adminToken = await getAccessToken(fx.admin.email);

      // Create an unfinalized exam in CLOSED status
      const closedExam = await ExamModel.create({
        classId: fx.classSection._id,
        courseId: fx.course._id,
        termId: fx.term._id,
        teacherId: fx.teacher._id,
        title: 'Closed Exam (Grading Pending)',
        type: ExamType.QUIZ,
        durationMinutes: 30,
        totalMarks: 10,
        passingMarks: 5,
        availableFrom: new Date(Date.now() - 7200000),
        availableTo: new Date(Date.now() - 3600000),
        status: ExamStatus.CLOSED,
      });

      const res = await request(app)
        .get(`/api/exams/${closedExam._id}/export-grades?format=csv`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(409);
      const errMsg = res.body.error?.message || res.body.message;
      expect(errMsg).toContain('grading has not been finalized');
    });
  });

  describe('Student Official Result Slip PDF (GET /api/exams/:id/result-slip)', () => {
    it('generates a valid, standards-compliant PDF buffer for authorized student on published exam', async () => {
      const fx = await createStandardAcademicFixture();
      const studentToken = await getAccessToken(fx.student1.email);

      const res = await request(app)
        .get(`/api/exams/${fx.exam._id}/result-slip?format=pdf`)
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('application/pdf');
      expect(res.headers['content-disposition']).toContain('attachment; filename=');
      expect(res.headers['content-disposition']).toContain('.pdf');

      // Verify PDF binary structure
      const pdfBuffer = res.body as Buffer;
      expect(Buffer.isBuffer(pdfBuffer)).toBe(true);
      const pdfText = pdfBuffer.toString('utf8');
      expect(pdfText.startsWith('%PDF-1.4')).toBe(true);
      expect(pdfText.includes('ONLINE EXAMINATION MANAGEMENT SYSTEM')).toBe(true);
      expect(pdfText.includes('Official Student Examination Result Slip')).toBe(true);
      expect(pdfText.includes('Charlie Student')).toBe(true);
      expect(pdfText.includes('CS-501')).toBe(true);
      expect(pdfText.includes('Cloud Midterm Examination')).toBe(true);
      expect(pdfText.includes('%%EOF')).toBe(true);
    });

    it('withholds result slip with 403 Forbidden if examination is not officially published', async () => {
      const fx = await createStandardAcademicFixture();
      const studentToken = await getAccessToken(fx.student1.email);

      // Revert exam status to GRADING_COMPLETE
      await ExamModel.findByIdAndUpdate(fx.exam._id, { status: ExamStatus.GRADING_COMPLETE });

      const res = await request(app)
        .get(`/api/exams/${fx.exam._id}/result-slip`)
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(403);
      const errMsg = res.body.error?.message || res.body.message;
      expect(errMsg).toBe('Official results have not been published for this examination');
    });

    it('rejects student with 404 Not Found if they never sat for the examination', async () => {
      const fx = await createStandardAcademicFixture();
      const otherStudentToken = await getAccessToken(fx.student2.email);

      const res = await request(app)
        .get(`/api/exams/${fx.exam._id}/result-slip`)
        .set('Authorization', `Bearer ${otherStudentToken}`);

      expect(res.status).toBe(404);
      const errMsg = res.body.error?.message || res.body.message;
      expect(errMsg).toContain('No examination submission found');
    });

    it('rejects teacher and admin requests with 403 Forbidden (student-only document)', async () => {
      const fx = await createStandardAcademicFixture();
      const teacherToken = await getAccessToken(fx.teacher.email);
      const adminToken = await getAccessToken(fx.admin.email);

      const teacherRes = await request(app)
        .get(`/api/exams/${fx.exam._id}/result-slip`)
        .set('Authorization', `Bearer ${teacherToken}`);
      expect(teacherRes.status).toBe(403);

      const adminRes = await request(app)
        .get(`/api/exams/${fx.exam._id}/result-slip`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(adminRes.status).toBe(403);
    });
  });
});
