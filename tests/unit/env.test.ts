import { describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../../server/src/config/env.js';
import { logger } from '../../server/src/utils/logger.js';

function configFor(overrides: NodeJS.ProcessEnv = {}) {
  return loadConfig({
    NODE_ENV: 'test',
    JWT_SECRET: 'unit-test-jwt-secret-at-least-32-characters',
    OTP_SECRET: 'unit-test-otp-secret-at-least-32-characters',
    ...overrides,
  });
}

describe('environment configuration', () => {
  it('defaults SMTP security based on the configured port', () => {
    expect(configFor({ SMTP_PORT: '465' }).smtp.secure).toBe(true);
    expect(configFor({ SMTP_PORT: '587' }).smtp.secure).toBe(false);
    expect(configFor({ SMTP_PORT: '587', SMTP_SECURE: ' TRUE ' }).smtp.secure).toBe(true);
  });

  it('removes whitespace and quotes from the SMTP password', () => {
    expect(configFor({ SMTP_PASS: ` " secret pass " ` }).smtp.pass).toBe('secretpass');
  });

  it('normalizes the primary Gemini model and comma-separated fallback models', () => {
    const config = configFor({
      GEMINI_MODEL: ' models/primary-model ',
      GEMINI_FALLBACK_MODELS: ' models/secondary-model, , third-model ',
    });

    expect(config.geminiModel).toBe('primary-model');
    expect(config.geminiFallbackModels).toEqual(['secondary-model', 'third-model']);
  });

  it('uses the Vercel URL as the app-origin fallback, with APP_ORIGIN taking precedence', () => {
    expect(configFor({ VERCEL_URL: 'campus-preview.vercel.app' }).appOrigin).toBe(
      'https://campus-preview.vercel.app',
    );
    expect(
      configFor({
        APP_ORIGIN: 'https://campus.example.edu/path',
        VERCEL_URL: 'campus-preview.vercel.app',
      }).appOrigin,
    ).toBe('https://campus.example.edu');
  });

  it('defaults the app origin to the local server origin when APP_ORIGIN is unset', () => {
    const warning = vi.spyOn(logger, 'warn');
    try {
      expect(configFor({ PORT: '3000' }).appOrigin).toBe('http://localhost:3000');
      expect(warning).toHaveBeenCalledWith('APP_ORIGIN is unset; defaulting to the server origin');
    } finally {
      warning.mockRestore();
    }
  });

  it('enables demo login by default only in development', () => {
    const secrets = {
      JWT_SECRET: 'unit-test-jwt-secret-at-least-32-characters',
      OTP_SECRET: 'unit-test-otp-secret-at-least-32-characters',
    };

    expect(loadConfig({ NODE_ENV: 'development', ...secrets }).demoLoginEnabled).toBe(true);
    expect(loadConfig({ NODE_ENV: 'production', ...secrets }).demoLoginEnabled).toBe(false);
    expect(
      loadConfig({ NODE_ENV: 'production', DEMO_LOGIN_ENABLED: 'true', ...secrets })
        .demoLoginEnabled,
    ).toBe(true);
  });

  it('reports invalid environment variable names without their values', () => {
    expect(() => configFor({ SMTP_SECURE: 'invalid-secret-value' })).toThrow(
      'Invalid or missing environment variables: SMTP_SECURE',
    );
  });
});
