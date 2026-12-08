import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { logger } from '../utils/logger.js';

const MIN_SECRET_LENGTH = 32;

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  APP_ORIGIN: z.string().trim().url().optional(),
  VERCEL_URL: z.string().trim().optional(),
  JWT_SECRET: z.string().min(MIN_SECRET_LENGTH, 'JWT_SECRET must be at least 32 characters'),
  OTP_SECRET: z.string().min(MIN_SECRET_LENGTH, 'OTP_SECRET must be at least 32 characters'),
  SESSION_TTL_MINUTES: z.coerce.number().int().min(15).max(60).default(30),
  OFFICER_EMAILS: z.string().default(''),
  ALLOWED_EMAIL_DOMAINS: z.string().default(''),
  DEMO_LOGIN_ENABLED: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.enum(['true', 'false']))
    .optional(),
  GEMINI_API_KEY: z.string().default(''),
  GEMINI_MODEL: z.string().default('gemini-2.5-flash'),
  GEMINI_FALLBACK_MODELS: z.string().default(''),
  GEMINI_DAILY_CAP: z.coerce.number().int().min(1).max(100_000).default(500),
  SMTP_HOST: z.string().default(''),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_SECURE: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.enum(['', 'true', 'false']))
    .default(''),
  SMTP_USER: z.string().default(''),
  SMTP_PASS: z.string().default(''),
  SMTP_FROM: z.string().default('Campus360 <noreply@campus360.local>'),
});

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  appOrigin: string;
  jwtSecret: string;
  otpHmacSecret: string;
  sessionTtlMinutes: number;
  officerEmails: Set<string>;
  allowedEmailDomains: Set<string>;
  demoLoginEnabled: boolean;
  geminiApiKey: string;
  geminiModel: string;
  geminiFallbackModels: readonly string[];
  geminiDailyCap: number;
  smtp: {
    host: string;
    port: number;
    secure: boolean;
    user: string;
    pass: string;
    from: string;
    configured: boolean;
  };
}

function parseCsvSet(raw: string): Set<string> {
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.length > 0),
  );
}

function loadRootEnvFile(): void {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(currentDir, '../../../.env'),
    path.resolve(currentDir, '../../../../../.env'),
  ];
  // Candidate paths are fixed relative to this module; no request input reaches filesystem access.
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  const envPath = candidates.find((p) => fs.existsSync(p));
  if (envPath && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(envPath);
  }
}

function normalizeSmtpPass(raw: string): string {
  return raw.replace(/[\s"']/g, '');
}

function resolveAppOrigin(appOrigin: string | undefined, vercelUrl: string | undefined, port: number): string {
  const candidate =
    appOrigin ??
    (vercelUrl
      ? /^https?:\/\//i.test(vercelUrl)
        ? vercelUrl
        : `https://${vercelUrl}`
      : `http://localhost:${port}`);
  return new URL(candidate).origin;
}

export function loadConfig(envSource?: NodeJS.ProcessEnv): AppConfig {
  if (!envSource && process.env.NODE_ENV !== 'test') {
    loadRootEnvFile();
  }
  const parsed = EnvSchema.safeParse(envSource ?? process.env);
  if (!parsed.success) {
    const missingOrInvalidNames = Array.from(
      new Set(parsed.error.issues.map((i) => i.path.join('.') || 'ENV')),
    ).join(', ');
    throw new Error(`Invalid or missing environment variables: ${missingOrInvalidNames}`);
  }

  const data = parsed.data;
  if (!data.APP_ORIGIN) {
    logger.warn('APP_ORIGIN is unset; defaulting to the server origin');
  }
  const smtpPass = normalizeSmtpPass(data.SMTP_PASS);
  const smtpSecureExplicit = data.SMTP_SECURE.trim().toLowerCase();
  const smtpSecure =
    smtpSecureExplicit === 'true'
      ? true
      : smtpSecureExplicit === 'false'
        ? false
        : data.SMTP_PORT === 465;

  return {
    nodeEnv: data.NODE_ENV,
    port: data.PORT,
    appOrigin: resolveAppOrigin(data.APP_ORIGIN, data.VERCEL_URL, data.PORT),
    jwtSecret: data.JWT_SECRET,
    otpHmacSecret: data.OTP_SECRET,
    sessionTtlMinutes: data.SESSION_TTL_MINUTES,
    officerEmails: parseCsvSet(data.OFFICER_EMAILS),
    allowedEmailDomains: parseCsvSet(data.ALLOWED_EMAIL_DOMAINS),
    demoLoginEnabled:
      data.DEMO_LOGIN_ENABLED === undefined
        ? data.NODE_ENV === 'development'
        : data.DEMO_LOGIN_ENABLED === 'true',
    geminiApiKey: data.GEMINI_API_KEY.trim(),
    geminiModel:
      data.GEMINI_MODEL.trim()
        .replace(/^models\/\s*/i, '')
        .trim() || 'gemini-2.5-flash',
    geminiFallbackModels: data.GEMINI_FALLBACK_MODELS.split(',')
      .map((model) =>
        model
          .trim()
          .replace(/^models\/\s*/i, '')
          .trim(),
      )
      .filter(Boolean),
    geminiDailyCap: data.GEMINI_DAILY_CAP,
    smtp: {
      host: data.SMTP_HOST.trim(),
      port: data.SMTP_PORT,
      secure: smtpSecure,
      user: data.SMTP_USER.trim(),
      pass: smtpPass,
      from: data.SMTP_FROM.trim(),
      configured: Boolean(data.SMTP_HOST.trim() && data.SMTP_USER.trim() && smtpPass),
    },
  };
}
