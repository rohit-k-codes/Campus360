import { Router } from 'express';
import {
  DemoLoginBodySchema,
  RequestOtpBodySchema,
  VerifyOtpBodySchema,
  type EmailPreview,
} from '../../../shared/src/index.js';
import type { AppConfig } from '../config/env.js';
import { createRequireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import {
  createOtpRequestEmailLimiter,
  createOtpRequestIpLimiter,
  createOtpVerifyEmailLimiter,
  createOtpVerifyIpLimiter,
  createDemoLoginIpLimiter,
} from '../middleware/rateLimit.js';
import { validateBody } from '../middleware/validate.js';
import { OTP_EXPIRY_SECONDS, type AuthService } from '../services/auth/authService.js';
import type { EmailService } from '../services/email/emailService.js';
import { getErrorCode, logger, maskEmail, safeErrorMessage } from '../utils/logger.js';
import { renderWelcomeEmail } from '../services/email/templates.js';

export function createAuthRouter(deps: {
  config: AppConfig;
  authService: AuthService;
  emailService: EmailService;
}): Router {
  const { config, authService, emailService } = deps;
  const router = Router();
  const isTest = config.nodeEnv === 'test';
  const requireAuth = createRequireAuth(authService);

  router.use(async (req, res, next) => {
    if (
      !['/request-otp', '/verify'].includes(req.path) ||
      !req.headers.authorization?.startsWith('Bearer ')
    ) {
      next();
      return;
    }
    try {
      const user = await authService.verifySessionToken(
        req.headers.authorization.slice('Bearer '.length).trim(),
      );
      if (user.demo) {
        res.status(403).json({
          error: { code: 'DEMO_EMAIL_RESTRICTED', message: 'Demo sessions cannot send email.' },
        });
        return;
      }
    } catch {
      // Invalid bearer tokens do not authenticate the public OTP flow.
    }
    next();
  });

  router.post(
    '/demo',
    (req, res, next) => {
      if (!config.demoLoginEnabled) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found' } });
        return;
      }
      next();
    },
    createDemoLoginIpLimiter(),
    validateBody(DemoLoginBodySchema),
    async (_req, res, next) => {
      try {
        const session = await authService.createDemoSession();
        const welcome = renderWelcomeEmail('student');
        const welcomePreview: EmailPreview = {
          ...welcome,
          recipients: [maskEmail(session.user.email)],
        };
        logger.info({ event: 'demo_login', role: 'student' }, 'Demo session issued');
        res.json({ ...session, welcomePreview });
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    '/request-otp',
    createOtpRequestIpLimiter(isTest),
    validateBody(RequestOtpBodySchema),
    createOtpRequestEmailLimiter(isTest),
    async (req, res, next) => {
      try {
        const { email } = req.body as { email: string };
        if (!authService.isEmailDomainAllowed(email)) {
          res.status(403).json({
            error: {
              code: 'DOMAIN_NOT_ALLOWED',
              message: 'Please sign in with an authorized campus email domain.',
            },
          });
          return;
        }

        const otp = authService.generateOtp();
        const challenge = await authService.createOtpChallenge(email, otp);

        try {
          const result = await emailService.sendOtp(email, otp, OTP_EXPIRY_SECONDS / 60);
          if (!result.sent) {
            throw new Error('SMTP is not configured');
          }
        } catch (err) {
          logger.error(
            {
              code: getErrorCode(err),
              message: safeErrorMessage(err, [email, otp, config.smtp.user, config.smtp.pass]),
              recipient: maskEmail(email),
            },
            'OTP email delivery failed',
          );
          res.status(502).json({
            error: {
              code: 'EMAIL_SERVICE_UNAVAILABLE',
              message: 'Email service unavailable, try again',
            },
          });
          return;
        }

        logger.info({ recipient: maskEmail(email) }, 'OTP challenge issued');

        res.json({
          message: 'If your email is eligible, a 6-digit verification code has been sent.',
          challenge,
          expiresInSeconds: OTP_EXPIRY_SECONDS,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/verify',
    createOtpVerifyIpLimiter(isTest),
    validateBody(VerifyOtpBodySchema),
    createOtpVerifyEmailLimiter(isTest),
    async (req, res, next) => {
      try {
        const { email, otp, challenge, isNew } = req.body as {
          email: string;
          otp: string;
          challenge: string;
          isNew: boolean;
        };

        const session = await authService.verifyOtpAndIssueSession({ email, otp, challenge });
        let welcomeEmailSent = false;

        if (isNew) {
          try {
            const welcomeRes = await emailService.sendWelcome(
              session.user.email,
              session.user.role,
            );
            welcomeEmailSent = welcomeRes.sent;
          } catch (err) {
            logger.warn(
              {
                code: getErrorCode(err),
                message: safeErrorMessage(err, [
                  session.user.email,
                  config.smtp.user,
                  config.smtp.pass,
                ]),
                recipient: maskEmail(session.user.email),
              },
              'Welcome email failed',
            );
          }
        }

        res.json({
          token: session.token,
          expiresInSeconds: session.expiresInSeconds,
          user: session.user,
          welcomeEmailSent,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  return router;
}
