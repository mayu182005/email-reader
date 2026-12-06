// Maps Graph DTOs to the flat domain model (system spec section 4, FR-3, FR-7).
// This is the only module that knows both the Graph types and the domain types.
import type { GraphMessage } from './graph-types';
import { graphMessageSchema } from './schemas';
import type { Email, EmailSummary } from './types';

export const UNKNOWN_SENDER_ADDRESS = 'unknown@unknown';
export const NO_SUBJECT = '(no subject)';

type Sender = Pick<EmailSummary, 'fromAddress' | 'fromName'>;

function toSender(m: GraphMessage): Sender {
  const fromAddress = m.from?.emailAddress.address ?? UNKNOWN_SENDER_ADDRESS;
  const name = m.from?.emailAddress.name?.trim();
  return { fromAddress, fromName: name ? name : fromAddress };
}

function toSubject(subject: string | null): string {
  const trimmed = subject?.trim();
  return trimmed ? trimmed : NO_SUBJECT;
}

export function toSummary(m: GraphMessage): EmailSummary {
  return {
    id: m.id,
    ...toSender(m),
    subject: toSubject(m.subject),
    preview: m.bodyPreview ?? '',
    receivedAt: m.receivedDateTime,
  };
}

export function toEmail(m: GraphMessage): Email {
  return {
    id: m.id,
    ...toSender(m),
    subject: toSubject(m.subject),
    body: m.body?.content ?? '',
    bodyType: m.body?.contentType ?? 'text',
    receivedAt: m.receivedDateTime,
  };
}

/** Where invalid records are reported. Defaults to `console.warn`; tests pass their own. */
export type InvalidRecordLogger = (message: string, details: { id?: unknown; issues: string[] }) => void;

const defaultLogger: InvalidRecordLogger = (message, details) => console.warn(message, details);

/**
 * Checks one raw Graph record with Zod. Returns it typed, or `null` (and logs) when it is invalid.
 * Logs only the record id and the failing field paths, never message content.
 */
export function parseGraphMessage(raw: unknown, log: InvalidRecordLogger = defaultLogger): GraphMessage | null {
  const result = graphMessageSchema.safeParse(raw);
  if (result.success) return result.data;
  const id = typeof raw === 'object' && raw !== null && 'id' in raw ? raw.id : undefined;
  log('Skipping invalid Graph message', {
    id,
    issues: result.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
  });
  return null;
}

/** Checks each raw Graph record; invalid ones are logged and skipped, never thrown. */
export function parseGraphMessages(raw: readonly unknown[], log: InvalidRecordLogger = defaultLogger): GraphMessage[] {
  return raw.flatMap((r) => {
    const m = parseGraphMessage(r, log);
    return m ? [m] : [];
  });
}
