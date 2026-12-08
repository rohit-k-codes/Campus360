import fs from 'node:fs';
import path from 'node:path';
import { createApp, resolveClientDistDir } from './app.js';
import { loadConfig } from './config/env.js';
import { EmailService } from './services/email/emailService.js';
import { getErrorCode, logger } from './utils/logger.js';

const config = loadConfig();
const clientDistDir = resolveClientDistDir();
if (!process.env.VERCEL) {
  const indexHtmlPath = path.join(clientDistDir, 'index.html');
  // This fixed build path is derived from the compiled server module, never from request data.
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  const indexExists = fs.existsSync(indexHtmlPath);
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  const indexIsFile = indexExists && fs.statSync(indexHtmlPath).isFile();
  if (!indexIsFile) {
    throw new Error(`Client build index.html not found at ${indexHtmlPath}`);
  }
  logger.info({ clientDistDir, indexHtmlPath }, 'Client build found');
}
const emailService = new EmailService({
  host: config.smtp.host,
  port: config.smtp.port,
  secure: config.smtp.secure,
  user: config.smtp.user,
  pass: config.smtp.pass,
  from: config.smtp.from,
  configured: config.smtp.configured,
});
const app = createApp({ config, emailService, clientDistDir });

if (config.smtp.configured) {
  void emailService
    .verifyTransport()
    .then(() => logger.info('SMTP ready'))
    .catch((error: unknown) =>
      logger.error({ code: getErrorCode(error) }, 'SMTP verification failed'),
    );
}

app.listen(config.port, () => {
  logger.info(
    {
      port: config.port,
      nodeEnv: config.nodeEnv,
      aiConfigured: Boolean(config.geminiApiKey),
      smtpConfigured: config.smtp.configured,
    },
    'Campus360 server listening',
  );
});
