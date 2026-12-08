import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../server/src/app.js';
import { loadConfig } from '../../server/src/config/env.js';
import {
  EmailService,
  type SendMailPayload,
} from '../../server/src/services/email/emailService.js';

function createTestHarness(
  options: {
    demoLoginEnabled?: boolean;
    allowedEmailDomains?: string;
    sendMail?: (payload: SendMailPayload) => Promise<{ messageId?: string }>;
  } = {},
) {
  const sentEmails: SendMailPayload[] = [];
  const config = loadConfig({
    NODE_ENV: 'test',
    PORT: '3001',
    APP_ORIGIN: 'http://localhost:5173',
    JWT_SECRET: 'integration-test-jwt-secret-min-32-characters!',
    OTP_SECRET: 'integration-test-otp-hmac-secret-32-characters!',
    OFFICER_EMAILS: 'officer@campus.edu',
    ALLOWED_EMAIL_DOMAINS: options.allowedEmailDomains ?? 'campus.edu',
    DEMO_LOGIN_ENABLED: options.demoLoginEnabled === false ? 'false' : 'true',
    GEMINI_API_KEY: '',
  });

  const emailService = new EmailService({
    host: 'smtp.test.local',
    port: 587,
    secure: false,
    user: 'user',
    pass: 'pass',
    from: 'Campus360 <noreply@campus.edu>',
    configured: true,
    batchDelayMs: 0,
    transport: {
      sendMail: vi.fn().mockImplementation(async (payload: SendMailPayload) => {
        sentEmails.push(payload);
        if (options.sendMail) {
          return options.sendMail(payload);
        }
        return { messageId: `test-${sentEmails.length}` };
      }),
    },
  });

  const app = createApp({ config, emailService });
  return { app, sentEmails };
}

async function loginAs(
  app: ReturnType<typeof createApp>,
  sentEmails: SendMailPayload[],
  email: string,
): Promise<string> {
  const reqRes = await request(app).post('/api/auth/request-otp').send({ email });
  expect(reqRes.status).toBe(200);
  expect(reqRes.body.challenge).toBeTypeOf('string');

  const lastEmail = sentEmails[sentEmails.length - 1]!;
  const otpMatch = lastEmail.text.match(/\b(\d{6})\b/);
  expect(otpMatch).not.toBeNull();

  const verifyRes = await request(app).post('/api/auth/verify').send({
    email,
    otp: otpMatch![1],
    challenge: reqRes.body.challenge,
    isNew: true,
  });
  expect(verifyRes.status).toBe(200);
  expect(verifyRes.body.token).toBeTypeOf('string');
  return verifyRes.body.token as string;
}

describe('Campus360 API Integration', () => {
  it('sets strict production security headers and serves security.txt', async () => {
    const config = loadConfig({
      NODE_ENV: 'production',
      APP_ORIGIN: 'https://campus.example.edu',
      JWT_SECRET: 'production-header-test-jwt-secret-at-least-32',
      OTP_SECRET: 'production-header-test-otp-secret-at-least-32',
    });
    const app = createApp({ config });
    const response = await request(app).get('/api/health');

    expect(response.headers['strict-transport-security']).toContain('max-age=31536000');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(response.headers['permissions-policy']).toContain('geolocation=()');
    expect(response.headers['content-security-policy']).toContain("style-src 'self'");
    expect(response.headers['content-security-policy']).toContain('https://campus.example.edu');
    expect(response.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(response.headers['content-security-policy']).not.toMatch(/unsafe-inline|unsafe-eval/);
    expect((await request(app).get('/.well-known/security.txt')).status).toBe(200);
    const forbiddenOrigin = await request(app)
      .get('/api/health')
      .set('Origin', 'https://evil.example');
    expect(forbiddenOrigin.status).toBe(403);
    expect(forbiddenOrigin.body.error.message).toBe('Origin is not allowed.');
    expect(JSON.stringify(forbiddenOrigin.body)).not.toContain('https://evil.example');
    expect(
      (await request(app).get('/api/health').set('Origin', 'https://campus.example.edu')).headers[
        'access-control-allow-origin'
      ],
    ).toBe('https://campus.example.edu');
  });

  it('exposes /api/health without leaking secrets', async () => {
    const { app } = createTestHarness();
    expect(app.get('trust proxy')).toBe(1);
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    expect(res.body.status).toBe('ok');
    expect(res.body).not.toHaveProperty('jwtSecret');

    expect((await request(app).get('/api/config')).status).toBe(200);
    const unknownApi = await request(app).get('/api/not-a-route');
    expect(unknownApi.status).toBe(404);
    expect(unknownApi.body.error.code).toBe('NOT_FOUND');
  });

  it('serves built assets and the SPA while returning JSON for unknown API paths', async () => {
    const clientDistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'campus360-client-'));
    const assetsDir = path.join(clientDistDir, 'assets');
    fs.mkdirSync(assetsDir);
    fs.writeFileSync(path.join(clientDistDir, 'index.html'), '<!doctype html><title>Campus360</title>');
    fs.writeFileSync(path.join(assetsDir, 'index-test.js'), 'console.log("built");');
    fs.writeFileSync(path.join(assetsDir, 'index-test.css'), 'body { color: black; }');

    try {
      const staticApp = createApp({
        config: loadConfig({
          NODE_ENV: 'test',
          PORT: '3001',
          APP_ORIGIN: 'http://localhost:5173',
          JWT_SECRET: 'integration-test-jwt-secret-min-32-characters!',
          OTP_SECRET: 'integration-test-otp-hmac-secret-32-characters!',
          GEMINI_API_KEY: '',
        }),
        clientDistDir,
      });
      const [html, script, stylesheet, unknownApi] = await Promise.all([
        request(staticApp).get('/'),
        request(staticApp)
          .get('/assets/index-test.js')
          .set('Host', 'localhost:3000')
          .set('Origin', 'http://localhost:3000'),
        request(staticApp)
          .get('/assets/index-test.css')
          .set('Host', 'localhost:3000')
          .set('Origin', 'http://localhost:3000'),
        request(staticApp).get('/api/x'),
      ]);

      expect(html.status).toBe(200);
      expect(html.type).toBe('text/html');
      expect(script.status).toBe(200);
      expect(script.type).toBe('application/javascript');
      expect(stylesheet.status).toBe(200);
      expect(stylesheet.type).toBe('text/css');
      expect(unknownApi.status).toBe(404);
      expect(unknownApi.type).toBe('application/json');
      expect(unknownApi.body.error.code).toBe('NOT_FOUND');
    } finally {
      fs.rmSync(clientDistDir, { recursive: true, force: true });
    }
  });

  it('allows the development server origin for same-origin API requests', async () => {
    const config = loadConfig({
      NODE_ENV: 'development',
      PORT: '3000',
      APP_ORIGIN: 'http://localhost:5173',
      JWT_SECRET: 'development-origin-test-jwt-secret-at-least-32',
      OTP_SECRET: 'development-origin-test-otp-secret-at-least-32',
    });
    const response = await request(createApp({ config }))
      .get('/api/health')
      .set('Host', 'localhost:3000')
      .set('Origin', 'http://localhost:3000');

    expect(response.status).toBe(200);
    expect(response.headers['access-control-allow-origin']).toBe('http://localhost:3000');

    const proxiedResponse = await request(createApp({ config }))
      .get('/api/health')
      .set('Host', 'campus.example.edu')
      .set('X-Forwarded-Proto', 'https')
      .set('Origin', 'https://campus.example.edu');
    expect(proxiedResponse.status).toBe(200);
    expect(proxiedResponse.headers['access-control-allow-origin']).toBe(
      'https://campus.example.edu',
    );
  });

  it('serves the SPA when APP_ORIGIN is unset', async () => {
    const clientDistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'campus360-client-'));
    fs.writeFileSync(path.join(clientDistDir, 'index.html'), '<!doctype html><title>Campus360</title>');

    try {
      const config = loadConfig({
        NODE_ENV: 'test',
        PORT: '3000',
        JWT_SECRET: 'integration-test-jwt-secret-min-32-characters!',
        OTP_SECRET: 'integration-test-otp-hmac-secret-32-characters!',
      });
      expect(config.appOrigin).toBe('http://localhost:3000');

      const response = await request(createApp({ config, clientDistDir })).get('/');
      expect(response.status).toBe(200);
      expect(response.type).toBe('text/html');
    } finally {
      fs.rmSync(clientDistDir, { recursive: true, force: true });
    }
  });

  it('does not serve client static files from a Vercel function', async () => {
    vi.stubEnv('VERCEL', '1');
    try {
      const { app } = createTestHarness();
      expect((await request(app).get('/index.html')).status).toBe(404);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('creates a demo session without OTP and exposes student plus seeded officer analytics', async () => {
    const { app, sentEmails } = createTestHarness();
    const demoRes = await request(app).post('/api/auth/demo').send({});

    expect(demoRes.status).toBe(200);
    expect(demoRes.body.user).toMatchObject({ role: 'student', demo: true });
    expect(demoRes.body.user.email).toMatch(/^demo-[0-9a-f]{8}@demo\.invalid$/);
    expect(demoRes.body.expiresInSeconds).toBe(1200);
    expect(demoRes.body.welcomePreview.subject).toContain('Welcome');
    expect(sentEmails).toHaveLength(0);

    const token = demoRes.body.token as string;
    const studentFeatures = await request(app)
      .get('/api/core/roles')
      .set('Authorization', `Bearer ${token}`);
    expect(studentFeatures.status).toBe(200);

    const demoCohort = await request(app)
      .get('/api/officer/demo-cohort')
      .set('Authorization', `Bearer ${token}`);
    expect(demoCohort.status).toBe(200);
    expect(demoCohort.body.totalStudents).toBe(60);
  });

  it('returns rendered email previews for demo sessions without invoking SMTP', async () => {
    const { app, sentEmails } = createTestHarness();
    const login = await request(app).post('/api/auth/demo').send({});
    const token = login.body.token as string;
    const auth = { Authorization: `Bearer ${token}` };

    const previews = await Promise.all([
      request(app).post('/api/email/welcome-preview').set(auth).send({}),
      request(app)
        .post('/api/email/weekly-report')
        .set(auth)
        .send({
          targetRoleId: 'backend-engineer',
          completedSkills: ['sql'],
          quizzesTaken: 2,
          quizAccuracyPct: 50,
          roadmapProgressPct: 25,
        }),
      request(app)
        .post('/api/email/prep-reminder')
        .set(auth)
        .send({
          targetRoleId: 'backend-engineer',
          pendingTasks: ['Practice SQL joins'],
          milestoneTitle: 'Database foundations',
          reminderDateTimeIso: '2027-01-15T18:00:00.000Z',
        }),
      request(app).post('/api/email/achievement').set(auth).send({
        achievementTitle: 'First skill mastered',
        achievementDescription: 'Completed SQL practice.',
        targetRoleId: 'backend-engineer',
      }),
      request(app).post('/api/email/announcement').set(auth).send({
        company: 'Example Co',
        roleTitle: 'Backend Intern',
        eligibility: 'All eligible students',
        deadline: '2027-02-01',
        applyUrl: 'https://example.com/jobs',
        recipientsRaw: 'one@campus.edu,two@campus.edu',
      }),
      request(app).post('/api/email/interview-notification').set(auth).send({
        company: 'Example Co',
        roundName: 'Technical',
        interviewDateTimeIso: '2027-02-10T10:00:00.000Z',
        locationOrLink: 'https://meet.example.com/room',
        recipientsRaw: 'one@campus.edu',
      }),
    ]);

    for (const preview of previews) {
      expect(preview.status).toBe(200);
      expect([false, 0]).toContain(preview.body.sent);
      expect(preview.body.preview.subject).toBeTypeOf('string');
      expect(preview.body.preview.html).toContain('<html');
      expect(
        preview.body.preview.recipients.every((recipient: string) => /^[a-z]\*+@/.test(recipient)),
      ).toBe(true);
    }
    expect(previews[2]?.body.preview.calendarPreview).toContain('BEGIN:VCALENDAR');
    expect(previews[5]?.body.preview.calendarPreview).toContain('BEGIN:VCALENDAR');
    expect(sentEmails).toHaveLength(0);

    const otpRequest = await request(app)
      .post('/api/auth/request-otp')
      .set('Authorization', `Bearer ${token}`)
      .send({ email: 'student@campus.edu' });
    expect(otpRequest.status).toBe(403);
    expect(sentEmails).toHaveLength(0);
  });

  it('allows demo CSV analysis in memory without granting mutation or broadcast access', async () => {
    const { app, sentEmails } = createTestHarness();
    const login = await request(app).post('/api/auth/demo').send({});
    const token = login.body.token as string;
    const csv = await request(app)
      .post('/api/officer/analyze-csv')
      .set('Authorization', `Bearer ${token}`)
      .send({
        filename: 'cohort.csv',
        mimeType: 'text/csv',
        csvContent: 'target_role,skills\nbackend-engineer,sql',
      });

    expect(csv.status).toBe(200);
    expect(csv.body.source).toBe('csv');
    const cohort = await request(app)
      .get('/api/officer/demo-cohort')
      .set('Authorization', `Bearer ${token}`);
    expect(cohort.body.totalStudents).toBe(60);
    expect(sentEmails).toHaveLength(0);
  });

  it('hides and disables demo login when configuration is off', async () => {
    const { app } = createTestHarness({ demoLoginEnabled: false });

    expect((await request(app).get('/api/config')).body.demoLoginEnabled).toBe(false);
    expect((await request(app).post('/api/auth/demo').send({})).status).toBe(404);
  });

  it('rate limits demo login by IP and rejects unknown request fields', async () => {
    const strictApp = createTestHarness().app;
    expect(
      (await request(strictApp).post('/api/auth/demo').send({ unexpected: true })).status,
    ).toBe(400);

    const { app } = createTestHarness();
    const responses = [];
    for (let index = 0; index < 11; index += 1) {
      responses.push(await request(app).post('/api/auth/demo').send({}));
    }
    expect(responses.slice(0, 10).every((response) => response.status === 200)).toBe(true);
    expect(responses[10]?.status).toBe(429);
  });

  it('restricts the Gemini health check to officers and returns no secrets', async () => {
    const { app, sentEmails } = createTestHarness();
    const studentToken = await loginAs(app, sentEmails, 'student@campus.edu');
    const officerToken = await loginAs(app, sentEmails, 'officer@campus.edu');

    expect((await request(app).get('/api/health/ai')).status).toBe(401);
    expect(
      await request(app).get('/api/health/ai').set('Authorization', `Bearer ${studentToken}`),
    ).toMatchObject({ status: 403 });

    const res = await request(app)
      .get('/api/health/ai')
      .set('Authorization', `Bearer ${officerToken}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: false, status: null, errorCode: 'NOT_CONFIGURED' });
  });

  it('rejects unauthenticated requests to protected routes', async () => {
    const { app } = createTestHarness();
    const res = await request(app).get('/api/core/roles');
    expect(res.status).toBe(401);
  });

  it('returns 502 with a generic message when OTP email delivery fails', async () => {
    const { app } = createTestHarness({
      sendMail: async () => {
        throw Object.assign(new Error('SMTP connection failed'), { code: 'ECONNECTION' });
      },
    });

    const res = await request(app)
      .post('/api/auth/request-otp')
      .send({ email: 'student@campus.edu' });

    expect(res.status).toBe(502);
    expect(res.body.error).toEqual({
      code: 'EMAIL_SERVICE_UNAVAILABLE',
      message: 'Email service unavailable, try again',
    });
  });

  it('allows a new Gmail user to sign in when no email domains are configured', async () => {
    const { app, sentEmails } = createTestHarness({ allowedEmailDomains: '' });
    const token = await loginAs(app, sentEmails, 'new.user@gmail.com');

    expect(token).toBeTypeOf('string');
    expect(sentEmails.some((email) => email.to === 'new.user@gmail.com')).toBe(true);
  });

  it('does not block login when the welcome email fails', async () => {
    const { app, sentEmails } = createTestHarness({
      sendMail: async (payload) => {
        if (/welcome/i.test(payload.subject)) {
          throw Object.assign(new Error('Welcome delivery failed'), { code: 'ECONNECTION' });
        }
        return { messageId: 'otp-sent' };
      },
    });

    const token = await loginAs(app, sentEmails, 'new@campus.edu');

    expect(token).toBeTypeOf('string');
    expect(sentEmails).toHaveLength(2);
  });

  it('enforces RBAC: student blocked from officer routes, officer allowed', async () => {
    const { app, sentEmails } = createTestHarness();
    const studentToken = await loginAs(app, sentEmails, 'student@campus.edu');
    const officerToken = await loginAs(app, sentEmails, 'officer@campus.edu');

    const blockedRes = await request(app)
      .get('/api/officer/demo-cohort')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(blockedRes.status).toBe(403);

    const blockedEmailRes = await request(app)
      .post('/api/email/announcement')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        company: 'Acme',
        roleTitle: 'SDE',
        eligibility: 'All',
        deadline: '2026-12-30',
        applyUrl: 'https://acme.example.com',
        recipientsRaw: 'a@campus.edu',
      });
    expect(blockedEmailRes.status).toBe(403);

    const allowedRes = await request(app)
      .get('/api/officer/demo-cohort')
      .set('Authorization', `Bearer ${officerToken}`);
    expect(allowedRes.status).toBe(200);
    expect(allowedRes.body.totalStudents).toBe(60);
  });

  it('rejects unknown keys via strict Zod validation', async () => {
    const { app, sentEmails } = createTestHarness();
    const token = await loginAs(app, sentEmails, 'student@campus.edu');

    const res = await request(app)
      .post('/api/core/analyze')
      .set('Authorization', `Bearer ${token}`)
      .send({ skills: ['sql'], unexpectedAdminFlag: true });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('recomputes derived readiness on progress import', async () => {
    const { app, sentEmails } = createTestHarness();
    const token = await loginAs(app, sentEmails, 'student@campus.edu');

    const res = await request(app)
      .post('/api/core/progress/import')
      .set('Authorization', `Bearer ${token}`)
      .send({
        schemaVersion: 1,
        exportedAt: '2026-12-07T10:00:00.000Z',
        targetRoleId: 'backend-engineer',
        resumeText: 'Experience with SQL and Node.js',
        manualSkills: ['git'],
        completedSkills: ['sql'],
        masteredSkills: [],
        hoursPerWeek: 12,
        targetDate: '2027-03-01',
        quizStats: {
          totalAnswered: 2,
          totalCorrect: 2,
          currentStreak: 2,
          currentDifficulty: 'medium',
          askedQuestionIds: ['q-sql-e1'],
        },
      });

    expect(res.status).toBe(200);
    expect(res.body.recomputed).toBe(true);
    expect(res.body.readiness.readinessScore).toBeGreaterThan(0);
    expect(res.body.roadmap.totalWeeks).toBeGreaterThan(0);
  });

  it('validates CSV upload extension and analyzes valid CSV for officers', async () => {
    const { app, sentEmails } = createTestHarness();
    const officerToken = await loginAs(app, sentEmails, 'officer@campus.edu');

    const badExt = await request(app)
      .post('/api/officer/analyze-csv')
      .set('Authorization', `Bearer ${officerToken}`)
      .send({
        filename: 'cohort.exe',
        mimeType: 'text/csv',
        csvContent: 'target_role,skills\nbackend-engineer,sql',
      });
    expect(badExt.status).toBe(400);

    const goodCsv = await request(app)
      .post('/api/officer/analyze-csv')
      .set('Authorization', `Bearer ${officerToken}`)
      .send({
        filename: 'cohort.csv',
        mimeType: 'text/csv',
        csvContent: 'target_role,skills,week\nbackend-engineer,"sql;git",2',
      });
    expect(goodCsv.status).toBe(200);
    expect(goodCsv.body.totalStudents).toBe(1);
    expect(goodCsv.body.source).toBe('csv');
  });

  it('sends weekly report only to authenticated user email and falls back on AI without key', async () => {
    const { app, sentEmails } = createTestHarness();
    const token = await loginAs(app, sentEmails, 'student@campus.edu');

    const reportRes = await request(app)
      .post('/api/email/weekly-report')
      .set('Authorization', `Bearer ${token}`)
      .send({
        targetRoleId: 'backend-engineer',
        completedSkills: ['sql', 'git'],
        quizzesTaken: 4,
        quizAccuracyPct: 75,
        roadmapProgressPct: 40,
      });
    expect(reportRes.status).toBe(200);
    expect(reportRes.body.sent).toBe(true);
    expect(sentEmails[sentEmails.length - 1]!.to).toBe('student@campus.edu');

    const aiRes = await request(app)
      .post('/api/ai/chat')
      .set('Authorization', `Bearer ${token}`)
      .send({
        targetRoleId: 'backend-engineer',
        currentSkills: ['sql'],
        history: [],
        message: 'What should I study next?',
      });
    expect(aiRes.status).toBe(200);
    expect(aiRes.body.source).toBe('fallback');
  });
});
