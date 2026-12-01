/**
 * Centralized Audit Logging Service.
 * Implements:
 * - Application-level append-only audit logging; database-level immutability is not guaranteed.
 * - Atomic transaction participation (critical: true commits or aborts with business mutation).
 * - Exact sliding-window non-critical write bounding (<= 60 writes per rolling 60s).
 * - Safe Winston fallback logging with strict 8-field allowlist and regex sanitization.
 * - Periodic and graceful shutdown burst summary flushes.
 */
import mongoose, { ClientSession } from 'mongoose';
import {
  AuditAction,
  AuditCategory,
  AuditActor,
  AuditTarget,
  ActionDetailsMap,
  actionCategoryMap,
} from '@exam-system/shared';
import { logger } from '../../config/logger';
import { AuditLog } from '../../models/auditLog.model';
import { auditActionSchemas } from './audit.schemas';
import {
  auditRateLimiter,
  validateSafeSuppressedCount,
  BurstStatsSnapshot,
} from './auditRateLimiter';

export interface RecordAuditOptions<A extends AuditAction = AuditAction> {
  action: A;
  category: AuditCategory;
  actor: AuditActor;
  target?: AuditTarget | undefined;
  details: ActionDetailsMap[A];
  session?: ClientSession | undefined;
  critical?: boolean | undefined;
}

// ── Strict 8-Field Safe Fallback Logging Contract ────────────────────────────

export interface SafeAuditFailureLog {
  eventCode: 'AUDIT_WRITE_FAILURE';
  action: AuditAction;
  category: AuditCategory;
  actorType: 'AUTHENTICATED' | 'ANONYMOUS' | 'SYSTEM';
  targetType: string | undefined;
  timestamp: string;
  errorName: string;
  errorCode: string | number | undefined;
  suppressedCount?: number | undefined;
}

const SAFE_NAME_REGEX = /^[A-Za-z0-9_]{1,50}$/;
const SAFE_CODE_REGEX = /^[A-Za-z0-9_-]{1,30}$/;
const SAFE_TARGET_REGEX = /^[A-Z_]{1,30}$/;

export function extractSafeErrorName(error: unknown): string {
  if (error instanceof Error && typeof error.name === 'string') {
    const trimmed = error.name.trim();
    if (SAFE_NAME_REGEX.test(trimmed)) {
      return trimmed;
    }
  }
  return 'UnknownError';
}

export function extractSafeErrorCode(error: unknown): string | number | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const candidate = (error as { code: unknown }).code;
    if (typeof candidate === 'number' && Number.isSafeInteger(candidate)) {
      return candidate;
    }
    if (typeof candidate === 'string') {
      const trimmed = candidate.trim();
      if (SAFE_CODE_REGEX.test(trimmed)) {
        return trimmed;
      }
    }
  }
  return undefined;
}

export function sanitizeTargetType(targetType?: string): string | undefined {
  if (typeof targetType === 'string') {
    const trimmed = targetType.trim();
    if (SAFE_TARGET_REGEX.test(trimmed)) {
      return trimmed;
    }
  }
  return undefined;
}

export function logSafeAuditFailure(
  action: AuditAction,
  category: AuditCategory,
  actorType: 'AUTHENTICATED' | 'ANONYMOUS' | 'SYSTEM',
  targetType: string | undefined,
  error: unknown,
  suppressedCount?: number,
): void {
  const safeLog: SafeAuditFailureLog = {
    eventCode: 'AUDIT_WRITE_FAILURE',
    action,
    category,
    actorType,
    targetType: sanitizeTargetType(targetType),
    timestamp: new Date().toISOString(),
    errorName: extractSafeErrorName(error),
    errorCode: extractSafeErrorCode(error),
    ...(suppressedCount !== undefined
      ? { suppressedCount: validateSafeSuppressedCount(suppressedCount) }
      : {}),
  };

  logger.error('Centralized audit write failed', safeLog);
}

// ── Core Service Functions ───────────────────────────────────────────────────

/**
 * Records an immutable audit event.
 * If critical: true, participates in the caller's Mongoose transaction; if the audit write
 * fails, the error is re-thrown so the transaction aborts atomically.
 * If critical: false, write ceiling quota is checked; rate-limited events are suppressed.
 */
export async function recordAuditEvent<A extends AuditAction>(
  options: RecordAuditOptions<A>,
): Promise<void> {
  const { action, category, actor, target, details, session, critical } = options;

  // 1. Runtime schema validation against strict action schema
  const schema = auditActionSchemas[action];
  if (!schema) {
    logger.error(`Unknown audit action: ${action}`);
    return;
  }

  const parseResult = schema.safeParse(details);
  if (!parseResult.success) {
    logger.error(`Audit details schema validation failed for action: ${action}`, {
      action,
      category,
      errors: parseResult.error.flatten(),
    });
    if (critical) {
      throw new Error(`Audit validation failed for critical action: ${action}`);
    }
    return;
  }

  // 2. Sliding-window rate limiter check for non-critical writes
  if (!critical) {
    const admitted = auditRateLimiter.tryAcquire();
    if (!admitted) {
      // Map action to limiter type
      let limiterType: 'AUTH_IP' | 'AUTH_ACCOUNT' | 'REGISTRATION' | 'GENERAL' = 'GENERAL';
      if (action === AuditAction.RATE_LIMIT_AUTH_ACCOUNT_EXCEEDED) {
        limiterType = 'AUTH_ACCOUNT';
      } else if (action === AuditAction.SECURITY_RATE_LIMIT_EXCEEDED) {
        limiterType = 'AUTH_IP';
      }
      auditRateLimiter.recordSuppression(limiterType);
      return; // Suppressed from MongoDB write
    }
  } else {
    auditRateLimiter.recordCriticalBypass();
  }

  // 3. Database write
  try {
    const docData = {
      action,
      category,
      actor: {
        type: actor.type,
        ...(actor.id ? { id: actor.id } : {}),
        role: actor.role,
      },
      ...(target ? { target: { type: target.type, id: target.id } } : {}),
      details: parseResult.data,
    };

    if (session) {
      await AuditLog.create([docData], { session });
    } else {
      await AuditLog.create(docData);
    }
  } catch (error) {
    logSafeAuditFailure(action, category, actor.type, target?.type, error);
    if (critical) {
      // Re-throw so caller's Mongoose transaction aborts atomically
      throw error;
    }
  }
}

// ── Summary Flushing (Periodic & Shutdown) ───────────────────────────────────

let flushIntervalTimer: NodeJS.Timeout | null = null;

export async function flushGlobalBurstSummary(isShutdown = false): Promise<void> {
  if (!auditRateLimiter.hasPendingSuppressed()) {
    return;
  }

  // In normal operation, summary writes consume 1 quota permit.
  // During shutdown, summary flushes bypass the limiter as a documented exception.
  if (!isShutdown) {
    const admitted = auditRateLimiter.tryAcquire();
    if (!admitted) {
      // Defer to next cycle
      return;
    }
  }

  const snapshot = auditRateLimiter.flushBurstStats();
  if (!snapshot) {
    return;
  }

  try {
    await AuditLog.create({
      action: AuditAction.SECURITY_GLOBAL_BURST_SUMMARY,
      category: AuditCategory.SECURITY,
      actor: {
        type: 'SYSTEM',
        role: 'SYSTEM',
      },
      target: {
        type: 'AUDIT_SYSTEM',
        id: '000000000000000000000000',
      },
      details: {
        suppressedCount: snapshot.suppressedCount,
        windowSeconds: 60,
        breakdown: {
          authIpSuppressed: snapshot.authIpSuppressed,
          authAccountSuppressed: snapshot.authAccountSuppressed,
          registrationSuppressed: snapshot.registrationSuppressed,
          generalSuppressed: snapshot.generalSuppressed,
          criticalBypassed: snapshot.criticalBypassed,
        },
        firstSuppressedAt: snapshot.firstSuppressedAt,
        lastSuppressedAt: snapshot.lastSuppressedAt,
      },
    });
  } catch (error) {
    logSafeAuditFailure(
      AuditAction.SECURITY_GLOBAL_BURST_SUMMARY,
      AuditCategory.SECURITY,
      'SYSTEM',
      'AUDIT_SYSTEM',
      error,
      snapshot.suppressedCount,
    );
  }
}

export function startAuditSummaryFlusher(intervalMs = 60_000): void {
  if (flushIntervalTimer) return;
  flushIntervalTimer = setInterval(() => {
    flushGlobalBurstSummary(false).catch((err) => {
      logger.error('Error during scheduled audit summary flush', {
        errorName: extractSafeErrorName(err),
      });
    });
  }, intervalMs);
  flushIntervalTimer.unref(); // Do not block process exit
}

export function stopAuditSummaryFlusher(): void {
  if (flushIntervalTimer) {
    clearInterval(flushIntervalTimer);
    flushIntervalTimer = null;
  }
}
