import type { Express } from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import {
  AcademicStatus,
  ApplicationStatus,
  QuestionBankItemStatus,
  QuestionDifficulty,
  QuestionType,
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
let QuestionBankItem: typeof import('../questionBank.model').QuestionBankItem;
let QuestionModel: typeof import('../../exams/question.model').Question;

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
  name = 'Faculty Member',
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

async function createStudentUser(
  email = 'student@university.edu',
  name = 'Student Candidate',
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
    studentFid: `FID-2026-${Date.now().toString().slice(-6)}`,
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
    process.env.JWT_SECRET || 'question-bank-test-secret-never-used-in-production',
    { expiresIn: '15m' },
  );
}

interface SeedContext {
  adminToken: string;
  teacher1Token: string;
  teacher1Id: string;
  teacher2Token: string;
  teacher2Id: string;
  studentToken: string;
  course1Id: string;
  course2Id: string;
  archivedCourseId: string;
}

async function seedTestEnvironment(): Promise<SeedContext> {
  const admin = await createAdminUser('admin@univ.edu');
  const teacher1 = await createTeacherUser('teacher1@univ.edu', 'Prof. Alan Turing');
  const teacher2 = await createTeacherUser('teacher2@univ.edu', 'Prof. Ada Lovelace');
  const student = await createStudentUser('student1@univ.edu', 'Grace Hopper');

  const adminToken = await getAccessToken(admin.email);
  const teacher1Token = await getAccessToken(teacher1.email);
  const teacher2Token = await getAccessToken(teacher2.email);
  const studentToken = await getAccessToken(student.email);

  const term = await AcademicTerm.create({
    code: 'TERM-2026-F',
    name: 'Fall 2026',
    startDate: new Date('2026-09-01'),
    endDate: new Date('2026-12-31'),
    status: AcademicStatus.ACTIVE,
    isCurrent: true,
  });

  const course1 = await Course.create({
    code: 'CS101',
    title: 'Introduction to Computer Science',
    department: 'Computer Science',
    creditHours: 3,
    status: AcademicStatus.ACTIVE,
  });

  const course2 = await Course.create({
    code: 'MATH201',
    title: 'Linear Algebra',
    department: 'Mathematics',
    creditHours: 4,
    status: AcademicStatus.ACTIVE,
  });

  const archivedCourse = await Course.create({
    code: 'HIST999',
    title: 'Ancient Technology',
    department: 'History',
    creditHours: 2,
    status: AcademicStatus.ARCHIVED,
  });

  // Assign teacher 1 to course 1
  await ClassModel.create({
    courseId: course1._id,
    termId: term._id,
    sectionCode: 'SEC-01',
    teacherId: teacher1._id,
    capacity: 30,
    status: AcademicStatus.ACTIVE,
  });

  // Assign teacher 2 to course 2
  await ClassModel.create({
    courseId: course2._id,
    termId: term._id,
    sectionCode: 'SEC-02',
    teacherId: teacher2._id,
    capacity: 30,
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
    archivedCourseId: archivedCourse._id.toString(),
  };
}

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'question-bank-test-secret-never-used-in-production';
  process.env.JWT_ACCESS_EXPIRES = '15m';
  process.env.JWT_REFRESH_EXPIRES = '7d';

  memory = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  process.env.MONGODB_URI = memory.getUri('question_bank_test');

  const database = await import('../../../config/database');
  const application = await import('../../../app');
  ({ User } = await import('../../auth/user.model'));
  ({ AuthSession } = await import('../../auth/session.model'));
  ({ AcademicTerm } = await import('../../academic/academicTerm.model'));
  ({ Course } = await import('../../academic/course.model'));
  ({ Class: ClassModel } = await import('../../academic/class.model'));
  ({ QuestionBankItem } = await import('../questionBank.model'));
  ({ Question: QuestionModel } = await import('../../exams/question.model'));

  app = application.default;
  await database.connectDatabase(process.env.MONGODB_URI);
  await Promise.all([
    User.init(),
    AuthSession.init(),
    AcademicTerm.init(),
    Course.init(),
    ClassModel.init(),
    QuestionBankItem.init(),
    QuestionModel.init(),
  ]);
}, 60000);

afterAll(async () => {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.connection.close();
  }
  if (memory) {
    await memory.stop();
  }
}, 30000);

afterEach(async () => {
  for (const collection of Object.values(mongoose.connection.collections)) {
    await collection.deleteMany({});
  }
});

describe('Stage 5 — Checkpoint 1: Question Bank Backend Integration Tests', () => {
  describe('1. Role Authorization & Course Scoping', () => {
    it('rejects unauthenticated requests with HTTP 401', async () => {
      const res = await request(app).get('/api/question-bank');
      expect(res.status).toBe(401);
    });

    it('rejects student requests with HTTP 403 Forbidden', async () => {
      const ctx = await seedTestEnvironment();
      const res = await request(app)
        .get(`/api/question-bank?courseId=${ctx.course1Id}`)
        .set('Authorization', `Bearer ${ctx.studentToken}`);

      expect(res.status).toBe(403);
    });

    it('rejects teacher from accessing questions for an unassigned course with HTTP 403', async () => {
      const ctx = await seedTestEnvironment();
      // Teacher 1 is assigned to course 1 (CS101), NOT course 2 (MATH201)
      const res = await request(app)
        .get(`/api/question-bank?courseId=${ctx.course2Id}`)
        .set('Authorization', `Bearer ${ctx.teacher1Token}`);

      expect(res.status).toBe(403);
      expect(res.body.error.message).toContain('not authorized to access questions for this course');
    });

    it('allows administrator to access questions across any course without class assignment', async () => {
      const ctx = await seedTestEnvironment();
      const res = await request(app)
        .get(`/api/question-bank?courseId=${ctx.course1Id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.items).toEqual([]);
    });

    it('rejects creating questions for archived courses with HTTP 422', async () => {
      const ctx = await seedTestEnvironment();
      const res = await request(app)
        .post('/api/question-bank')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({
          courseId: ctx.archivedCourseId,
          type: QuestionType.TRUE_FALSE,
          prompt: 'Is ancient technology part of this curriculum?',
          correctAnswer: false,
          defaultPoints: 1,
        });

      expect(res.status).toBe(422);
      expect(res.body.error.message).toContain('inactive or archived course');
    });
  });

  describe('2. Question Creation & All 5 Question Types Validation', () => {
    it('creates MCQ_SINGLE with valid options and correctAnswer', async () => {
      const ctx = await seedTestEnvironment();
      const res = await request(app)
        .post('/api/question-bank')
        .set('Authorization', `Bearer ${ctx.teacher1Token}`)
        .send({
          courseId: ctx.course1Id,
          type: QuestionType.MCQ_SINGLE,
          prompt: 'What is the time complexity of binary search on a sorted array?',
          options: [
            { id: 'opt-1', text: 'O(1)' },
            { id: 'opt-2', text: 'O(log n)' },
            { id: 'opt-3', text: 'O(n)' },
          ],
          correctAnswer: 'opt-2',
          explanation: 'Binary search halves the search space at each iteration.',
          defaultPoints: 2.5,
          difficulty: QuestionDifficulty.MEDIUM,
          tags: ['Algorithms', 'Searching', 'Complexity'],
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.prompt).toBe('What is the time complexity of binary search on a sorted array?');
      expect(res.body.data.type).toBe(QuestionType.MCQ_SINGLE);
      expect(res.body.data.defaultPoints).toBe(2.5);
      expect(res.body.data.difficulty).toBe(QuestionDifficulty.MEDIUM);
      expect(res.body.data.version).toBe(1);
      expect(res.body.data.usageCount).toBe(0);
      expect(res.body.data.status).toBe(QuestionBankItemStatus.ACTIVE);
      expect(res.body.data.authorTeacherId).toBe(ctx.teacher1Id);
      expect(res.body.data.courseCode).toBe('CS101');
      expect(res.body.data.tags).toEqual(['algorithms', 'searching', 'complexity']);
    });

    it('rejects MCQ_SINGLE when correctAnswer does not match any option ID', async () => {
      const ctx = await seedTestEnvironment();
      const res = await request(app)
        .post('/api/question-bank')
        .set('Authorization', `Bearer ${ctx.teacher1Token}`)
        .send({
          courseId: ctx.course1Id,
          type: QuestionType.MCQ_SINGLE,
          prompt: 'Which data structure follows FIFO?',
          options: [
            { id: 'opt-stack', text: 'Stack' },
            { id: 'opt-queue', text: 'Queue' },
          ],
          correctAnswer: 'opt-invalid',
        });

      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(JSON.stringify(res.body.error.details)).toContain('Correct answer must match a valid option ID');
    });

    it('creates MCQ_MULTI with valid array of matching option IDs', async () => {
      const ctx = await seedTestEnvironment();
      const res = await request(app)
        .post('/api/question-bank')
        .set('Authorization', `Bearer ${ctx.teacher1Token}`)
        .send({
          courseId: ctx.course1Id,
          type: QuestionType.MCQ_MULTI,
          prompt: 'Select all linear data structures:',
          options: [
            { id: 'opt-arr', text: 'Array' },
            { id: 'opt-tree', text: 'Binary Tree' },
            { id: 'opt-ll', text: 'Linked List' },
            { id: 'opt-graph', text: 'Graph' },
          ],
          correctAnswer: ['opt-arr', 'opt-ll'],
          defaultPoints: 3,
        });

      expect(res.status).toBe(201);
      expect(res.body.data.correctAnswer).toEqual(['opt-arr', 'opt-ll']);
    });

    it('creates TRUE_FALSE, SHORT_ANSWER, and ESSAY questions', async () => {
      const ctx = await seedTestEnvironment();

      // TRUE_FALSE
      const tfRes = await request(app)
        .post('/api/question-bank')
        .set('Authorization', `Bearer ${ctx.teacher1Token}`)
        .send({
          courseId: ctx.course1Id,
          type: QuestionType.TRUE_FALSE,
          prompt: 'QuickSort has an average time complexity of O(n log n).',
          correctAnswer: true,
        });
      expect(tfRes.status).toBe(201);
      expect(tfRes.body.data.correctAnswer).toBe(true);

      // SHORT_ANSWER
      const saRes = await request(app)
        .post('/api/question-bank')
        .set('Authorization', `Bearer ${ctx.teacher1Token}`)
        .send({
          courseId: ctx.course1Id,
          type: QuestionType.SHORT_ANSWER,
          prompt: 'What keyword defines a constant in modern JavaScript?',
          correctAnswer: 'const',
        });
      expect(saRes.status).toBe(201);
      expect(saRes.body.data.correctAnswer).toBe('const');

      // ESSAY
      const essayRes = await request(app)
        .post('/api/question-bank')
        .set('Authorization', `Bearer ${ctx.teacher1Token}`)
        .send({
          courseId: ctx.course1Id,
          type: QuestionType.ESSAY,
          prompt: 'Explain the principles of encapsulation in object-oriented programming.',
          correctAnswer: 'Rubric: Award 3 pts for definition of data hiding, 2 pts for accessor methods example.',
          defaultPoints: 5,
        });
      expect(essayRes.status).toBe(201);
      expect(essayRes.body.data.defaultPoints).toBe(5);
    });

    it('enforces unique compound index on sourceQuestionId to prevent duplicate exports', async () => {
      const ctx = await seedTestEnvironment();
      const fakeExamId = new mongoose.Types.ObjectId().toString();
      const fakeQuestionId = new mongoose.Types.ObjectId().toString();

      const res1 = await request(app)
        .post('/api/question-bank')
        .set('Authorization', `Bearer ${ctx.teacher1Token}`)
        .send({
          courseId: ctx.course1Id,
          sourceExamId: fakeExamId,
          sourceQuestionId: fakeQuestionId,
          type: QuestionType.TRUE_FALSE,
          prompt: 'Exported Question',
          correctAnswer: true,
        });
      expect(res1.status).toBe(201);

      // Second attempt with exact same source question in the same course bank
      const res2 = await request(app)
        .post('/api/question-bank')
        .set('Authorization', `Bearer ${ctx.teacher1Token}`)
        .send({
          courseId: ctx.course1Id,
          sourceExamId: fakeExamId,
          sourceQuestionId: fakeQuestionId,
          type: QuestionType.TRUE_FALSE,
          prompt: 'Exported Question duplicate attempt',
          correctAnswer: true,
        });

      expect(res2.status).toBe(409);
      expect(res2.body.error.message).toContain('already exists in this course question bank');
    });
  });

  describe('3. Query, Search & Filtering', () => {
    it('filters questions by difficulty, type, and tags with bounded pagination', async () => {
      const ctx = await seedTestEnvironment();

      // Seed 3 questions
      await QuestionBankItem.create([
        {
          courseId: ctx.course1Id,
          authorTeacherId: ctx.teacher1Id,
          type: QuestionType.MCQ_SINGLE,
          prompt: 'Binary Search Algorithm',
          options: [
            { id: '1', text: 'A' },
            { id: '2', text: 'B' },
          ],
          correctAnswer: '1',
          difficulty: QuestionDifficulty.EASY,
          tags: ['algorithms', 'easy-prep'],
          defaultPoints: 1,
        },
        {
          courseId: ctx.course1Id,
          authorTeacherId: ctx.teacher1Id,
          type: QuestionType.SHORT_ANSWER,
          prompt: 'Graph Dijkstra algorithm',
          correctAnswer: 'shortest path',
          difficulty: QuestionDifficulty.HARD,
          tags: ['algorithms', 'graphs'],
          defaultPoints: 5,
        },
        {
          courseId: ctx.course1Id,
          authorTeacherId: ctx.teacher1Id,
          type: QuestionType.TRUE_FALSE,
          prompt: 'Arrays are continuous in memory',
          correctAnswer: true,
          difficulty: QuestionDifficulty.EASY,
          tags: ['fundamentals'],
          defaultPoints: 1,
        },
      ]);

      // Filter by EASY difficulty
      const easyRes = await request(app)
        .get(`/api/question-bank?courseId=${ctx.course1Id}&difficulty=${QuestionDifficulty.EASY}`)
        .set('Authorization', `Bearer ${ctx.teacher1Token}`);

      expect(easyRes.status).toBe(200);
      expect(easyRes.body.data.items).toHaveLength(2);
      expect(easyRes.body.data.pagination.total).toBe(2);

      // Filter by tag
      const tagRes = await request(app)
        .get(`/api/question-bank?courseId=${ctx.course1Id}&tag=graphs`)
        .set('Authorization', `Bearer ${ctx.teacher1Token}`);

      expect(tagRes.status).toBe(200);
      expect(tagRes.body.data.items).toHaveLength(1);
      expect(tagRes.body.data.items[0].prompt).toContain('Dijkstra');

      // Keyword search with special regex characters (ReDoS safety test)
      const searchRes = await request(app)
        .get(`/api/question-bank?courseId=${ctx.course1Id}&search=Dijkstra[()+?^$`)
        .set('Authorization', `Bearer ${ctx.teacher1Token}`);

      expect(searchRes.status).toBe(200);
      expect(searchRes.body.data.items).toHaveLength(0); // Safely escaped, no ReDoS error
    });
  });

  describe('4. Single Item Retrieval', () => {
    it('returns question details with populated course and author', async () => {
      const ctx = await seedTestEnvironment();
      const created = await QuestionBankItem.create({
        courseId: ctx.course1Id,
        authorTeacherId: ctx.teacher1Id,
        type: QuestionType.TRUE_FALSE,
        prompt: 'Recursion requires a base case.',
        correctAnswer: true,
        defaultPoints: 1,
      });

      const res = await request(app)
        .get(`/api/question-bank/${created._id.toString()}`)
        .set('Authorization', `Bearer ${ctx.teacher1Token}`);

      expect(res.status).toBe(200);
      expect(res.body.data.id).toBe(created._id.toString());
      expect(res.body.data.courseCode).toBe('CS101');
      expect(res.body.data.authorName).toBe('Prof. Alan Turing');
    });

    it('rejects retrieval if teacher does not teach that course with HTTP 403', async () => {
      const ctx = await seedTestEnvironment();
      const created = await QuestionBankItem.create({
        courseId: ctx.course1Id,
        authorTeacherId: ctx.teacher1Id,
        type: QuestionType.TRUE_FALSE,
        prompt: 'Private question',
        correctAnswer: true,
        defaultPoints: 1,
      });

      // Teacher 2 teaches MATH201, not CS101
      const res = await request(app)
        .get(`/api/question-bank/${created._id.toString()}`)
        .set('Authorization', `Bearer ${ctx.teacher2Token}`);

      expect(res.status).toBe(403);
    });
  });

  describe('5. Updates & Optimistic Concurrency Control (OCC)', () => {
    it('allows author to update question and increments version number', async () => {
      const ctx = await seedTestEnvironment();
      const item = await QuestionBankItem.create({
        courseId: ctx.course1Id,
        authorTeacherId: ctx.teacher1Id,
        type: QuestionType.SHORT_ANSWER,
        prompt: 'Initial prompt text',
        correctAnswer: 'initial answer',
        version: 1,
        defaultPoints: 2,
      });

      const res = await request(app)
        .patch(`/api/question-bank/${item._id.toString()}`)
        .set('Authorization', `Bearer ${ctx.teacher1Token}`)
        .send({
          version: 1,
          prompt: 'Updated prompt text',
          defaultPoints: 3,
        });

      expect(res.status).toBe(200);
      expect(res.body.data.prompt).toBe('Updated prompt text');
      expect(res.body.data.defaultPoints).toBe(3);
      expect(res.body.data.version).toBe(2);
      expect(res.body.data.lastModifiedByName).toBe('Prof. Alan Turing');
    });

    it('rejects update with stale version with HTTP 409 Conflict', async () => {
      const ctx = await seedTestEnvironment();
      const item = await QuestionBankItem.create({
        courseId: ctx.course1Id,
        authorTeacherId: ctx.teacher1Id,
        type: QuestionType.SHORT_ANSWER,
        prompt: 'OCC Test question',
        correctAnswer: 'answer',
        version: 2, // Current database version is 2
        defaultPoints: 1,
      });

      // Client submits stale version 1
      const res = await request(app)
        .patch(`/api/question-bank/${item._id.toString()}`)
        .set('Authorization', `Bearer ${ctx.teacher1Token}`)
        .send({
          version: 1,
          prompt: 'Attempted overwrite with stale version',
        });

      expect(res.status).toBe(409);
      expect(res.body.error.message).toContain('Concurrent modification detected');
      expect(res.body.error.message).toContain('Current version is 2');
    });

    it('rejects another teacher from modifying author question with HTTP 403', async () => {
      const ctx = await seedTestEnvironment();

      // Assign teacher 2 to course 1 as well
      const term = await AcademicTerm.findOne();
      await ClassModel.create({
        courseId: ctx.course1Id,
        termId: term!._id,
        sectionCode: 'SEC-01B',
        teacherId: ctx.teacher2Id,
        capacity: 30,
        status: AcademicStatus.ACTIVE,
      });

      const item = await QuestionBankItem.create({
        courseId: ctx.course1Id,
        authorTeacherId: ctx.teacher1Id,
        type: QuestionType.TRUE_FALSE,
        prompt: 'Teacher 1 question',
        correctAnswer: true,
        version: 1,
        defaultPoints: 1,
      });

      // Teacher 2 attempts to patch Teacher 1's question
      const res = await request(app)
        .patch(`/api/question-bank/${item._id.toString()}`)
        .set('Authorization', `Bearer ${ctx.teacher2Token}`)
        .send({
          version: 1,
          prompt: 'Teacher 2 unauthorized edit',
        });

      expect(res.status).toBe(403);
      expect(res.body.error.message).toContain('Only the authoring faculty member or an administrator');
    });

    it('allows administrator to update any question while recording lastModifiedBy audit trail', async () => {
      const ctx = await seedTestEnvironment();
      const item = await QuestionBankItem.create({
        courseId: ctx.course1Id,
        authorTeacherId: ctx.teacher1Id,
        type: QuestionType.TRUE_FALSE,
        prompt: 'Admin audit question',
        correctAnswer: true,
        version: 1,
        defaultPoints: 1,
      });

      const res = await request(app)
        .patch(`/api/question-bank/${item._id.toString()}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({
          version: 1,
          prompt: 'Administratively corrected prompt',
        });

      expect(res.status).toBe(200);
      expect(res.body.data.authorName).toBe('Prof. Alan Turing'); // Preserves author
      expect(res.body.data.lastModifiedByName).toBe('Admin User'); // Records modifier
    });
  });

  describe('6. Deletion Safety & Archiving Policies', () => {
    it('permanently deletes an unreferenced question (usageCount === 0)', async () => {
      const ctx = await seedTestEnvironment();
      const item = await QuestionBankItem.create({
        courseId: ctx.course1Id,
        authorTeacherId: ctx.teacher1Id,
        type: QuestionType.TRUE_FALSE,
        prompt: 'Temporary unused question',
        correctAnswer: true,
        usageCount: 0,
        defaultPoints: 1,
      });

      const res = await request(app)
        .delete(`/api/question-bank/${item._id.toString()}`)
        .set('Authorization', `Bearer ${ctx.teacher1Token}`);

      expect(res.status).toBe(200);
      expect(res.body.message).toBe('Question deleted permanently.');

      const inDb = await QuestionBankItem.findById(item._id);
      expect(inDb).toBeNull();
    });

    it('automatically archives question referenced by usageCount > 0 instead of deleting', async () => {
      const ctx = await seedTestEnvironment();
      const item = await QuestionBankItem.create({
        courseId: ctx.course1Id,
        authorTeacherId: ctx.teacher1Id,
        type: QuestionType.TRUE_FALSE,
        prompt: 'Historically referenced question',
        correctAnswer: true,
        usageCount: 3, // Referenced by 3 historical exams
        status: QuestionBankItemStatus.ACTIVE,
        defaultPoints: 1,
      });

      const res = await request(app)
        .delete(`/api/question-bank/${item._id.toString()}`)
        .set('Authorization', `Bearer ${ctx.teacher1Token}`);

      expect(res.status).toBe(200);
      expect(res.body.message).toContain('was archived to preserve auditability');
      expect(res.body.data.status).toBe(QuestionBankItemStatus.ARCHIVED);

      // Verify question remains in database as ARCHIVED
      const inDb = await QuestionBankItem.findById(item._id);
      expect(inDb).not.toBeNull();
      expect(inDb?.status).toBe(QuestionBankItemStatus.ARCHIVED);
    });

    it('automatically archives question if referenced in exam questions collection even if usageCount is 0', async () => {
      const ctx = await seedTestEnvironment();
      const item = await QuestionBankItem.create({
        courseId: ctx.course1Id,
        authorTeacherId: ctx.teacher1Id,
        type: QuestionType.TRUE_FALSE,
        prompt: 'Desynchronized usage count question',
        correctAnswer: true,
        usageCount: 0, // Desynchronized count
        status: QuestionBankItemStatus.ACTIVE,
        defaultPoints: 1,
      });

      // Simulate an exam Question document referencing this bank item
      await QuestionModel.collection.insertOne({
        examId: new mongoose.Types.ObjectId(),
        order: 1,
        type: QuestionType.TRUE_FALSE,
        prompt: 'Cloned exam question',
        correctAnswer: true,
        points: 1,
        difficulty: QuestionDifficulty.EASY,
        questionBankItemId: item._id, // Referenced!
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const res = await request(app)
        .delete(`/api/question-bank/${item._id.toString()}`)
        .set('Authorization', `Bearer ${ctx.teacher1Token}`);

      expect(res.status).toBe(200);
      expect(res.body.message).toContain('was archived to preserve auditability');
      expect(res.body.data.status).toBe(QuestionBankItemStatus.ARCHIVED);

      const inDb = await QuestionBankItem.findById(item._id);
      expect(inDb).not.toBeNull();
      expect(inDb?.status).toBe(QuestionBankItemStatus.ARCHIVED);
    });
  });
});
