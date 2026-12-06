// Environment configuration schema (system spec section 8, FR-8; change 001 polling settings FR-10, FR-16).
// Kept free of `server-only` so src/instrumentation.ts can validate settings at server start (AC-8).
// App code imports `config` from '@/lib/config' instead.
import { z } from 'zod';

// An empty value (e.g. `MAIL_PROVIDER=` in .env) counts as unset, so the default applies.
const emptyAsUnset = (v: unknown) => (v === '' ? undefined : v);
const int = (min: number, max: number, fallback: number) =>
  z.preprocess(emptyAsUnset, z.coerce.number().int().min(min).max(max).default(fallback));

export const configSchema = z.object({
  MAIL_PROVIDER: z.preprocess(emptyAsUnset, z.enum(['mock', 'graph']).default('mock')),
  MOCK_GRAPH_FAILURE: z.preprocess(
    emptyAsUnset,
    z.enum(['none', 'throttle', 'unauthorized', 'server']).default('none'),
  ),
  MOCK_GRAPH_LATENCY_MS: int(0, Number.MAX_SAFE_INTEGER, 0),
  // Change 001: polling.
  POLL_INTERVAL_SECONDS: int(5, 3600, 30),
  POLL_MAX_BACKOFF_SECONDS: int(60, 3600, 300),
  MOCK_NEW_MAIL_EVERY_SECONDS: int(0, Number.MAX_SAFE_INTEGER, 20),
});

export type Config = z.infer<typeof configSchema>;

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

/** Parses and validates environment variables. Throws `ConfigError` listing every invalid variable. */
export function parseConfig(env: Record<string, string | undefined>): Config {
  const result = configSchema.safeParse(env);
  if (!result.success) {
    throw new ConfigError(`Invalid environment configuration:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
