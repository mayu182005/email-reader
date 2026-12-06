// Mock of Graph `GET /me/mailFolders/inbox/messages` and `GET /me/messages/{id}` (system spec section 3).
// Reads Graph-shaped fixture data and returns domain types through the mapper (FR-2, FR-9).
// Change 001: filters by `since` (FR-10) and simulates new mail arriving (FR-16).
import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import fixture from '../../../../mocks/graph/messages.json';
import newMailTemplates from '../../../../mocks/graph/new-mail-templates.json';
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
  /** Simulated arrival every N seconds; 0 = off. Defaults to MOCK_NEW_MAIL_EVERY_SECONDS. */
  newMailEverySeconds?: number;
  /** Raw Graph collection of arrival templates. Defaults to mocks/graph/new-mail-templates.json. */
  newMailTemplates?: unknown;
  /** When arrivals start counting (ms since epoch). Defaults to the server start time. */
  startTime?: number;
  /** Clock (ms since epoch). Defaults to Date.now. */
  now?: () => number;
}

/**
 * When the mock "server" started (change 001, FR-16). Kept on globalThis because Next.js bundles
 * route handlers and pages separately: a module-level constant would differ between bundles, and
 * the page and the API would disagree about arrival times.
 */
const startKey = Symbol.for('email-reader.mockStartTime');
const g = globalThis as { [startKey]?: number };
export const MOCK_START_TIME: number = (g[startKey] ??= Date.now());

const ARRIVAL_ID = /^mock-new-([1-9]\d*)$/;

/** Number of arrivals that have happened by `now`. */
export function arrivalCount(startTime: number, now: number, everySeconds: number): number {
  if (everySeconds <= 0 || now < startTime) return 0;
  return Math.floor((now - startTime) / (everySeconds * 1000));
}

/** Arrival `i` (1-based): next template in rotation, id `mock-new-<i>`, received at start + i x N seconds. */
export function simulatedArrival(i: number, startTime: number, everySeconds: number, templates: GraphMessage[]): GraphMessage {
  const template = templates[(i - 1) % templates.length];
  if (!template) throw new Error('No new-mail templates');
  return {
    ...template,
    id: `mock-new-${i}`,
    receivedDateTime: new Date(startTime + i * everySeconds * 1000).toISOString(),
  };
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
  private readonly newMailEverySeconds: number;
  private readonly newMailTemplates: unknown;
  private readonly startTime: number;
  private readonly now: () => number;

  constructor(options: MockMailProviderOptions = {}) {
    this.fixture = options.fixture ?? fixture;
    this.failure = options.failure ?? config.MOCK_GRAPH_FAILURE;
    this.latencyMs = options.latencyMs ?? config.MOCK_GRAPH_LATENCY_MS;
    this.logger = options.logger;
    this.newMailEverySeconds = options.newMailEverySeconds ?? config.MOCK_NEW_MAIL_EVERY_SECONDS;
    this.newMailTemplates = options.newMailTemplates ?? newMailTemplates;
    this.startTime = options.startTime ?? MOCK_START_TIME;
    this.now = options.now ?? Date.now;
  }

  async listMessages({ top = DEFAULT_TOP, since }: ListOptions = {}): Promise<EmailSummary[]> {
    const sinceMs = since === undefined ? undefined : Date.parse(since);
    if (sinceMs !== undefined && Number.isNaN(sinceMs)) throw new RangeError(`Invalid since: ${since}`);
    const limit = Math.min(top, MAX_TOP);
    // Only the newest `limit` arrivals can make the result, since they are newer than everything else.
    const messages = [...(await this.load()), ...this.recentArrivals(limit)];
    return messages
      .filter((m) => sinceMs === undefined || Date.parse(m.receivedDateTime) >= sinceMs) // inclusive
      .sort(newestFirst)
      .slice(0, limit)
      .map(toSummary);
  }

  async getMessage(id: string): Promise<Email | null> {
    const messages = await this.load();
    const m = messages.find((x) => x.id === id) ?? this.arrivalById(id);
    return m ? toEmail(m) : null;
  }

  /** The newest `limit` simulated arrivals so far (FR-16). */
  private recentArrivals(limit: number): GraphMessage[] {
    const count = arrivalCount(this.startTime, this.now(), this.newMailEverySeconds);
    if (count === 0) return [];
    const templates = this.templates();
    const first = Math.max(1, count - limit + 1);
    return Array.from({ length: count - first + 1 }, (_, k) =>
      simulatedArrival(first + k, this.startTime, this.newMailEverySeconds, templates),
    );
  }

  /** A simulated arrival by id, if it has arrived. */
  private arrivalById(id: string): GraphMessage | null {
    const match = ARRIVAL_ID.exec(id);
    if (!match) return null;
    const i = Number(match[1]);
    if (i > arrivalCount(this.startTime, this.now(), this.newMailEverySeconds)) return null;
    return simulatedArrival(i, this.startTime, this.newMailEverySeconds, this.templates());
  }

  private templates(): GraphMessage[] {
    const { value } = envelopeSchema.parse(this.newMailTemplates); // ZodError -> INVALID_DATA
    return parseGraphMessages(value, this.logger);
  }

  /** Simulates the Graph round trip: latency, then a failure if configured, then the parsed fixture. */
  private async load(): Promise<GraphMessage[]> {
    if (this.latencyMs > 0) await sleep(this.latencyMs);
    if (this.failure !== 'none') throw simulatedGraphError(this.failure);
    const { value } = envelopeSchema.parse(this.fixture); // throws ZodError -> INVALID_DATA (T6)
    return parseGraphMessages(value, this.logger);
  }
}
