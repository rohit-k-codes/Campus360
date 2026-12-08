import rateLimit from 'express-rate-limit';
import type { Request } from 'express';
import type { AuthenticatedRequest } from './auth.js';

function getEmailKey(req: Request): string {
  const body = req.body as Record<string, unknown> | undefined;
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  return email || req.ip || 'unknown';
}

function getUserKey(req: AuthenticatedRequest): string {
  if (req.user?.demo) {
    return `demo:${req.user.jti}`;
  }
  return req.user?.email ?? req.ip ?? 'unknown';
}

export function createOtpRequestIpLimiter(isTestEnv: boolean) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    max: isTestEnv ? 500 : 15,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: { code: 'RATE_LIMITED', message: 'Too many OTP requests. Try again later.' },
    },
  });
}

export function createOtpRequestEmailLimiter(isTestEnv: boolean) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    max: isTestEnv ? 500 : 5,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: getEmailKey,
    message: {
      error: { code: 'RATE_LIMITED', message: 'Too many OTP requests. Try again later.' },
    },
  });
}

export function createOtpVerifyIpLimiter(isTestEnv: boolean) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    max: isTestEnv ? 500 : 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: { code: 'RATE_LIMITED', message: 'Too many verification attempts. Try again later.' },
    },
  });
}

export function createOtpVerifyEmailLimiter(isTestEnv: boolean) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    max: isTestEnv ? 500 : 10,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: getEmailKey,
    message: {
      error: { code: 'RATE_LIMITED', message: 'Too many verification attempts. Try again later.' },
    },
  });
}

export function createDemoLoginIpLimiter() {
  return rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: { code: 'RATE_LIMITED', message: 'Demo sign-in limit reached. Try again later.' },
    },
  });
}

export function createAiUserLimiter(isTestEnv: boolean) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    max: isTestEnv ? 500 : 25,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => getUserKey(req as AuthenticatedRequest),
    message: {
      error: {
        code: 'RATE_LIMITED',
        message: 'AI request limit reached. Please wait a few minutes.',
      },
    },
  });
}

export function createEmailUserLimiter(isTestEnv: boolean) {
  return rateLimit({
    windowMs: 60 * 60 * 1000,
    max: isTestEnv ? 500 : 10,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => getUserKey(req as AuthenticatedRequest),
    message: {
      error: { code: 'RATE_LIMITED', message: 'Email send limit reached. Please try again later.' },
    },
  });
}

export function createOfficerEmailLimiter(isTestEnv: boolean) {
  return rateLimit({
    windowMs: 60 * 60 * 1000,
    max: isTestEnv ? 500 : 20,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => getUserKey(req as AuthenticatedRequest),
    message: {
      error: { code: 'RATE_LIMITED', message: 'Officer broadcast limit reached. Try again later.' },
    },
  });
}
