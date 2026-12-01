/**
 * Centralized Audit Logging Integration & Security Test Suite.
 */
import type { Express } from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { AuditAction, AuditCategory, UserRole, UserStatus } from '@exam-system/shared';
import { env } from '../../config/env';
import { AuditLog } from '../../models/auditLog.model';
import {
  recordAuditEvent,
  extractSafeErrorName,
  extractSafeErrorCode,
  logSafeAuditFailure,
} from './audit.service';
import { serializeAuditLog } from './audit.controller';
import { auditRateLimiter } from './auditRateLimiter';

let memory: MongoMemoryReplSet | undefined;
let app: Express;
let adminToken: string;
let teacherToken: string;
let studentToken: string;
let adminUserId: string;

const DEFAULT_PASSWORD = 'Password123!@#';

async function getAccessToken(email: string, password = DEFAULT_PASSWORD): Promise<string> {
  const response = await request(app)
    .post('/api/auth/login')
    .send({ email, password });
  if (response.status !== 200 || !response.body.data?.accessToken) {
    throw new Error(`Failed to log in as ${email}: ${JSON.stringify(response.body)}`);
  }
  return response.body.data.accessToken;
}

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'test-only-secret-that-is-never-used-outside-this-suite';
  process.env.JWT_ACCESS_EXPIRES = '15m';
  process.env.JWT_REFRESH_EXPIRES = '7d';
  process.env.UNIVERSITY_EMAIL_DOMAIN = 'university.edu';
  process.env.INITIAL_ADMIN_EMAIL_EXCEPTION = 'adugna5@gmail.com';

  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }

  memory = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  process.env.MONGODB_URI = memory.getUri('audit_integration_test');

  const database = await import('../../config/database');
  const application = await import('../../app');
  const { User } = await import('../auth/user.model');
  const { AuthSession } = await import('../auth/session.model');

  app = application.default;
  await database.connectDatabase();
  await User.init();
  await AuthSession.init();
  await AuditLog.init();

  const passwordHash = await bcrypt.hash(DEFAULT_PASSWORD, 4);
  const domain = env.UNIVERSITY_EMAIL_DOMAIN;
  const adminEmail = `admin@${domain}`;
  const teacherEmail = `teacher@${domain}`;
  const studentEmail = `student@${domain}`;

  const admin = await User.create({
    name: 'Admin User',
    email: adminEmail,
    passwordHash,
    role: UserRole.ADMIN,
    status: UserStatus.ACTIVE,
  });
  adminUserId = admin.id;

  await User.create({
    name: 'Teacher User',
    email: teacherEmail,
    passwordHash,
    role: UserRole.TEACHER,
    status: UserStatus.ACTIVE,
  });

  await User.create({
    name: 'Student User',
    email: studentEmail,
    passwordHash,
    role: UserRole.STUDENT,
    status: UserStatus.ACTIVE,
    applicationStatus: 'approved',
    studentFid: 'FID-2026-000001',
  });

  adminToken = await getAccessToken(adminEmail);
  teacherToken = await getAccessToken(teacherEmail);
  studentToken = await getAccessToken(studentEmail);
});

afterEach(async () => {
  auditRateLimiter._resetForTesting();
  await AuditLog.deleteMany({});
});

afterAll(async () => {
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  if (memory) await memory.stop();
});

describe('Audit Logging API and Security Validation', () => {
  describe('Access Control', () => {
    it('rejects unauthenticated requests with 401', async () => {
      const res = await request(app).get('/api/audit');
      expect(res.status).toBe(401);
    });

    it('rejects student requests with 403', async () => {
      const res = await request(app)
        .get('/api/audit')
        .set('Authorization', `Bearer ${studentToken}`);
      expect(res.status).toBe(403);
    });

    it('rejects teacher requests with 403', async () => {
      const res = await request(app)
        .get('/api/audit')
        .set('Authorization', `Bearer ${teacherToken}`);
      expect(res.status).toBe(403);
    });

    it('allows admin requests with 200', async () => {
      const res = await request(app)
        .get('/api/audit')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data.items)).toBe(true);
    });
  });

  describe('Pagination Boundary Ceiling (10,000 documents max)', () => {
    it('accepts page * limit <= 10,000', async () => {
      const res = await request(app)
        .get('/api/audit?page=500&limit=20')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.page).toBe(500);
      expect(res.body.data.limit).toBe(20);
    });

    it('rejects page * limit > 10,000 with HTTP 422 Unprocessable Entity', async () => {
      const res = await request(app)
        .get('/api/audit?page=501&limit=20')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(422);
      expect(res.body.error.message).toContain('exceeds the maximum query ceiling of 10,000');
    });

    it('rejects negative or zero page with HTTP 422', async () => {
      const res = await request(app)
        .get('/api/audit?page=0&limit=20')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(422);
    });
  });

  describe('Outbound DTO Validation & Privacy Isolation (Zero PII)', () => {
    it('returns serialized audit logs with zero email, zero IP, zero userAgent, and zero passwords', async () => {
      const fakeSessionTokenId = 'sess_' + 'a'.repeat(32);
      await recordAuditEvent({
        action: AuditAction.LOGIN_SUCCESS,
        category: AuditCategory.AUTH,
        actor: { type: 'AUTHENTICATED', id: adminUserId, role: 'admin' },
        details: {
          userId: adminUserId,
          role: 'admin',
          sessionTokenId: fakeSessionTokenId,
        },
      });

      const res = await request(app)
        .get('/api/audit')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.items.length).toBe(1);

      const item = res.body.data.items[0];
      expect(item.action).toBe('LOGIN_SUCCESS');
      expect(item.category).toBe('AUTH');
      expect(item.actor.id).toBe(adminUserId);

      // Verify privacy constraints: PII keys MUST be undefined
      expect(item.actor.email).toBeUndefined();
      expect(item.ip).toBeUndefined();
      expect(item.userAgent).toBeUndefined();
      expect(item.details.email).toBeUndefined();
      expect(item.details.password).toBeUndefined();
      expect(item.details.token).toBeUndefined();
    });

    it('filters out malformed or corrupted documents safely without crashing', async () => {
      // Direct raw database insertion of a corrupted document with unknown action and extra nested keys
      await AuditLog.collection.insertOne({
        action: 'MALFORMED_NONEXISTENT_ACTION',
        category: 'INVALID_CATEGORY',
        actor: { type: 'UNKNOWN', role: 'hacker' },
        details: { leakedSecret: 'pass123', ip: '1.2.3.4' },
        createdAt: new Date(),
      });

      // Valid record
      await recordAuditEvent({
        action: AuditAction.LOGOUT,
        category: AuditCategory.AUTH,
        actor: { type: 'AUTHENTICATED', id: adminUserId, role: 'admin' },
        details: { userId: adminUserId },
      });

      const res = await request(app)
        .get('/api/audit')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      // Malformed document was safely dropped; only the 1 valid record returned
      expect(res.body.data.items.length).toBe(1);
      expect(res.body.data.items[0].action).toBe('LOGOUT');
    });

    it('serializeAuditLog rejects unexpected nested properties or mismatched categories', () => {
      const badCategoryDoc = {
        _id: new mongoose.Types.ObjectId(),
        action: AuditAction.LOGIN_SUCCESS,
        category: AuditCategory.EXAM, // MISMATCHED: LOGIN_SUCCESS must be AUTH
        actor: { type: 'AUTHENTICATED', id: adminUserId, role: 'admin' },
        details: { userId: adminUserId, role: 'admin', sessionTokenId: 'token123' },
        createdAt: new Date(),
      };
      expect(serializeAuditLog(badCategoryDoc)).toBeNull();

      const unexpectedKeyDoc = {
        _id: new mongoose.Types.ObjectId(),
        action: AuditAction.LOGOUT,
        category: AuditCategory.AUTH,
        actor: { type: 'AUTHENTICATED', id: adminUserId, role: 'admin' },
        details: { userId: adminUserId, unexpectedSecret: 'leak' }, // Unexpected key rejected by .strict()
        createdAt: new Date(),
      };
      expect(serializeAuditLog(unexpectedKeyDoc)).toBeNull();
    });
  });

  describe('Safe Fallback Logger Defense', () => {
    it('sanitizes malicious custom error properties and protects against URI/secret injection', () => {
      const maliciousError = {
        name: 'mongodb+srv://admin:superSecretPassword@cluster.mongodb.net/test',
        code: "DROP TABLE users; SELECT * FROM 'secrets'",
        message: 'Fatal connection error to mongodb+srv://admin:superSecretPassword@cluster.mongodb.net',
      };

      const safeName = extractSafeErrorName(maliciousError);
      const safeCode = extractSafeErrorCode(maliciousError);

      expect(safeName).toBe('UnknownError'); // Invalid characters stripped, fallback applied
      expect(safeCode).toBeUndefined(); // Special characters rejected
    });

    it('accepts standard alphanumeric error names and integer error codes', () => {
      const standardError = new Error('Database connection timed out');
      standardError.name = 'MongoNetworkError';
      (standardError as any).code = 11000;

      expect(extractSafeErrorName(standardError)).toBe('MongoNetworkError');
      expect(extractSafeErrorCode(standardError)).toBe(11000);
    });
  });

  describe('Transaction Atomicity & Rate Limiter Integration', () => {
    it('critical: true aborts transaction when audit write fails', async () => {
      const session = await mongoose.startSession();
      let transactionExecuted = false;

      try {
        await session.withTransaction(async () => {
          transactionExecuted = true;
          // Attempting to record audit with invalid details will throw because critical: true
          await recordAuditEvent({
            action: AuditAction.STUDENT_REGISTER,
            category: AuditCategory.AUTH,
            actor: { type: 'ANONYMOUS', role: 'student' },
            details: { userId: 'invalid-non-objectid-format' } as any,
            session,
            critical: true,
          });
        });
      } catch (err) {
        // Expected transaction abort
      } finally {
        await session.endSession();
      }

      expect(transactionExecuted).toBe(true);
      // Verify no audit log persisted
      const count = await AuditLog.countDocuments();
      expect(count).toBe(0);
    });

    it('non-critical audit writes are suppressed when write ceiling quota is exhausted', async () => {
      // Exhaust the 60 quota permits
      for (let i = 0; i < 60; i++) {
        auditRateLimiter.tryAcquire();
      }

      // Next non-critical write should be suppressed by auditRateLimiter and not written to Mongo
      await recordAuditEvent({
        action: AuditAction.LOGIN_FAILURE,
        category: AuditCategory.AUTH,
        actor: { type: 'ANONYMOUS', role: 'ANONYMOUS' },
        details: { reason: 'Invalid credentials' },
        critical: false,
      });

      const count = await AuditLog.countDocuments();
      expect(count).toBe(0); // Suppressed from MongoDB
      expect(auditRateLimiter.getTotalSuppressedCount()).toBe(1);
    });
  });
});
