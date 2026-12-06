import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { GraphHttpError, MAIL_ERRORS, MailError, toErrorResponse, toMailError } from '@/lib/mail/errors';
import { simulatedGraphError } from '@/lib/mail/providers/mock-provider';

const graphError = (status: number, code: string, retryAfter?: number) =>
  new GraphHttpError(status, { error: { code, message: `upstream says ${code}` } }, retryAfter);

const zodError = () => {
  const r = z.object({ value: z.array(z.unknown()) }).safeParse({});
  if (r.success) throw new Error('expected a ZodError');
  return r.error;
};

let consoleError: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  consoleError.mockRestore();
});

describe('errors: section 7 error mapping table', () => {
  it.each([
    ['Graph 404 ErrorItemNotFound', graphError(404, 'ErrorItemNotFound'), 'NOT_FOUND', 404, 'Message not found'],
    ['Graph 401', graphError(401, 'InvalidAuthenticationToken'), 'UNAUTHORIZED', 502, "Couldn't connect to the mailbox"],
    ['Graph 429', graphError(429, 'TooManyRequests', 7), 'THROTTLED', 429, 'Too many requests, try again shortly'],
    ['Graph 500', graphError(500, 'generalException'), 'UPSTREAM_ERROR', 502, 'Mailbox service unavailable'],
    ['Graph 503', graphError(503, 'ServiceNotAvailable'), 'UPSTREAM_ERROR', 502, 'Mailbox service unavailable'],
    ['network failure', new TypeError('fetch failed'), 'UPSTREAM_ERROR', 502, 'Mailbox service unavailable'],
    ['Zod validation failure', zodError(), 'INVALID_DATA', 502, 'Mailbox service unavailable'],
  ])('errors: %s -> %s, HTTP %i, "%s"', async (_label, err, code, status, message) => {
    const mailError = toMailError(err);
    expect(mailError).toBeInstanceOf(MailError);
    expect(mailError.code).toBe(code);
    expect(mailError.status).toBe(status);
    expect(mailError.message).toBe(message);
    expect(mailError.cause).toBe(err);

    const res = toErrorResponse(err);
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ error: { code, message } });
  });

  it('errors: every code has a status and UI message', () => {
    expect(Object.keys(MAIL_ERRORS).sort()).toEqual(
      ['INVALID_DATA', 'NOT_FOUND', 'THROTTLED', 'UNAUTHORIZED', 'UPSTREAM_ERROR'],
    );
  });

  it('errors: a Graph status the table does not list (403) -> UPSTREAM_ERROR, 502', () => {
    expect(toMailError(graphError(403, 'ErrorAccessDenied')).code).toBe('UPSTREAM_ERROR');
  });

  it('errors: an existing MailError is passed through unchanged', () => {
    const e = new MailError('NOT_FOUND');
    expect(toMailError(e)).toBe(e);
  });

  it('errors: non-Error values (strings, undefined) -> UPSTREAM_ERROR', () => {
    expect(toMailError('boom').code).toBe('UPSTREAM_ERROR');
    expect(toMailError(undefined).code).toBe('UPSTREAM_ERROR');
  });
});

describe('errors: Retry-After on THROTTLED', () => {
  it('errors: THROTTLED keeps Graph Retry-After and returns it as a header', () => {
    const res = toErrorResponse(graphError(429, 'TooManyRequests', 30));
    expect(toMailError(graphError(429, 'TooManyRequests', 30)).retryAfterSeconds).toBe(30);
    expect(res.headers.get('Retry-After')).toBe('30');
  });

  it('errors: rounds a fractional Retry-After up to whole seconds', () => {
    expect(toErrorResponse(graphError(429, 'TooManyRequests', 1.2)).headers.get('Retry-After')).toBe('2');
  });

  it('errors: no Retry-After header when Graph sent none', () => {
    expect(toErrorResponse(graphError(429, 'TooManyRequests')).headers.get('Retry-After')).toBeNull();
  });

  it('errors: no Retry-After header on other errors', () => {
    expect(toErrorResponse(graphError(500, 'generalException')).headers.get('Retry-After')).toBeNull();
  });
});

describe('errors: responses do not leak upstream details', () => {
  it('errors: the body carries only the code and UI message, not the Graph error', async () => {
    const res = toErrorResponse(graphError(401, 'InvalidAuthenticationToken'));
    const text = JSON.stringify(await res.json());
    expect(text).not.toContain('InvalidAuthenticationToken');
    expect(text).not.toContain('upstream says');
  });

  it('errors: logs failures on the server but not NOT_FOUND', () => {
    toErrorResponse(graphError(404, 'ErrorItemNotFound'));
    expect(consoleError).not.toHaveBeenCalled();
    toErrorResponse(graphError(500, 'generalException'));
    expect(consoleError).toHaveBeenCalledOnce();
  });
});

describe('errors: mock failure modes map through the table', () => {
  it.each([
    ['throttle', 'THROTTLED', 429],
    ['unauthorized', 'UNAUTHORIZED', 502],
    ['server', 'UPSTREAM_ERROR', 502],
  ] as const)('errors: MOCK_GRAPH_FAILURE=%s -> %s, HTTP %i', (failure, code, status) => {
    const res = toErrorResponse(simulatedGraphError(failure));
    expect(toMailError(simulatedGraphError(failure)).code).toBe(code);
    expect(res.status).toBe(status);
  });
});
