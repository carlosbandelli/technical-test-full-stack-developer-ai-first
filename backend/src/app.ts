import Fastify, { LogController, type FastifyInstance } from 'fastify';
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
}

// Composition root. Builds the app without listening so tests drive it through inject().
export async function buildApp({ config, logStream }: AppDeps): Promise<FastifyInstance> {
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

  app.addHook('onSend', async (request, reply) => {
    reply.header(REQUEST_ID_HEADER, request.id);
  });

  // Root handlers: the defaults echo the query string (404) and error.message (5xx) to the client.
  app.setErrorHandler(envelopeErrorHandler);
  app.setNotFoundHandler(envelopeNotFoundHandler);

  await app.register(healthRoutes, { replicaId: config.REPLICA_ID });
  return app;
}
