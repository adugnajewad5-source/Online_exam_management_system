/**
 * Health check routes.
 * GET /api/health — used by Render to verify the service is running.
 */
import { Router, Request, Response } from 'express';
import mongoose from 'mongoose';
import { ApiSuccess } from '@exam-system/shared';

const router = Router();

interface HealthData {
  status: 'ok' | 'degraded';
  timestamp: string;
  database: 'connected' | 'disconnected';
  uptime: number;
}

router.get('/', (_req: Request, res: Response) => {
  const dbState = mongoose.connection.readyState;
  // 1 = connected, anything else = not connected
  const dbConnected = dbState === 1;

  const body: ApiSuccess<HealthData> = {
    success: true,
    data: {
      status: dbConnected ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      database: dbConnected ? 'connected' : 'disconnected',
      uptime: Math.floor(process.uptime()),
    },
  };

  res.status(dbConnected ? 200 : 503).json(body);
});

export default router;
