import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { AppError, errorHandler } from '../errorHandler';

function createMockResponse() {
  const res: Partial<Response> = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res as Response & { status: jest.Mock; json: jest.Mock };
}

describe('errorHandler middleware', () => {
  const req = {} as Request;
  const next = jest.fn() as NextFunction;

  it('maps Express/body-parser entity.too.large errors to HTTP 413 PAYLOAD_TOO_LARGE', () => {
    const res = createMockResponse();
    const payloadError = Object.assign(new Error('request entity too large'), {
      type: 'entity.too.large',
      status: 413,
      statusCode: 413,
    });

    errorHandler(payloadError, req, res, next);

    expect(res.status).toHaveBeenCalledWith(413);
    expect(res.json).toHaveBeenCalledWith({
      success: false,
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request payload exceeds the maximum allowed size limit.',
      },
    });
  });

  it('preserves ZodError mapping to HTTP 422 VALIDATION_ERROR', () => {
    const res = createMockResponse();
    const parsed = z.object({ name: z.string().min(1) }).safeParse({ name: '' });
    if (parsed.success) throw new Error('Expected validation error');

    errorHandler(parsed.error, req, res, next);

    expect(res.status).toHaveBeenCalledWith(422);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        error: expect.objectContaining({
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed',
        }),
      }),
    );
  });

  it('preserves AppError status codes and payload structure', () => {
    const res = createMockResponse();
    const err = new AppError(409, 'CONFLICT', 'Concurrent update detected');

    errorHandler(err, req, res, next);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({
      success: false,
      error: {
        code: 'CONFLICT',
        message: 'Concurrent update detected',
      },
    });
  });

  it('maps unexpected errors to HTTP 500 INTERNAL_ERROR without leaking details', () => {
    const res = createMockResponse();
    errorHandler(new Error('Sensitive internal trace'), req, res, next);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({
      success: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred',
      },
    });
  });
});
