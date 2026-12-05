import { createApp } from './http/app.js';
import { createApiRouter } from './http/apiRoutes.js';
import { createMemoryRepository } from './repositories/memory.js';
import { createSqliteRepository } from './repositories/sqlite.js';
import { createMockPaymentGateway } from './lib/mockPaymentGateway.js';
import { config } from './config.js';
import { systemClock } from './lib/clock.js';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export function createApplication({
  repository = createMemoryRepository(),
  paymentGateway = createMockPaymentGateway(),
  publicDir,
  tokenSecret = process.env.AUTH_TOKEN_SECRET,
  ticketTokenSecret = process.env.TICKET_TOKEN_SECRET,
  clock = systemClock,
  bootstrapToken = process.env.ADMIN_SETUP_TOKEN,
  passwordResetDeliveryUrl = process.env.PASSWORD_RESET_DELIVERY_URL,
} = {}) {
  const router = createApiRouter({
    repository,
    paymentGateway,
    tokenSecret,
    ticketTokenSecret,
    clock,
    bootstrapToken,
    passwordResetDeliveryUrl,
  });
  const app = createApp({ router, ...(publicDir ? { publicDir } : {}) });
  app.runMaintenance = router.runMaintenance;
  return app;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (typeof config.authTokenSecret !== 'string' || Buffer.byteLength(config.authTokenSecret) < 32) {
    throw new Error('Set AUTH_TOKEN_SECRET to a secret of at least 32 bytes before starting the server');
  }
  if (typeof config.ticketTokenSecret !== 'string' || Buffer.byteLength(config.ticketTokenSecret) < 32) {
    throw new Error('Set TICKET_TOKEN_SECRET to a different secret of at least 32 bytes before starting the server');
  }
  if (config.ticketTokenSecret === config.authTokenSecret) {
    throw new Error('TICKET_TOKEN_SECRET must be different from AUTH_TOKEN_SECRET');
  }
  const app = createApplication({ repository: createSqliteRepository() });
  app.listen(config.port, () => console.log(`Event ticketing server listening on port ${config.port}`));
  const maintenanceTimer = setInterval(() => {
    app.runMaintenance().catch((error) => console.error('Maintenance job failed:', error));
  }, 10_000);
  app.once('close', () => clearInterval(maintenanceTimer));
}
