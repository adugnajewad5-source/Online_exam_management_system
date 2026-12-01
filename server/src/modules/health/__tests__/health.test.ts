import type { Express } from 'express';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

let memory: MongoMemoryReplSet | null = null;
let app: Express;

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
  process.env.MONGODB_URI = memory.getUri('health_test');

  const database = await import('../../../config/database');
  const application = await import('../../../app');
  app = application.default;

  await database.connectDatabase();
  await database.initializeDatabaseIndexes();
  await database.verifyTransactionReadiness();
});

afterAll(async () => {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  if (memory) {
    await memory.stop();
  }
});

describe('Health and Readiness API', () => {
  describe('GET /api/health/liveness', () => {
    it('returns HTTP 200 with ok status and uptime', async () => {
      const res = await request(app).get('/api/health/liveness');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('ok');
      expect(typeof res.body.data.uptime).toBe('number');
      expect(res.body.data.uptime).toBeGreaterThanOrEqual(0);
    });
  });

  describe('GET /api/health/readiness', () => {
    it('returns HTTP 200 when database, indexes, and transactions are ready', async () => {
      const res = await request(app).get('/api/health/readiness');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('ok');
      expect(res.body.data.database).toBe('connected');
      expect(res.body.data.indexes).toBe('ready');
      expect(res.body.data.transactions).toBe('supported');
      expect(typeof res.body.data.timestamp).toBe('string');
      expect(typeof res.body.data.uptime).toBe('number');
    });

    it('does not leak internal database names, cluster URLs, or replica set names', async () => {
      const res = await request(app).get('/api/health/readiness');
      const bodyStr = JSON.stringify(res.body);
      expect(bodyStr).not.toContain('mongodb://');
      expect(bodyStr).not.toContain('mongodb+srv://');
      expect(bodyStr).not.toContain('health_test');
      expect(bodyStr).not.toContain('replSet');
    });
  });

  describe('GET /api/health (Primary / Backwards Compatible)', () => {
    it('returns HTTP 200 with standard health indicators', async () => {
      const res = await request(app).get('/api/health');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('ok');
      expect(res.body.data.database).toBe('connected');
      expect(res.body.data.indexes).toBe('ready');
      expect(res.body.data.transactions).toBe('supported');
    });
  });
});
