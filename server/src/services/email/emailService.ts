import nodemailer, { type Transporter } from 'nodemailer';
import { z } from 'zod';
import { MAX_EMAIL_RECIPIENTS } from '../../../../shared/src/index.js';
import { logger, maskEmail } from '../../utils/logger.js';
import { generateIcsInvite } from './icsGenerator.js';
import {
  renderAchievementEmail,
  renderInterviewNotificationEmail,
  renderOtpEmail,
  renderPlacementAnnouncementEmail,
  renderPrepReminderEmail,
  renderWeeklyReportEmail,
  renderWelcomeEmail,
  stripHeaderCrlf,
  type RenderedEmail,
} from './templates.js';

const BATCH_SIZE = 10;
const EmailAddressSchema = z.string().trim().toLowerCase().email().max(254);

export interface EmailAttachment {
  filename: string;
  content: string;
  contentType: string;
}

export interface SendMailPayload {
  from: string;
  to: string;
  replyTo?: string;
  subject: string;
  text: string;
  html: string;
  attachments?: EmailAttachment[];
}

export interface EmailTransportLike {
  sendMail(payload: SendMailPayload): Promise<{ messageId?: string }>;
  verify?(): Promise<unknown>;
}

export interface EmailServiceOptions {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  configured: boolean;
  batchDelayMs?: number;
  transport?: EmailTransportLike;
}

export interface RecipientSendResult {
  email: string;
  status: 'sent' | 'failed';
  error?: string;
}

export interface BulkSendSummary {
  configured: boolean;
  total: number;
  sent: number;
  failed: number;
  results: RecipientSendResult[];
}

export function parseAndValidateRecipients(raw: string): {
  valid: string[];
  invalid: string[];
} {
  const tokens = raw
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  const seen = new Set<string>();
  const valid: string[] = [];
  const invalid: string[] = [];

  for (const token of tokens) {
    if (seen.size >= MAX_EMAIL_RECIPIENTS) {
      break;
    }
    const parsed = EmailAddressSchema.safeParse(token);
    if (parsed.success) {
      if (!seen.has(parsed.data)) {
        seen.add(parsed.data);
        valid.push(parsed.data);
      }
    } else {
      invalid.push(token);
    }
  }

  return { valid, invalid };
}

export class EmailService {
  private readonly from: string;
  private readonly configured: boolean;
  private readonly batchDelayMs: number;
  private readonly transportOptions: Omit<EmailServiceOptions, 'batchDelayMs' | 'transport'> | null;
  private transport: EmailTransportLike | null;

  constructor(options: EmailServiceOptions) {
    this.from = stripHeaderCrlf(options.from);
    this.configured = options.configured || Boolean(options.transport);
    this.batchDelayMs = options.batchDelayMs ?? 50;
    this.transport = options.transport ?? null;
    this.transportOptions =
      options.configured && !options.transport
        ? {
            host: options.host,
            port: options.port,
            secure: options.secure,
            user: options.user,
            pass: options.pass,
            from: options.from,
            configured: options.configured,
          }
        : null;
  }

  isConfigured(): boolean {
    return this.configured;
  }

  private getTransport(): EmailTransportLike | null {
    if (this.transport || !this.transportOptions) {
      return this.transport;
    }

    const options = this.transportOptions;
    const transporter: Transporter = nodemailer.createTransport({
      host: options.host,
      port: options.port,
      secure: options.secure,
      requireTLS: true,
      pool: true,
      maxConnections: 5,
      maxMessages: 100,
      auth: {
        user: options.user,
        pass: options.pass,
      },
      tls: {
        minVersion: 'TLSv1.2',
      },
    });
    this.transport = transporter;
    return this.transport;
  }

  async verifyTransport(): Promise<void> {
    const transport = this.getTransport();
    if (transport?.verify) {
      await transport.verify();
    }
  }

  private async sendSingle(
    to: string,
    rendered: RenderedEmail,
    attachments?: EmailAttachment[],
  ): Promise<{ sent: boolean; messageId?: string; skipped?: boolean }> {
    const cleanTo = stripHeaderCrlf(to);
    const cleanSubject = stripHeaderCrlf(rendered.subject);
    const transport = this.getTransport();

    if (!transport) {
      logger.info(
        { recipient: maskEmail(cleanTo), subject: cleanSubject },
        'SMTP not configured; email send skipped',
      );
      return { sent: false, skipped: true };
    }

    const info = await transport.sendMail({
      from: this.from,
      to: cleanTo,
      replyTo: this.from,
      subject: cleanSubject,
      text: rendered.text,
      html: rendered.html,
      ...(attachments ? { attachments } : {}),
    });

    logger.info(
      { recipient: maskEmail(cleanTo), subject: cleanSubject, messageId: info.messageId },
      'Email dispatched',
    );
    return { sent: true, messageId: info.messageId };
  }

  async sendOtp(to: string, otp: string, expiresMinutes = 10): Promise<{ sent: boolean }> {
    const rendered = renderOtpEmail(otp, expiresMinutes);
    const res = await this.sendSingle(to, rendered);
    return { sent: res.sent };
  }

  async sendWelcome(to: string, role: 'student' | 'officer'): Promise<{ sent: boolean }> {
    const rendered = renderWelcomeEmail(role);
    const res = await this.sendSingle(to, rendered);
    return { sent: res.sent };
  }

  async sendWeeklyReport(
    to: string,
    params: Parameters<typeof renderWeeklyReportEmail>[0],
  ): Promise<{ sent: boolean }> {
    const rendered = renderWeeklyReportEmail(params);
    const res = await this.sendSingle(to, rendered);
    return { sent: res.sent };
  }

  async sendPrepReminder(
    to: string,
    params: {
      roleTitle: string;
      milestoneTitle: string;
      pendingTasks: readonly string[];
      reminderDateTimeIso: string;
      durationMinutes: number;
    },
  ): Promise<{ sent: boolean }> {
    const icsContent = generateIcsInvite({
      title: `Campus360 Study: ${params.milestoneTitle}`,
      description: `Role: ${params.roleTitle}. Tasks: ${params.pendingTasks.join('; ')}`,
      startIso: params.reminderDateTimeIso,
      durationMinutes: params.durationMinutes,
    });
    const rendered = renderPrepReminderEmail({
      roleTitle: params.roleTitle,
      milestoneTitle: params.milestoneTitle,
      pendingTasks: params.pendingTasks,
      reminderIso: params.reminderDateTimeIso,
    });
    const res = await this.sendSingle(to, rendered, [
      {
        filename: 'campus360-study-reminder.ics',
        content: icsContent,
        contentType: 'text/calendar; charset=utf-8',
      },
    ]);
    return { sent: res.sent };
  }

  async sendAchievement(
    to: string,
    params: Parameters<typeof renderAchievementEmail>[0],
  ): Promise<{ sent: boolean }> {
    const rendered = renderAchievementEmail(params);
    const res = await this.sendSingle(to, rendered);
    return { sent: res.sent };
  }

  private async sendBulkIndividual(
    recipientsRaw: string,
    rendered: RenderedEmail,
    attachments?: EmailAttachment[],
  ): Promise<BulkSendSummary> {
    const { valid, invalid } = parseAndValidateRecipients(recipientsRaw);
    const transport = this.getTransport();
    const results: RecipientSendResult[] = invalid.map((email) => ({
      email,
      status: 'failed',
      error: 'Invalid email address',
    }));

    if (!transport) {
      for (const email of valid) {
        results.push({ email, status: 'failed', error: 'SMTP not configured' });
      }
      return {
        configured: false,
        total: results.length,
        sent: 0,
        failed: results.length,
        results,
      };
    }

    let sentCount = 0;
    let failedCount = invalid.length;

    for (let i = 0; i < valid.length; i += BATCH_SIZE) {
      const batch = valid.slice(i, i + BATCH_SIZE);
      for (const recipient of batch) {
        try {
          await this.sendSingle(recipient, rendered, attachments);
          sentCount += 1;
          results.push({ email: recipient, status: 'sent' });
        } catch {
          failedCount += 1;
          results.push({ email: recipient, status: 'failed', error: 'Delivery failed' });
        }
      }
      if (i + BATCH_SIZE < valid.length && this.batchDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, this.batchDelayMs));
      }
    }

    return {
      configured: true,
      total: valid.length + invalid.length,
      sent: sentCount,
      failed: failedCount,
      results,
    };
  }

  async sendPlacementAnnouncement(
    recipientsRaw: string,
    params: Parameters<typeof renderPlacementAnnouncementEmail>[0],
  ): Promise<BulkSendSummary> {
    const rendered = renderPlacementAnnouncementEmail(params);
    return this.sendBulkIndividual(recipientsRaw, rendered);
  }

  async sendInterviewNotification(
    recipientsRaw: string,
    params: {
      company: string;
      roundName: string;
      interviewDateTimeIso: string;
      durationMinutes: number;
      locationOrLink: string;
      instructions: string;
    },
  ): Promise<BulkSendSummary> {
    const icsContent = generateIcsInvite({
      title: `Interview: ${params.company} (${params.roundName})`,
      description:
        params.instructions || `Interview round ${params.roundName} at ${params.company}`,
      startIso: params.interviewDateTimeIso,
      durationMinutes: params.durationMinutes,
      location: params.locationOrLink,
    });

    const rendered = renderInterviewNotificationEmail({
      company: params.company,
      roundName: params.roundName,
      interviewIso: params.interviewDateTimeIso,
      locationOrLink: params.locationOrLink,
      instructions: params.instructions,
    });

    return this.sendBulkIndividual(recipientsRaw, rendered, [
      {
        filename: 'campus360-interview.ics',
        content: icsContent,
        contentType: 'text/calendar; charset=utf-8',
      },
    ]);
  }
}
