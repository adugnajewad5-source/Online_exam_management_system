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

let memory: MongoMemoryReplSet | undefined;
let app: Express;
let User: typeof import('../../auth/user.model').User;
let AuthSession: typeof import('../../auth/session.model').AuthSession;
let AcademicTerm: typeof import('../academicTerm.model').AcademicTerm;
let Course: typeof import('../course.model').Course;
let ClassModel: typeof import('../class.model').Class;
let EnrollmentModel: typeof import('../enrollment.model').Enrollment;
let ExamModel: typeof import('../../exams/exam.model').Exam;
let QuestionModel: typeof import('../../exams/question.model').Question;
let ExamSessionModel: typeof import('../../exams/examSession.model').ExamSession;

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
    studentFid: `FID-HIST-${String(studentCounter++).padStart(4, '0')}`,
  });
}

async function getAccessToken(email: string): Promise<string> {
  const { randomUUID } = await import('crypto');
  const user = await User.findOne({ email });
  if (!user) throw new Error(`User not found: ${email}`);

  const session = await AuthSession.create({
    userId: user._id,
    refreshTokenHash: randomUUID(),
    userAgent: 'academic-history-test-agent',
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
    process.env.JWT_SECRET || 'academic-history-secret-at-least-32-chars-long',
    { expiresIn: '15m' },
  );
}

interface AcademicHistoryTestContext {
  student1: any;
  student2: any;
  studentEmpty: any;
  teacher: any;
  publishedExam1: any;
  unpublishedExam: any;
  term2025: any;
  term2026: any;
}

async function seedAcademicHistoryTest(): Promise<AcademicHistoryTestContext> {
  const teacher = await createTeacherUser('teacher.hist@university.edu', 'Prof History');
  const student1 = await createStudentUser('student1.hist@university.edu', 'Student History Alpha');
  const student2 = await createStudentUser('student2.hist@university.edu', 'Student History Beta');
  const studentEmpty = await createStudentUser('student.empty@university.edu', 'Student Empty');

  // Term 1: Fall 2025 (Academic Year 2025/2026)
  const term2025 = await AcademicTerm.create({
    name: 'Fall 2025/2026 Semester 1',
    code: 'F25-HIST',
    startDate: new Date('2025-09-01'),
    endDate: new Date('2025-12-31'),
    isCurrent: false,
    status: AcademicStatus.ACTIVE,
  });

  // Term 2: Fall 2026 (Academic Year 2026/2027)
  const term2026 = await AcademicTerm.create({
    name: 'Fall 2026/2027 Semester 1',
    code: 'F26-HIST',
    startDate: new Date('2026-09-01'),
    endDate: new Date('2026-12-31'),
    isCurrent: true,
    status: AcademicStatus.ACTIVE,
  });

  // Course 1: Programming 1
  const course1 = await Course.create({
    code: 'CS-101-HIST',
    title: 'Intro to Programming',
    department: 'Computer Science',
    creditHours: 3,
    status: AcademicStatus.ACTIVE,
  });

  // Course 2: Data Structures
  const course2 = await Course.create({
    code: 'CS-201-HIST',
    title: 'Data Structures',
    department: 'Computer Science',
    creditHours: 4,
    status: AcademicStatus.ACTIVE,
  });

  // Class 1 in Term 2025
  const class2025 = await ClassModel.create({
    courseId: course1._id,
    termId: term2025._id,
    teacherId: teacher._id,
    sectionCode: 'SEC-25-A',
    capacity: 40,
    status: AcademicStatus.ACTIVE,
  });

  // Class 2 in Term 2026
  const class2026 = await ClassModel.create({
    courseId: course2._id,
    termId: term2026._id,
    teacherId: teacher._id,
    sectionCode: 'SEC-26-A',
    capacity: 40,
    status: AcademicStatus.ACTIVE,
  });

  // Enrollments for Student 1:
  // 1. Completed class in Term 2025
  await EnrollmentModel.create({
    studentId: student1._id,
    classId: class2025._id,
    status: EnrollmentStatus.COMPLETED,
    enrolledAt: new Date('2025-09-05'),
    completedAt: new Date('2026-01-10'),
  });

  // 2. Active enrolled class in Term 2026
  await EnrollmentModel.create({
    studentId: student1._id,
    classId: class2026._id,
    status: EnrollmentStatus.ENROLLED,
    enrolledAt: new Date('2026-09-05'),
  });

  // Exam 1: Published in Term 2025 (Class 2025)
  const publishedExam1 = await ExamModel.create({
    classId: class2025._id,
    courseId: course1._id,
    termId: term2025._id,
    teacherId: teacher._id,
    title: 'CS 101 Final Exam',
    type: ExamType.FINAL,
    durationMinutes: 120,
    totalMarks: 50,
    passingMarks: 25,
    availableFrom: new Date('2025-12-10T09:00:00Z'),
    availableTo: new Date('2025-12-10T11:00:00Z'),
    status: ExamStatus.PUBLISHED,
    showCorrectAnswers: ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED,
    shuffleQuestions: false,
    statusHistory: [
      {
        fromStatus: ExamStatus.GRADING_COMPLETE,
        toStatus: ExamStatus.PUBLISHED,
        changedBy: teacher._id,
        changedAt: new Date('2025-12-15T10:00:00Z'),
        reason: 'Final grades approved and published',
      },
    ],
  });

  const q1 = await QuestionModel.create({
    examId: publishedExam1._id,
    order: 1,
    type: QuestionType.MCQ_SINGLE,
    prompt: 'What is a variable?',
    correctAnswer: 'A storage location',
    points: 50,
    difficulty: QuestionDifficulty.EASY,
  });

  // Session for Student 1 in Published Exam 1: 45/50 (90% -> Grade A, Passed)
  const ans1 = new Map<string, any>();
  ans1.set(q1._id.toString(), {
    questionId: q1._id.toString(),
    value: 'A storage location',
    marksAwarded: 45,
    isCorrect: true,
    autoGraded: true,
    savedAt: new Date('2025-12-10T09:30:00Z'),
    version: 1,
  });

  await ExamSessionModel.create({
    examId: publishedExam1._id,
    studentId: student1._id,
    classId: class2025._id,
    status: SessionStatus.SUBMITTED,
    startedAt: new Date('2025-12-10T09:00:00Z'),
    expiresAt: new Date('2025-12-10T11:00:00Z'),
    submittedAt: new Date('2025-12-10T10:00:00Z'),
    submissionType: SubmissionType.MANUAL,
    answers: ans1,
  });

  // Exam 2: UNPUBLISHED Exam in Term 2026 (Status: GRADING_COMPLETE) - MUST NOT APPEAR
  const unpublishedExam = await ExamModel.create({
    classId: class2026._id,
    courseId: course2._id,
    termId: term2026._id,
    teacherId: teacher._id,
    title: 'CS 201 Midterm (Unpublished)',
    type: ExamType.MIDTERM,
    durationMinutes: 60,
    totalMarks: 40,
    passingMarks: 20,
    availableFrom: new Date('2026-10-10T09:00:00Z'),
    availableTo: new Date('2026-10-10T10:00:00Z'),
    status: ExamStatus.GRADING_COMPLETE,
    showCorrectAnswers: ShowCorrectAnswers.AFTER_RESULTS_PUBLISHED,
    shuffleQuestions: false,
  });

  const q2 = await QuestionModel.create({
    examId: unpublishedExam._id,
    order: 1,
    type: QuestionType.MCQ_SINGLE,
    prompt: 'Binary tree search complexity?',
    correctAnswer: 'O(log n)',
    points: 40,
    difficulty: QuestionDifficulty.MEDIUM,
  });

  const ans2 = new Map<string, any>();
  ans2.set(q2._id.toString(), {
    questionId: q2._id.toString(),
    value: 'O(log n)',
    marksAwarded: 35,
    isCorrect: true,
    autoGraded: true,
    savedAt: new Date('2026-10-10T09:40:00Z'),
    version: 1,
  });

  await ExamSessionModel.create({
    examId: unpublishedExam._id,
    studentId: student1._id,
    classId: class2026._id,
    status: SessionStatus.SUBMITTED,
    startedAt: new Date('2026-10-10T09:00:00Z'),
    expiresAt: new Date('2026-10-10T10:00:00Z'),
    submittedAt: new Date('2026-10-10T09:50:00Z'),
    submissionType: SubmissionType.MANUAL,
    answers: ans2,
  });

  return {
    student1,
    student2,
    studentEmpty,
    teacher,
    publishedExam1,
    unpublishedExam,
    term2025,
    term2026,
  };
}

describe('Stage 8 — Task 7: Student Cumulative Academic History', () => {
  let ctx: AcademicHistoryTestContext;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = 'academic-history-secret-at-least-32-chars-long';
    process.env.JWT_ACCESS_EXPIRES = '15m';
    process.env.JWT_REFRESH_EXPIRES = '7d';
    process.env.UNIVERSITY_EMAIL_DOMAIN = 'university.edu';
    process.env.INITIAL_ADMIN_EMAIL_EXCEPTION = 'adugna5@gmail.com';

    memory = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    const baseUri = memory.getUri('academic_history_test');
    process.env.MONGODB_URI = baseUri.includes('?')
      ? `${baseUri}&monitorCommands=true`
      : `${baseUri}?monitorCommands=true`;

    const database = await import('../../../config/database');
    const application = await import('../../../app');
    ({ User } = await import('../../auth/user.model'));
    ({ AuthSession } = await import('../../auth/session.model'));
    ({ AcademicTerm } = await import('../academicTerm.model'));
    ({ Course } = await import('../course.model'));
    ({ Class: ClassModel } = await import('../class.model'));
    ({ Enrollment: EnrollmentModel } = await import('../enrollment.model'));
    ({ Exam: ExamModel } = await import('../../exams/exam.model'));
    ({ Question: QuestionModel } = await import('../../exams/question.model'));
    ({ ExamSession: ExamSessionModel } = await import('../../exams/examSession.model'));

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

    ctx = await seedAcademicHistoryTest();
  }, 60000);

  afterAll(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close();
    }
    if (memory) {
      await memory.stop();
    }
  });

  describe('GET /api/exams/student/academic-history & GET /api/academic/my-history', () => {
    it('retrieves cumulative academic history grouped by academic year, term, and course for the authenticated student', async () => {
      const studentToken = await getAccessToken('student1.hist@university.edu');

      const res = await request(app)
        .get('/api/exams/student/academic-history')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const data = res.body.data;
      expect(data.studentId).toBe(ctx.student1._id.toString());
      expect(data.studentName).toBe('Student History Alpha');
      expect(data.studentEmail).toBe('student1.hist@university.edu');
      expect(data.studentFid).toContain('FID-HIST-');

      // Academic Scope counts
      expect(data.totalAcademicYears).toBe(2); // 2025/2026 and 2026/2027
      expect(data.totalTerms).toBe(2);
      expect(data.totalCoursesEnrolled).toBe(2); // CS 101 and CS 201

      // Published assessment counts
      expect(data.totalPublishedExams).toBe(1); // Only publishedExam1
      expect(data.totalPassedExams).toBe(1);
      expect(data.cumulativeAveragePercentage).toBe(90);

      // GPA policy safeguard
      expect(data.gpa.status).toBe('UNAVAILABLE');
      expect(data.gpa.value).toBeNull();
      expect(data.gpa.notice).toContain('GPA calculation is unavailable');

      // Verify Years structure
      expect(Array.isArray(data.years)).toBe(true);
      expect(data.years.length).toBe(2);

      // Year 2025/2026 should contain Term 2025 and CS 101 with published results
      const year2025 = data.years.find((y: any) => y.academicYear.includes('2025'));
      expect(year2025).toBeDefined();

      const term2025 = year2025.terms.find((t: any) => t.termCode === 'F25-HIST');
      expect(term2025).toBeDefined();

      const course101 = term2025.courses.find((c: any) => c.courseCode === 'CS-101-HIST');
      expect(course101).toBeDefined();
      expect(course101.enrollmentStatus).toBe(EnrollmentStatus.COMPLETED);
      expect(course101.publishedExams.length).toBe(1);
      expect(course101.publishedExams[0].examTitle).toBe('CS 101 Final Exam');
      expect(course101.publishedExams[0].totalScore).toBe(45);
      expect(course101.publishedExams[0].totalPossibleMarks).toBe(50);
      expect(course101.publishedExams[0].percentage).toBe(90);
      expect(course101.publishedExams[0].letterGrade).toBe('A');
      expect(course101.publishedExams[0].passed).toBe(true);

      // Course totals
      expect(course101.totalEarnedScore).toBe(45);
      expect(course101.totalPossibleScore).toBe(50);
      expect(course101.overallPercentage).toBe(90);
      expect(course101.overallLetterGrade).toBe('A');
    });

    it('strictly excludes unpublished exams (GRADING_COMPLETE) from the academic history scorecard', async () => {
      const studentToken = await getAccessToken('student1.hist@university.edu');

      const res = await request(app)
        .get('/api/exams/student/academic-history')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      const data = res.body.data;

      // Year 2026/2027 has CS 201 enrolled, but its exam is GRADING_COMPLETE, so publishedExams must be empty
      const year2026 = data.years.find((y: any) => y.academicYear.includes('2026'));
      expect(year2026).toBeDefined();

      const term2026 = year2026.terms.find((t: any) => t.termCode === 'F26-HIST');
      expect(term2026).toBeDefined();

      const course201 = term2026.courses.find((c: any) => c.courseCode === 'CS-201-HIST');
      expect(course201).toBeDefined();
      expect(course201.enrollmentStatus).toBe(EnrollmentStatus.ENROLLED);
      expect(course201.publishedExams.length).toBe(0); // Unpublished exam omitted!
      expect(course201.examsCount).toBe(0);
      expect(course201.overallPercentage).toBeNull();
      expect(course201.overallLetterGrade).toBe('N/A');

      // Response text must NOT reveal unpublished exam title or questions
      expect(res.text).not.toContain('CS 201 Midterm (Unpublished)');
      expect(res.text).not.toContain('Binary tree search complexity');
    });

    it('returns empty history safely for student with zero enrollments and zero exams', async () => {
      const emptyStudentToken = await getAccessToken('student.empty@university.edu');

      const res = await request(app)
        .get('/api/exams/student/academic-history')
        .set('Authorization', `Bearer ${emptyStudentToken}`);

      expect(res.status).toBe(200);
      const data = res.body.data;

      expect(data.totalAcademicYears).toBe(0);
      expect(data.totalTerms).toBe(0);
      expect(data.totalCoursesEnrolled).toBe(0);
      expect(data.totalPublishedExams).toBe(0);
      expect(data.totalPassedExams).toBe(0);
      expect(data.cumulativeAveragePercentage).toBeNull();
      expect(data.gpa.status).toBe('UNAVAILABLE');
      expect(data.years).toEqual([]);
    });

    it('works identically via the alias endpoint GET /api/academic/my-history', async () => {
      const studentToken = await getAccessToken('student1.hist@university.edu');

      const res = await request(app)
        .get('/api/academic/my-history')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.studentId).toBe(ctx.student1._id.toString());
      expect(res.body.data.totalAcademicYears).toBe(2);
    });

    it('strictly isolates students and does not expose Student 1 records to Student 2', async () => {
      const student2Token = await getAccessToken('student2.hist@university.edu');

      const res = await request(app)
        .get('/api/exams/student/academic-history')
        .set('Authorization', `Bearer ${student2Token}`);

      expect(res.status).toBe(200);
      const data = res.body.data;

      expect(data.studentId).toBe(ctx.student2._id.toString());
      expect(data.studentName).toBe('Student History Beta');
      expect(data.totalPublishedExams).toBe(0); // Student 2 did not sit exam 1
      expect(res.text).not.toContain('student1.hist@university.edu');
      expect(res.text).not.toContain('Student History Alpha');
    });

    it('rejects unauthenticated requests with 401 Unauthorized', async () => {
      const res = await request(app).get('/api/exams/student/academic-history');
      expect(res.status).toBe(401);
    });

    it('rejects teachers attempting to access student academic history with 403 Forbidden', async () => {
      const teacherToken = await getAccessToken('teacher.hist@university.edu');

      const res = await request(app)
        .get('/api/exams/student/academic-history')
        .set('Authorization', `Bearer ${teacherToken}`);

      expect(res.status).toBe(403);
    });
  });
});
