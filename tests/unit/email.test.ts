import { describe, expect, it, vi } from 'vitest';
import {
  EmailService,
  parseAndValidateRecipients,
  type SendMailPayload,
} from '../../server/src/services/email/emailService.js';
import {
  assertHttpsUrl,
  escapeHtml,
  stripHeaderCrlf,
} from '../../server/src/services/email/templates.js';
import { generateIcsInvite } from '../../server/src/services/email/icsGenerator.js';

describe('EmailService, templates, and ICS', () => {
  it('rejects invalid calendar timestamps before generating an invite', () => {
    expect(() =>
      generateIcsInvite({
        title: 'Interview',
        description: 'Technical round',
        startIso: 'not-a-date',
        durationMinutes: 45,
      }),
    ).toThrow('Invalid ISO date for calendar invite');
  });

  it('strips CR/LF from email headers to prevent header injection', () => {
    expect(stripHeaderCrlf('Hello\r\nBcc: attacker@evil.com')).toBe('Hello Bcc: attacker@evil.com');
  });

  it('escapes HTML entities in templates and enforces https:// URLs', () => {
    expect(escapeHtml('<script>alert(1)</script>')).toBe('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(() => assertHttpsUrl('http://insecure.example.com')).toThrow();
    expect(() => assertHttpsUrl('javascript:alert(1)')).toThrow();
    expect(assertHttpsUrl('https://careers.example.com/apply')).toBe(
      'https://careers.example.com/apply',
    );
  });

  it('parses, deduplicates, and caps recipient lists', () => {
    const parsed = parseAndValidateRecipients(
      'a@campus.edu, b@campus.edu\nA@campus.edu; not-an-email',
    );
    expect(parsed.valid).toEqual(['a@campus.edu', 'b@campus.edu']);
    expect(parsed.invalid).toEqual(['not-an-email']);
  });

  it('sends prep reminder with .ics attachment via mocked transport', async () => {
    const sentPayloads: SendMailPayload[] = [];
    const service = new EmailService({
      host: 'smtp.example.com',
      port: 587,
      secure: false,
      user: 'u',
      pass: 'p',
      from: 'Campus360 <noreply@campus360.edu>',
      configured: true,
      batchDelayMs: 0,
      transport: {
        sendMail: vi.fn().mockImplementation(async (payload: SendMailPayload) => {
          sentPayloads.push(payload);
          return { messageId: 'msg-1' };
        }),
      },
    });

    const res = await service.sendPrepReminder('student@campus.edu', {
      roleTitle: 'Backend Software Engineer',
      milestoneTitle: 'Week 1 SQL & APIs',
      pendingTasks: ['Complete SQL joins', 'Practice REST APIs'],
      reminderDateTimeIso: '2026-12-10T10:00:00Z',
      durationMinutes: 60,
    });

    expect(res.sent).toBe(true);
    expect(sentPayloads).toHaveLength(1);
    expect(sentPayloads[0]!.attachments?.[0]?.content).toContain('BEGIN:VCALENDAR');
    expect(sentPayloads[0]!.attachments?.[0]?.content).toContain('BEGIN:VEVENT');
  });

  it('sends placement announcement individually and returns per-recipient summary', async () => {
    const sentPayloads: SendMailPayload[] = [];
    const service = new EmailService({
      host: 'smtp.example.com',
      port: 587,
      secure: false,
      user: 'u',
      pass: 'p',
      from: 'Campus360 <noreply@campus360.edu>',
      configured: true,
      batchDelayMs: 0,
      transport: {
        sendMail: vi.fn().mockImplementation(async (payload: SendMailPayload) => {
          sentPayloads.push(payload);
          return { messageId: 'msg-bulk' };
        }),
      },
    });

    const summary = await service.sendPlacementAnnouncement(
      's1@campus.edu, s2@campus.edu, bad-email',
      {
        company: 'Acme Tech',
        roleTitle: 'Backend Engineer',
        eligibility: 'CS/IT >= 7.5 CGPA',
        deadline: '2026-12-20',
        applyUrl: 'https://acme.example.com/jobs/1',
        notes: 'Bring updated resume.',
      },
    );

    expect(summary.total).toBe(3);
    expect(summary.sent).toBe(2);
    expect(summary.failed).toBe(1);
    expect(sentPayloads).toHaveLength(2);
    expect(sentPayloads[0]!.to).toBe('s1@campus.edu');
    expect(sentPayloads[1]!.to).toBe('s2@campus.edu');
  });

  it('renders all single-recipient messages and sends interview calendar previews', async () => {
    const sentPayloads: SendMailPayload[] = [];
    const service = new EmailService({
      host: 'smtp.example.com',
      port: 587,
      secure: false,
      user: 'u',
      pass: 'p',
      from: 'Campus360 <noreply@campus360.edu>',
      configured: true,
      batchDelayMs: 0,
      transport: {
        sendMail: vi.fn().mockImplementation(async (payload: SendMailPayload) => {
          sentPayloads.push(payload);
          return { messageId: `msg-${sentPayloads.length}` };
        }),
      },
    });

    await expect(service.sendOtp('student@campus.edu', '123456')).resolves.toEqual({ sent: true });
    await expect(service.sendWelcome('student@campus.edu', 'student')).resolves.toEqual({
      sent: true,
    });
    await expect(
      service.sendWeeklyReport('student@campus.edu', {
        roleTitle: 'Backend Engineer',
        readinessScore: 60,
        completedSkills: ['SQL'],
        missingSkills: ['Docker'],
        quizzesTaken: 3,
        quizAccuracyPct: 66,
        roadmapProgressPct: 25,
      }),
    ).resolves.toEqual({ sent: true });
    await expect(
      service.sendAchievement('student@campus.edu', {
        achievementTitle: 'Skill mastered',
        achievementDescription: 'Completed SQL practice.',
        roleTitle: 'Backend Engineer',
      }),
    ).resolves.toEqual({ sent: true });

    const summary = await service.sendInterviewNotification('student@campus.edu', {
      company: 'Acme',
      roundName: 'Technical',
      interviewDateTimeIso: '2026-12-10T10:00:00Z',
      durationMinutes: 45,
      locationOrLink: 'https://acme.example/interview',
      instructions: 'Bring a resume.',
    });

    expect(summary.sent).toBe(1);
    expect(sentPayloads).toHaveLength(5);
    expect(sentPayloads[4]!.attachments?.[0]?.content).toContain('BEGIN:VCALENDAR');
  });

  it('reports an unconfigured transport without sending and propagates transport verification errors', async () => {
    const unconfigured = new EmailService({
      host: '',
      port: 0,
      secure: false,
      user: '',
      pass: '',
      from: 'noreply@campus360.edu',
      configured: false,
    });
    await expect(unconfigured.sendOtp('student@campus.edu', '123456')).resolves.toEqual({
      sent: false,
    });
    expect(unconfigured.isConfigured()).toBe(false);
    await expect(unconfigured.verifyTransport()).resolves.toBeUndefined();

    const verificationError = new Error('transport verification failed');
    const configured = new EmailService({
      host: 'smtp.example.com',
      port: 587,
      secure: false,
      user: 'u',
      pass: 'p',
      from: 'noreply@campus360.edu',
      configured: true,
      transport: {
        sendMail: vi.fn(),
        verify: vi.fn().mockRejectedValue(verificationError),
      },
    });
    await expect(configured.verifyTransport()).rejects.toBe(verificationError);
  });

  it('reports per-recipient SMTP failures without exposing provider error text', async () => {
    const service = new EmailService({
      host: 'smtp.example.com',
      port: 587,
      secure: false,
      user: 'u',
      pass: 'p',
      from: 'noreply@campus360.edu',
      configured: true,
      batchDelayMs: 0,
      transport: {
        sendMail: vi.fn().mockRejectedValue(new Error('private transport detail')),
      },
    });

    const summary = await service.sendPlacementAnnouncement('student@campus.edu', {
      company: 'Acme',
      roleTitle: 'Engineer',
      eligibility: 'CS',
      deadline: '2026-12-20',
      applyUrl: 'https://acme.example/jobs',
      notes: '',
    });

    expect(summary).toMatchObject({ sent: 0, failed: 1 });
    expect(summary.results[0]).toMatchObject({ status: 'failed', error: 'Delivery failed' });
    expect(JSON.stringify(summary)).not.toContain('private transport detail');
  });

  it('keeps bulk email disabled without SMTP and batches large recipient lists', async () => {
    const announcement = {
      company: 'Acme',
      roleTitle: 'Engineer',
      eligibility: 'CS',
      deadline: '2026-12-20',
      applyUrl: 'https://acme.example/jobs',
      notes: '',
    };
    const unconfigured = new EmailService({
      host: '',
      port: 0,
      secure: false,
      user: '',
      pass: '',
      from: 'noreply@campus360.edu',
      configured: false,
    });
    await expect(
      unconfigured.sendPlacementAnnouncement('student@campus.edu, invalid', announcement),
    ).resolves.toMatchObject({
      configured: false,
      total: 2,
      sent: 0,
      failed: 2,
    });

    const sendMail = vi.fn().mockResolvedValue({ messageId: 'batch' });
    const configured = new EmailService({
      host: 'smtp.example.com',
      port: 587,
      secure: false,
      user: 'u',
      pass: 'p',
      from: 'noreply@campus360.edu',
      configured: true,
      batchDelayMs: 1,
      transport: { sendMail },
    });
    const recipients = Array.from({ length: 11 }, (_, index) => `student${index}@campus.edu`).join(
      ',',
    );
    const summary = await configured.sendPlacementAnnouncement(recipients, announcement);

    expect(summary).toMatchObject({ configured: true, total: 11, sent: 11, failed: 0 });
    expect(sendMail).toHaveBeenCalledTimes(11);
  });
});
