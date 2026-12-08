import { pino } from 'pino';

export function maskEmail(email: string): string {
  const trimmed = email.trim().toLowerCase();
  const atIndex = trimmed.indexOf('@');
  if (atIndex <= 1) {
    return '***@***';
  }
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1);
  return `${local[0]}***@${domain}`;
}

export function getErrorCode(error: unknown): string {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return 'UNKNOWN';
  }
  const code = error.code;
  return typeof code === 'string' ? code.replace(/[^A-Z0-9_-]/gi, '').slice(0, 64) : 'UNKNOWN';
}

export function safeErrorMessage(error: unknown, secrets: string[] = []): string {
  let message = (error instanceof Error ? error.message : 'Unknown error').slice(0, 500);
  for (const secret of secrets.filter(Boolean)) {
    const escapedSecret = secret.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // The secret is escaped before compiling the redaction-only regular expression.
    // eslint-disable-next-line security/detect-non-literal-regexp
    message = message.replace(new RegExp(escapedSecret, 'gi'), '[REDACTED]');
  }
  return message
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, (email) => maskEmail(email))
    .replace(/\b\d{6}\b/g, '[REDACTED_OTP]')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[REDACTED_TOKEN]');
}

export const logger = pino({
  level: process.env.NODE_ENV === 'test' ? 'silent' : 'info',
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      '*.otp',
      '*.token',
      '*.challenge',
      '*.password',
      '*.pass',
      '*.jwtSecret',
      '*.otpHmacSecret',
      '*.geminiApiKey',
      '*.email',
    ],
    censor: '[REDACTED]',
  },
});
