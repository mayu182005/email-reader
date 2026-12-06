// Mail errors (system spec section 7). Providers throw Graph-side errors; everything above them
// (API routes, pages) only sees `MailError` and its small set of codes.
import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import type { GraphErrorBody } from './graph-types';

/** An HTTP error from Microsoft Graph (or the mock), in Graph's `{ error: { code, message } }` shape. */
export class GraphHttpError extends Error {
  readonly status: number;
  readonly body: GraphErrorBody;
  /** Seconds from the `Retry-After` header, when Graph sent one (429, some 503s). */
  readonly retryAfterSeconds: number | undefined;

  constructor(status: number, body: GraphErrorBody, retryAfterSeconds?: number) {
    super(`Graph ${status} ${body.error.code}: ${body.error.message}`);
    this.name = 'GraphHttpError';
    this.status = status;
    this.body = body;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export type MailErrorCode = 'NOT_FOUND' | 'UNAUTHORIZED' | 'THROTTLED' | 'UPSTREAM_ERROR' | 'INVALID_DATA';

/** HTTP status and UI message for each code (system spec section 7, "Error mapping"). */
export const MAIL_ERRORS: Readonly<Record<MailErrorCode, { status: number; message: string }>> = {
  NOT_FOUND: { status: 404, message: 'Message not found' },
  UNAUTHORIZED: { status: 502, message: "Couldn't connect to the mailbox" },
  THROTTLED: { status: 429, message: 'Too many requests, try again shortly' },
  UPSTREAM_ERROR: { status: 502, message: 'Mailbox service unavailable' },
  INVALID_DATA: { status: 502, message: 'Mailbox service unavailable' },
};

export class MailError extends Error {
  readonly code: MailErrorCode;
  /** For THROTTLED: seconds to wait, from Graph's `Retry-After`. */
  readonly retryAfterSeconds: number | undefined;

  constructor(code: MailErrorCode, options: { cause?: unknown; retryAfterSeconds?: number } = {}) {
    super(MAIL_ERRORS[code].message, { cause: options.cause });
    this.name = 'MailError';
    this.code = code;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }

  get status(): number {
    return MAIL_ERRORS[this.code].status;
  }
}

/** Converts anything a provider throws into a `MailError`. */
export function toMailError(err: unknown): MailError {
  if (err instanceof MailError) return err;

  if (err instanceof GraphHttpError) {
    if (err.status === 404) return new MailError('NOT_FOUND', { cause: err });
    if (err.status === 401) return new MailError('UNAUTHORIZED', { cause: err });
    if (err.status === 429) {
      return new MailError('THROTTLED', { cause: err, retryAfterSeconds: err.retryAfterSeconds });
    }
    // 5xx, and any Graph status the spec does not map.
    return new MailError('UPSTREAM_ERROR', { cause: err });
  }

  if (err instanceof ZodError) return new MailError('INVALID_DATA', { cause: err });

  // Network failures and anything unexpected.
  return new MailError('UPSTREAM_ERROR', { cause: err });
}

/** JSON body used for every API error: `{ "error": { "code", "message" } }`. */
export interface ApiErrorBody {
  error: { code: string; message: string };
}

/** Logs a failure on the server with its upstream cause. NOT_FOUND is an ordinary result and is not logged. */
export function logMailError(mailError: MailError): void {
  if (mailError.code !== 'NOT_FOUND') {
    console.error(`Mail request failed: ${mailError.code}`, mailError.cause ?? mailError);
  }
}

/** Maps any error to the API error response from the section 7 table. */
export function toErrorResponse(err: unknown): NextResponse<ApiErrorBody> {
  const mailError = toMailError(err);
  logMailError(mailError);

  const headers = new Headers();
  if (mailError.code === 'THROTTLED' && mailError.retryAfterSeconds !== undefined) {
    headers.set('Retry-After', String(Math.max(0, Math.ceil(mailError.retryAfterSeconds))));
  }

  return NextResponse.json(
    { error: { code: mailError.code, message: mailError.message } },
    { status: mailError.status, headers },
  );
}
