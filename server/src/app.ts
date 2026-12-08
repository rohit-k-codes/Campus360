import path from 'node:path';
import compression from 'compression';
import express, { type Express, type Request } from 'express';
import helmet from 'helmet';
import { fileURLToPath } from 'node:url';
import type { AppConfig } from './config/env.js';
import { loadCatalog, type StaticCatalog } from './core/catalog.js';
import {
  createRequireAuth,
  requireOfficerDashboardAccess,
  requireRole,
} from './middleware/auth.js';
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
  clientDistDir?: string;
  catalog?: StaticCatalog;
  authService?: AuthService;
  geminiService?: GeminiService;
  emailService?: EmailService;
}

function getOrigin(value: string): string | undefined {
  try {
    const origin = new URL(value).origin;
    return origin === 'null' ? undefined : origin;
  } catch {
    return undefined;
  }
}

function getRequestOrigin(req: Request): string | undefined {
  const host = req.get('host');
  return host ? getOrigin(`${req.protocol}://${host}`) : undefined;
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
      fallbackModels: config.geminiFallbackModels,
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
          styleSrc: ["'self'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'", config.appOrigin],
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
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    }),
  );

  app.use((_req, res, next) => {
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=(), usb=(), fullscreen=(self)',
    );
    next();
  });

  app.use(compression());

  app.get('/.well-known/security.txt', (_req, res) => {
    res
      .type('text/plain')
      .send(
        'Contact: mailto:security@campus360.local\nExpires: 2027-12-31T23:59:59.000Z\nPreferred-Languages: en\nCanonical: https://campus360.example/.well-known/security.txt\n',
      );
  });

  const clientDistDir = deps.clientDistDir ?? resolveClientDistDir();

  if (!process.env.VERCEL) {
    app.use(
      '/assets',
      express.static(path.join(clientDistDir, 'assets'), {
        immutable: true,
        maxAge: '1y',
        index: false,
      }),
    );
    app.use(
      express.static(clientDistDir, {
        maxAge: 0,
        index: false,
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      }),
    );
    app.get('*', (req, res, next) => {
      if (req.path === '/api' || req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }

  // API requests may come from the configured origin or the server's own origin.
  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    const normalizedOrigin = origin ? getOrigin(origin) : undefined;
    if (
      origin &&
      (!normalizedOrigin ||
        (normalizedOrigin !== getRequestOrigin(req) && normalizedOrigin !== config.appOrigin))
    ) {
      res.status(403).json({
        error: { code: 'CORS_FORBIDDEN', message: 'Origin is not allowed.' },
      });
      return;
    }
    if (origin) {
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

  const requireAuth = createRequireAuth(authService);

  // Mount officer CSV route before the 100kb global JSON cap so valid CSVs up to 512kb work
  app.use('/api/officer', requireAuth, requireOfficerDashboardAccess, createOfficerRouter(catalog));

  // Strict 100 KB JSON-only body parser for all API routes
  app.use('/api', express.json({ limit: '100kb', type: 'application/json' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      version: '1.0.0',
      aiConfigured: Boolean(config.geminiApiKey),
      smtpConfigured: emailService.isConfigured(),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/config', (_req, res) => {
    res.json({ demoLoginEnabled: config.demoLoginEnabled });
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

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'API route not found' } });
  });

  app.use(errorHandler);

  return app;
}

export function resolveClientDistDir(): string {
  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  const isCompiledServer =
    path.basename(path.resolve(moduleDir, '../../..')) === 'dist';
  return path.resolve(moduleDir, isCompiledServer ? '../../../client' : '../../dist/client');
}
