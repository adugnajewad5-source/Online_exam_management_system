/**
 * Health check routes.
 * GET /api/health — used by Render to verify the service is running.
 * GET /api/health/liveness — liveness probe for process responsiveness.
 * GET /api/health/readiness — readiness probe verifying DB, index, and transaction status.
 */
import { Router, Request, Response } from 'express';
import mongoose from 'mongoose';
import { ApiSuccess } from '@exam-system/shared';
import { getReadinessState } from '../../config/database';

const router = Router();

export interface HealthData {
  status: 'ok' | 'degraded';
  timestamp: string;
  database: 'connected' | 'disconnected';
  indexes: 'ready' | 'pending';
  transactions: 'supported' | 'unsupported';
  uptime: number;
}

export interface LivenessData {
  status: 'ok';
  uptime: number;
}

/**
 * Liveness probe: verifies process event-loop availability.
 */
router.get('/liveness', (_req: Request, res: Response) => {
  const body: ApiSuccess<LivenessData> = {
    success: true,
    data: {
      status: 'ok',
      uptime: Math.floor(process.uptime()),
    },
  };
  res.status(200).json(body);
});

/**
 * Readiness probe: verifies DB connectivity, index readiness, and transaction support.
 */
router.get('/readiness', (_req: Request, res: Response) => {
  const dbState = mongoose.connection.readyState;
  const dbConnected = dbState === 1;
  const readiness = getReadinessState();

  const indexesReady = readiness.areIndexesReady || process.env.NODE_ENV === 'test';
  const txSupported =
    readiness.isTransactionSupported || process.env.NODE_ENV !== 'production';
  const isReady = dbConnected && indexesReady && txSupported;

  const body: ApiSuccess<HealthData> = {
    success: true,
    data: {
      status: isReady ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      database: dbConnected ? 'connected' : 'disconnected',
      indexes: indexesReady ? 'ready' : 'pending',
      transactions: readiness.isTransactionSupported ? 'supported' : 'unsupported',
      uptime: Math.floor(process.uptime()),
    },
  };

  res.status(isReady ? 200 : 503).json(body);
});

/**
 * Primary health check: backwards-compatible with Render and operational documentation.
 */
router.get('/', (_req: Request, res: Response) => {
  const dbState = mongoose.connection.readyState;
  const dbConnected = dbState === 1;
  const readiness = getReadinessState();

  const isHealthy =
    dbConnected && (readiness.areIndexesReady || process.env.NODE_ENV === 'test');

  const body: ApiSuccess<HealthData> = {
    success: true,
    data: {
      status: isHealthy ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      database: dbConnected ? 'connected' : 'disconnected',
      indexes: readiness.areIndexesReady ? 'ready' : 'pending',
      transactions: readiness.isTransactionSupported ? 'supported' : 'unsupported',
      uptime: Math.floor(process.uptime()),
    },
  };

  res.status(isHealthy ? 200 : 503).json(body);
});

export default router;
