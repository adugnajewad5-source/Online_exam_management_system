import express from 'express';
import request from 'supertest';
import rateLimit from 'express-rate-limit';
import { normalizeAccountKey } from '../../../middleware/rateLimiter';

describe('Authentication Rate Limiting Unit & Integration Tests', () => {
  describe('normalizeAccountKey', () => {
    it('normalizes valid emails to lowercase and trimmed string with email prefix', () => {
      expect(normalizeAccountKey('  STUDENT@University.EDU  ', '127.0.0.1')).toBe(
        'email:student@university.edu',
      );
      expect(normalizeAccountKey('Teacher.Smith@GinirPolytechnic.edu.et', '127.0.0.1')).toBe(
        'email:teacher.smith@ginirpolytechnic.edu.et',
      );
    });

    it('falls back to client IP when email is missing, null, undefined, or empty', () => {
      expect(normalizeAccountKey(null, '192.168.1.50')).toBe('ip:192.168.1.50');
      expect(normalizeAccountKey(undefined, '10.0.0.1')).toBe('ip:10.0.0.1');
      expect(normalizeAccountKey('', '172.16.0.2')).toBe('ip:172.16.0.2');
      expect(normalizeAccountKey('   ', '172.16.0.2')).toBe('ip:172.16.0.2');
      expect(normalizeAccountKey(12345, '10.0.0.5')).toBe('ip:10.0.0.5');
      expect(normalizeAccountKey({}, '10.0.0.5')).toBe('ip:10.0.0.5');
    });

    it('normalizes IPv4-mapped IPv6 addresses in fallback IP keys', () => {
      expect(normalizeAccountKey(null, '::ffff:192.168.1.100')).toBe('ip:192.168.1.100');
      expect(normalizeAccountKey('', '::ffff:10.20.30.40')).toBe('ip:10.20.30.40');
    });
  });

  describe('Account-Based Brute-Force Limiting with skipSuccessfulRequests', () => {
    let testApp: express.Application;

    beforeEach(() => {
      testApp = express();
      testApp.set('trust proxy', 1);
      testApp.use(express.json());

      const testAccountLimiter = rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 5,
        skipSuccessfulRequests: true,
        keyGenerator: (req) => normalizeAccountKey(req.body?.email, req.ip || '127.0.0.1'),
        standardHeaders: true,
        legacyHeaders: false,
        validate: false,
        message: {
          success: false,
          error: {
            code: 'RATE_LIMITED',
            message: 'Too many failed sign-in attempts. Please try again in 15 minutes.',
          },
        },
      });

      testApp.post('/test-login', testAccountLimiter, (req, res) => {
        const { email, password } = req.body;
        if (password === 'correct-password') {
          res.status(200).json({ success: true, user: email });
        } else {
          res.status(401).json({ success: false, error: 'Invalid credentials' });
        }
      });
    });

    it('locks out an account after 5 consecutive failed login attempts', async () => {
      for (let i = 0; i < 5; i++) {
        const res = await request(testApp)
          .post('/test-login')
          .send({ email: 'target@university.edu', password: 'wrong-password' });
        expect(res.status).toBe(401);
      }

      const lockedOutRes = await request(testApp)
        .post('/test-login')
        .send({ email: 'target@university.edu', password: 'wrong-password' });

      expect(lockedOutRes.status).toBe(429);
      expect(lockedOutRes.body.success).toBe(false);
      expect(lockedOutRes.body.error.code).toBe('RATE_LIMITED');
      expect(lockedOutRes.body.error.message).toBe(
        'Too many failed sign-in attempts. Please try again in 15 minutes.',
      );
    });

    it('does not increment counter on successful login when skipSuccessfulRequests is true', async () => {
      for (let i = 0; i < 10; i++) {
        const res = await request(testApp)
          .post('/test-login')
          .send({ email: 'gooduser@university.edu', password: 'correct-password' });
        expect(res.status).toBe(200);
      }

      // Next failed attempt is only attempt #1
      const failRes = await request(testApp)
        .post('/test-login')
        .send({ email: 'gooduser@university.edu', password: 'wrong-password' });
      expect(failRes.status).toBe(401);
    });

    it('simulates shared university NAT lab: locks out User A while allowing User B from the same IP', async () => {
      // User A fails 5 times
      for (let i = 0; i < 5; i++) {
        const res = await request(testApp)
          .post('/test-login')
          .set('X-Forwarded-For', '203.0.113.10')
          .send({ email: 'userA@university.edu', password: 'wrong' });
        expect(res.status).toBe(401);
      }

      // User A attempt #6 is locked out
      const userALocked = await request(testApp)
        .post('/test-login')
        .set('X-Forwarded-For', '203.0.113.10')
        .send({ email: 'userA@university.edu', password: 'wrong' });
      expect(userALocked.status).toBe(429);

      // User B from the exact same NAT IP logs in successfully
      const userBSuccess = await request(testApp)
        .post('/test-login')
        .set('X-Forwarded-For', '203.0.113.10')
        .send({ email: 'userB@university.edu', password: 'correct-password' });
      expect(userBSuccess.status).toBe(200);
    });

    it('returns uniform 429 response regardless of whether email exists (enumeration defense)', async () => {
      for (let i = 0; i < 5; i++) {
        await request(testApp)
          .post('/test-login')
          .send({ email: 'nonexistent@university.edu', password: 'wrong' });
      }

      const res = await request(testApp)
        .post('/test-login')
        .send({ email: 'nonexistent@university.edu', password: 'wrong' });

      expect(res.status).toBe(429);
      expect(res.body.error.code).toBe('RATE_LIMITED');
      expect(res.body.error.message).toBe(
        'Too many failed sign-in attempts. Please try again in 15 minutes.',
      );
    });

    it('safely handles malformed and missing email payloads under IP fallback bucket', async () => {
      for (let i = 0; i < 5; i++) {
        const res = await request(testApp)
          .post('/test-login')
          .send({ email: null, password: 'wrong' });
        expect(res.status).toBe(401);
      }

      const res = await request(testApp)
        .post('/test-login')
        .send({ email: null, password: 'wrong' });
      expect(res.status).toBe(429);
    });
  });
});
