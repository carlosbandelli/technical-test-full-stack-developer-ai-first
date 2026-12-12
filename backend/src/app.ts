import Fastify, { LogController, type FastifyInstance } from 'fastify';
import helmet from '@fastify/helmet';
import { DependencyStatusReporter, ReadinessState } from './modules/health/index.js';
import type { DependencyProbes } from './modules/health/index.js';
import { healthRoutes } from './modules/health/adapters/in/http/health-routes.js';
import {
  envelopeErrorHandler,
  envelopeNotFoundHandler,
} from './modules/shared/platform/http-error.js';
import type { AppConfig } from './modules/shared/platform/config.js';
import {
  REQUEST_ID_HEADER,
  buildLoggerOptions,
  generateRequestId,
} from './modules/shared/platform/logger.js';

export interface AppDeps {
  config: AppConfig;
  /** Test seam: capture log lines instead of writing to stdout. */
  logStream?: { write(line: string): void };
  /** One per process; shared with the shutdown sequence in main.ts. */
  readiness?: ReadinessState;
  /**
   * Cheap liveness probes for the readiness body. Missing = reported "unknown". Firestore has no
   * probe wired on purpose: every check is a billed read that can hang on gRPC reconnects, and the
   * history write already fails open; Redis PING is free and bounded by the command timeout.
   */
  probes?: DependencyProbes;
  /** Resources to release on app.close() (Redis, Firebase); run in parallel, errors tolerated. */
  closables?: readonly (() => Promise<unknown>)[];
}

// Composition root. Builds the app without listening so tests drive it through inject().
export async function buildApp({
  config,
  logStream,
  readiness = new ReadinessState(),
  probes = {},
  closables = [],
}: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: logStream
      ? { ...buildLoggerOptions(config), stream: logStream }
      : buildLoggerOptions(config),
    // Disabled because our genReqId already reads x-request-id, with validation: Fastify's own
    // header handling would trust the raw client value.
    requestIdHeader: false,
    // Fastify 5.x deprecated the top-level requestIdLogLabel in favour of logController.
    logController: new LogController({ requestIdLogLabel: 'requestId' }),
    genReqId: (req) => generateRequestId(req.headers[REQUEST_ID_HEADER]),
    // Suggestion requests are tiny; a small cap bounds memory per request.
    bodyLimit: 16 * 1024,
  });

  // JSON API, no HTML: CSP denies everything and framing, so a stray HTML/error body can never
  // load or run anything. No CORS plugin on purpose: the browser only talks to the Next.js
  // server, which calls this API server-to-server, so no cross-origin header is ever sent.
  // hsts off: internal HTTP API behind Traefik/the BFF; TLS terminates at the edge, which owns HSTS.
  await app.register(helmet, {
    hsts: false,
    contentSecurityPolicy: {
      directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
    },
  });

  app.addHook('onClose', async () => {
    await Promise.allSettled(closables.map((close) => close()));
  });

  app.addHook('onSend', async (request, reply) => {
    reply.header(REQUEST_ID_HEADER, request.id);
  });

  // Root handlers: the defaults echo the query string (404) and error.message (5xx) to the client.
  app.setErrorHandler(envelopeErrorHandler);
  app.setNotFoundHandler(envelopeNotFoundHandler);

  await app.register(healthRoutes, {
    replicaId: config.REPLICA_ID,
    readiness,
    dependencies: new DependencyStatusReporter({ probes }),
  });
  return app;
}
