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
import { env } from '../../../config/env';
import {
  validateImageDataUri,
  checkImageReferences,
  destroyCloudinaryImage,
  MAX_IMAGE_SIZE_BYTES,
} from '../cloudinary.service';

let memory: MongoMemoryReplSet | undefined;
let app: Express;
let User: typeof import('../../auth/user.model').User;
let AuthSession: typeof import('../../auth/session.model').AuthSession;
let AcademicTerm: typeof import('../../academic/academicTerm.model').AcademicTerm;
let Course: typeof import('../../academic/course.model').Course;
let ClassModel: typeof import('../../academic/class.model').Class;
let QuestionBankItem: typeof import('../questionBank.model').QuestionBankItem;
let Question: typeof import('../../exams/question.model').Question;
let Exam: typeof import('../../exams/exam.model').Exam;

// Sample 1x1 transparent PNG data URI
const SAMPLE_PNG_DATA_URI =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

// Sample 1x1 JPEG data URI
const SAMPLE_JPEG_DATA_URI =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

// Sample WebP data URI
const SAMPLE_WEBP_DATA_URI =
  'data:image/webp;base64,UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==';

// Sample GIF data URI
const SAMPLE_GIF_DATA_URI =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

// Sample SVG data URI (must be rejected)
const SAMPLE_SVG_DATA_URI =
  'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMCIgaGVpZ2h0PSIxMCI+PGNpcmNsZSBjeD0iNSIgY3k9IjUiIHI9IjUiLz48L3N2Zz4=';

async function createAdminUser(email = 'admin-image@univ.edu') {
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

async function createStudentUser(email = 'student-image@univ.edu') {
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
    env.JWT_SECRET,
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
  class1Id: string;
  termId: string;
}

async function setupContext(): Promise<TestContext> {
  const admin = await createAdminUser('admin-img@univ.edu');
  const teacher1 = await createTeacherUser('teacher1-img@univ.edu', 'Prof. Ada Lovelace');
  const teacher2 = await createTeacherUser('teacher2-img@univ.edu', 'Prof. Grace Hopper');
  const student = await createStudentUser('student-img@univ.edu');

  const adminToken = await getAccessToken(admin.email);
  const teacher1Token = await getAccessToken(teacher1.email);
  const teacher2Token = await getAccessToken(teacher2.email);
  const studentToken = await getAccessToken(student.email);

  const term = await AcademicTerm.create({
    code: 'TERM-2026-FALL',
    name: 'Fall 2026',
    startDate: new Date('2026-09-01'),
    endDate: new Date('2026-12-30'),
    status: AcademicStatus.ACTIVE,
    isCurrent: true,
  });

  const course1 = await Course.create({
    code: 'CS101',
    title: 'Intro to Computer Science',
    department: 'Computer Science',
    creditHours: 3,
    status: AcademicStatus.ACTIVE,
  });

  const course2 = await Course.create({
    code: 'MATH101',
    title: 'Calculus I',
    department: 'Mathematics',
    creditHours: 4,
    status: AcademicStatus.ACTIVE,
  });

  const class1 = await ClassModel.create({
    courseId: course1._id,
    termId: term._id,
    sectionCode: 'SEC-101',
    teacherId: teacher1._id,
    capacity: 30,
    status: AcademicStatus.ACTIVE,
  });

  await ClassModel.create({
    courseId: course2._id,
    termId: term._id,
    sectionCode: 'SEC-102',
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
    class1Id: class1._id.toString(),
    termId: term._id.toString(),
  };
}

describe('Stage 8 — Task 8: Question Bank Images & Diagrams with Cloudinary', () => {
  let ctx: TestContext;
  let originalFetch: typeof globalThis.fetch;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = 'question-bank-image-secret';
    process.env.JWT_ACCESS_EXPIRES = '15m';
    process.env.JWT_REFRESH_EXPIRES = '7d';
    process.env.CLOUDINARY_CLOUD_NAME = 'test_cloud_name';
    process.env.CLOUDINARY_API_KEY = 'test_api_key';
    process.env.CLOUDINARY_API_SECRET = 'test_api_secret_at_least_16_chars';

    originalFetch = globalThis.fetch;

    memory = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    process.env.MONGODB_URI = memory.getUri('question_bank_images_test');

    const database = await import('../../../config/database');
    const application = await import('../../../app');
    ({ User } = await import('../../auth/user.model'));
    ({ AuthSession } = await import('../../auth/session.model'));
    ({ AcademicTerm } = await import('../../academic/academicTerm.model'));
    ({ Course } = await import('../../academic/course.model'));
    ({ Class: ClassModel } = await import('../../academic/class.model'));
    ({ QuestionBankItem } = await import('../questionBank.model'));
    ({ Question } = await import('../../exams/question.model'));
    ({ Exam } = await import('../../exams/exam.model'));

    app = application.default;
    await database.connectDatabase(process.env.MONGODB_URI);
    await Promise.all([
      User.init(),
      AuthSession.init(),
      AcademicTerm.init(),
      Course.init(),
      ClassModel.init(),
      QuestionBankItem.init(),
      Question.init(),
      Exam.init(),
    ]);

    ctx = await setupContext();
  }, 60000);

  afterAll(async () => {
    globalThis.fetch = originalFetch;
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close();
    }
    if (memory) {
      await memory.stop();
    }
  });

  describe('1. SVG Security & Format Validation (validateImageDataUri)', () => {
    it('accepts valid PNG, JPEG, WebP, and GIF images', () => {
      const pngResult = validateImageDataUri(SAMPLE_PNG_DATA_URI, 'diagram.png');
      expect(pngResult.mimeType).toBe('image/png');
      expect(pngResult.sizeBytes).toBeGreaterThan(0);

      const jpegResult = validateImageDataUri(SAMPLE_JPEG_DATA_URI, 'photo.jpg');
      expect(jpegResult.mimeType).toBe('image/jpeg');

      const webpResult = validateImageDataUri(SAMPLE_WEBP_DATA_URI, 'diagram.webp');
      expect(webpResult.mimeType).toBe('image/webp');

      const gifResult = validateImageDataUri(SAMPLE_GIF_DATA_URI, 'animation.gif');
      expect(gifResult.mimeType).toBe('image/gif');
    });

    it('strictly rejects SVG data URI with 422 error', () => {
      expect(() => {
        validateImageDataUri(SAMPLE_SVG_DATA_URI, 'diagram.svg');
      }).toThrow(/SVG format is not supported for security reasons/i);
    });

    it('strictly rejects SVG by .svg file extension even if MIME is spoofed', () => {
      expect(() => {
        validateImageDataUri(SAMPLE_PNG_DATA_URI, 'malicious.svg');
      }).toThrow(/SVG format is not supported for security reasons/i);
    });

    it('rejects unsupported MIME types (e.g. application/pdf, text/html)', () => {
      const pdfDataUri = 'data:application/pdf;base64,JVBERi0xLjQKJeLjz9MKMSAwIG9iag==';
      expect(() => {
        validateImageDataUri(pdfDataUri, 'doc.pdf');
      }).toThrow(/Unsupported image format/i);
    });

    it('rejects images exceeding 5MB size limit', () => {
      // Create a base64 buffer of 5.1 MB
      const oversizedBuffer = Buffer.alloc(MAX_IMAGE_SIZE_BYTES + 1024);
      const oversizedDataUri = `data:image/png;base64,${oversizedBuffer.toString('base64')}`;

      expect(() => {
        validateImageDataUri(oversizedDataUri, 'huge.png');
      }).toThrow(/exceeds the maximum allowed size of 5 MB/i);
    });
  });

  describe('2. Image Lifecycle & Reference Protection (checkImageReferences & destroyCloudinaryImage)', () => {
    it('correctly reports when an image publicId is unused', async () => {
      const result = await checkImageReferences('unused_public_id_123');
      expect(result.isReferenced).toBe(false);
      expect(result.totalReferences).toBe(0);
    });

    it('detects when an image is referenced by a QuestionBankItem', async () => {
      const publicId = 'test-qb-ref-1';
      await QuestionBankItem.create({
        courseId: new mongoose.Types.ObjectId(ctx.course1Id),
        authorTeacherId: new mongoose.Types.ObjectId(ctx.teacher1Id),
        type: QuestionType.SHORT_ANSWER,
        prompt: 'Question with image reference',
        correctAnswer: 'answer',
        defaultPoints: 1,
        difficulty: QuestionDifficulty.MEDIUM,
        image: {
          url: 'https://res.cloudinary.com/test/image/upload/sample.png',
          publicId,
          format: 'png',
        },
      });

      const result = await checkImageReferences(publicId);
      expect(result.isReferenced).toBe(true);
      expect(result.questionBankCount).toBe(1);
      expect(result.totalReferences).toBe(1);
    });

    it('detects when an image is referenced by an exam Question', async () => {
      const publicId = 'test-exam-ref-1';
      const exam = await Exam.create({
        courseId: new mongoose.Types.ObjectId(ctx.course1Id),
        classId: new mongoose.Types.ObjectId(ctx.class1Id),
        termId: new mongoose.Types.ObjectId(ctx.termId),
        teacherId: new mongoose.Types.ObjectId(ctx.teacher1Id),
        title: 'Midterm Exam with Diagram',
        totalMarks: 5,
        durationMinutes: 60,
        availableFrom: new Date('2026-10-01'),
        availableTo: new Date('2026-10-02'),
      });

      await Question.create({
        examId: exam._id,
        order: 1,
        type: QuestionType.SHORT_ANSWER,
        prompt: 'Exam question with diagram',
        correctAnswer: 'answer',
        points: 5,
        difficulty: QuestionDifficulty.MEDIUM,
        image: {
          url: 'https://res.cloudinary.com/test/image/upload/sample.png',
          publicId,
          format: 'png',
        },
      });

      const result = await checkImageReferences(publicId);
      expect(result.isReferenced).toBe(true);
      expect(result.examQuestionCount).toBe(1);
      expect(result.totalReferences).toBe(1);
    });

    it('never calls Cloudinary destroy if an asset is referenced elsewhere (Lifecycle Protection)', async () => {
      const publicId = 'shared-asset-between-items';

      // Create two QuestionBankItems referencing the same publicId
      const item1 = await QuestionBankItem.create({
        courseId: new mongoose.Types.ObjectId(ctx.course1Id),
        authorTeacherId: new mongoose.Types.ObjectId(ctx.teacher1Id),
        type: QuestionType.SHORT_ANSWER,
        prompt: 'Item 1 sharing diagram',
        correctAnswer: 'a',
        defaultPoints: 1,
        difficulty: QuestionDifficulty.MEDIUM,
        image: {
          url: 'https://res.cloudinary.com/test/image/upload/shared.png',
          publicId,
        },
      });

      await QuestionBankItem.create({
        courseId: new mongoose.Types.ObjectId(ctx.course1Id),
        authorTeacherId: new mongoose.Types.ObjectId(ctx.teacher1Id),
        type: QuestionType.SHORT_ANSWER,
        prompt: 'Item 2 sharing diagram',
        correctAnswer: 'b',
        defaultPoints: 1,
        difficulty: QuestionDifficulty.MEDIUM,
        image: {
          url: 'https://res.cloudinary.com/test/image/upload/shared.png',
          publicId,
        },
      });

      // Attempting to delete asset excluding only item1 should be SKIPPED because item2 still references it!
      const destroyResult = await destroyCloudinaryImage(publicId, {
        excludeQuestionBankItemIds: [item1._id],
      });

      expect(destroyResult.deleted).toBe(false);
      expect(destroyResult.skippedReason).toBe('referenced_by_other_questions');
      expect(destroyResult.referenceCount).toBe(1);
    });

    it('handles Cloudinary failure safely without throwing (Failure Handling)', async () => {
      // Mock global fetch to reject or return 500
      globalThis.fetch = jest.fn().mockRejectedValue(new Error('Cloudinary API Network Down'));

      const result = await destroyCloudinaryImage('unreferenced_nonexistent_id');
      expect(result.deleted).toBe(false);
      expect(result.skippedReason).toContain('Cloudinary API Network Down');
    });
  });

  describe('3. POST /api/question-bank/upload-image Endpoint', () => {
    beforeEach(() => {
      // Mock global fetch for successful Cloudinary upload
      globalThis.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          secure_url: 'https://res.cloudinary.com/test/image/upload/v12345/uploaded-diagram.png',
          public_id: 'exam-system/question-bank/uploaded-diagram',
          format: 'png',
          bytes: 1234,
          width: 600,
          height: 400,
          original_filename: 'diagram',
        }),
      } as unknown as globalThis.Response);
    });

    it('requires authentication (401)', async () => {
      const res = await request(app).post('/api/question-bank/upload-image').send({
        courseId: ctx.course1Id,
        dataUri: SAMPLE_PNG_DATA_URI,
      });
      expect(res.status).toBe(401);
    });

    it('rejects student callers with 403', async () => {
      const res = await request(app)
        .post('/api/question-bank/upload-image')
        .set('Authorization', `Bearer ${ctx.studentToken}`)
        .send({
          courseId: ctx.course1Id,
          dataUri: SAMPLE_PNG_DATA_URI,
        });
      expect(res.status).toBe(403);
    });

    it('rejects teachers for courses they are not assigned to (403)', async () => {
      // Teacher 1 tries to upload for course 2
      const res = await request(app)
        .post('/api/question-bank/upload-image')
        .set('Authorization', `Bearer ${ctx.teacher1Token}`)
        .send({
          courseId: ctx.course2Id,
          dataUri: SAMPLE_PNG_DATA_URI,
        });
      expect(res.status).toBe(403);
    });

    it('strictly rejects SVG upload attempts with 422', async () => {
      const res = await request(app)
        .post('/api/question-bank/upload-image')
        .set('Authorization', `Bearer ${ctx.teacher1Token}`)
        .send({
          courseId: ctx.course1Id,
          dataUri: SAMPLE_SVG_DATA_URI,
          filename: 'diagram.svg',
        });
      expect(res.status).toBe(422);
      expect(res.body.error?.message).toMatch(/SVG format is not supported/i);
    });

    it('allows authorized teacher to upload PNG image (201)', async () => {
      const res = await request(app)
        .post('/api/question-bank/upload-image')
        .set('Authorization', `Bearer ${ctx.teacher1Token}`)
        .send({
          courseId: ctx.course1Id,
          dataUri: SAMPLE_PNG_DATA_URI,
          filename: 'system-architecture.png',
          altText: 'CPU block diagram with arithmetic logic unit',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.image).toMatchObject({
        url: 'https://res.cloudinary.com/test/image/upload/v12345/uploaded-diagram.png',
        publicId: 'exam-system/question-bank/uploaded-diagram',
        format: 'png',
        altText: 'CPU block diagram with arithmetic logic unit',
      });
    });

    it('allows administrators to upload image for any active course (201)', async () => {
      const res = await request(app)
        .post('/api/question-bank/upload-image')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({
          courseId: ctx.course2Id,
          dataUri: SAMPLE_WEBP_DATA_URI,
          filename: 'calculus-curve.webp',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
    });
  });

  describe('4. Delete Authorization & Arbitrary PublicId Rejection', () => {
    let testItemWithImage: any;

    beforeEach(async () => {
      // Mock Cloudinary destroy API response
      globalThis.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ result: 'ok' }),
      } as unknown as globalThis.Response);

      testItemWithImage = await QuestionBankItem.create({
        courseId: new mongoose.Types.ObjectId(ctx.course1Id),
        authorTeacherId: new mongoose.Types.ObjectId(ctx.teacher1Id),
        type: QuestionType.SHORT_ANSWER,
        prompt: 'Item with unique diagram for deletion tests',
        correctAnswer: 'answer',
        defaultPoints: 2,
        difficulty: QuestionDifficulty.MEDIUM,
        image: {
          url: 'https://res.cloudinary.com/test/image/upload/unique-diagram.png',
          publicId: 'exam-system/question-bank/unique-diagram-to-delete',
          filename: 'unique-diagram.png',
          format: 'png',
        },
      });
    });

    it('rejects arbitrary publicId that does not match the question image (422)', async () => {
      const res = await request(app)
        .post('/api/question-bank/delete-image')
        .set('Authorization', `Bearer ${ctx.teacher1Token}`)
        .send({
          questionBankItemId: testItemWithImage._id.toString(),
          publicId: 'exam-system/question-bank/arbitrary-other-users-image',
        });

      expect(res.status).toBe(422);
      expect(res.body.error?.message).toMatch(/Provided publicId does not match the image attached/i);
    });

    it('rejects unauthorized teachers from deleting another teacher image (403)', async () => {
      const res = await request(app)
        .post('/api/question-bank/delete-image')
        .set('Authorization', `Bearer ${ctx.teacher2Token}`)
        .send({
          questionBankItemId: testItemWithImage._id.toString(),
          publicId: 'exam-system/question-bank/unique-diagram-to-delete',
        });

      expect(res.status).toBe(403);
    });

    it('allows authoring teacher to delete image with matching publicId (200)', async () => {
      const res = await request(app)
        .post('/api/question-bank/delete-image')
        .set('Authorization', `Bearer ${ctx.teacher1Token}`)
        .send({
          questionBankItemId: testItemWithImage._id.toString(),
          publicId: 'exam-system/question-bank/unique-diagram-to-delete',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      // Verify image is cleared on document
      const updatedItem = await QuestionBankItem.findById(testItemWithImage._id);
      expect(updatedItem?.image).toBeUndefined();
    });
  });

  describe('5. Question Bank CRUD & Exam Import Lifecycle with Images', () => {
    it('creates a new Question Bank item with an attached image', async () => {
      const res = await request(app)
        .post('/api/question-bank')
        .set('Authorization', `Bearer ${ctx.teacher1Token}`)
        .send({
          courseId: ctx.course1Id,
          type: QuestionType.MCQ_SINGLE,
          prompt: 'Identify the circuit component in the diagram below:',
          options: [
            { id: 'opt-1', text: 'Resistor' },
            { id: 'opt-2', text: 'Capacitor' },
          ],
          correctAnswer: 'opt-2',
          defaultPoints: 2,
          difficulty: QuestionDifficulty.EASY,
          image: {
            url: 'https://res.cloudinary.com/test/image/upload/capacitor.png',
            publicId: 'exam-system/question-bank/capacitor-img-1',
            filename: 'capacitor.png',
            format: 'png',
            altText: 'Circuit diagram showing parallel plate capacitor symbol',
          },
        });

      expect(res.status).toBe(201);
      expect(res.body.data.image).toBeDefined();
      expect(res.body.data.image.publicId).toBe('exam-system/question-bank/capacitor-img-1');
      expect(res.body.data.image.altText).toBe(
        'Circuit diagram showing parallel plate capacitor symbol',
      );
    });

    it('updates Question Bank item and safely clears image when requested', async () => {
      const item = await QuestionBankItem.create({
        courseId: new mongoose.Types.ObjectId(ctx.course1Id),
        authorTeacherId: new mongoose.Types.ObjectId(ctx.teacher1Id),
        type: QuestionType.TRUE_FALSE,
        prompt: 'The diagram shows a binary search tree.',
        correctAnswer: true,
        defaultPoints: 1,
        difficulty: QuestionDifficulty.EASY,
        image: {
          url: 'https://res.cloudinary.com/test/image/upload/bst.png',
          publicId: 'exam-system/question-bank/bst-to-clear',
          format: 'png',
        },
      });

      const res = await request(app)
        .patch(`/api/question-bank/${item._id}`)
        .set('Authorization', `Bearer ${ctx.teacher1Token}`)
        .send({
          version: item.version,
          prompt: 'The diagram shows a balanced AVL tree.',
          image: null, // explicit removal
        });

      expect(res.status).toBe(200);
      expect(res.body.data.image).toBeUndefined();

      const refreshed = await QuestionBankItem.findById(item._id);
      expect(refreshed?.image).toBeUndefined();
    });

    it('preserves image when question is imported into examination paper', async () => {
      // 1. Create QuestionBankItem with image
      const bankItem = await QuestionBankItem.create({
        courseId: new mongoose.Types.ObjectId(ctx.course1Id),
        authorTeacherId: new mongoose.Types.ObjectId(ctx.teacher1Id),
        type: QuestionType.SHORT_ANSWER,
        prompt: 'Analyze the given state machine diagram:',
        correctAnswer: 'state 3',
        defaultPoints: 4,
        difficulty: QuestionDifficulty.HARD,
        image: {
          url: 'https://res.cloudinary.com/test/image/upload/fsm.png',
          publicId: 'exam-system/question-bank/fsm-diagram',
          filename: 'fsm.png',
          format: 'png',
          altText: 'Finite state machine transition diagram',
        },
      });

      // 2. Create Draft Exam
      const exam = await Exam.create({
        courseId: new mongoose.Types.ObjectId(ctx.course1Id),
        classId: new mongoose.Types.ObjectId(ctx.class1Id),
        termId: new mongoose.Types.ObjectId(ctx.termId),
        teacherId: new mongoose.Types.ObjectId(ctx.teacher1Id),
        title: 'Midterm with Imported Bank Diagram',
        totalMarks: 0,
        durationMinutes: 90,
        availableFrom: new Date('2026-10-01'),
        availableTo: new Date('2026-10-02'),
      });

      // 3. Import bank item into exam
      const importRes = await request(app)
        .post(`/api/exams/${exam._id}/questions/import-bank`)
        .set('Authorization', `Bearer ${ctx.teacher1Token}`)
        .send({
          bankItemIds: [bankItem._id.toString()],
        });

      expect(importRes.status).toBe(201);
      expect(importRes.body.data.importedCount).toBe(1);

      // Verify exam Question has preserved image
      const importedQ = await Question.findOne({
        examId: exam._id,
        questionBankItemId: bankItem._id,
      });
      expect(importedQ).not.toBeNull();
      expect(importedQ?.image).toBeDefined();
      expect(importedQ?.image?.publicId).toBe('exam-system/question-bank/fsm-diagram');
      expect(importedQ?.image?.altText).toBe('Finite state machine transition diagram');

      // 4. Because exam question references this publicId, deleting bank item will NOT delete Cloudinary asset!
      const destroyResult = await destroyCloudinaryImage('exam-system/question-bank/fsm-diagram', {
        excludeQuestionBankItemIds: [bankItem._id],
      });
      expect(destroyResult.deleted).toBe(false);
      expect(destroyResult.skippedReason).toBe('referenced_by_other_questions');
    });
  });
});
