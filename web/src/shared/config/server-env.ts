import 'server-only';
import { z } from 'zod';

// Server-only on purpose: the browser must never learn the API URL. It only calls same-origin
// BFF routes (/api/*), and the BFF (task 9.2) is the one place that reads API_URL. `server-only`
// turns an accidental import from a client component into a build error.
const schema = z.object({
  API_URL: z.url({ protocol: /^https?$/, error: 'API_URL must be an http(s) URL' }),
});

export type ServerEnv = z.infer<typeof schema>;

let cached: ServerEnv | undefined;

/** Validated on first use (not at import) so `next build` does not need runtime-only variables. */
export function getServerEnv(source: Record<string, string | undefined> = process.env): ServerEnv {
  if (source !== process.env) return parse(source);
  return (cached ??= parse(source));
}

function parse(source: Record<string, string | undefined>): ServerEnv {
  const result = schema.safeParse(source);
  if (!result.success) {
    // Names the variable, never echoes values.
    throw new Error(`Invalid server environment: ${z.prettifyError(result.error)}`);
  }
  return result.data;
}
