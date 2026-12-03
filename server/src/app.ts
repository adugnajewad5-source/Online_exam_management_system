
import http from 'http';
import mongoose from 'mongoose';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';

import { env, parseFrontendOrigins } from './config/env';
import { logger } from './config/logger';
import {
  connectDatabase,
  initializeDatabaseIndexes,
  verifyTransactionReadiness,
} from './config/database';
import { errorHandler } from './middleware/errorHandler';
import { generalLimiter } from './middleware/rateLimiter';
import {
  runBootCatchUpSweep,
  startExpirySweeper,
  stopExpirySweeper,
} from './modules/exams/examExpiry.service';

// Route modules
import healthRouter from './modules/health/health.routes';
import authRouter from './modules/auth/auth.routes';
import usersRouter from './modules/users/users.routes';
import academicRouter from './modules/academic/academic.routes';
import enrollmentRouter from './modules/academic/enrollment.routes';
import examsRouter from './modules/exams/exams.routes';
import questionBankRouter from './modules/questionBank/questionBank.routes';
import { auditRouter } from './modules/audit/audit.routes';
import { notificationsRouter } from './modules/notifications/notifications.routes';
import {
  startAuditSummaryFlusher,
  stopAuditSummaryFlusher,
  flushGlobalBurstSummary,
} from './modules/audit/audit.service';
import {
  runCloudinaryCleanupBootSweep,
  startCloudinaryCleanupSweeper,
  stopCloudinaryCleanupSweeper,
} from './modules/users/cloudinaryCleanup.service';

const app = express();
app.set('trust proxy', 1);

export { getReadinessState, type AppReadinessState } from './config/database';

// ── Application lifecycle state & guards ────────────────────────────────────
let httpServer: http.Server | null = null;
let isHttpListening = false;
let isDbConnected = false;

let isStarting = false;
let isStarted = false;
let isShuttingDown = false;
let isWatchdogArmed = false;

let signalsRegistered = false;
let sigtermRegistered = false;
let sigintRegistered = false;

let runtimeErrorListenerAttached = false;
let onStartupError: ((err: Error) => void) | null = null;
let startupErrorListenerAttached = false;

let activeStartupPromise: Promise<http.Server> | null = null;
let activeShutdownPromise: Promise<void> | null = null;

const SHUTDOWN_TIMEOUT_MS = 10000;

// ── Security headers (must remain first) ────────────────────────────────────
app.use(helmet());

const allowedCorsOrigins = parseFrontendOrigins(env.FRONTEND_URL);

export function isCorsOriginAllowed(
  origin: string | undefined,
  allowedOrigins: readonly string[] = allowedCorsOrigins,
): boolean {
  if (!origin) return true;
  return allowedOrigins.includes(origin);
}

// ── CORS — restricted to the configured frontend origin(s) ─────────────────
app.use(
  cors({
    origin: (origin, callback) => {
      callback(null, isCorsOriginAllowed(origin));
    },
    credentials: true, // required for httpOnly cookie refresh tokens
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  }),
);

// ── Early shutdown rejection middleware ─────────────────────────────────────
// Positioned after Helmet and CORS so 503 responses retain full security
// and CORS headers, while preventing body parsing or route execution during shutdown.
app.use((_req, res, next) => {
  if (isShuttingDown) {
    res.setHeader('Connection', 'close');
    res.status(503).json({
      success: false,
      error: { code: 'SERVER_SHUTTING_DOWN', message: 'Server is shutting down' },
    });
    return;
  }
  next();
});

// ── General rate limiter ────────────────────────────────────────────────────
app.use(generalLimiter);

// ── Body parsers ────────────────────────────────────────────────────────────
// Allow up to 8 MB JSON payload strictly for self-service profile photo Data URIs
// (5 MB raw binary image encoded in base64 + JSON envelope overhead is ~6.7 MB).
app.use('/api/auth/profile-photo', express.json({ limit: '8mb' }));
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
app.use('/api/academic', enrollmentRouter);
app.use('/api/academic', academicRouter);
app.use('/api/exams', examsRouter);
app.use('/api/question-bank', questionBankRouter);
app.use('/api/audit', auditRouter);
app.use('/api/notifications', notificationsRouter);

// 404 handler for unmatched routes
app.use((_req, res) => {
  res.status(404).json({
    success: false,
    error: { code: 'NOT_FOUND', message: 'Route not found' },
  });
});

// ── Central error handler (must be last) ────────────────────────────────────
app.use(errorHandler);

// ── Process Signal Management ───────────────────────────────────────────────
const sigtermHandler = () => initiateProcessShutdown('SIGTERM');
const sigintHandler = () => initiateProcessShutdown('SIGINT');

function registerSignalHandlers(): void {
  if (isShuttingDown) {
    logger.warn('Skipping signal handler registration because shutdown has already begun');
    return;
  }
  if (signalsRegistered) {
    return;
  }

  try {
    process.on('SIGTERM', sigtermHandler);
    sigtermRegistered = true;

    process.on('SIGINT', sigintHandler);
    sigintRegistered = true;

    signalsRegistered = true;
    logger.info('Process termination signal handlers registered');
  } catch (err) {
    logger.error('Failed to register signal handlers; cleaning up partial registrations', { error: err });
    unregisterSignalHandlers();
    throw err;
  }
}

function unregisterSignalHandlers(): boolean {
  let allRemoved = true;

  if (sigtermRegistered) {
    try {
      process.removeListener('SIGTERM', sigtermHandler);
      const isStillAttached = process.listeners('SIGTERM').includes(sigtermHandler);
      if (!isStillAttached) {
        sigtermRegistered = false;
      } else {
        allRemoved = false;
        logger.error('SIGTERM handler removal unconfirmed; listener still attached');
      }
    } catch (err) {
      allRemoved = false;
      logger.error('Failed to remove SIGTERM handler', { error: err });
    }
  }

  if (sigintRegistered) {
    try {
      process.removeListener('SIGINT', sigintHandler);
      const isStillAttached = process.listeners('SIGINT').includes(sigintHandler);
      if (!isStillAttached) {
        sigintRegistered = false;
      } else {
        allRemoved = false;
        logger.error('SIGINT handler removal unconfirmed; listener still attached');
      }
    } catch (err) {
      allRemoved = false;
      logger.error('Failed to remove SIGINT handler', { error: err });
    }
  }

  if (allRemoved) {
    signalsRegistered = false;
  }
  return allRemoved;
}

function onRuntimeServerError(err: Error): void {
  logger.error('Runtime HTTP server error encountered', { error: err });
  initiateProcessShutdown('HTTP server runtime error', err);
}

// ── HTTP Server Safe Cleanup Helper ─────────────────────────────────────────
async function safeCloseHttpServer(
  server: http.Server,
  wasListening: boolean,
): Promise<boolean> {
  // Case A: The server never successfully began listening (e.g. EADDRINUSE)
  if (!wasListening) {
    let connectionCount: number | null = null;
    let getConnError: Error | null = null;

    try {
      connectionCount = await new Promise<number>((resolve, reject) => {
        server.getConnections((err, count) => {
          if (err) {
            reject(err);
          } else {
            resolve(count);
          }
        });
      });
    } catch (err) {
      getConnError = err instanceof Error ? err : new Error(String(err));
    }

    // A getConnections error means connection count is UNCONFIRMED
    if (getConnError !== null) {
      logger.error('Failed to query connection count on unbound HTTP server; cleanup unconfirmed', {
        error: getConnError,
      });
      return false;
    }

    // Confirmed release ONLY when server is NOT listening AND count is confirmed exactly 0
    if (!server.listening && connectionCount === 0) {
      if (onStartupError && startupErrorListenerAttached) {
        server.removeListener('error', onStartupError);
        startupErrorListenerAttached = false;
      }
      logger.info('Confirmed unbound HTTP server holds no listening socket and exactly 0 connections; released handle');
      return true;
    }
  }

  // Case B: The server was listening (or holds active sockets/connections)
  try {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => {
        if (err) reject(err);
        else resolve();
      });
    });

    // Confirmed clean closure: remove attached error listeners
    if (runtimeErrorListenerAttached) {
      server.removeListener('error', onRuntimeServerError);
      runtimeErrorListenerAttached = false;
    }
    if (onStartupError && startupErrorListenerAttached) {
      server.removeListener('error', onStartupError);
      startupErrorListenerAttached = false;
    }
    logger.info('HTTP server closed successfully');
    return true;
  } catch (closeErr) {
    logger.error('Failed to close HTTP server cleanly', { error: closeErr });
    // Retain handle and retain onRuntimeServerError listener
    return false;
  }
}

// ── Graceful Shutdown Routine ───────────────────────────────────────────────
function gracefulShutdown(): Promise<void> {
  if (activeShutdownPromise) {
    return activeShutdownPromise;
  }

  isShuttingDown = true;

  const shutdownOperation = (async () => {
    logger.info('Initiating graceful shutdown sequence...');
    let firstError: unknown = null;
    let httpClosed = false;
    let sweeperStopped = false;

    // Step 0: Coordinate with in-flight startup if active
    if (activeStartupPromise) {
      logger.info('Waiting for active server startup to finish or abort before proceeding with shutdown...');
      try {
        await activeStartupPromise;
      } catch {
        // Startup aborted or failed; proceed with resource teardown
      }
    }

    // Step 1: Stop accepting new HTTP connections and wait for in-flight requests
    if (httpServer) {
      const serverToClose = httpServer;
      const closed = await safeCloseHttpServer(serverToClose, isHttpListening);
      if (closed) {
        httpServer = null;
        isHttpListening = false;
        httpClosed = true;
      } else {
        firstError = firstError || new Error('HTTP server failed to close cleanly');
        // Retain httpServer and onRuntimeServerError; httpClosed remains false
      }
    } else {
      httpClosed = true;
    }

    // Step 2: Stop recurring sweeper daemons and await active in-flight passes
    try {
      await Promise.all([stopExpirySweeper(), stopCloudinaryCleanupSweeper()]);
      sweeperStopped = true;
      logger.info('Background expiry and cleanup sweepers stopped successfully');
    } catch (err) {
      logger.error('Failed to stop background sweepers cleanly', { error: err });
      firstError = firstError || err;
      // sweeperStopped remains false
    }

    // Flush pending audit burst summary before database disconnection
    try {
      stopAuditSummaryFlusher();
      await flushGlobalBurstSummary(true);
    } catch (auditErr) {
      logger.error('Failed to flush audit burst summary during shutdown', { error: auditErr });
    }

    // Step 3: Disconnect MongoDB ONLY if BOTH HTTP closure AND sweeper stop were confirmed
    let dbClosed = false;
    if (!httpClosed || !sweeperStopped) {
      logger.error(
        'Skipping MongoDB disconnection because resource shutdown could not be confirmed ' +
        `[httpClosed=${httpClosed}, sweeperStopped=${sweeperStopped}]; ` +
        'keeping database connection open to prevent in-flight request or sweep corruption',
      );
    } else {
      const isMongooseActive = isDbConnected || mongoose.connection.readyState !== 0;
      if (isMongooseActive) {
        try {
          await mongoose.disconnect();
          isDbConnected = false;
          dbClosed = true;
          logger.info('MongoDB disconnected successfully');
        } catch (err) {
          isDbConnected = mongoose.connection.readyState !== 0;
          logger.error('Failed to disconnect from MongoDB cleanly', { error: err });
          firstError = firstError || err;
        }
      } else {
        dbClosed = true;
      }
    }

    // Step 4: Unregister signal handlers ONLY if ALL resources are confirmed clean
    const allResourcesClean = httpClosed && sweeperStopped && dbClosed;
    if (allResourcesClean) {
      const signalsCleaned = unregisterSignalHandlers();
      if (!signalsCleaned) {
        firstError = firstError || new Error('Signal handler unregistration unconfirmed; one or more listeners remain attached');
      }
    } else {
      logger.warn(
        'Retaining registered process signal handlers during shutdown because resource cleanup remains unconfirmed ' +
        `[httpClosed=${httpClosed}, sweeperStopped=${sweeperStopped}, dbClosed=${dbClosed}]; ` +
        'retained handlers will allow a subsequent signal to retry shutdown',
      );
    }

    isStarted = false;
    // NOTE: isShuttingDown remains permanently true.

    if (firstError) {
      throw firstError;
    }
  })();

  // Declare wrappedPromise variable before assignment
  let wrappedPromise: Promise<void>;

  wrappedPromise = shutdownOperation.catch((err) => {
    // Clear cached promise ONLY after rejection has settled,
    // and ONLY if the cached reference still equals this exact wrapped promise.
    if (activeShutdownPromise === wrappedPromise) {
      activeShutdownPromise = null;
    }
    throw err;
  });

  activeShutdownPromise = wrappedPromise;
  return activeShutdownPromise;
}

// ── Process-Level Watchdog & Signal Dispatcher ──────────────────────────────
function initiateProcessShutdown(trigger: string, error?: unknown): void {
  // One-time shutdown/watchdog guard to prevent duplicate timers or shutdown cycles
  if (isWatchdogArmed) {
    logger.warn(
      `Process shutdown is already in progress; ignoring duplicate trigger: ${trigger}`,
      error ? { error } : undefined,
    );
    return;
  }
  isWatchdogArmed = true;

  logger.warn(`Process shutdown initiated via ${trigger}`, error ? { error } : undefined);

  // Arm the single unreferenced watchdog timer
  const watchdog = setTimeout(() => {
    logger.error(
      `Graceful shutdown timed out (${SHUTDOWN_TIMEOUT_MS}ms); forcing process exit (code 1)`,
    );
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  watchdog.unref();

  gracefulShutdown()
    .then(() => {
      logger.info('Process shutdown sequence completed successfully');
      process.exit(0);
    })
    .catch((err) => {
      logger.error(`Process shutdown failed following ${trigger}`, { error: err });
      process.exit(1);
    });
}

// ── Server Startup ──────────────────────────────────────────────────────────
function startServer(): Promise<http.Server> {
  if (isShuttingDown) {
    return Promise.reject(new Error('Cannot start server: application shutdown has already begun'));
  }

  if (httpServer && isStarted) {
    logger.warn('Server is already running; returning active HTTP server handle');
    return Promise.resolve(httpServer);
  }

  if (isStarting || activeStartupPromise !== null) {
    return Promise.reject(new Error('Server startup is already in progress'));
  }

  if (httpServer) {
    return Promise.reject(new Error('Cannot start server: an unclosed HTTP server handle is still active'));
  }

  isStarting = true;

  activeStartupPromise = (async () => {
    let sweeperInitAttempted = false;

    try {
      // Checkpoint 0: Verify not shutting down before connecting
      if (isShuttingDown) {
        throw new Error('Server startup aborted: application shutdown has begun');
      }

      // 1. Connect to MongoDB
      await connectDatabase();
      isDbConnected = true;

      // Ensure all 11 Mongoose model indexes are initialized and ready before accepting traffic
      await initializeDatabaseIndexes();

      // Verify MongoDB transaction support without mutating data
      const txCheck = await verifyTransactionReadiness();
      if (!txCheck.isSupported) {
        if (env.NODE_ENV === 'production') {
          throw new Error(
            `Fatal startup failure: Production deployment requires a MongoDB Replica Set or Sharded cluster supporting multi-document transactions. Connected topology: ${txCheck.topology}`,
          );
        } else {
          logger.warn(
            `MongoDB cluster topology (${txCheck.topology}) does not support multi-document transactions. Transaction-dependent operations will fail.`,
          );
        }
      }

      // Checkpoint A: Verify not shutting down after DB connection
      if (isShuttingDown) {
        throw new Error('Server startup aborted: application shutdown has begun');
      }

      // 2. Run bounded boot catch-up sweeps; failure is logged and remains non-fatal
      try {
        await runBootCatchUpSweep();
      } catch (sweepError) {
        logger.error(
          'Boot-time expiry catch-up sweep encountered an error (non-fatal); continuing startup',
          { error: sweepError },
        );
      }
      try {
        await runCloudinaryCleanupBootSweep();
      } catch (cleanupSweepError) {
        logger.error(
          'Boot-time Cloudinary cleanup catch-up sweep encountered an error (non-fatal); continuing startup',
          { error: cleanupSweepError },
        );
      }

      // Checkpoint B: Verify not shutting down after boot sweep
      if (isShuttingDown) {
        throw new Error('Server startup aborted: application shutdown has begun');
      }

      // 3. Create and retain HTTP server handle; await successful listening
      await new Promise<void>((resolve, reject) => {
        onStartupError = (err: Error) => {
          startupErrorListenerAttached = false;
          reject(err);
        };

        const server = app.listen(env.PORT, () => {
          // ── Atomic handover: Attach runtime listener FIRST ──
          server.on('error', onRuntimeServerError);
          runtimeErrorListenerAttached = true;

          // Remove startup error listener SECOND
          if (onStartupError && startupErrorListenerAttached) {
            server.removeListener('error', onStartupError);
            startupErrorListenerAttached = false;
          }

          isHttpListening = true;
          logger.info(`🚀  Server running on http://localhost:${env.PORT}`);
          logger.info(`    Environment : ${env.NODE_ENV}`);
          logger.info(`    CORS origin : ${env.FRONTEND_URL}`);
          resolve();
        });

        // Retain reference immediately before awaiting listening
        httpServer = server;

        // Handle listen failure (e.g. EADDRINUSE)
        server.once('error', onStartupError);
        startupErrorListenerAttached = true;
      });

      // Checkpoint C: Verify not shutting down after HTTP listen resolves
      if (isShuttingDown) {
        throw new Error('Server startup aborted: application shutdown has begun');
      }

      // 4. Start recurring sweepers strictly AFTER HTTP listening succeeds
      sweeperInitAttempted = true;
      startExpirySweeper(30000);
      startCloudinaryCleanupSweeper(60000);
      startAuditSummaryFlusher(60000);

      // Checkpoint D: Verify not shutting down after sweeper start
      if (isShuttingDown) {
        throw new Error('Server startup aborted: application shutdown has begun');
      }

      // 5. Register process signal handlers once
      registerSignalHandlers();

      isStarted = true;
      isStarting = false;
      return httpServer!;
    } catch (startupError) {
      isStarting = false;
      logger.error('Fatal error or abort during server startup; executing rollback', {
        error: startupError instanceof Error ? startupError.message : String(startupError),
      });

      const cleanupErrors: unknown[] = [];
      let serverClosed = false;
      let sweeperStopped = false;
      let dbClosed = false;

      // Registered signal handlers remain active during resource rollback.
      // If a process signal arrives while rollback is in flight, initiateProcessShutdown()
      // will invoke gracefulShutdown(), which awaits activeStartupPromise rather than
      // running duplicate cleanup concurrently.

      // If shutdown is NOT in progress, perform standalone resource rollback
      if (!isShuttingDown) {
        // Rollback Step 1: HTTP server
        if (httpServer) {
          const serverToClose = httpServer;
          const closed = await safeCloseHttpServer(serverToClose, isHttpListening);
          if (closed) {
            httpServer = null;
            isHttpListening = false;
            serverClosed = true;
          } else {
            cleanupErrors.push(new Error('HTTP server closure unconfirmed during startup rollback'));
            // Retain handle and runtime error listener; serverClosed remains false
          }
        } else {
          serverClosed = true;
        }

        // Rollback Step 2: Expiry & cleanup sweepers
        if (sweeperInitAttempted) {
          try {
            await Promise.all([stopExpirySweeper(), stopCloudinaryCleanupSweeper()]);
            sweeperStopped = true;
            logger.info('Background sweepers stopped during startup rollback');
          } catch (sweeperErr) {
            cleanupErrors.push(sweeperErr);
            // sweeperStopped remains false
          }
        } else {
          sweeperStopped = true;
        }

        // Rollback Step 3: MongoDB
        const isMongooseActive = isDbConnected || mongoose.connection.readyState !== 0;
        if (isMongooseActive) {
          if (!serverClosed || !sweeperStopped) {
            cleanupErrors.push(
              new Error(
                'Skipping MongoDB disconnect during startup rollback because HTTP server or sweeper cleanup could not be confirmed ' +
                `[serverClosed=${serverClosed}, sweeperStopped=${sweeperStopped}, readyState=${mongoose.connection.readyState}]`,
              ),
            );
          } else {
            try {
              await mongoose.disconnect();
              isDbConnected = false;
              dbClosed = true;
              logger.info('MongoDB disconnected cleanly during startup rollback');
            } catch (dbErr) {
              isDbConnected = mongoose.connection.readyState !== 0;
              cleanupErrors.push(dbErr);
            }
          }
        } else {
          dbClosed = true;
        }

        // Rollback Step 4: Signal handlers
        // ONLY attempt signal-handler unregistration when all three resource cleanup conditions are confirmed
        const allResourcesClean = serverClosed && sweeperStopped && dbClosed;
        if (allResourcesClean) {
          const signalsCleaned = unregisterSignalHandlers();
          if (!signalsCleaned) {
            cleanupErrors.push(
              new Error('Signal handler unregistration unconfirmed during rollback; one or more listeners remain attached'),
            );
          }
        } else {
          if (signalsRegistered || sigtermRegistered || sigintRegistered) {
            logger.warn(
              'Retaining registered process signal handlers during startup rollback because resource cleanup remains unconfirmed ' +
              `[serverClosed=${serverClosed}, sweeperStopped=${sweeperStopped}, dbClosed=${dbClosed}]; ` +
              'retained handlers will allow a subsequent signal or gracefulShutdown() to retry cleanup',
            );
          }
        }
      } else {
        // Shutdown is already in progress and owns the teardown sequence.
        // Signal handlers remain registered so initiateProcessShutdown() can guard the process
        // until gracefulShutdown() unregisters them in its Step 4.
      }

      // Log cleanup errors independently if any occurred, without swallowing them
      if (cleanupErrors.length > 0) {
        logger.error('Startup rollback completed with one or more unconfirmed cleanup operations; resources retained for shutdown retry', {
          originalStartupError: startupError instanceof Error ? startupError.message : String(startupError),
          cleanupFailures: cleanupErrors.map((e) => (e instanceof Error ? e.message : String(e))),
        });
      }

      // Preserve and rethrow the original startup error as the primary error
      throw startupError;
    } finally {
      activeStartupPromise = null;
    }
  })();

  return activeStartupPromise;
}

// ── Production entry point ──────────────────────────────────────────────────
if (require.main === module) {
  startServer().catch((err) => {
    logger.error('Failed to start server', { error: err });
    process.exit(1);
  });
}

export { app, startServer, gracefulShutdown };
export default app;
