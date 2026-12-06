// Environment configuration, validated with Zod (system spec section 7, FR-8).
// Server-only: config will later hold Graph credentials (NFR-5).
import 'server-only';
import { z } from 'zod';

// An empty value (e.g. `MAIL_PROVIDER=` in .env) counts as unset, so the default applies.
const emptyAsUnset = (v: unknown) => (v === '' ? undefined : v);

export const configSchema = z.object({
  MAIL_PROVIDER: z.preprocess(emptyAsUnset, z.enum(['mock', 'graph']).default('mock')),
  MOCK_GRAPH_FAILURE: z.preprocess(
    emptyAsUnset,
    z.enum(['none', 'throttle', 'unauthorized', 'server']).default('none'),
  ),
  MOCK_GRAPH_LATENCY_MS: z.preprocess(emptyAsUnset, z.coerce.number().int().min(0).default(0)),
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

/** Validated once, when the server first loads this module. */
export const config: Config = parseConfig(process.env);
