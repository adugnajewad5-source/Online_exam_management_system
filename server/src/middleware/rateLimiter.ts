import rateLimit from 'express-rate-limit';
import { AuditAction, AuditCategory } from '@exam-system/shared';
import { env } from '../config/env';
import { recordAuditEvent } from '../modules/audit/audit.service';
import { auditRateLimiter } from '../modules/audit/auditRateLimiter';

/**
 * Normalizes an account identifier (email) for rate-limiting key generation.
 * If the email is missing, non-string, or empty, falls back to the client IP
 * to ensure malformed requests cannot bypass rate limiting.
 */
export function normalizeAccountKey(rawEmail: unknown, clientIp: string): string {
  if (typeof rawEmail === 'string') {
    const trimmed = rawEmail.trim().toLowerCase();
    if (trimmed) {
      return `email:${trimmed}`;
    }
  }
  const safeIp = (clientIp || '127.0.0.1').replace(/^::ffff:/, '').trim().toLowerCase();
  return `ip:${safeIp}`;
}

/**
 * General API volumetric limiter.
 * 100 requests per minute per IP (1000 in test mode).
 */
export const generalLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: env.NODE_ENV === 'test' ? 1000 : 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: { code: 'RATE_LIMITED', message: 'Too many requests' },
  },
  handler: (_req, res, _next, options) => {
    auditRateLimiter.recordSuppression('GENERAL');
    void recordAuditEvent({
      action: AuditAction.SECURITY_RATE_LIMIT_EXCEEDED,
      category: AuditCategory.SECURITY,
      actor: { type: 'ANONYMOUS', role: 'guest' },
      details: { limiter: 'GENERAL', windowSeconds: 60 },
    }).catch(() => {});
    res.status(options.statusCode).send(options.message);
  },
});

/**
 * Tier 1: IP volumetric limiter for authentication endpoints.
 * Allows campus labs / shared university NAT IPs up to 100 requests per 15 minutes.
 */
export const authIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many sign-in attempts from this network. Please try again later.',
    },
  },
  handler: (_req, res, _next, options) => {
    auditRateLimiter.recordSuppression('AUTH_IP');
    void recordAuditEvent({
      action: AuditAction.SECURITY_RATE_LIMIT_EXCEEDED,
      category: AuditCategory.SECURITY,
      actor: { type: 'ANONYMOUS', role: 'guest' },
      details: { limiter: 'AUTH_IP', windowSeconds: 900 },
    }).catch(() => {});
    res.status(options.statusCode).send(options.message);
  },
});

/**
 * Tier 2: Account-based brute-force limiter for login.
 * Tracks failed attempts per normalized email address.
 * 5 failed attempts per 15 minutes (50 in test mode).
 * Uses skipSuccessfulRequests: true so successful logins do not consume quota.
 */
export const authAccountLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.NODE_ENV === 'test' ? 50 : 5,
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
  handler: (_req, res, _next, options) => {
    auditRateLimiter.recordSuppression('AUTH_ACCOUNT');
    void recordAuditEvent({
      action: AuditAction.RATE_LIMIT_AUTH_ACCOUNT_EXCEEDED,
      category: AuditCategory.SECURITY,
      actor: { type: 'ANONYMOUS', role: 'guest' },
      details: { limiter: 'AUTH_ACCOUNT', windowSeconds: 900 },
    }).catch(() => {});
    res.status(options.statusCode).send(options.message);
  },
});

/**
 * Registration rate limiter.
 * 5 registration attempts per hour per IP (100 in test mode).
 */
export const registrationLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: env.NODE_ENV === 'test' ? 100 : 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many registration attempts',
    },
  },
  handler: (_req, res, _next, options) => {
    auditRateLimiter.recordSuppression('REGISTRATION');
    void recordAuditEvent({
      action: AuditAction.SECURITY_RATE_LIMIT_EXCEEDED,
      category: AuditCategory.SECURITY,
      actor: { type: 'ANONYMOUS', role: 'guest' },
      details: { limiter: 'REGISTRATION', windowSeconds: 3600 },
    }).catch(() => {});
    res.status(options.statusCode).send(options.message);
  },
});

/**
 * IP volumetric limiter for public self-service password recovery requests.
 * 30 requests per 15 minutes per IP (100 in test mode).
 */
export const passwordResetRequestIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.NODE_ENV === 'test' ? 100 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many password recovery requests. Please try again later.',
    },
  },
  handler: (_req, res, _next, options) => {
    auditRateLimiter.recordSuppression('AUTH_IP');
    void recordAuditEvent({
      action: AuditAction.SECURITY_RATE_LIMIT_EXCEEDED,
      category: AuditCategory.SECURITY,
      actor: { type: 'ANONYMOUS', role: 'guest' },
      details: { limiter: 'PASSWORD_RESET_REQUEST_IP', windowSeconds: 900 },
    }).catch(() => {});
    res.status(options.statusCode).send(options.message);
  },
});

/**
 * Per-account limiter for self-service password recovery requests.
 * 5 requests per 15 minutes per normalized email address (50 in test mode).
 */
export const passwordResetRequestAccountLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.NODE_ENV === 'test' ? 50 : 5,
  keyGenerator: (req) => normalizeAccountKey(req.body?.email, req.ip || '127.0.0.1'),
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  message: {
    success: false,
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many recovery attempts for this account. Please try again in 15 minutes.',
    },
  },
  handler: (_req, res, _next, options) => {
    auditRateLimiter.recordSuppression('AUTH_ACCOUNT');
    void recordAuditEvent({
      action: AuditAction.RATE_LIMIT_AUTH_ACCOUNT_EXCEEDED,
      category: AuditCategory.SECURITY,
      actor: { type: 'ANONYMOUS', role: 'guest' },
      details: { limiter: 'PASSWORD_RESET_ACCOUNT', windowSeconds: 900 },
    }).catch(() => {});
    res.status(options.statusCode).send(options.message);
  },
});

/**
 * Token validation and submission limiter for /reset-password endpoints.
 * 20 attempts per 15 minutes per IP (100 in test mode).
 */
export const passwordResetTokenLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.NODE_ENV === 'test' ? 100 : 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many password reset verification attempts. Please try again later.',
    },
  },
  handler: (_req, res, _next, options) => {
    auditRateLimiter.recordSuppression('AUTH_IP');
    void recordAuditEvent({
      action: AuditAction.SECURITY_RATE_LIMIT_EXCEEDED,
      category: AuditCategory.SECURITY,
      actor: { type: 'ANONYMOUS', role: 'guest' },
      details: { limiter: 'PASSWORD_RESET_TOKEN', windowSeconds: 900 },
    }).catch(() => {});
    res.status(options.statusCode).send(options.message);
  },
});

/**
 * Admin-initiated password reset limiter.
 * 30 reset dispatches per 15 minutes per admin account/IP (100 in test mode).
 */
export const adminPasswordResetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.NODE_ENV === 'test' ? 100 : 30,
  keyGenerator: (req) => (req.user?.id ? `admin:${req.user.id}` : `ip:${req.ip || '127.0.0.1'}`),
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  message: {
    success: false,
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many password reset requests dispatched. Please wait a few minutes.',
    },
  },
  handler: (req, res, _next, options) => {
    auditRateLimiter.recordSuppression('GENERAL');
    void recordAuditEvent({
      action: AuditAction.SECURITY_RATE_LIMIT_EXCEEDED,
      category: AuditCategory.SECURITY,
      actor: {
        type: req.user?.id ? 'AUTHENTICATED' : 'ANONYMOUS',
        id: req.user?.id,
        role: req.user?.role ?? 'admin',
      },
      details: { limiter: 'ADMIN_PASSWORD_RESET', windowSeconds: 900 },
    }).catch(() => {});
    res.status(options.statusCode).send(options.message);
  },
});
