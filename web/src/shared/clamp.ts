// Trivial helper that only proves the web workspace's toolchain; replaced by real code in 9.1.
export const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max);
