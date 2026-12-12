import { buildApp } from './app.js';
import { createShutdown } from './composition/shutdown.js';
import { createRedisErrorLogger } from './composition/redis-error-logger.js';
import { ReadinessState } from './modules/health/index.js';
import { ConfigError, loadConfig } from './modules/shared/platform/config.js';
import { createRedisClient } from './modules/shared/platform/redis.js';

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

const readiness = new ReadinessState();
// Redis only feeds the informational readiness body for now (PING is cheap, bounded by the client's
// 200 ms command timeout); the cache/quota adapters will share this client when they are wired.
// The error listener must exist before the app does (an unhandled 'error' event kills the process),
// so it forwards to the logger once the app is built.
let logRedisError: ReturnType<typeof createRedisErrorLogger> = () => undefined;
const redis = createRedisClient(config, {
  onError: (details) => {
    logRedisError(details);
  },
});

const app = await buildApp({
  config,
  readiness,
  probes: { redis: () => redis.ping() },
  // quit() flushes pending replies; disconnect() as a fallback when the link is already broken.
  closables: [
    () =>
      redis.quit().catch(() => {
        redis.disconnect();
      }),
  ],
});

logRedisError = createRedisErrorLogger(app.log);

const shutdown = createShutdown({
  app,
  readiness,
  drainMs: config.SHUTDOWN_DRAIN_MS,
  timeoutMs: config.SHUTDOWN_TIMEOUT_MS,
  exit: (code) => process.exit(code),
  log: {
    info: (message) => {
      app.log.info(message);
    },
    error: (message) => {
      app.log.error(message);
    },
  },
});
process.on('SIGTERM', () => {
  shutdown('SIGTERM');
});
process.on('SIGINT', () => {
  shutdown('SIGINT');
});

try {
  await app.listen({ host: config.HOST, port: config.PORT });
} catch (error) {
  // e.g. EADDRINUSE: one structured fatal line (with replicaId) instead of a raw stack dump.
  app.log.fatal({ err: error }, 'failed to start');
  process.exit(1);
}
