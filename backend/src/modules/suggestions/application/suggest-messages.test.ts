import { beforeEach, describe, expect, it } from 'vitest';
import { GENERATION_FAILURE_REASONS } from './ports/message-generator.js';
import { TenantId } from '../../shared/kernel/index.js';
import { Locale, Occasion, Relationship } from '../domain/index.js';
import { unwrap, unwrapErr } from '../domain/testing.js';
import { SuggestMessages } from './suggest-messages.js';
import { toCacheKey } from './suggest-messages-mapper.js';
import {
  CACHED_SET,
  DEFAULT_SET,
  FALLBACK_SET,
  FakeCache,
  FakeClock,
  FakeFallback,
  FakeGenerator,
  FakeHistory,
  FakeIdGenerator,
  FakeQuota,
  LLM_SET,
  RecordingEvents,
  flushAsync,
  makeInput,
} from './testing/fakes.js';

let generator: FakeGenerator;
let cache: FakeCache;
let quota: FakeQuota;
let history: FakeHistory;
let fallback: FakeFallback;
let defaultFallback: FakeFallback;
let events: RecordingEvents;
let clock: FakeClock;
let useCase: SuggestMessages;

beforeEach(() => {
  generator = new FakeGenerator();
  cache = new FakeCache();
  quota = new FakeQuota();
  history = new FakeHistory();
  fallback = new FakeFallback();
  defaultFallback = new FakeFallback(DEFAULT_SET);
  events = new RecordingEvents();
  clock = new FakeClock();
  useCase = new SuggestMessages({
    generator,
    cache,
    quota,
    history,
    fallback,
    defaultFallback,
    events,
    clock,
    ids: new FakeIdGenerator('req-42'),
  });
});

const texts = (r: { suggestions: readonly { text: string }[] }) => r.suggestions.map((s) => s.text);

describe('cache hit', () => {
  // Built with the mapper directly: running the use case to learn its own key would be circular.
  const seed = (set = CACHED_SET) =>
    cache.store.set(FakeCache.keyOf(toCacheKey(makeInput(), generator.promptVersion)), set);

  it('serves from cache without consuming quota or calling the model', async () => {
    seed();
    const out = unwrap(await useCase.execute(makeInput()));
    expect(out.source).toBe('cache');
    expect(texts(out)).toEqual(['Cached one', 'Cached two']);
    expect(quota.calls).toBe(0);
    expect(generator.calls).toHaveLength(0);
    expect(history.saved[0]).toMatchObject({ source: 'cache', inputTokens: 0, outputTokens: 0 });
  });

  it('records latencyMs and createdAt in history', async () => {
    seed();
    const started = clock.now();
    cache.onGet = () => {
      clock.advance(7);
    };
    unwrap(await useCase.execute(makeInput()));
    expect(history.saved[0]).toMatchObject({
      latencyMs: 7,
      createdAt: new Date(started.getTime() + 7),
    });
  });
});

describe('regenerate', () => {
  it('bypasses the cache read and overwrites the entry', async () => {
    unwrap(await useCase.execute(makeInput())); // fills the cache with LLM_SET
    cache.gets.length = 0;
    generator.result = {
      ok: true,
      value: { messages: CACHED_SET, usage: { inputTokens: 1, outputTokens: 2 } },
    };
    const out = unwrap(await useCase.execute(makeInput({ regenerate: true })));
    expect(cache.gets).toHaveLength(0);
    expect(out.source).toBe('llm');
    expect(texts(out)).toEqual(['Cached one', 'Cached two']);
    expect(cache.sets).toHaveLength(2);
    expect([...cache.store.values()]).toEqual([CACHED_SET]);
  });
});

describe('llm success', () => {
  it('returns llm, caches, consumes quota once and records tokens', async () => {
    generator.onCall = () => {
      clock.advance(350);
    };
    const out = unwrap(await useCase.execute(makeInput()));
    expect(out).toEqual({
      requestId: 'req-42',
      tenant: 'acme',
      source: 'llm',
      suggestions: [
        { id: '1', text: 'LLM one' },
        { id: '2', text: 'LLM two' },
        { id: '3', text: 'LLM three' },
      ],
    });
    expect(quota.calls).toBe(1);
    expect(generator.calls).toHaveLength(1);
    expect(generator.calls[0]?.tenant.brandVoice).toBe('warm and playful');
    expect(cache.sets).toHaveLength(1);
    expect(cache.sets[0]?.messages).toBe(LLM_SET);
    expect(history.saved).toHaveLength(1);
    expect(history.saved[0]).toMatchObject({
      requestId: 'req-42',
      userId: 'user-1',
      source: 'llm',
      inputTokens: 120,
      outputTokens: 45,
      latencyMs: 350,
      promptVersion: 'v1',
      createdAt: clock.now(),
    });
    expect(events.fallbacks).toEqual([]);
  });

  it('maps ids by position for two messages too', async () => {
    generator.result = {
      ok: true,
      value: { messages: CACHED_SET, usage: { inputTokens: 0, outputTokens: 0 } },
    };
    const out = unwrap(await useCase.execute(makeInput()));
    expect(out.suggestions.map((s) => s.id)).toEqual(['1', '2']);
  });
});

describe('fallback', () => {
  it.each(GENERATION_FAILURE_REASONS)('serves fallback, uncached, on "%s"', async (reason) => {
    generator.failWith(reason);
    const out = unwrap(await useCase.execute(makeInput()));
    expect(out.source).toBe('fallback');
    expect(texts(out)).toEqual(FALLBACK_SET.items.map((m) => m.text));
    expect(cache.sets).toHaveLength(0);
    expect(events.fallbacks).toEqual([reason]);
    expect(fallback.calls).toHaveLength(1);
    expect(history.saved[0]).toMatchObject({ source: 'fallback', inputTokens: 0, outputTokens: 0 });
    // Design #12: only real LLM calls count against the monthly quota.
    expect(quota.calls).toBe(1);
    expect(quota.net).toBe(0);
  });

  it('treats a thrown generator as "unexpected" and never leaks its message', async () => {
    generator.throwWith = new Error('prompt echo SECRET-xyz');
    const out = unwrap(await useCase.execute(makeInput()));
    expect(out.source).toBe('fallback');
    expect(events.fallbacks).toEqual(['unexpected']);
    expect(cache.sets).toHaveLength(0);
    expect(JSON.stringify(events)).not.toContain('SECRET-xyz');
    expect(quota.net).toBe(0);
  });

  it('still serves the fallback and reports when the quota release throws', async () => {
    generator.failWith('timeout');
    quota.failRelease = true;
    const out = unwrap(await useCase.execute(makeInput()));
    expect(out.source).toBe('fallback');
    expect(events.failures).toContainEqual({
      dependency: 'quota',
      operation: 'release',
      errorName: 'Error',
    });
  });

  it('does not release when the quota store failed open (nothing was consumed)', async () => {
    quota.fail = true;
    generator.failWith('timeout');
    unwrap(await useCase.execute(makeInput()));
    expect(quota.releases).toBe(0);
  });

  it('keeps the unit consumed on llm success', async () => {
    unwrap(await useCase.execute(makeInput()));
    expect(quota.net).toBe(1);
    expect(quota.releases).toBe(0);
  });

  it('falls back to the code defaults when the primary provider rejects', async () => {
    generator.failWith('timeout');
    fallback.throwWith = new Error('firestore down SECRET-abc');
    const out = unwrap(await useCase.execute(makeInput()));
    expect(out.source).toBe('fallback');
    expect(texts(out)).toEqual(DEFAULT_SET.items.map((m) => m.text));
    expect(defaultFallback.calls).toHaveLength(1);
    expect(events.failures).toContainEqual({
      dependency: 'fallback',
      operation: 'get',
      errorName: 'Error',
    });
    expect(JSON.stringify(events)).not.toContain('SECRET-abc');
    expect(cache.sets).toHaveLength(0);
  });

  it('does not touch the default provider when the primary works', async () => {
    generator.failWith('timeout');
    unwrap(await useCase.execute(makeInput()));
    expect(defaultFallback.calls).toHaveLength(0);
  });

  it('records the tokens a failed call still billed', async () => {
    generator.failWith('invalid_output', { inputTokens: 80, outputTokens: 12 });
    unwrap(await useCase.execute(makeInput()));
    expect(history.saved[0]).toMatchObject({
      source: 'fallback',
      inputTokens: 80,
      outputTokens: 12,
    });
  });
});

describe('quota', () => {
  it('returns QUOTA_EXCEEDED without calling the model', async () => {
    quota.decision = { allowed: false, retryAfterSeconds: 120 };
    const error = unwrapErr(await useCase.execute(makeInput()));
    expect(error).toEqual({ code: 'QUOTA_EXCEEDED', retryAfterSeconds: 120 });
    expect(generator.calls).toHaveLength(0);
    expect(fallback.calls).toHaveLength(0);
    expect(history.saved).toHaveLength(0);
    expect(events.quotaExceededCount).toBe(1);
  });

  it('also rejects regenerate requests, writing nothing to cache or history', async () => {
    quota.decision = { allowed: false, retryAfterSeconds: 60 };
    const error = unwrapErr(await useCase.execute(makeInput({ regenerate: true })));
    expect(error.code).toBe('QUOTA_EXCEEDED');
    expect(generator.calls).toHaveLength(0);
    expect(cache.sets).toHaveLength(0);
    expect(history.saved).toHaveLength(0);
  });

  it('writes nothing to cache or history when exceeded', async () => {
    quota.decision = { allowed: false, retryAfterSeconds: 60 };
    unwrapErr(await useCase.execute(makeInput()));
    await flushAsync();
    expect(cache.sets).toHaveLength(0);
    expect(history.saved).toHaveLength(0);
  });

  it("passes the tenant's monthly limit to the store", async () => {
    const base = makeInput();
    unwrap(await useCase.execute({ ...base, tenant: { ...base.tenant, monthlyQuota: 25 } }));
    expect(quota.limits).toEqual([25]);
  });

  it('fails open when the quota store throws', async () => {
    quota.fail = true;
    const out = unwrap(await useCase.execute(makeInput()));
    expect(out.source).toBe('llm');
    expect(events.failures).toEqual([
      { dependency: 'quota', operation: 'consume', errorName: 'Error' },
    ]);
  });
});

describe('fail-open dependencies', () => {
  it('treats a throwing cache get as a miss', async () => {
    cache.failGet = true;
    const out = unwrap(await useCase.execute(makeInput()));
    expect(out.source).toBe('llm');
    expect(events.failures).toContainEqual({
      dependency: 'cache',
      operation: 'get',
      errorName: 'Error',
    });
  });

  it('ignores a throwing cache set', async () => {
    cache.failSet = true;
    const out = unwrap(await useCase.execute(makeInput()));
    expect(out.source).toBe('llm');
    expect(events.failures).toContainEqual({
      dependency: 'cache',
      operation: 'set',
      errorName: 'Error',
    });
  });

  it('still answers when history save throws, and reports it', async () => {
    history.fail = true;
    const out = unwrap(await useCase.execute(makeInput()));
    await flushAsync();
    expect(out.source).toBe('llm');
    expect(events.failures).toContainEqual({
      dependency: 'history',
      operation: 'save',
      errorName: 'Error',
    });
  });
});

describe('history is off the response path', () => {
  it('answers even when history.save never settles', { timeout: 500 }, async () => {
    history.hang = true;
    const out = unwrap(await useCase.execute(makeInput()));
    expect(out.source).toBe('llm');
  });
});

describe('cache key', () => {
  const base = makeInput();
  const keyOf = (input = base, promptVersion = 'v1') =>
    FakeCache.keyOf(toCacheKey(input, promptVersion));
  const other = (label: string) => unwrap(Occasion.create({ kind: 'other', label }));
  const otherRel = (label: string) => unwrap(Relationship.create({ kind: 'other', label }));

  it('differs for every field that changes the answer', () => {
    const variants = {
      base: keyOf(),
      tenant: keyOf({
        ...base,
        tenant: { ...base.tenant, id: unwrap(TenantId.create('globex')) },
      }),
      configVersion: keyOf({ ...base, tenant: { ...base.tenant, configVersion: 'cfg-2' } }),
      promptVersion: keyOf(base, 'v2'),
      locale: keyOf({ ...base, locale: unwrap(Locale.create('pt-BR')) }),
      relationshipKind: keyOf({
        ...base,
        relationship: unwrap(Relationship.create({ kind: 'colleague' })),
      }),
      relationshipLabelA: keyOf({ ...base, relationship: otherRel('Neighbour') }),
      relationshipLabelB: keyOf({ ...base, relationship: otherRel('Mentor') }),
      occasionKind: keyOf({ ...base, occasion: unwrap(Occasion.create({ kind: 'wedding' })) }),
      occasionLabelA: keyOf({ ...base, occasion: other('Pet birthday') }),
      occasionLabelB: keyOf({ ...base, occasion: other('Retirement') }),
    };
    const all = Object.values(variants);
    expect(new Set(all).size).toBe(all.length);
  });

  it('is identical for identical requests', () => {
    expect(keyOf()).toBe(keyOf(makeInput()));
  });

  it('has a stable shape: label only exists for "other" kinds', () => {
    expect(toCacheKey(base, 'v1')).toEqual({
      tenantId: 'acme',
      promptVersion: 'v1',
      configVersion: 'cfg-1',
      occasion: { kind: 'birthday' },
      relationship: { kind: 'friend' },
      locale: 'en',
    });
    const withLabels = toCacheKey(
      { ...base, occasion: other('Retirement'), relationship: otherRel('Mentor') },
      'v1',
    );
    expect(withLabels.occasion).toEqual({ kind: 'other', label: 'Retirement' });
    expect(withLabels.relationship).toEqual({ kind: 'other', label: 'Mentor' });
  });

  it('is what the use case reads and writes', async () => {
    unwrap(await useCase.execute(base));
    expect(cache.gets.map((k) => FakeCache.keyOf(k))).toEqual([keyOf()]);
    expect(cache.sets.map((e) => FakeCache.keyOf(e.key))).toEqual([keyOf()]);
  });
});
