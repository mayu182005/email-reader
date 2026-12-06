// Environment configuration, validated with Zod (system spec section 8, FR-8).
// Server-only: config will later hold Graph credentials (NFR-5).
// The schema lives in config-schema.ts; src/instrumentation.ts also checks it at server start (AC-8).
import 'server-only';
import { parseConfig, type Config } from './config-schema';

export { ConfigError, configSchema, parseConfig, type Config } from './config-schema';

/** Validated once, when the server first loads this module. */
export const config: Config = parseConfig(process.env);
