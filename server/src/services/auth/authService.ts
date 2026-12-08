import crypto from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import type { UserRole } from '../../../../shared/src/index.js';

const OTP_MIN = 100_000;
const OTP_MAX = 1_000_000;
export const OTP_EXPIRY_SECONDS = 600; // 10 minutes
export const DEMO_SESSION_TTL_SECONDS = 20 * 60;
export const MAX_VERIFY_ATTEMPTS_PER_CHALLENGE = 5;
const JWT_ISSUER = 'campus360';
const OTP_AUDIENCE = 'campus360-otp';
const SESSION_AUDIENCE = 'campus360-api';

export interface AuthenticatedUser {
  email: string;
  role: UserRole;
  demo: boolean;
  exp: number;
  jti: string;
}

export interface AuthServiceOptions {
  jwtSecret: string;
  otpHmacSecret: string;
  sessionTtlMinutes: number;
  officerEmails: ReadonlySet<string>;
  allowedEmailDomains: ReadonlySet<string>;
}

interface ChallengeAttemptRecord {
  attempts: number;
  expiresAtMs: number;
}

export class AuthError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number = 401,
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

export class AuthService {
  private readonly jwtKey: Uint8Array;
  private readonly otpHmacSecret: string;
  private readonly sessionTtlMinutes: number;
  private readonly officerEmails: ReadonlySet<string>;
  private readonly allowedEmailDomains: ReadonlySet<string>;
  // Ephemeral in-memory operational counters only (brute-force & replay guard)
  private readonly challengeAttempts = new Map<string, ChallengeAttemptRecord>();
  private readonly usedChallengeIds = new Map<string, number>();

  constructor(options: AuthServiceOptions) {
    this.jwtKey = new TextEncoder().encode(options.jwtSecret);
    this.otpHmacSecret = options.otpHmacSecret;
    this.sessionTtlMinutes = options.sessionTtlMinutes;
    this.officerEmails = options.officerEmails;
    this.allowedEmailDomains = options.allowedEmailDomains;
  }

  isEmailDomainAllowed(email: string): boolean {
    if (this.allowedEmailDomains.size === 0) {
      return true;
    }
    const domain = email.split('@')[1]?.toLowerCase() ?? '';
    return this.allowedEmailDomains.has(domain);
  }

  resolveRole(email: string): UserRole {
    if (email.toLowerCase().endsWith('@demo.invalid')) {
      return 'student';
    }
    return this.officerEmails.has(email.toLowerCase()) ? 'officer' : 'student';
  }

  generateOtp(): string {
    return crypto.randomInt(OTP_MIN, OTP_MAX).toString();
  }

  private computeOtpHmac(email: string, salt: string, otp: string): string {
    return crypto
      .createHmac('sha256', this.otpHmacSecret)
      .update(`${email.toLowerCase()}:${salt}:${otp}`)
      .digest('hex');
  }

  private pruneExpiredOperationalMaps(nowMs: number): void {
    for (const [key, rec] of this.challengeAttempts.entries()) {
      if (rec.expiresAtMs <= nowMs) {
        this.challengeAttempts.delete(key);
      }
    }
    for (const [jti, expMs] of this.usedChallengeIds.entries()) {
      if (expMs <= nowMs) {
        this.usedChallengeIds.delete(jti);
      }
    }
  }

  async createOtpChallenge(email: string, otp: string): Promise<string> {
    const normalizedEmail = email.trim().toLowerCase();
    const salt = crypto.randomBytes(16).toString('hex');
    const jti = crypto.randomUUID();
    const otpHmac = this.computeOtpHmac(normalizedEmail, salt, otp);

    return new SignJWT({
      email: normalizedEmail,
      salt,
      otpHmac,
      purpose: 'otp-challenge',
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer(JWT_ISSUER)
      .setAudience(OTP_AUDIENCE)
      .setJti(jti)
      .setIssuedAt()
      .setExpirationTime(`${OTP_EXPIRY_SECONDS}s`)
      .sign(this.jwtKey);
  }

  async verifyOtpAndIssueSession(params: {
    email: string;
    otp: string;
    challenge: string;
  }): Promise<{
    token: string;
    expiresInSeconds: number;
    user: { email: string; role: UserRole };
  }> {
    const normalizedEmail = params.email.trim().toLowerCase();
    const nowMs = Date.now();
    this.pruneExpiredOperationalMaps(nowMs);

    let payload: Record<string, unknown>;
    try {
      const verified = await jwtVerify(params.challenge, this.jwtKey, {
        issuer: JWT_ISSUER,
        audience: OTP_AUDIENCE,
      });
      payload = verified.payload as Record<string, unknown>;
    } catch {
      throw new AuthError('Invalid or expired verification code', 401);
    }

    const challengeEmail = typeof payload.email === 'string' ? payload.email : '';
    const salt = typeof payload.salt === 'string' ? payload.salt : '';
    const expectedHmac = typeof payload.otpHmac === 'string' ? payload.otpHmac : '';
    const jti = typeof payload.jti === 'string' ? payload.jti : '';
    const purpose = payload.purpose;
    const expSec = typeof payload.exp === 'number' ? payload.exp : 0;

    if (
      purpose !== 'otp-challenge' ||
      !challengeEmail ||
      !salt ||
      !expectedHmac ||
      !jti ||
      this.usedChallengeIds.has(jti)
    ) {
      throw new AuthError('Invalid or expired verification code', 401);
    }

    const attemptRec = this.challengeAttempts.get(jti) ?? {
      attempts: 0,
      expiresAtMs: expSec * 1000,
    };

    if (attemptRec.attempts >= MAX_VERIFY_ATTEMPTS_PER_CHALLENGE) {
      throw new AuthError('Too many failed verification attempts. Request a new code.', 429);
    }

    attemptRec.attempts += 1;
    this.challengeAttempts.set(jti, attemptRec);

    if (challengeEmail !== normalizedEmail) {
      throw new AuthError('Invalid or expired verification code', 401);
    }

    const actualHmac = this.computeOtpHmac(normalizedEmail, salt, params.otp.trim());
    const expectedBuf = Buffer.from(expectedHmac, 'hex');
    const actualBuf = Buffer.from(actualHmac, 'hex');

    if (
      expectedBuf.length !== actualBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, actualBuf)
    ) {
      throw new AuthError('Invalid or expired verification code', 401);
    }

    // Prevent immediate replay within the same process
    this.usedChallengeIds.set(jti, expSec * 1000);
    this.challengeAttempts.delete(jti);

    const role = this.resolveRole(normalizedEmail);
    const expiresInSeconds = this.sessionTtlMinutes * 60;
    const sessionJti = crypto.randomUUID();

    const token = await new SignJWT({
      role,
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer(JWT_ISSUER)
      .setAudience(SESSION_AUDIENCE)
      .setSubject(normalizedEmail)
      .setJti(sessionJti)
      .setIssuedAt()
      .setExpirationTime(`${expiresInSeconds}s`)
      .sign(this.jwtKey);

    return {
      token,
      expiresInSeconds,
      user: {
        email: normalizedEmail,
        role,
      },
    };
  }

  async createDemoSession(): Promise<{
    token: string;
    expiresInSeconds: number;
    user: { email: string; role: 'student'; demo: true };
  }> {
    const identity = crypto.randomBytes(4).toString('hex');
    const subject = `demo-${identity}`;
    const email = `${subject}@demo.invalid`;
    const token = await new SignJWT({ demo: true, email, role: 'student' })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer(JWT_ISSUER)
      .setAudience(SESSION_AUDIENCE)
      .setSubject(subject)
      .setJti(crypto.randomUUID())
      .setIssuedAt()
      .setExpirationTime(`${DEMO_SESSION_TTL_SECONDS}s`)
      .sign(this.jwtKey);

    return {
      token,
      expiresInSeconds: DEMO_SESSION_TTL_SECONDS,
      user: { email, role: 'student', demo: true },
    };
  }

  async verifySessionToken(token: string): Promise<AuthenticatedUser> {
    try {
      const { payload } = await jwtVerify(token, this.jwtKey, {
        issuer: JWT_ISSUER,
        audience: SESSION_AUDIENCE,
      });

      const subject = typeof payload.sub === 'string' ? payload.sub : '';
      const demo = payload.demo === true;
      const email = demo ? (typeof payload.email === 'string' ? payload.email : '') : subject;
      const role = payload.role === 'officer' || payload.role === 'student' ? payload.role : null;
      const exp = typeof payload.exp === 'number' ? payload.exp : 0;
      const jti = typeof payload.jti === 'string' ? payload.jti : '';

      if (
        !email ||
        !role ||
        !exp ||
        !jti ||
        (demo &&
          (role !== 'student' ||
            subject !== email.slice(0, -'@demo.invalid'.length) ||
            !/^demo-[0-9a-f]{8}$/.test(subject))) ||
        (!demo && payload.demo !== undefined)
      ) {
        throw new AuthError('Invalid session token', 401);
      }

      return { email, role, demo, exp, jti };
    } catch {
      throw new AuthError('Invalid or expired session token', 401);
    }
  }
}
