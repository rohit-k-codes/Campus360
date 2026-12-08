import { describe, expect, it } from 'vitest';
import { getErrorCode, safeErrorMessage } from '../../server/src/utils/logger.js';

describe('safe structured error details', () => {
  it('keeps SMTP error context while masking secrets, email, OTP, and JWTs', () => {
    const error = Object.assign(
      new Error(
        'failed for user@example.com with smtp-password and OTP 123456; token eyJhbGci.eyJzdWI.abc',
      ),
      { code: 'EAUTH' },
    );

    expect(getErrorCode(error)).toBe('EAUTH');
    const message = safeErrorMessage(error, ['smtp-password']);
    expect(message).toContain('u***@example.com');
    expect(message).not.toContain('user@example.com');
    expect(message).not.toContain('smtp-password');
    expect(message).not.toContain('123456');
    expect(message).not.toContain('eyJhbGci.eyJzdWI.abc');
  });
});
