import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../server/src/config/env.js';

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

  it('reports invalid environment variable names without their values', () => {
    expect(() => configFor({ SMTP_SECURE: 'invalid-secret-value' })).toThrow(
      'Invalid or missing environment variables: SMTP_SECURE',
    );
  });
});
