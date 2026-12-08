import type { Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { CycleDetectedError } from '../../server/src/core/roadmap.js';
import { errorHandler } from '../../server/src/middleware/errorHandler.js';
import { AuthError } from '../../server/src/services/auth/authService.js';
import { logger } from '../../server/src/utils/logger.js';

function invokeErrorHandler(error: unknown) {
  const response = {
    status: vi.fn().mockReturnThis(),
    json: vi.fn(),
  } as unknown as Response;

  errorHandler(error, {} as Request, response, vi.fn());
  return response;
}

describe('errorHandler', () => {
  it('maps authentication and prerequisite cycle errors to safe responses', () => {
    const authResponse = invokeErrorHandler(new AuthError('Session expired', 401));
    expect(authResponse.status).toHaveBeenCalledWith(401);
    expect(authResponse.json).toHaveBeenCalledWith({
      error: { code: 'AUTH_ERROR', message: 'Session expired' },
    });

    const cycleResponse = invokeErrorHandler(new CycleDetectedError(['sql', 'api']));
    expect(cycleResponse.status).toHaveBeenCalledWith(400);
    expect(cycleResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({ error: expect.objectContaining({ code: 'PREREQUISITE_CYCLE' }) }),
    );
  });

  it('maps malformed and oversized JSON request errors', () => {
    const malformedResponse = invokeErrorHandler(
      Object.assign(new Error('parser details'), { type: 'entity.parse.failed' }),
    );
    expect(malformedResponse.status).toHaveBeenCalledWith(400);
    expect(malformedResponse.json).toHaveBeenCalledWith({
      error: { code: 'INVALID_JSON', message: 'Malformed JSON request body' },
    });

    const oversizedResponse = invokeErrorHandler(
      Object.assign(new Error('body details'), { type: 'entity.too.large' }),
    );
    expect(oversizedResponse.status).toHaveBeenCalledWith(413);
    expect(oversizedResponse.json).toHaveBeenCalledWith({
      error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request payload exceeds allowed size limit' },
    });
  });

  it('logs only the unexpected error name and returns a generic response', () => {
    const logSpy = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    const response = invokeErrorHandler(new Error('private detail'));

    expect(logSpy).toHaveBeenCalledWith({ errName: 'Error' }, 'Unhandled request error');
    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({
      error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' },
    });
    logSpy.mockRestore();
  });
});
