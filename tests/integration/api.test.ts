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
    demoMode?: boolean;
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
    DEMO_MODE: options.demoMode ? 'true' : 'false',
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
  it('exposes /api/health without leaking secrets', async () => {
    const { app } = createTestHarness();
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body).not.toHaveProperty('jwtSecret');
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

  it('issues a demo challenge and prints the OTP when SMTP delivery fails', async () => {
    const { app } = createTestHarness({
      demoMode: true,
      sendMail: async () => {
        throw Object.assign(new Error('SMTP connection failed'), { code: 'ECONNECTION' });
      },
    });
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => {});

    try {
      const res = await request(app)
        .post('/api/auth/request-otp')
        .send({ email: 'student@campus.edu' });

      expect(res.status).toBe(200);
      expect(res.body.challenge).toBeTypeOf('string');
      expect(consoleInfo).toHaveBeenCalledWith(
        expect.stringMatching(/^\[DEMO_MODE\] OTP for s\*\*\*@campus\.edu: \d{6}$/),
      );
    } finally {
      consoleInfo.mockRestore();
    }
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
    expect(aiRes.body.notice).toBeUndefined();
  });
});
