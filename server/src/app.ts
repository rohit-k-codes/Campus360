import fs from 'node:fs';
import path from 'node:path';
import compression from 'compression';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { AppConfig } from './config/env.js';
import { loadCatalog, type StaticCatalog } from './core/catalog.js';
import { createRequireAuth, requireRole } from './middleware/auth.js';
import { errorHandler } from './middleware/errorHandler.js';
import { createAiUserLimiter } from './middleware/rateLimit.js';
import { createAiRouter } from './routes/aiRoutes.js';
import { createAuthRouter } from './routes/authRoutes.js';
import { createCoreRouter } from './routes/coreRoutes.js';
import { createEmailRouter } from './routes/emailRoutes.js';
import { createOfficerRouter } from './routes/officerRoutes.js';
import { GeminiService } from './services/ai/geminiService.js';
import { AuthService } from './services/auth/authService.js';
import { EmailService } from './services/email/emailService.js';

export interface AppDependencies {
  config: AppConfig;
  catalog?: StaticCatalog;
  authService?: AuthService;
  geminiService?: GeminiService;
  emailService?: EmailService;
}

export function createApp(deps: AppDependencies): Express {
  const { config } = deps;
  const catalog = deps.catalog ?? loadCatalog();
  const authService =
    deps.authService ??
    new AuthService({
      jwtSecret: config.jwtSecret,
      otpHmacSecret: config.otpHmacSecret,
      sessionTtlMinutes: config.sessionTtlMinutes,
      officerEmails: config.officerEmails,
      allowedEmailDomains: config.allowedEmailDomains,
    });
  const geminiService =
    deps.geminiService ??
    new GeminiService({
      apiKey: config.geminiApiKey,
      model: config.geminiModel,
      dailyCap: config.geminiDailyCap,
    });
  const emailService =
    deps.emailService ??
    new EmailService({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.secure,
      user: config.smtp.user,
      pass: config.smtp.pass,
      from: config.smtp.from,
      configured: config.smtp.configured,
    });

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  const isProd = config.nodeEnv === 'production';

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          fontSrc: ["'self'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
          ...(isProd ? { upgradeInsecureRequests: [] } : {}),
        },
      },
      hsts: isProd ? { maxAge: 31_536_000, includeSubDomains: true } : false,
      crossOriginEmbedderPolicy: false,
    }),
  );

  // Strict CORS locked to APP_ORIGIN
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && origin === config.appOrigin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(compression());

  const requireAuth = createRequireAuth(authService);

  // Mount officer CSV route before the 100kb global JSON cap so valid CSVs up to 512kb work
  app.use('/api/officer', requireAuth, requireRole('officer'), createOfficerRouter(catalog));

  // Strict 100 KB JSON-only body parser for all other API routes
  app.use(express.json({ limit: '100kb', type: 'application/json' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      version: '1.0.0',
      aiConfigured: Boolean(config.geminiApiKey),
      smtpConfigured: emailService.isConfigured(),
      demoMode: config.demoMode && !isProd,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/health/ai', requireAuth, requireRole('officer'), async (_req, res, next) => {
    try {
      res.json(await geminiService.checkHealth());
    } catch (error) {
      next(error);
    }
  });

  app.use('/api/auth', createAuthRouter({ config, authService, emailService }));
  app.use('/api/core', requireAuth, createCoreRouter(catalog));
  app.use(
    '/api/ai',
    requireAuth,
    createAiUserLimiter(config.nodeEnv === 'test'),
    createAiRouter(catalog, geminiService),
  );
  app.use('/api/email', requireAuth, createEmailRouter({ config, catalog, emailService }));

  // Serve built React SPA in production
  const clientDistDir = path.resolve(process.cwd(), 'dist/client');
  if (fs.existsSync(clientDistDir)) {
    app.use(express.static(clientDistDir, { maxAge: '1d', index: false }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }

  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'API route not found' } });
  });

  app.use(errorHandler);

  return app;
}
