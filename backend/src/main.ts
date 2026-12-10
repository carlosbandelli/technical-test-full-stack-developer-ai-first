import { buildApp } from './app.js';
import { ConfigError, loadConfig } from './modules/shared/platform/config.js';

// Invalid env stops here, before anything listens. Only key names are printed (never values).
let config;
try {
  config = loadConfig();
} catch (error) {
  if (error instanceof ConfigError) {
    console.error(error.message);
    process.exit(1);
  }
  throw error;
}

const app = await buildApp({ config });

try {
  await app.listen({ host: config.HOST, port: config.PORT });
} catch (error) {
  // e.g. EADDRINUSE: one structured fatal line (with replicaId) instead of a raw stack dump.
  app.log.fatal({ err: error }, 'failed to start');
  process.exit(1);
}
