import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './config.js';

describe('loadConfig', () => {
  it('applies defaults when the environment is empty (no Gemini key required)', () => {
    const config = loadConfig({ REPLICA_ID: 'replica-a' });

    expect(config).toMatchObject({
      NODE_ENV: 'development',
      PORT: 3001,
      HOST: '0.0.0.0',
      LOG_LEVEL: 'info',
      REPLICA_ID: 'replica-a',
      GEMINI_MODEL: 'gemini-2.5-flash',
      LLM_PROVIDER: 'gemini',
    });
    expect(config.GEMINI_API_KEY).toBeUndefined();
  });

  it('defaults REPLICA_ID to the hostname', () => {
    expect(loadConfig({}).REPLICA_ID).toBe(os.hostname());
  });

  it('coerces PORT from string and accepts a Gemini key', () => {
    const config = loadConfig({ PORT: '8080', GEMINI_API_KEY: 'fake-key', NODE_ENV: 'test' });

    expect(config.PORT).toBe(8080);
    expect(config.GEMINI_API_KEY).toBe('fake-key');
  });

  it.each(['', '   ', '\t\n'])('treats a blank GEMINI_API_KEY (%j) as absent', (blank) => {
    // docker compose `${GEMINI_API_KEY:-}` and a copied .env.example both yield "".
    expect(loadConfig({ GEMINI_API_KEY: blank }).GEMINI_API_KEY).toBeUndefined();
  });

  it('trims a non-empty GEMINI_API_KEY', () => {
    expect(loadConfig({ GEMINI_API_KEY: '  fake-key \n' }).GEMINI_API_KEY).toBe('fake-key');
  });

  it('fails fast on invalid values, naming the keys but never the values', () => {
    const attempt = () =>
      loadConfig({ PORT: 'not-a-port', NODE_ENV: 'staging', LLM_PROVIDER: 'x' });

    expect(attempt).toThrow(ConfigError);
    expect(attempt).toThrow(/NODE_ENV, PORT, LLM_PROVIDER/);
    expect(attempt).not.toThrow(/not-a-port|staging/);
  });

  it('rejects an out-of-range PORT', () => {
    expect(() => loadConfig({ PORT: '70000' })).toThrow(ConfigError);
  });
});
