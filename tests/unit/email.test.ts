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

describe('EmailService, templates, and ICS', () => {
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
});
