/**
 * Durable Cloudinary Asset Cleanup Service & Bounded Retry Sweeper.
 *
 * Design principles:
 * - Persists cleanup intent to MongoDB (`CloudinaryCleanupJob`) BEFORE attempting deletion,
 *   ensuring crash/restart recovery via boot catch-up and recurring bounded sweeps.
 * - Verifies `User.exists({ 'profilePhoto.publicId': publicId })` immediately before calling
 *   Cloudinary destroy, guaranteeing an active user profile photo can never be deleted.
 * - Idempotent: Cloudinary `not found` and duplicate enqueues resolve cleanly.
 * - Bounded retries: exponential backoff up to `maxAttempts`, then transitions to `DEAD_LETTER`.
 * - Zero secret/token leakage in persisted `lastError` or structured logs.
 */

import crypto from 'crypto';
import mongoose from 'mongoose';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { conflict, notFound } from '../../middleware/errorHandler';
import { User } from '../auth/user.model';
import {
  CloudinaryCleanupJob,
  CloudinaryCleanupReason,
  CloudinaryCleanupStatus,
  type CloudinaryCleanupJobDocument,
} from './cloudinaryCleanup.model';

export const DEFAULT_MAX_CLEANUP_ATTEMPTS = 5;
export const CLEANUP_LOCK_STALE_MS = 5 * 60 * 1000; // 5 minutes
export const CLEANUP_BASE_BACKOFF_MS = 30 * 1000; // 30s -> 60s -> 120s -> 240s -> 480s
export const CLEANUP_MAX_BACKOFF_MS = 60 * 60 * 1000; // 1 hour

export interface DestroyAssetResult {
  deleted: boolean;
  skippedBecauseReferenced?: boolean;
  error?: string;
}

export interface CleanupSweepStats {
  batchesProcessed: number;
  discovered: number;
  completed: number;
  skippedReferenced: number;
  retried: number;
  deadLettered: number;
  durationMs: number;
}

export interface CleanupStatusCounts {
  pending: number;
  completed: number;
  deadLetter: number;
}

export interface PublicCleanupJobDto {
  id: string;
  publicId: string;
  userId?: string | undefined;
  reason: CloudinaryCleanupReason;
  status: CloudinaryCleanupStatus;
  attempts: number;
  maxAttempts: number;
  nextRetryAt: string;
  lastError?: string | undefined;
  createdAt: string;
  updatedAt: string;
}

export interface DeadLetterCleanupListResult {
  items: PublicCleanupJobDto[];
  counts: CleanupStatusCounts;
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export function isCloudinaryConfigured(): boolean {
  return Boolean(
    env.CLOUDINARY_CLOUD_NAME &&
      env.CLOUDINARY_API_KEY &&
      env.CLOUDINARY_API_SECRET,
  );
}

/**
 * Sanitizes error messages so API keys, secrets, or tokens are never written to MongoDB or logs.
 */
function sanitizeCleanupError(errorMsg: string): string {
  let clean = errorMsg.slice(0, 450);
  if (env.CLOUDINARY_API_SECRET) {
    clean = clean.split(env.CLOUDINARY_API_SECRET).join('[REDACTED]');
  }
  if (env.CLOUDINARY_API_KEY) {
    clean = clean.split(env.CLOUDINARY_API_KEY).join('[REDACTED]');
  }
  return clean;
}

/**
 * Destroys a Cloudinary asset by `publicId` via the signed REST API.
 * Never throws; returns structured outcome.
 */
export async function destroyCloudinaryAsset(publicId: string): Promise<DestroyAssetResult> {
  if (!publicId || typeof publicId !== 'string') {
    return { deleted: false, error: 'missing_public_id' };
  }

  if (!isCloudinaryConfigured()) {
    logger.warn('[Cloudinary] Cannot destroy asset: Cloudinary credentials not configured', {
      publicId,
    });
    return { deleted: false, error: 'cloudinary_not_configured' };
  }

  try {
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const stringToSign = `public_id=${publicId}&timestamp=${timestamp}${env.CLOUDINARY_API_SECRET}`;
    const signature = crypto.createHash('sha1').update(stringToSign).digest('hex');

    const formData = new FormData();
    formData.append('public_id', publicId);
    formData.append('api_key', env.CLOUDINARY_API_KEY!);
    formData.append('timestamp', timestamp);
    formData.append('signature', signature);

    const endpoint = `https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/image/destroy`;
    const response = await fetch(endpoint, {
      method: 'POST',
      body: formData,
      signal: AbortSignal.timeout(5000),
    });

    const result = (await response.json()) as {
      result?: string;
      error?: { message?: string };
    };

    if (!response.ok || (result.result !== 'ok' && result.result !== 'not found')) {
      const errMsg = sanitizeCleanupError(result.error?.message || `result_${result.result ?? response.status}`);
      logger.warn('[Cloudinary] Destroy returned non-ok result', {
        publicId,
        status: response.status,
        error: errMsg,
      });
      return { deleted: false, error: errMsg };
    }

    return { deleted: true };
  } catch (error) {
    const errMsg = sanitizeCleanupError(error instanceof Error ? error.message : 'network_error');
    logger.warn('[Cloudinary] Failed to destroy asset', { publicId, error: errMsg });
    return { deleted: false, error: errMsg };
  }
}

/**
 * Computes bounded exponential backoff delay in milliseconds.
 */
export function computeRetryBackoffMs(attemptsAlreadyMade: number): number {
  const delay = CLEANUP_BASE_BACKOFF_MS * Math.pow(2, Math.max(0, attemptsAlreadyMade));
  return Math.min(delay, CLEANUP_MAX_BACKOFF_MS);
}

/**
 * Idempotently records a Cloudinary asset cleanup job in MongoDB.
 */
export async function enqueueCloudinaryCleanup(params: {
  publicId: string;
  userId?: string | undefined;
  reason: CloudinaryCleanupReason;
  maxAttempts?: number;
}): Promise<void> {
  if (!params.publicId) return;

  try {
    await CloudinaryCleanupJob.updateOne(
      { publicId: params.publicId },
      {
        $setOnInsert: {
          publicId: params.publicId,
          ...(params.userId && mongoose.isValidObjectId(params.userId)
            ? { userId: new mongoose.Types.ObjectId(params.userId) }
            : {}),
          reason: params.reason,
          status: CloudinaryCleanupStatus.PENDING,
          attempts: 0,
          maxAttempts: params.maxAttempts ?? DEFAULT_MAX_CLEANUP_ATTEMPTS,
          nextRetryAt: new Date(),
          lockedAt: null,
          completedAt: null,
        },
      },
      { upsert: true },
    );
  } catch (err) {
    logger.error('[CloudinaryCleanup] Failed to persist cleanup job', {
      publicId: params.publicId,
      reason: params.reason,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

/**
 * Executes a claimed `CloudinaryCleanupJob`, checking active DB references before deletion.
 */
async function executeClaimedCleanupJob(
  job: CloudinaryCleanupJobDocument,
): Promise<'completed' | 'skipped_referenced' | 'retried' | 'dead_lettered'> {
  // CRITICAL INVARIANT: Never destroy an asset currently referenced by any user's profilePhoto
  const activeReference = await User.exists({ 'profilePhoto.publicId': job.publicId });
  if (activeReference) {
    await CloudinaryCleanupJob.updateOne(
      { _id: job._id },
      {
        $set: {
          status: CloudinaryCleanupStatus.COMPLETED,
          lockedAt: null,
          completedAt: new Date(),
          lastError: 'skipped_still_referenced_by_user_profile',
        },
      },
    );
    return 'skipped_referenced';
  }

  const destroyResult = await destroyCloudinaryAsset(job.publicId);

  if (destroyResult.deleted) {
    await CloudinaryCleanupJob.updateOne(
      { _id: job._id },
      {
        $set: {
          status: CloudinaryCleanupStatus.COMPLETED,
          lockedAt: null,
          completedAt: new Date(),
        },
        $unset: { lastError: 1 },
      },
    );
    return 'completed';
  }

  const nextAttempts = job.attempts + 1;
  const sanitizedErr = sanitizeCleanupError(destroyResult.error || 'unknown_destroy_failure');

  if (nextAttempts >= job.maxAttempts) {
    await CloudinaryCleanupJob.updateOne(
      { _id: job._id },
      {
        $set: {
          status: CloudinaryCleanupStatus.DEAD_LETTER,
          attempts: nextAttempts,
          lockedAt: null,
          lastError: sanitizedErr,
        },
      },
    );
    logger.error('[CloudinaryCleanup] Job exhausted max retries and moved to DEAD_LETTER', {
      publicId: job.publicId,
      attempts: nextAttempts,
      lastError: sanitizedErr,
    });
    return 'dead_lettered';
  }

  const backoffMs = computeRetryBackoffMs(job.attempts);
  await CloudinaryCleanupJob.updateOne(
    { _id: job._id },
    {
      $set: {
        status: CloudinaryCleanupStatus.PENDING,
        attempts: nextAttempts,
        nextRetryAt: new Date(Date.now() + backoffMs),
        lockedAt: null,
        lastError: sanitizedErr,
      },
    },
  );
  return 'retried';
}

/**
 * Durably schedules an asset cleanup AND attempts immediate best-effort destruction.
 * If immediate destruction fails (or process crashes), the MongoDB job remains PENDING
 * for bounded exponential-backoff retry by the background sweeper.
 */
export async function scheduleAndAttemptAssetCleanup(params: {
  publicId: string;
  userId?: string | undefined;
  reason: CloudinaryCleanupReason;
}): Promise<DestroyAssetResult> {
  if (!params.publicId) {
    return { deleted: false, error: 'missing_public_id' };
  }

  // 1. Persist cleanup intent BEFORE attempting Cloudinary destroy
  await enqueueCloudinaryCleanup(params);

  // 2. Atomically claim this job so immediate attempt cannot collide with a concurrent sweeper
  const now = new Date();
  const staleLockThreshold = new Date(now.getTime() - CLEANUP_LOCK_STALE_MS);
  const claimed = await CloudinaryCleanupJob.findOneAndUpdate(
    {
      publicId: params.publicId,
      status: CloudinaryCleanupStatus.PENDING,
      $or: [{ lockedAt: null }, { lockedAt: { $lte: staleLockThreshold } }],
    },
    { $set: { lockedAt: now } },
    { new: true },
  );

  if (!claimed) {
    // Either already completed or currently being processed by sweeper
    return { deleted: false, error: 'already_claimed_or_completed' };
  }

  const outcome = await executeClaimedCleanupJob(claimed);
  if (outcome === 'skipped_referenced') {
    return { deleted: false, skippedBecauseReferenced: true };
  }
  return { deleted: outcome === 'completed' };
}

// ── Bounded Background Sweeper (Matches examExpiry.service.ts pattern) ────────

let cleanupSweeperTimer: NodeJS.Timeout | null = null;
let isCleanupSweepRunning = false;
let activeCleanupSweepPromise: Promise<CleanupSweepStats> | null = null;

/**
 * Runs a bounded pass over due `PENDING` Cloudinary cleanup jobs.
 */
export async function runCloudinaryCleanupSweepPass(options: {
  batchSize?: number;
  maxBatches?: number;
} = {}): Promise<CleanupSweepStats> {
  const batchSize = options.batchSize ?? 50;
  const maxBatches = options.maxBatches ?? 5;

  const stats: CleanupSweepStats = {
    batchesProcessed: 0,
    discovered: 0,
    completed: 0,
    skippedReferenced: 0,
    retried: 0,
    deadLettered: 0,
    durationMs: 0,
  };

  if (isCleanupSweepRunning) {
    return stats;
  }

  isCleanupSweepRunning = true;
  const startTime = Date.now();
  const processedIds = new Set<string>();

  try {
    for (let batch = 0; batch < maxBatches; batch++) {
      const now = new Date();
      const staleLockThreshold = new Date(now.getTime() - CLEANUP_LOCK_STALE_MS);

      const excludeObjectIds = Array.from(processedIds).map(
        (id) => new mongoose.Types.ObjectId(id),
      );

      const candidates = await CloudinaryCleanupJob.find({
        ...(excludeObjectIds.length > 0 ? { _id: { $nin: excludeObjectIds } } : {}),
        status: CloudinaryCleanupStatus.PENDING,
        nextRetryAt: { $lte: now },
        $or: [{ lockedAt: null }, { lockedAt: { $lte: staleLockThreshold } }],
      })
        .sort({ nextRetryAt: 1 })
        .limit(batchSize)
        .select('_id')
        .lean();

      if (candidates.length === 0) break;

      stats.batchesProcessed++;
      stats.discovered += candidates.length;

      for (const candidate of candidates) {
        const idStr = candidate._id.toString();
        processedIds.add(idStr);

        const claimNow = new Date();
        const claimStaleThreshold = new Date(claimNow.getTime() - CLEANUP_LOCK_STALE_MS);
        const claimed = await CloudinaryCleanupJob.findOneAndUpdate(
          {
            _id: candidate._id,
            status: CloudinaryCleanupStatus.PENDING,
            $or: [{ lockedAt: null }, { lockedAt: { $lte: claimStaleThreshold } }],
          },
          { $set: { lockedAt: claimNow } },
          { new: true },
        );

        if (!claimed) continue;

        const outcome = await executeClaimedCleanupJob(claimed);
        if (outcome === 'completed') stats.completed++;
        else if (outcome === 'skipped_referenced') stats.skippedReferenced++;
        else if (outcome === 'retried') stats.retried++;
        else stats.deadLettered++;
      }

      if (candidates.length < batchSize) break;
    }

    stats.durationMs = Date.now() - startTime;
    return stats;
  } finally {
    isCleanupSweepRunning = false;
  }
}

export async function runCloudinaryCleanupBootSweep(): Promise<CleanupSweepStats> {
  logger.info('Starting boot-time Cloudinary cleanup catch-up sweep...');
  const stats = await runCloudinaryCleanupSweepPass({ batchSize: 50, maxBatches: 5 });
  logger.info('Boot-time Cloudinary cleanup catch-up completed', { stats });
  return stats;
}

export function startCloudinaryCleanupSweeper(intervalMs = 60_000): void {
  if (cleanupSweeperTimer) {
    logger.warn('Cloudinary cleanup sweeper is already running');
    return;
  }

  logger.info(`Starting background Cloudinary cleanup sweeper (interval: ${intervalMs}ms)`);
  cleanupSweeperTimer = setInterval(() => {
    activeCleanupSweepPromise = runCloudinaryCleanupSweepPass().catch((err) => {
      logger.error('Unhandled error in Cloudinary cleanup sweep pass', {
        error: err instanceof Error ? err.message : String(err),
      });
      return {
        batchesProcessed: 0,
        discovered: 0,
        completed: 0,
        skippedReferenced: 0,
        retried: 0,
        deadLettered: 0,
        durationMs: 0,
      };
    });
  }, intervalMs);
  cleanupSweeperTimer.unref();
}

export async function stopCloudinaryCleanupSweeper(): Promise<void> {
  if (cleanupSweeperTimer) {
    clearInterval(cleanupSweeperTimer);
    cleanupSweeperTimer = null;
    logger.info('Background Cloudinary cleanup sweeper timer stopped');
  }

  if (activeCleanupSweepPromise) {
    try {
      await activeCleanupSweepPromise;
    } catch {
      // Ignore during shutdown
    }
    activeCleanupSweepPromise = null;
  }
}

// ── Admin Dead-Letter Visibility & Safe Reprocessing ────────────────────────

function mapCleanupJobToDto(doc: {
  _id: mongoose.Types.ObjectId | string;
  publicId: string;
  userId?: mongoose.Types.ObjectId | string | undefined;
  reason: CloudinaryCleanupReason;
  status: CloudinaryCleanupStatus;
  attempts: number;
  maxAttempts: number;
  nextRetryAt: Date;
  lastError?: string | undefined;
  createdAt: Date;
  updatedAt: Date;
}): PublicCleanupJobDto {
  return {
    id: doc._id.toString(),
    publicId: doc.publicId,
    ...(doc.userId ? { userId: doc.userId.toString() } : {}),
    reason: doc.reason,
    status: doc.status,
    attempts: doc.attempts,
    maxAttempts: doc.maxAttempts,
    nextRetryAt: doc.nextRetryAt.toISOString(),
    ...(doc.lastError ? { lastError: sanitizeCleanupError(doc.lastError) } : {}),
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

/**
 * Lists DEAD_LETTER Cloudinary cleanup jobs with pagination alongside live status counts.
 * Never returns credentials or unsanitized errors.
 */
export async function listDeadLetterCleanupJobs(options: {
  page: number;
  limit: number;
}): Promise<DeadLetterCleanupListResult> {
  const skip = (options.page - 1) * options.limit;

  const [deadLetterDocs, groupedCounts] = await Promise.all([
    CloudinaryCleanupJob.find({ status: CloudinaryCleanupStatus.DEAD_LETTER })
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(options.limit)
      .select('_id publicId userId reason status attempts maxAttempts nextRetryAt lastError createdAt updatedAt')
      .lean(),
    CloudinaryCleanupJob.aggregate<{ _id: CloudinaryCleanupStatus; count: number }>([
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
  ]);

  const counts: CleanupStatusCounts = {
    pending: 0,
    completed: 0,
    deadLetter: 0,
  };

  for (const row of groupedCounts) {
    if (row._id === CloudinaryCleanupStatus.PENDING) counts.pending = row.count;
    else if (row._id === CloudinaryCleanupStatus.COMPLETED) counts.completed = row.count;
    else if (row._id === CloudinaryCleanupStatus.DEAD_LETTER) counts.deadLetter = row.count;
  }

  const total = counts.deadLetter;
  const totalPages = Math.ceil(total / options.limit) || 1;

  return {
    items: deadLetterDocs.map(mapCleanupJobToDto),
    counts,
    total,
    page: options.page,
    limit: options.limit,
    totalPages,
  };
}

/**
 * Atomically transitions an eligible DEAD_LETTER cleanup job back to PENDING
 * (`attempts = 0`, `lockedAt = null`, `nextRetryAt = now`), enforcing active-reference protection.
 */
export async function reprocessDeadLetterCleanupJob(
  jobId: string,
): Promise<PublicCleanupJobDto> {
  if (!mongoose.isValidObjectId(jobId)) {
    throw notFound('Cleanup job');
  }

  const existing = await CloudinaryCleanupJob.findById(jobId)
    .select('_id publicId status')
    .lean();

  if (!existing) {
    throw notFound('Cleanup job');
  }

  if (existing.status !== CloudinaryCleanupStatus.DEAD_LETTER) {
    throw conflict(
      `Cleanup job is not eligible for reprocessing (current status: ${existing.status}).`,
    );
  }

  // CRITICAL SAFETY GUARD: never queue deletion for an asset currently referenced by any user
  const activeReference = await User.exists({ 'profilePhoto.publicId': existing.publicId });
  if (activeReference) {
    await CloudinaryCleanupJob.findOneAndUpdate(
      { _id: existing._id, status: CloudinaryCleanupStatus.DEAD_LETTER },
      {
        $set: {
          status: CloudinaryCleanupStatus.COMPLETED,
          lockedAt: null,
          completedAt: new Date(),
          lastError: 'skipped_still_referenced_by_user_profile',
        },
      },
    );
    throw conflict(
      'Asset is currently referenced by an active user profile and cannot be reprocessed for deletion.',
    );
  }

  const now = new Date();
  const transitioned = await CloudinaryCleanupJob.findOneAndUpdate(
    {
      _id: existing._id,
      status: CloudinaryCleanupStatus.DEAD_LETTER,
    },
    {
      $set: {
        status: CloudinaryCleanupStatus.PENDING,
        attempts: 0,
        lockedAt: null,
        nextRetryAt: now,
        completedAt: null,
      },
      $unset: { lastError: 1 },
    },
    { new: true },
  )
    .select('_id publicId userId reason status attempts maxAttempts nextRetryAt lastError createdAt updatedAt')
    .lean();

  if (!transitioned) {
    const current = await CloudinaryCleanupJob.findById(existing._id).select('status').lean();
    if (!current) {
      throw notFound('Cleanup job');
    }
    throw conflict(
      `Cleanup job was modified concurrently (current status: ${current.status}).`,
    );
  }

  logger.info('[CloudinaryCleanup] Requeued DEAD_LETTER job to PENDING for immediate retry', {
    jobId: transitioned._id.toString(),
    publicId: transitioned.publicId,
  });

  return mapCleanupJobToDto(transitioned);
}
