import type { Express } from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import {
  AcademicStatus,
  ApplicationStatus,
  QuestionDifficulty,
  QuestionType,
  UserRole,
  UserStatus,
} from '@exam-system/shared';
import {
  parseCsvRows,
  parseCsvQuestions,
  parseJsonQuestions,
  buildQuestionBankCsv,
  buildQuestionBankJson,
  getQuestionBankCsvTemplate,
  getQuestionBankJsonTemplate,
} from '../questionBankFileService';

let memory: MongoMemoryReplSet | undefined;
let app: Express;
let User: typeof import('../../auth/user.model').User;
let AuthSession: typeof import('../../auth/session.model').AuthSession;
let AcademicTerm: typeof import('../../academic/academicTerm.model').AcademicTerm;
let Course: typeof import('../../academic/course.model').Course;
let ClassModel: typeof import('../../academic/class.model').Class;
let QuestionBankItem: typeof import('../questionBank.model').QuestionBankItem;

async function createAdminUser(email = 'admin-export@univ.edu') {
  const bcrypt = await import('bcryptjs');
  return User.create({
    name: 'Admin Supervisor',
    email,
    passwordHash: await bcrypt.hash('Password123!@#', 4),
    role: UserRole.ADMIN,
    status: UserStatus.ACTIVE,
  });
}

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

async function createStudentUser(email = 'student-export@univ.edu') {
  const bcrypt = await import('bcryptjs');
  return User.create({
    name: 'Student Examinee',
    email,
    passwordHash: await bcrypt.hash('Password123!@#', 4),
    role: UserRole.STUDENT,
    status: UserStatus.ACTIVE,
    applicationStatus: ApplicationStatus.APPROVED,
    studentFid: `FID-${Date.now().toString().slice(-6)}`,
  });
}

async function getAccessToken(email: string): Promise<string> {
  const { randomUUID } = await import('crypto');
  const user = await User.findOne({ email });
  if (!user) {
    throw new Error(`User not found: ${email}`);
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
    process.env.JWT_SECRET || 'question-bank-import-export-secret',
    { expiresIn: '15m' },
  );
}

interface TestContext {
  adminToken: string;
  teacher1Token: string;
  teacher1Id: string;
  teacher2Token: string;
  teacher2Id: string;
  studentToken: string;
  course1Id: string;
  course2Id: string;
}

async function setupContext(): Promise<TestContext> {
  const admin = await createAdminUser('admin-ie@univ.edu');
  const teacher1 = await createTeacherUser('teacher1-ie@univ.edu', 'Prof. John von Neumann');
  const teacher2 = await createTeacherUser('teacher2-ie@univ.edu', 'Prof. Claude Shannon');
  const student = await createStudentUser('student-ie@univ.edu');

  const adminToken = await getAccessToken(admin.email);
  const teacher1Token = await getAccessToken(teacher1.email);
  const teacher2Token = await getAccessToken(teacher2.email);
  const studentToken = await getAccessToken(student.email);

  const term = await AcademicTerm.create({
    code: 'TERM-2026-SP',
    name: 'Spring 2026',
    startDate: new Date('2026-01-15'),
    endDate: new Date('2026-05-30'),
    status: AcademicStatus.ACTIVE,
    isCurrent: true,
  });

  const course1 = await Course.create({
    code: 'CS201',
    title: 'Data Structures and Algorithms',
    department: 'Computer Science',
    creditHours: 4,
    status: AcademicStatus.ACTIVE,
  });

  const course2 = await Course.create({
    code: 'EE101',
    title: 'Circuit Analysis',
    department: 'Electrical Engineering',
    creditHours: 3,
    status: AcademicStatus.ACTIVE,
  });

  // Assign teacher1 to course1
  await ClassModel.create({
    courseId: course1._id,
    termId: term._id,
    sectionCode: 'SEC-A',
    teacherId: teacher1._id,
    capacity: 40,
    status: AcademicStatus.ACTIVE,
  });

  // Assign teacher2 to course2
  await ClassModel.create({
    courseId: course2._id,
    termId: term._id,
    sectionCode: 'SEC-B',
    teacherId: teacher2._id,
    capacity: 35,
    status: AcademicStatus.ACTIVE,
  });

  return {
    adminToken,
    teacher1Token,
    teacher1Id: teacher1._id.toString(),
    teacher2Token,
    teacher2Id: teacher2._id.toString(),
    studentToken,
    course1Id: course1._id.toString(),
    course2Id: course2._id.toString(),
  };
}

describe('Stage 8 — Task 4: External Question Bank CSV/JSON Import and Export', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = 'question-bank-import-export-secret';
    process.env.JWT_ACCESS_EXPIRES = '15m';
    process.env.JWT_REFRESH_EXPIRES = '7d';

    memory = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    process.env.MONGODB_URI = memory.getUri('question_bank_import_export_test');

    const database = await import('../../../config/database');
    const application = await import('../../../app');
    ({ User } = await import('../../auth/user.model'));
    ({ AuthSession } = await import('../../auth/session.model'));
    ({ AcademicTerm } = await import('../../academic/academicTerm.model'));
    ({ Course } = await import('../../academic/course.model'));
    ({ Class: ClassModel } = await import('../../academic/class.model'));
    ({ QuestionBankItem } = await import('../questionBank.model'));

    app = application.default;
    await database.connectDatabase(process.env.MONGODB_URI);
    await Promise.all([
      User.init(),
      AuthSession.init(),
      AcademicTerm.init(),
      Course.init(),
      ClassModel.init(),
      QuestionBankItem.init(),
    ]);

    ctx = await setupContext();
  }, 60000);

  afterAll(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close();
    }
    if (memory) {
      await memory.stop();
    }
  }, 30000);

  // ── 1. Unit Tests: CSV & JSON Parsers and Sanitizers ─────────────────────────

  describe('RFC 4180 CSV Tokenizer & Parsing Unit Tests', () => {
    it('handles commas, quotes, and newlines correctly within quoted fields', () => {
      const csv = 'Type,Prompt,Answer\nMCQ_SINGLE,"What is ""OOP"", exactly?",A\nESSAY,"Line 1\nLine 2",Rubric';
      const rows = parseCsvRows(csv);
      expect(rows).toHaveLength(3);
      expect(rows[1]![1]).toBe('What is "OOP", exactly?');
      expect(rows[2]![1]).toBe('Line 1\nLine 2');
    });

    it('correctly parses questions from CSV format with options and types', () => {
      const csv = [
        'Type,Prompt,Options,Correct Answer,Explanation,Points,Difficulty,Tags',
        'MCQ_SINGLE,"What is 2+2?","A: 3 | B: 4 | C: 5",B,"Basic arithmetic",1,easy,"math, basic"',
        'TRUE_FALSE,"Water boils at 100C at sea level.",,true,"Thermodynamics",1.5,easy,"science"',
      ].join('\n');

      const { items, errors } = parseCsvQuestions(csv);
      expect(errors).toHaveLength(0);
      expect(items).toHaveLength(2);
      expect(items[0]!.rawType).toBe('MCQ_SINGLE');
      expect(items[0]!.rawPrompt).toBe('What is 2+2?');
      expect(items[0]!.rawCorrectAnswer).toBe('B');
      expect(items[1]!.rawType).toBe('TRUE_FALSE');
      expect(items[1]!.rawCorrectAnswer).toBe('true');
    });

    it('parses column-based options (Option A, Option B) accurately', () => {
      const csv = [
        'Type,Prompt,Option A,Option B,Option C,Correct Answer',
        'MCQ_SINGLE,"Select the smallest prime number.",0,1,2,C',
      ].join('\n');

      const { items, errors } = parseCsvQuestions(csv);
      expect(errors).toHaveLength(0);
      expect(items).toHaveLength(1);
      expect(items[0]!.rawOptionColumns?.['A']).toBe('0');
      expect(items[0]!.rawOptionColumns?.['B']).toBe('1');
      expect(items[0]!.rawOptionColumns?.['C']).toBe('2');
    });
  });

  describe('JSON Parser Unit Tests', () => {
    it('parses JSON array of questions accurately', () => {
      const json = JSON.stringify([
        {
          type: 'MCQ_SINGLE',
          prompt: 'What is the speed of light?',
          options: [
            { id: 'A', text: '300,000 km/s' },
            { id: 'B', text: '150,000 km/s' },
          ],
          correctAnswer: 'A',
          defaultPoints: 2,
        },
      ]);

      const { items, errors } = parseJsonQuestions(json);
      expect(errors).toHaveLength(0);
      expect(items).toHaveLength(1);
      expect(items[0]!.rawType).toBe('MCQ_SINGLE');
      expect(items[0]!.rawPrompt).toBe('What is the speed of light?');
    });

    it('parses JSON object with questions array wrapper', () => {
      const json = JSON.stringify({
        questions: [
          {
            type: 'SHORT_ANSWER',
            prompt: 'Name the author of The Art of Computer Programming.',
            correctAnswer: 'Donald Knuth',
          },
        ],
      });

      const { items, errors } = parseJsonQuestions(json);
      expect(errors).toHaveLength(0);
      expect(items).toHaveLength(1);
      expect(items[0]!.rawCorrectAnswer).toBe('Donald Knuth');
    });
  });

  describe('CSV Formula Injection Defense (CWE-1236)', () => {
    it('prepends single quote to values starting with =, +, -, @, \\t, \\r in CSV export', () => {
      const items = [
        {
          type: QuestionType.SHORT_ANSWER,
          prompt: '=cmd|"/c calc"!A0',
          correctAnswer: '+12345',
          explanation: '@SUM(A1:A10)',
          defaultPoints: 1,
          difficulty: QuestionDifficulty.EASY,
          tags: ['-tag1', 'safe'],
        },
      ];

      const csv = buildQuestionBankCsv(items);
      const lines = csv.split('\r\n');
      expect(lines).toHaveLength(2);
      const row = lines[1]!;
      // Prompt should start with '=
      expect(row).toContain("'=cmd");
      // Answer should start with '+
      expect(row).toContain("'+12345");
      // Explanation should start with '@
      expect(row).toContain("'@SUM(A1:A10)");
    });
  });

  // ── 2. Downloadable Templates ────────────────────────────────────────────────

  describe('Template Download Endpoints', () => {
    it('GET /api/question-bank/templates/csv returns valid CSV template', async () => {
      const res = await request(app)
        .get('/api/question-bank/templates/csv')
        .set('Authorization', `Bearer ${ctx.teacher1Token}`);

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('text/csv');
      expect(res.headers['content-disposition']).toContain('attachment; filename="question-bank-template.csv"');
      expect(res.text).toContain('MCQ_SINGLE');
      expect(res.text).toContain('TRUE_FALSE');
      expect(res.text).toContain('SHORT_ANSWER');
      expect(res.text).toContain('ESSAY');
    });

    it('GET /api/question-bank/templates/json returns valid JSON template', async () => {
      const res = await request(app)
        .get('/api/question-bank/templates/json')
        .set('Authorization', `Bearer ${ctx.teacher1Token}`);

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('application/json');
      expect(res.headers['content-disposition']).toContain('attachment; filename="question-bank-template.json"');
      const parsed = JSON.parse(res.text);
      expect(Array.isArray(parsed)).toBe(true);
      expect(parsed.length).toBeGreaterThanOrEqual(4);
    });
  });

  // ── 3. Import Preview Endpoint (Zero DB Mutation) ─────────────────────────────

  describe('POST /api/question-bank/import/preview', () => {
    it('previews a valid CSV file without writing to the database', async () => {
      const initialCount = await QuestionBankItem.countDocuments();

      const validCsv = [
        'Type,Prompt,Options,Correct Answer,Explanation,Points,Difficulty,Tags',
        'MCQ_SINGLE,"What is Big-O of binary search?","A: O(1) | B: O(log n) | C: O(n)",B,"Binary search halves search space",2,medium,"algorithms"',
        'TRUE_FALSE,"A graph without cycles is called a tree.",,true,"Graph theory definition",1,easy,"graph"',
      ].join('\n');

      const res = await request(app)
        .post('/api/question-bank/import/preview')
        .set('Authorization', `Bearer ${ctx.teacher1Token}`)
        .send({
          courseId: ctx.course1Id,
          format: 'csv',
          content: validCsv,
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.totalCount).toBe(2);
      expect(res.body.data.validCount).toBe(2);
      expect(res.body.data.duplicateCount).toBe(0);
      expect(res.body.data.invalidCount).toBe(0);

      // Verify zero database mutation
      const finalCount = await QuestionBankItem.countDocuments();
      expect(finalCount).toBe(initialCount);
    });

    it('previews a valid JSON file without writing to the database', async () => {
      const initialCount = await QuestionBankItem.countDocuments();

      const validJson = JSON.stringify([
        {
          type: QuestionType.SHORT_ANSWER,
          prompt: 'What keyword defines an immutable variable in Rust?',
          correctAnswer: 'let',
          defaultPoints: 1.5,
          difficulty: 'medium',
          tags: ['rust', 'programming'],
        },
      ]);

      const res = await request(app)
        .post('/api/question-bank/import/preview')
        .set('Authorization', `Bearer ${ctx.teacher1Token}`)
        .send({
          courseId: ctx.course1Id,
          format: 'json',
          content: validJson,
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.validCount).toBe(1);

      const finalCount = await QuestionBankItem.countDocuments();
      expect(finalCount).toBe(initialCount);
    });

    it('reports invalid rows with exact row numbers and understandable error messages', async () => {
      const invalidCsv = [
        'Type,Prompt,Options,Correct Answer,Points',
        'MCQ_SINGLE,"Invalid MCQ with only 1 option","A: Single choice",A,1',
        'TRUE_FALSE,"Missing boolean answer",,invalid_answer,1',
        'SHORT_ANSWER,"Invalid negative points",,Valid Answer,-5',
      ].join('\n');

      const res = await request(app)
        .post('/api/question-bank/import/preview')
        .set('Authorization', `Bearer ${ctx.teacher1Token}`)
        .send({
          courseId: ctx.course1Id,
          format: 'csv',
          content: invalidCsv,
        });

      expect(res.status).toBe(200);
      expect(res.body.data.invalidCount).toBe(3);
      expect(res.body.data.validCount).toBe(0);

      const rows = res.body.data.rows;
      expect(rows[0].status).toBe('invalid');
      expect(rows[0].errors.some((e: string) => e.includes('at least 2 options'))).toBe(true);

      expect(rows[1].status).toBe('invalid');
      expect(rows[1].errors.some((e: string) => e.includes('True/False correct answer must be'))).toBe(true);

      expect(rows[2].status).toBe('invalid');
      expect(rows[2].errors.some((e: string) => e.includes('Points must be a valid number between 0.5 and 100'))).toBe(true);
    });

    it('detects duplicate questions within the import file itself', async () => {
      const duplicateCsv = [
        'Type,Prompt,Options,Correct Answer,Points',
        'MCQ_SINGLE,"What is an array?","A: Contiguous memory | B: Linked nodes",A,1',
        'MCQ_SINGLE,"What is an array?","A: Contiguous memory | B: Linked nodes",A,1',
      ].join('\n');

      const res = await request(app)
        .post('/api/question-bank/import/preview')
        .set('Authorization', `Bearer ${ctx.teacher1Token}`)
        .send({
          courseId: ctx.course1Id,
          format: 'csv',
          content: duplicateCsv,
        });

      expect(res.status).toBe(200);
      expect(res.body.data.totalCount).toBe(2);
      expect(res.body.data.validCount).toBe(1);
      expect(res.body.data.duplicateCount).toBe(1);
      expect(res.body.data.rows[1].status).toBe('duplicate');
      expect(res.body.data.rows[1].warnings[0]).toContain('Duplicate question prompt and type found within this import file');
    });

    it('rejects unauthorized teacher attempting to preview for unassigned course with 403 Forbidden', async () => {
      const res = await request(app)
        .post('/api/question-bank/import/preview')
        .set('Authorization', `Bearer ${ctx.teacher1Token}`)
        .send({
          courseId: ctx.course2Id, // teacher1 is not assigned to course2
          format: 'csv',
          content: 'Type,Prompt,Correct Answer\nSHORT_ANSWER,Q,A',
        });

      expect(res.status).toBe(403);
    });

    it('rejects unauthenticated requests with 401 Unauthorized', async () => {
      const res = await request(app)
        .post('/api/question-bank/import/preview')
        .send({
          courseId: ctx.course1Id,
          format: 'csv',
          content: 'Type,Prompt,Correct Answer\nSHORT_ANSWER,Q,A',
        });

      expect(res.status).toBe(401);
    });
  });

  // ── 4. Import Confirmation Endpoint (Safe DB Mutation) ────────────────────────

  describe('POST /api/question-bank/import/confirm', () => {
    it('commits confirmed questions into the database and reports exact counts', async () => {
      const questionsToImport = [
        {
          courseId: ctx.course1Id,
          type: QuestionType.SHORT_ANSWER,
          prompt: `Unique imported prompt ${Date.now()}-1`,
          correctAnswer: 'Answer 1',
          defaultPoints: 2,
          difficulty: QuestionDifficulty.EASY,
          tags: ['unit-test'],
        },
        {
          courseId: ctx.course1Id,
          type: QuestionType.TRUE_FALSE,
          prompt: `Unique imported prompt ${Date.now()}-2`,
          correctAnswer: true,
          defaultPoints: 1,
          difficulty: QuestionDifficulty.MEDIUM,
          tags: ['unit-test'],
        },
      ];

      const res = await request(app)
        .post('/api/question-bank/import/confirm')
        .set('Authorization', `Bearer ${ctx.teacher1Token}`)
        .send({
          courseId: ctx.course1Id,
          questions: questionsToImport,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.importedCount).toBe(2);
      expect(res.body.data.skippedCount).toBe(0);
      expect(res.body.data.importedIds).toHaveLength(2);

      // Verify in DB
      const inDb = await QuestionBankItem.find({
        _id: { $in: res.body.data.importedIds },
      });
      expect(inDb).toHaveLength(2);
      expect(inDb[0]!.authorTeacherId.toString()).toBe(ctx.teacher1Id);
    });

    it('safely skips questions that already exist in the course question bank', async () => {
      const existingPrompt = `Pre-existing prompt ${Date.now()}`;
      await QuestionBankItem.create({
        courseId: ctx.course1Id,
        authorTeacherId: ctx.teacher1Id,
        type: QuestionType.SHORT_ANSWER,
        prompt: existingPrompt,
        correctAnswer: 'Already Saved',
        defaultPoints: 1,
        difficulty: QuestionDifficulty.EASY,
        status: 'ACTIVE',
        version: 1,
      });

      const res = await request(app)
        .post('/api/question-bank/import/confirm')
        .set('Authorization', `Bearer ${ctx.teacher1Token}`)
        .send({
          courseId: ctx.course1Id,
          questions: [
            {
              courseId: ctx.course1Id,
              type: QuestionType.SHORT_ANSWER,
              prompt: existingPrompt, // duplicate!
              correctAnswer: 'Duplicate attempt',
              defaultPoints: 1,
            },
          ],
        });

      expect(res.status).toBe(200);
      expect(res.body.data.importedCount).toBe(0);
      expect(res.body.data.skippedCount).toBe(1);
    });

    it('rejects unauthorized teacher attempting to commit questions with 403 Forbidden', async () => {
      const res = await request(app)
        .post('/api/question-bank/import/confirm')
        .set('Authorization', `Bearer ${ctx.teacher1Token}`)
        .send({
          courseId: ctx.course2Id,
          questions: [
            {
              courseId: ctx.course2Id,
              type: QuestionType.SHORT_ANSWER,
              prompt: 'Unauthorized question',
              correctAnswer: 'None',
            },
          ],
        });

      expect(res.status).toBe(403);
    });
  });

  // ── 5. Question Bank Export Endpoints ─────────────────────────────────────────

  describe('GET /api/question-bank/export', () => {
    it('allows authorized teacher to export their assigned course questions as CSV', async () => {
      const res = await request(app)
        .get(`/api/question-bank/export?courseId=${ctx.course1Id}&format=csv`)
        .set('Authorization', `Bearer ${ctx.teacher1Token}`);

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('text/csv');
      expect(res.headers['content-disposition']).toContain('attachment; filename="question-bank-CS201-');
      expect(res.text).toContain('Type,Prompt,Options,Correct Answer,Explanation,Points,Difficulty,Tags');
    });

    it('allows authorized teacher to export their assigned course questions as JSON', async () => {
      const res = await request(app)
        .get(`/api/question-bank/export?courseId=${ctx.course1Id}&format=json`)
        .set('Authorization', `Bearer ${ctx.teacher1Token}`);

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('application/json');
      expect(res.headers['content-disposition']).toContain('attachment; filename="question-bank-CS201-');
      const parsed = JSON.parse(res.text);
      expect(Array.isArray(parsed)).toBe(true);
    });

    it('allows administrator to export questions across any course or all courses', async () => {
      const res = await request(app)
        .get(`/api/question-bank/export?courseId=${ctx.course2Id}&format=csv`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('text/csv');
      expect(res.headers['content-disposition']).toContain('attachment; filename="question-bank-EE101-');
    });

    it('rejects teacher attempting to export unassigned course with 403 Forbidden', async () => {
      const res = await request(app)
        .get(`/api/question-bank/export?courseId=${ctx.course2Id}&format=csv`)
        .set('Authorization', `Bearer ${ctx.teacher1Token}`);

      expect(res.status).toBe(403);
    });

    it('rejects student requests with 403 Forbidden', async () => {
      const res = await request(app)
        .get(`/api/question-bank/export?courseId=${ctx.course1Id}&format=csv`)
        .set('Authorization', `Bearer ${ctx.studentToken}`);

      expect(res.status).toBe(403);
    });
  });
});
