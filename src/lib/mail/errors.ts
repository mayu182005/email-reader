// Mail errors. T5 adds the Graph-side HTTP error that providers throw;
// T6 adds `MailError` and `toErrorResponse` (system spec section 7).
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
