// Public API of the kernel: other modules import from here, never from inner files.
export { err, isErr, isOk, ok } from './result.js';
export type { Err, Ok, Result } from './result.js';
