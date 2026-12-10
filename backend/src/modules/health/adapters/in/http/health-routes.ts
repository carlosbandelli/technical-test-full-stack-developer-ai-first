import type { FastifyPluginCallback } from 'fastify';

export interface HealthRoutesOptions {
  replicaId: string;
}

// Liveness only says "the process is up and the event loop answers": no dependency checks here,
// otherwise a Redis blip would make the orchestrator restart healthy replicas. Readiness is 6.5.
export const healthRoutes: FastifyPluginCallback<HealthRoutesOptions> = (app, options, done) => {
  app.get('/health/live', () => ({ status: 'ok', replicaId: options.replicaId }));
  done();
};
