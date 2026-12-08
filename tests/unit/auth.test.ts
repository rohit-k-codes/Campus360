import { describe, expect, it, vi } from 'vitest';
import { SignJWT } from 'jose';
import {
  AuthError,
  AuthService,
  DEMO_SESSION_TTL_SECONDS,
  MAX_VERIFY_ATTEMPTS_PER_CHALLENGE,
} from '../../server/src/services/auth/authService.js';

const TEST_OPTIONS = {
  jwtSecret: 'test-jwt-secret-must-be-at-least-32-chars-long!',
  otpHmacSecret: 'test-otp-hmac-secret-at-least-32-characters!',
  sessionTtlMinutes: 45,
  officerEmails: new Set(['officer@campus.edu']),
  allowedEmailDomains: new Set(['campus.edu']),
};

describe('Stateless OTP & JWT AuthService', () => {
  it('generates 6-digit OTPs and verifies challenge into a valid session JWT', async () => {
    const auth = new AuthService(TEST_OPTIONS);
    const otp = auth.generateOtp();
    expect(otp).toMatch(/^\d{6}$/);

    const challenge = await auth.createOtpChallenge('student@campus.edu', otp);
    expect(challenge).not.toContain(otp);

    const session = await auth.verifyOtpAndIssueSession({
      email: 'student@campus.edu',
      otp,
      challenge,
    });
    expect(session.user).toEqual({ email: 'student@campus.edu', role: 'student' });

    const verifiedUser = await auth.verifySessionToken(session.token);
    expect(verifiedUser.email).toBe('student@campus.edu');
    expect(verifiedUser.role).toBe('student');
  });

  it('assigns officer role only to allowlisted emails', async () => {
    const auth = new AuthService(TEST_OPTIONS);
    const otp = auth.generateOtp();
    const challenge = await auth.createOtpChallenge('officer@campus.edu', otp);

    const session = await auth.verifyOtpAndIssueSession({
      email: 'officer@campus.edu',
      otp,
      challenge,
    });
    expect(session.user.role).toBe('officer');
  });

  it('creates a short-lived student demo session and expires it after 20 minutes', async () => {
    const auth = new AuthService(TEST_OPTIONS);
    const session = await auth.createDemoSession();

    expect(session.expiresInSeconds).toBe(DEMO_SESSION_TTL_SECONDS);
    expect(session.user).toMatchObject({
      role: 'student',
      demo: true,
    });
    expect(session.user.email).toMatch(/^demo-[0-9a-f]{8}@demo\.invalid$/);
    expect(await auth.verifySessionToken(session.token)).toMatchObject({
      email: session.user.email,
      role: 'student',
      demo: true,
    });

    vi.useFakeTimers();
    try {
      vi.setSystemTime(Date.now() + DEMO_SESSION_TTL_SECONDS * 1000 + 1000);
      await expect(auth.verifySessionToken(session.token)).rejects.toThrow(AuthError);
    } finally {
      vi.useRealTimers();
    }
  });

  it('never promotes a non-deliverable demo identity through the officer allowlist', () => {
    const auth = new AuthService({
      ...TEST_OPTIONS,
      officerEmails: new Set(['demo-abcd1234@demo.invalid']),
    });

    expect(auth.resolveRole('demo-abcd1234@demo.invalid')).toBe('student');
  });

  it('enforces allowed email domains when configured', () => {
    const auth = new AuthService(TEST_OPTIONS);
    expect(auth.isEmailDomainAllowed('alice@campus.edu')).toBe(true);
    expect(auth.isEmailDomainAllowed('alice@gmail.com')).toBe(false);
  });

  it('blocks replay of an already-verified challenge token', async () => {
    const auth = new AuthService(TEST_OPTIONS);
    const otp = auth.generateOtp();
    const challenge = await auth.createOtpChallenge('student@campus.edu', otp);

    await auth.verifyOtpAndIssueSession({ email: 'student@campus.edu', otp, challenge });

    await expect(
      auth.verifyOtpAndIssueSession({ email: 'student@campus.edu', otp, challenge }),
    ).rejects.toThrow(AuthError);
  });

  it('locks out a challenge after MAX_VERIFY_ATTEMPTS_PER_CHALLENGE wrong attempts', async () => {
    const auth = new AuthService(TEST_OPTIONS);
    const otp = '123456';
    const wrongOtp = '654321';
    const challenge = await auth.createOtpChallenge('student@campus.edu', otp);

    for (let i = 0; i < MAX_VERIFY_ATTEMPTS_PER_CHALLENGE; i += 1) {
      await expect(
        auth.verifyOtpAndIssueSession({
          email: 'student@campus.edu',
          otp: wrongOtp,
          challenge,
        }),
      ).rejects.toThrow(AuthError);
    }

    await expect(
      auth.verifyOtpAndIssueSession({
        email: 'student@campus.edu',
        otp,
        challenge,
      }),
    ).rejects.toThrow(/Too many failed verification attempts/);
  });

  it('rejects tampered or expired challenge tokens', async () => {
    const auth = new AuthService(TEST_OPTIONS);
    const otp = '123456';
    const challenge = await auth.createOtpChallenge('student@campus.edu', otp);
    const tampered = `${challenge.slice(0, -4)}abcd`;

    await expect(
      auth.verifyOtpAndIssueSession({ email: 'student@campus.edu', otp, challenge: tampered }),
    ).rejects.toThrow(AuthError);

    const expiredKey = new TextEncoder().encode(TEST_OPTIONS.jwtSecret);
    const expiredChallenge = await new SignJWT({
      email: 'student@campus.edu',
      salt: 'abc',
      otpHmac: 'def',
      purpose: 'otp-challenge',
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer('campus360')
      .setAudience('campus360-otp')
      .setJti('expired-jti')
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(expiredKey);

    await expect(
      auth.verifyOtpAndIssueSession({
        email: 'student@campus.edu',
        otp,
        challenge: expiredChallenge,
      }),
    ).rejects.toThrow(AuthError);
  });
});
