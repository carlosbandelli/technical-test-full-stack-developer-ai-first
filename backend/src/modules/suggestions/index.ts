// Public API of the `suggestions` module: only domain and application are exported.
// (Application exports are added with the use cases.)
export * from './domain/index.js';
export type { FallbackProvider, FallbackRequest } from './application/ports/fallback-provider.js';
