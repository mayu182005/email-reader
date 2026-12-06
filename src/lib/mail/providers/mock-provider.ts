// Mock of Graph `GET /me/mailFolders/inbox/messages` and `GET /me/messages/{id}` (system spec section 3).
// Reads Graph-shaped fixture data and returns domain types through the mapper (FR-2, FR-9).
import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import fixture from '../../../../mocks/graph/messages.json';
import { config, type Config } from '../../config';
import { GraphHttpError } from '../errors';
import type { GraphMessage } from '../graph-types';
import { parseGraphMessages, toEmail, toSummary, type InvalidRecordLogger } from '../mapper';
import { graphCollectionSchemaOf } from '../schemas';
import type { Email, EmailSummary, ListOptions, MailProvider } from '../types';

export const DEFAULT_TOP = 25;
export const MAX_TOP = 50;
/** `Retry-After` (seconds) sent with a simulated 429. */
export const MOCK_RETRY_AFTER_SECONDS = 1;

export type MockFailure = Config['MOCK_GRAPH_FAILURE'];

export interface MockMailProviderOptions {
  /** Raw Graph collection JSON. Defaults to mocks/graph/messages.json. */
  fixture?: unknown;
  failure?: MockFailure;
  latencyMs?: number;
  logger?: InvalidRecordLogger;
}

// The envelope is checked as a whole; each record is checked by the mapper, which skips bad ones.
const envelopeSchema = graphCollectionSchemaOf(z.unknown());

/** Graph-style errors for each `MOCK_GRAPH_FAILURE` mode. */
export function simulatedGraphError(failure: Exclude<MockFailure, 'none'>): GraphHttpError {
  switch (failure) {
    case 'throttle':
      return new GraphHttpError(
        429,
        { error: { code: 'TooManyRequests', message: 'Too many requests. Please retry later.' } },
        MOCK_RETRY_AFTER_SECONDS,
      );
    case 'unauthorized':
      return new GraphHttpError(401, {
        error: { code: 'InvalidAuthenticationToken', message: 'Access token is empty or invalid.' },
      });
    case 'server':
      return new GraphHttpError(500, {
        error: { code: 'generalException', message: 'An internal server error occurred.' },
      });
  }
}

const newestFirst = (a: GraphMessage, b: GraphMessage) =>
  Date.parse(b.receivedDateTime) - Date.parse(a.receivedDateTime) || a.id.localeCompare(b.id);

export class MockMailProvider implements MailProvider {
  private readonly fixture: unknown;
  private readonly failure: MockFailure;
  private readonly latencyMs: number;
  private readonly logger: InvalidRecordLogger | undefined;

  constructor(options: MockMailProviderOptions = {}) {
    this.fixture = options.fixture ?? fixture;
    this.failure = options.failure ?? config.MOCK_GRAPH_FAILURE;
    this.latencyMs = options.latencyMs ?? config.MOCK_GRAPH_LATENCY_MS;
    this.logger = options.logger;
  }

  async listMessages({ top = DEFAULT_TOP }: ListOptions = {}): Promise<EmailSummary[]> {
    const messages = await this.load();
    return messages.sort(newestFirst).slice(0, Math.min(top, MAX_TOP)).map(toSummary);
  }

  async getMessage(id: string): Promise<Email | null> {
    const messages = await this.load();
    const m = messages.find((x) => x.id === id);
    return m ? toEmail(m) : null;
  }

  /** Simulates the Graph round trip: latency, then a failure if configured, then the parsed fixture. */
  private async load(): Promise<GraphMessage[]> {
    if (this.latencyMs > 0) await sleep(this.latencyMs);
    if (this.failure !== 'none') throw simulatedGraphError(this.failure);
    const { value } = envelopeSchema.parse(this.fixture); // throws ZodError -> INVALID_DATA (T6)
    return parseGraphMessages(value, this.logger);
  }
}
