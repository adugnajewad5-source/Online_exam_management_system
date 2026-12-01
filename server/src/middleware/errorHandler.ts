/**
 * Central error handler middleware.
 * Must be registered last in the Express middleware stack.
 * Converts thrown errors into consistent ApiError JSON responses.
 */
import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { ApiError } from '@exam-system/shared';
import { logger } from '../config/logger';

/** Custom application error class */
export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

// Convenience factories
export const notFound = (resource = 'Resource') =>
  new AppError(404, 'NOT_FOUND', `${resource} not found`);

export const forbidden = (msg = 'Access denied') =>
  new AppError(403, 'FORBIDDEN', msg);

export const unauthorized = (msg = 'Authentication required') =>
  new AppError(401, 'UNAUTHORIZED', msg);

export const conflict = (msg: string) =>
  new AppError(409, 'CONFLICT', msg);

export const unprocessable = (msg: string, details?: unknown) =>
  new AppError(422, 'UNPROCESSABLE', msg, details);

function isPayloadTooLargeError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const candidate = err as { type?: unknown; status?: unknown; statusCode?: unknown };
  return (
    candidate.type === 'entity.too.large' ||
    candidate.status === 413 ||
    candidate.statusCode === 413
  );
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  // Oversized request payloads rejected by Express body-parser
  if (isPayloadTooLargeError(err)) {
    const body: ApiError = {
      success: false,
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request payload exceeds the maximum allowed size limit.',
      },
    };
    res.status(413).json(body);
    return;
  }

  // Zod validation errors
  if (err instanceof ZodError) {
    const body: ApiError = {
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        details: err.flatten().fieldErrors,
      },
    };
    res.status(422).json(body);
    return;
  }

  // Known application errors
  if (err instanceof AppError) {
    const body: ApiError = {
      success: false,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined && { details: err.details }),
      },
    };
    res.status(err.statusCode).json(body);
    return;
  }

  // Unknown errors — log and return a generic 500
  logger.error('Unhandled error', { error: err });
  const body: ApiError = {
    success: false,
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred',
    },
  };
  res.status(500).json(body);
}
