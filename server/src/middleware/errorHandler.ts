import type { NextFunction, Request, Response } from 'express';
import { CycleDetectedError } from '../core/roadmap.js';
import { AuthError } from '../services/auth/authService.js';
import { logger } from '../utils/logger.js';

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof AuthError) {
    res.status(err.statusCode).json({
      error: { code: 'AUTH_ERROR', message: err.message },
    });
    return;
  }

  if (err instanceof CycleDetectedError) {
    res.status(400).json({
      error: { code: 'PREREQUISITE_CYCLE', message: err.message },
    });
    return;
  }

  if (
    typeof err === 'object' &&
    err !== null &&
    'type' in err &&
    (err as { type?: string }).type === 'entity.parse.failed'
  ) {
    res.status(400).json({
      error: { code: 'INVALID_JSON', message: 'Malformed JSON request body' },
    });
    return;
  }

  if (
    typeof err === 'object' &&
    err !== null &&
    'type' in err &&
    (err as { type?: string }).type === 'entity.too.large'
  ) {
    res.status(413).json({
      error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request payload exceeds allowed size limit' },
    });
    return;
  }

  logger.error(
    { errName: err instanceof Error ? err.name : 'UnknownError' },
    'Unhandled request error',
  );

  res.status(500).json({
    error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' },
  });
}
