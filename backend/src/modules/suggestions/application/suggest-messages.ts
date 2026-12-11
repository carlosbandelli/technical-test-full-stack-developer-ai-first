import { err, ok } from '../../shared/kernel/index.js';
import type { Clock, IdGenerator, Result } from '../../shared/kernel/index.js';
import type { SuggestionSet } from '../domain/index.js';
import type { FallbackProvider } from './ports/fallback-provider.js';
import type {
  GeneratedMessages,
  GenerationFailure,
  MessageGenerator,
} from './ports/message-generator.js';
import type { SuggestionCache, SuggestionCacheKey } from './ports/suggestion-cache.js';
import type { SuggestionHistoryRepository } from './ports/suggestion-history-repository.js';
import type {
  DependencyName,
  DependencyOperation,
  UseCaseEvents,
} from './ports/use-case-events.js';
import type { UsageQuota } from './ports/usage-quota.js';
import type {
  QuotaExceeded,
  SuggestMessagesInput,
  SuggestMessagesOutput,
  SuggestionSource,
} from './suggest-messages-dto.js';
import { toCacheKey, toOutput } from './suggest-messages-mapper.js';

export interface SuggestMessagesDeps {
  readonly generator: MessageGenerator;
  readonly cache: SuggestionCache;
  readonly history: SuggestionHistoryRepository;
  readonly quota: UsageQuota;
  readonly fallback: FallbackProvider;
  // Code-default provider, used only if `fallback` rejects. The port says it must not, but this
  // use case is the last line of defence: a bug or outage in a tenant-template adapter must not
  // turn "model down" into "no suggestions".
  readonly defaultFallback: FallbackProvider;
  readonly events: UseCaseEvents;
  readonly clock: Clock;
  readonly ids: IdGenerator;
}

interface Served {
  readonly source: SuggestionSource;
  readonly messages: SuggestionSet;
  readonly inputTokens: number;
  readonly outputTokens: number;
}

// Order: cache -> quota -> model -> fallback. Redis (cache, quota) and Firestore (history) are
// optional accelerators/bookkeeping, so their failures never block an answer: the user always gets
// suggestions, at worst the code-default fallback.
export class SuggestMessages {
  constructor(private readonly deps: SuggestMessagesDeps) {}

  async execute(
    input: SuggestMessagesInput,
  ): Promise<Result<SuggestMessagesOutput, QuotaExceeded>> {
    const { clock, ids, history, generator } = this.deps;
    const startedAt = clock.now();
    const requestId = ids.next();
    const key = toCacheKey(input, generator.promptVersion);

    let served: Served | undefined;
    if (!input.regenerate) {
      const cached = await this.readCache(key);
      if (cached !== undefined) {
        served = { source: 'cache', messages: cached, inputTokens: 0, outputTokens: 0 };
      }
    }

    if (served === undefined) {
      const quota = await this.consumeQuota(input);
      if (!quota.ok) return quota;
      served = await this.generateOrFallback(input, key, quota.value.consumed);
    }

    // Wall-clock latency (not monotonic): accepted for now, see the Clock port.
    const endedAt = clock.now();
    // Fire-and-forget: history is bookkeeping and must not add a Firestore round trip (or a hang)
    // to the response. Trade-off: a write still in flight can be lost on shutdown; graceful
    // shutdown (task 6.5) drains in-flight requests. `record` never rejects.
    void this.record(() =>
      history.save({
        requestId,
        tenantId: input.tenant.id,
        userId: input.userId,
        occasion: input.occasion,
        relationship: input.relationship,
        locale: input.locale,
        source: served.source,
        suggestions: served.messages,
        inputTokens: served.inputTokens,
        outputTokens: served.outputTokens,
        latencyMs: endedAt.getTime() - startedAt.getTime(),
        promptVersion: generator.promptVersion,
        createdAt: endedAt,
      }),
    );
    return ok(toOutput(requestId, input.tenant.id.value, served.source, served.messages));
  }

  private async readCache(key: SuggestionCacheKey): Promise<SuggestionSet | undefined> {
    try {
      return await this.deps.cache.get(key);
    } catch (error) {
      this.dependencyFailed('cache', 'get', error);
      return undefined; // treated as a miss
    }
  }

  // Fail-open: a Redis outage must not turn into "no suggestions for anyone".
  private async consumeQuota(
    input: SuggestMessagesInput,
  ): Promise<Result<{ readonly consumed: boolean }, QuotaExceeded>> {
    try {
      const decision = await this.deps.quota.tryConsume(input.tenant.id, input.tenant.monthlyQuota);
      if (!decision.allowed) {
        this.deps.events.quotaExceeded();
        return err({ code: 'QUOTA_EXCEEDED', retryAfterSeconds: decision.retryAfterSeconds });
      }
      return ok({ consumed: true });
    } catch (error) {
      this.dependencyFailed('quota', 'consume', error);
      // Nothing was consumed, so a later fallback must not release a unit it never took.
      return ok({ consumed: false });
    }
  }

  private async generateOrFallback(
    input: SuggestMessagesInput,
    key: SuggestionCacheKey,
    quotaConsumed: boolean,
  ): Promise<Served> {
    const { generator, cache, events } = this.deps;
    let outcome: Result<GeneratedMessages, GenerationFailure>;
    try {
      outcome = await generator.generate({
        tenant: input.tenant,
        occasion: input.occasion,
        relationship: input.relationship,
        locale: input.locale,
      });
    } catch {
      // The error is dropped: SDK errors can echo the prompt, which holds user text.
      outcome = err({ reason: 'unexpected' });
    }

    if (outcome.ok) {
      const { messages, usage } = outcome.value;
      try {
        await cache.set(key, messages); // on regenerate this overwrites the previous entry
      } catch (error) {
        this.dependencyFailed('cache', 'set', error);
      }
      return {
        source: 'llm',
        messages,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
      };
    }

    const { reason, usage } = outcome.error;
    events.fallbackServed(reason);
    // Design #12: the quota counts only real LLM calls, so give the unit back on every fallback.
    if (quotaConsumed) await this.releaseQuota(input);
    // Never cached: a transient failure must not freeze generic text for the whole cache TTL.
    const messages = await this.fallbackMessages(input);
    return {
      source: 'fallback',
      messages,
      // The provider may have billed tokens before failing; keep them for cost accounting.
      inputTokens: usage?.inputTokens ?? 0,
      outputTokens: usage?.outputTokens ?? 0,
    };
  }

  private async releaseQuota(input: SuggestMessagesInput): Promise<void> {
    try {
      await this.deps.quota.release(input.tenant.id);
    } catch (error) {
      this.dependencyFailed('quota', 'release', error);
    }
  }

  private async fallbackMessages(input: SuggestMessagesInput): Promise<SuggestionSet> {
    const request = {
      tenantId: input.tenant.id,
      occasion: input.occasion,
      relationship: input.relationship,
      locale: input.locale,
    };
    try {
      return await this.deps.fallback.fallbackFor(request);
    } catch (error) {
      this.dependencyFailed('fallback', 'get', error);
      // If the defaults also reject, the catalog and the domain have drifted: a real bug that
      // should surface as an error rather than be masked.
      return this.deps.defaultFallback.fallbackFor(request);
    }
  }

  private async record(save: () => Promise<void>): Promise<void> {
    try {
      await save();
    } catch (error) {
      this.dependencyFailed('history', 'save', error);
    }
  }

  private dependencyFailed<D extends DependencyName>(
    dep: D,
    op: DependencyOperation<D>,
    error: unknown,
  ): void {
    this.deps.events.dependencyFailed(dep, op, error instanceof Error ? error.name : 'unknown');
  }
}
