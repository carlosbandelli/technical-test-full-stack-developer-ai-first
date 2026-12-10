import Fastify from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { healthRoutes } from './health-routes.js';

describe('health routes', () => {
  const app = Fastify();
  afterEach(async () => {
    await app.close();
  });

  it('GET /health/live returns 200 with the replica id', async () => {
    await app.register(healthRoutes, { replicaId: 'replica-a' });

    const response = await app.inject({ method: 'GET', url: '/health/live' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok', replicaId: 'replica-a' });
  });
});
