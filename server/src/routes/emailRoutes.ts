import { Router } from 'express';
import {
  AchievementEmailBodySchema,
  InterviewNotificationBodySchema,
  PlacementAnnouncementBodySchema,
  PrepReminderEmailBodySchema,
  WeeklyReportEmailBodySchema,
} from '../../../shared/src/index.js';
import type { AppConfig } from '../config/env.js';
import type { StaticCatalog } from '../core/catalog.js';
import { normalizeSkills } from '../core/normalizer.js';
import { computeRoleReadiness } from '../core/scoring.js';
import { requireRole, type AuthenticatedRequest } from '../middleware/auth.js';
import { createEmailUserLimiter, createOfficerEmailLimiter } from '../middleware/rateLimit.js';
import { createDemoEmailPreviewMiddleware } from '../middleware/demoEmailPreview.js';
import { validateBody } from '../middleware/validate.js';
import type { EmailService } from '../services/email/emailService.js';

export function createEmailRouter(deps: {
  config: AppConfig;
  catalog: StaticCatalog;
  emailService: EmailService;
}): Router {
  const { config, catalog, emailService } = deps;
  const router = Router();
  const isTest = config.nodeEnv === 'test';
  router.use(
    createEmailUserLimiter(isTest),
    createOfficerEmailLimiter(isTest),
    createDemoEmailPreviewMiddleware(catalog),
  );

  router.post(
    '/weekly-report',
    validateBody(WeeklyReportEmailBodySchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const body = req.body as {
          targetRoleId: string;
          completedSkills: string[];
          quizzesTaken: number;
          quizAccuracyPct: number;
          roadmapProgressPct: number;
        };
        const role = catalog.rolesMap.get(body.targetRoleId);
        if (!role) {
          res.status(404).json({ error: { code: 'ROLE_NOT_FOUND', message: 'Role not found' } });
          return;
        }

        const normCompleted = normalizeSkills(body.completedSkills, catalog.aliasToCanonicalMap);
        const readiness = computeRoleReadiness(role, normCompleted, catalog.skillMetaMap);

        // Recipient is ALWAYS taken from the verified JWT, never from req.body
        const result = await emailService.sendWeeklyReport(req.user!.email, {
          roleTitle: role.title,
          readinessScore: readiness.readinessScore,
          completedSkills: normCompleted,
          missingSkills: readiness.missingSkills.map((s) => s.skill),
          quizzesTaken: body.quizzesTaken,
          quizAccuracyPct: Math.round(body.quizAccuracyPct),
          roadmapProgressPct: Math.round(body.roadmapProgressPct),
        });

        res.json({
          sent: result.sent,
          smtpConfigured: emailService.isConfigured(),
          message: result.sent
            ? 'Weekly progress report sent to your authenticated email.'
            : 'SMTP is not configured on this server; preview generated without sending.',
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/prep-reminder',
    validateBody(PrepReminderEmailBodySchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const body = req.body as {
          targetRoleId: string;
          pendingTasks: string[];
          milestoneTitle: string;
          reminderDateTimeIso: string;
          durationMinutes: number;
        };
        const role = catalog.rolesMap.get(body.targetRoleId);
        if (!role) {
          res.status(404).json({ error: { code: 'ROLE_NOT_FOUND', message: 'Role not found' } });
          return;
        }

        const result = await emailService.sendPrepReminder(req.user!.email, {
          roleTitle: role.title,
          milestoneTitle: body.milestoneTitle,
          pendingTasks: body.pendingTasks,
          reminderDateTimeIso: body.reminderDateTimeIso,
          durationMinutes: body.durationMinutes,
        });

        res.json({
          sent: result.sent,
          smtpConfigured: emailService.isConfigured(),
          message: result.sent
            ? 'Preparation reminder with .ics calendar invite sent to your email.'
            : 'SMTP is not configured on this server; reminder was not emailed.',
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/achievement',
    validateBody(AchievementEmailBodySchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const body = req.body as {
          achievementTitle: string;
          achievementDescription: string;
          targetRoleId: string;
        };
        const role = catalog.rolesMap.get(body.targetRoleId);
        if (!role) {
          res.status(404).json({ error: { code: 'ROLE_NOT_FOUND', message: 'Role not found' } });
          return;
        }

        const result = await emailService.sendAchievement(req.user!.email, {
          achievementTitle: body.achievementTitle,
          achievementDescription: body.achievementDescription,
          roleTitle: role.title,
        });

        res.json({
          sent: result.sent,
          smtpConfigured: emailService.isConfigured(),
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/announcement',
    requireRole('officer'),
    validateBody(PlacementAnnouncementBodySchema),
    async (req, res, next) => {
      try {
        const body = req.body as {
          company: string;
          roleTitle: string;
          eligibility: string;
          deadline: string;
          applyUrl: string;
          notes: string;
          recipientsRaw: string;
        };

        const summary = await emailService.sendPlacementAnnouncement(body.recipientsRaw, {
          company: body.company,
          roleTitle: body.roleTitle,
          eligibility: body.eligibility,
          deadline: body.deadline,
          applyUrl: body.applyUrl,
          notes: body.notes,
        });

        res.json(summary);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/interview-notification',
    requireRole('officer'),
    validateBody(InterviewNotificationBodySchema),
    async (req, res, next) => {
      try {
        const body = req.body as {
          company: string;
          roundName: string;
          interviewDateTimeIso: string;
          durationMinutes: number;
          locationOrLink: string;
          instructions: string;
          recipientsRaw: string;
        };

        const summary = await emailService.sendInterviewNotification(body.recipientsRaw, {
          company: body.company,
          roundName: body.roundName,
          interviewDateTimeIso: body.interviewDateTimeIso,
          durationMinutes: body.durationMinutes,
          locationOrLink: body.locationOrLink,
          instructions: body.instructions,
        });

        res.json(summary);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
