import type { Result } from '../../../shared/kernel/index.js';
import type { Locale, Occasion, Relationship, SuggestionSet } from '../../domain/index.js';
import type { TenantSnapshot } from '../tenant-snapshot.js';

export interface GenerationRequest {
  readonly tenant: TenantSnapshot;
  readonly occasion: Occasion;
  readonly relationship: Relationship;
  readonly locale: Locale;
}

export interface TokenUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
}

export interface GeneratedMessages {
  readonly messages: SuggestionSet;
  readonly usage: TokenUsage;
}

// Closed list so the fallback metric `fallback_total{reason}` has bounded cardinality and each
// adapter (Gemini mapping, resilience decorators) must classify its failures explicitly.
export const GENERATION_FAILURE_REASONS = [
  'timeout',
  'rate_limited',
  'unavailable',
  'safety',
  'invalid_output',
  'auth',
  'circuit_open',
  'bulkhead_full',
  'disabled',
  'unexpected',
] as const;
export type GenerationFailureReason = (typeof GENERATION_FAILURE_REASONS)[number];

export interface GenerationFailure {
  readonly reason: GenerationFailureReason;
  // Tokens the provider billed before failing (e.g. SAFETY or invalid JSON after a full
  // completion). Absent when unknown or nothing was billed; kept for cost accounting in history.
  readonly usage?: TokenUsage;
}

export interface MessageGenerator {
  // Part of the cache key: changing the prompt must not serve answers produced by the old one.
  // Owned by the prompt builder, exposed here so the use case does not depend on it.
  readonly promptVersion: string;
  // Implementations must enforce their own deadline: single-flight followers wait as long as the leader.
  // Expected failures come back as Err; a rejection is treated by the use case as 'unexpected'.
  generate(request: GenerationRequest): Promise<Result<GeneratedMessages, GenerationFailure>>;
}
