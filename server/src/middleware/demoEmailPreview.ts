import type { NextFunction, Response } from 'express';
import {
  AchievementEmailBodySchema,
  DemoLoginBodySchema,
  InterviewNotificationBodySchema,
  PlacementAnnouncementBodySchema,
  PrepReminderEmailBodySchema,
  WeeklyReportEmailBodySchema,
  type EmailPreview,
} from '../../../shared/src/index.js';
import type { StaticCatalog } from '../core/catalog.js';
import { normalizeSkills } from '../core/normalizer.js';
import { computeRoleReadiness } from '../core/scoring.js';
import type { AuthenticatedRequest } from './auth.js';
import { generateIcsInvite } from '../services/email/icsGenerator.js';
import {
  renderAchievementEmail,
  renderInterviewNotificationEmail,
  renderPlacementAnnouncementEmail,
  renderPrepReminderEmail,
  renderWelcomeEmail,
  renderWeeklyReportEmail,
  type RenderedEmail,
} from '../services/email/templates.js';
import { parseAndValidateRecipients } from '../services/email/emailService.js';
import { maskEmail } from '../utils/logger.js';

function createPreview(
  rendered: RenderedEmail,
  recipients: readonly string[],
  calendarPreview?: string,
): EmailPreview {
  return {
    ...rendered,
    recipients: recipients.map(maskEmail),
    ...(calendarPreview ? { calendarPreview } : {}),
  };
}

function validationError(error: { issues: Array<{ path: PropertyKey[]; message: string }> }) {
  return {
    error: {
      code: 'VALIDATION_ERROR',
      message: 'Request validation failed',
      details: error.issues.map((issue) => ({
        path: issue.path.map(String).join('.') || 'body',
        message: issue.message,
      })),
    },
  };
}

function sendBulkPreview(
  res: Response,
  recipientsRaw: string,
  rendered: RenderedEmail,
  calendarPreview?: string,
): void {
  const { valid, invalid } = parseAndValidateRecipients(recipientsRaw);
  res.json({
    configured: false,
    total: valid.length + invalid.length,
    sent: 0,
    failed: 0,
    results: [],
    preview: createPreview(rendered, valid, calendarPreview),
  });
}

export function createDemoEmailPreviewMiddleware(catalog: StaticCatalog) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user?.demo) {
      next();
      return;
    }

    const recipient = req.user.email;
    if (req.method !== 'POST') {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Email preview not found' } });
      return;
    }

    if (req.path === '/welcome-preview') {
      const parsed = DemoLoginBodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json(validationError(parsed.error));
        return;
      }
      res.json({
        sent: false,
        preview: createPreview(renderWelcomeEmail('student'), [recipient]),
      });
      return;
    }

    if (req.path === '/weekly-report') {
      const parsed = WeeklyReportEmailBodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json(validationError(parsed.error));
        return;
      }
      const body = parsed.data;
      const role = catalog.rolesMap.get(body.targetRoleId);
      if (!role) {
        res.status(404).json({ error: { code: 'ROLE_NOT_FOUND', message: 'Role not found' } });
        return;
      }
      const completedSkills = normalizeSkills(body.completedSkills, catalog.aliasToCanonicalMap);
      const readiness = computeRoleReadiness(role, completedSkills, catalog.skillMetaMap);
      res.json({
        sent: false,
        preview: createPreview(
          renderWeeklyReportEmail({
            roleTitle: role.title,
            readinessScore: readiness.readinessScore,
            completedSkills,
            missingSkills: readiness.missingSkills.map((skill) => skill.skill),
            quizzesTaken: body.quizzesTaken,
            quizAccuracyPct: Math.round(body.quizAccuracyPct),
            roadmapProgressPct: Math.round(body.roadmapProgressPct),
          }),
          [recipient],
        ),
      });
      return;
    }

    if (req.path === '/prep-reminder') {
      const parsed = PrepReminderEmailBodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json(validationError(parsed.error));
        return;
      }
      const body = parsed.data;
      const role = catalog.rolesMap.get(body.targetRoleId);
      if (!role) {
        res.status(404).json({ error: { code: 'ROLE_NOT_FOUND', message: 'Role not found' } });
        return;
      }
      const calendarPreview = generateIcsInvite({
        title: `Campus360 Study: ${body.milestoneTitle}`,
        description: `Role: ${role.title}. Tasks: ${body.pendingTasks.join('; ')}`,
        startIso: body.reminderDateTimeIso,
        durationMinutes: body.durationMinutes,
      });
      res.json({
        sent: false,
        preview: createPreview(
          renderPrepReminderEmail({
            roleTitle: role.title,
            milestoneTitle: body.milestoneTitle,
            pendingTasks: body.pendingTasks,
            reminderIso: body.reminderDateTimeIso,
          }),
          [recipient],
          calendarPreview,
        ),
      });
      return;
    }

    if (req.path === '/achievement') {
      const parsed = AchievementEmailBodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json(validationError(parsed.error));
        return;
      }
      const body = parsed.data;
      const role = catalog.rolesMap.get(body.targetRoleId);
      if (!role) {
        res.status(404).json({ error: { code: 'ROLE_NOT_FOUND', message: 'Role not found' } });
        return;
      }
      res.json({
        sent: false,
        preview: createPreview(
          renderAchievementEmail({
            achievementTitle: body.achievementTitle,
            achievementDescription: body.achievementDescription,
            roleTitle: role.title,
          }),
          [recipient],
        ),
      });
      return;
    }

    if (req.path === '/announcement') {
      const parsed = PlacementAnnouncementBodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json(validationError(parsed.error));
        return;
      }
      const body = parsed.data;
      sendBulkPreview(res, body.recipientsRaw, renderPlacementAnnouncementEmail(body));
      return;
    }

    if (req.path === '/interview-notification') {
      const parsed = InterviewNotificationBodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json(validationError(parsed.error));
        return;
      }
      const body = parsed.data;
      const calendarPreview = generateIcsInvite({
        title: `Interview: ${body.company} (${body.roundName})`,
        description: body.instructions || `Interview round ${body.roundName} at ${body.company}`,
        startIso: body.interviewDateTimeIso,
        durationMinutes: body.durationMinutes,
        location: body.locationOrLink,
      });
      sendBulkPreview(
        res,
        body.recipientsRaw,
        renderInterviewNotificationEmail({
          company: body.company,
          roundName: body.roundName,
          interviewIso: body.interviewDateTimeIso,
          locationOrLink: body.locationOrLink,
          instructions: body.instructions,
        }),
        calendarPreview,
      );
      return;
    }

    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Email preview not found' } });
  };
}
