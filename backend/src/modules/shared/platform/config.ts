import os from 'node:os';
import { z } from 'zod';

// Single source of truth for runtime configuration. Everything is validated once at boot so a
// bad deploy fails immediately instead of at the first request that happens to need the value.
const configSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  HOST: z.string().min(1).default('0.0.0.0'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  // In Docker every replica gets its own container hostname, which is exactly the identity we
  // want in logs and in /health/live to see load balancing across replicas.
  REPLICA_ID: z
    .string()
    .min(1)
    .default(() => os.hostname()),
  // Optional on purpose: the app must boot and serve health without an LLM key; the LLM adapter
  // decides what to do (fallback) when it is absent.
  // Blank counts as absent: docker compose `${GEMINI_API_KEY:-}` and a copied .env.example both
  // produce "", which must not crash the boot.
  GEMINI_API_KEY: z.preprocess(
    (value) => (typeof value === 'string' ? value.trim() || undefined : value),
    z.string().min(1).optional(),
  ),
  GEMINI_MODEL: z.string().min(1).default('gemini-2.5-flash'),
  LLM_PROVIDER: z.enum(['gemini']).default('gemini'),
});

export type AppConfig = z.infer<typeof configSchema>;

export class ConfigError extends Error {
  constructor(readonly invalidKeys: readonly string[]) {
    super(`Invalid environment configuration. Check these variables: ${invalidKeys.join(', ')}`);
    this.name = 'ConfigError';
  }
}

/**
 * Parses and validates the environment. Pure (env is a parameter) so tests never touch
 * process.env. The error lists key names only: values may be secrets and must not reach logs.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = configSchema.safeParse(env);
  if (!parsed.success) {
    const keys = new Set(parsed.error.issues.map((issue) => String(issue.path[0] ?? '(root)')));
    throw new ConfigError([...keys]);
  }
  return parsed.data;
}
