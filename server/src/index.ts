import { createApp } from './app.js';
import { loadConfig } from './config/env.js';
import { EmailService } from './services/email/emailService.js';
import { getErrorCode, logger } from './utils/logger.js';

const config = loadConfig();
const emailService = new EmailService({
  host: config.smtp.host,
  port: config.smtp.port,
  secure: config.smtp.secure,
  user: config.smtp.user,
  pass: config.smtp.pass,
  from: config.smtp.from,
  configured: config.smtp.configured,
});
const app = createApp({ config, emailService });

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
      demoMode: config.demoMode,
    },
    'Campus360 server listening',
  );
});
