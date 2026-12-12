import type { StartedRedisContainer } from '@testcontainers/redis';
import { RedisContainer } from '@testcontainers/redis';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import type { Redis } from 'ioredis';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TenantId } from '../../kernel/index.js';
import { envelopeErrorHandler } from '../http-error.js';
import { createRedisClient } from '../redis.js';
import { rateLimitPlugin } from './rate-limit-plugin.js';
import type { RateLimitPluginOptions } from './rate-limit-plugin.js';

// Pinned like the other Redis integration tests: no drifting tag.
const REDIS_IMAGE = 'redis:7.4.2-alpine';

let container: StartedRedisContainer;
const clients: Redis[] = [];
const apps: FastifyInstance[] = [];

const newClient = async (url: string): Promise<Redis> => {
  const client = createRedisClient({ REDIS_URL: url });
  clients.push(client);
  if (client.status !== 'ready') {
    await new Promise<void>((resolve) => client.once('ready', resolve));
  }
  // Warm-up: the first commands of a fresh connection can exceed the 200 ms command timeout on
  // a loaded machine, and a timeout would (correctly) switch the limiter to its local fallback
  // and make the shared-counter assertions flaky.
  await client.ping();
  await client.eval('return 1', 0);
  return client;
};

// One "API replica": its own Fastify app, sharing nothing with the others except Redis.
async function replica(redis: Redis, options: RateLimitPluginOptions): Promise<FastifyInstance> {
  const app = Fastify();
  apps.push(app);
  app.setErrorHandler(envelopeErrorHandler);
  app.decorateRequest('tenantContext', undefined);
  app.addHook('onRequest', (request, _reply, done) => {
    const tenant = TenantId.create('acme');
    if (tenant.ok) {
      request.tenantContext = {
        tenant: {
          id: tenant.value,
          configVersion: 'v1',
          brandVoice: 'w',
          tone: 't',
          monthlyQuota: 5,
        },
        userId: String(request.headers['x-test-user'] ?? 'u1'),
      };
    }
    done();
  });
  await app.register(rateLimitPlugin, { redis, ...options });
  app.post('/v1/suggestions', () => ({ ok: true }));
  await app.ready();
  return app;
}
const post = (app: FastifyInstance, user = 'u1') =>
  app.inject({
    method: 'POST',
    url: '/v1/suggestions',
    headers: { 'x-test-user': user },
    payload: {},
    remoteAddress: '10.9.9.9',
  });

beforeAll(async () => {
  container = await new RedisContainer(REDIS_IMAGE).start();
}, 120_000);
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
  await clients[0]?.flushall();
});
afterAll(async () => {
  clients.forEach((client) => {
    client.disconnect();
  });
  await container.stop();
});

describe('rate limit plugin with Redis', () => {
  it('two replicas on one Redis share the counter', async () => {
    const redis = await newClient(container.getConnectionUrl());
    const a = await replica(redis, { userMax: 4 });
    const b = await replica(redis, { userMax: 4 });

    expect((await post(a)).statusCode).toBe(200);
    expect((await post(b)).statusCode).toBe(200);
    expect((await post(a)).statusCode).toBe(200);
    expect((await post(b)).statusCode).toBe(200);
    // 5th request: over the shared limit on either replica.
    const blockedA = await post(a);
    expect(blockedA.statusCode).toBe(429);
    expect(blockedA.json()).toMatchObject({ error: { code: 'RATE_LIMITED' } });
    expect(Number(blockedA.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    expect((await post(b)).statusCode).toBe(429);
  });

  it('enforces the tenant limit across users and the IP limit against real Redis', async () => {
    const redis = await newClient(container.getConnectionUrl());
    const app = await replica(redis, { tenantMax: 2 });
    expect((await post(app, 'u1')).statusCode).toBe(200);
    expect((await post(app, 'u2')).statusCode).toBe(200);
    expect((await post(app, 'u3')).statusCode).toBe(429);

    const ipApp = await replica(redis, { ipMax: 1 });
    await redis.flushall();
    expect((await post(ipApp)).statusCode).toBe(200);
    expect((await post(ipApp)).statusCode).toBe(429);
  });

  it('keys expire with the window', async () => {
    const redis = await newClient(container.getConnectionUrl());
    const app = await replica(redis, { userMax: 1, windowMs: 1000 });
    expect((await post(app)).statusCode).toBe(200);
    expect((await post(app)).statusCode).toBe(429);
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect((await post(app)).statusCode).toBe(200);
  });

  it('Redis down: requests are still served, under a conservative local limit', async () => {
    // A closed port: the client never connects, every command fails fast.
    const dead = createRedisClient({ REDIS_URL: 'redis://127.0.0.1:1' });
    clients.push(dead);
    const app = await replica(dead, { userMax: 4, fallbackDivisor: 2 });

    const statuses: number[] = [];
    for (let i = 0; i < 4; i += 1) statuses.push((await post(app)).statusCode);

    // Served (fail-open, never 500), but only max/2 = 2 per window on this replica.
    expect(statuses).toEqual([200, 200, 429, 429]);
  });
});
