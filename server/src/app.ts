/**
 * Express application entry point.
 * Sets up middleware, mounts routes, connects to the database,
 * and starts the HTTP server.
 */
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';

import { env } from './config/env';
import { logger } from './config/logger';
import { connectDatabase } from './config/database';
import { errorHandler } from './middleware/errorHandler';

// Route modules
import healthRouter from './modules/health/health.routes';
import authRouter from './modules/auth/auth.routes';
import usersRouter from './modules/users/users.routes';
import academicRouter from './modules/academic/academic.routes';

const app = express();

// ── Security headers ────────────────────────────────────────────────────────
app.use(helmet());

// ── CORS — restricted to the configured frontend origin ────────────────────
app.use(
  cors({
    origin: env.FRONTEND_URL,
    credentials: true, // required for httpOnly cookie refresh tokens
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  }),
);

// ── General rate limiter ────────────────────────────────────────────────────
const generalLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: env.NODE_ENV === 'test' ? 1000 : 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests' } },
});
app.use(generalLimiter);

// ── Body parsers ────────────────────────────────────────────────────────────
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(cookieParser());

// ── HTTP access logging (skip in test) ─────────────────────────────────────
if (env.NODE_ENV !== 'test') {
  app.use(morgan('combined'));
}

// ── API routes ──────────────────────────────────────────────────────────────
app.use('/api/health', healthRouter);
app.use('/api/auth', authRouter);
app.use('/api/users', usersRouter);
app.use('/api/academic', academicRouter);

// 404 handler for unmatched routes
app.use((_req, res) => {
  res.status(404).json({
    success: false,
    error: { code: 'NOT_FOUND', message: 'Route not found' },
  });
});

// ── Central error handler (must be last) ────────────────────────────────────
app.use(errorHandler);

// ── Start server ─────────────────────────────────────────────────────────────
async function startServer(): Promise<void> {
  await connectDatabase();

  app.listen(env.PORT, () => {
    logger.info(`🚀  Server running on http://localhost:${env.PORT}`);
    logger.info(`    Environment : ${env.NODE_ENV}`);
    logger.info(`    CORS origin : ${env.FRONTEND_URL}`);
  });
}

if (require.main === module) {
  startServer().catch((err) => {
    logger.error('Failed to start server', { error: err });
    process.exit(1);
  });
}

export default app;
