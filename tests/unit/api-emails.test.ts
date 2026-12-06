import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Email, EmailSummary } from '@/lib/mail/types';

type Failure = 'none' | 'throttle' | 'unauthorized' | 'server';

/** Loads both route modules fresh, with config read from the given env (as the server would at startup). */
async function routes(failure: Failure = 'none') {
  vi.resetModules();
  vi.stubEnv('MAIL_PROVIDER', 'mock');
  vi.stubEnv('MOCK_GRAPH_FAILURE', failure);
  vi.stubEnv('MOCK_GRAPH_LATENCY_MS', '0');
  vi.stubEnv('MOCK_NEW_MAIL_EVERY_SECONDS', '0');
  const list = await import('@/app/api/emails/route');
  const one = await import('@/app/api/emails/[id]/route');
  return {
    list: (qs = '') => list.GET(new Request(`http://localhost/api/emails${qs}`)),
    get: (id: string) =>
      one.GET(new Request(`http://localhost/api/emails/${encodeURIComponent(id)}`), {
        params: Promise.resolve({ id }),
      }),
  };
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('GET /api/emails (FR-4, FR-9)', () => {
  it('FR-4: returns 200 with { items } of summaries, newest first', async () => {
    const res = await (await routes()).list();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    const { items } = (await res.json()) as { items: EmailSummary[] };
    expect(items).toHaveLength(6);
    const times = items.map((e) => Date.parse(e.receivedAt));
    expect(times).toEqual([...times].sort((a, b) => b - a));
    expect(items[0]?.subject).toBe('Action required: verify your account');
  });

  it('FR-4: summaries have no body', async () => {
    const { items } = (await (await (await routes()).list()).json()) as { items: Record<string, unknown>[] };
    for (const item of items) {
      expect(Object.keys(item).sort()).toEqual(['fromAddress', 'fromName', 'id', 'preview', 'receivedAt', 'subject']);
    }
  });

  it('FR-9: honours top', async () => {
    const { items } = (await (await (await routes()).list('?top=2')).json()) as { items: EmailSummary[] };
    expect(items.map((e) => e.id)).toEqual(['AAMkAGI2TG97AAA=', 'AAMkAGI2TG94AAA=']);
  });

  it.each(['1', '25', '50'])('FR-9: accepts top=%s', async (top) => {
    expect((await (await routes()).list(`?top=${top}`)).status).toBe(200);
  });

  it.each(['0', '51', '-1', '2.5', 'abc', ''])('FR-9: rejects top=%j with 400 BAD_REQUEST', async (top) => {
    const res = await (await routes()).list(`?top=${top}`);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: { code: 'BAD_REQUEST', message: 'Invalid top or since' } });
  });

  it('FR-10: since returns only messages received at or after it (inclusive), newest first', async () => {
    const res = await (await routes()).list(`?since=${encodeURIComponent('2026-12-02T06:30:00Z')}`);
    expect(res.status).toBe(200);
    const { items } = (await res.json()) as { items: EmailSummary[] };
    expect(items.map((e) => e.receivedAt)).toEqual(['2026-12-04T11:20:00Z', '2026-12-03T14:02:00Z', '2026-12-02T06:30:00Z']);
  });

  it('FR-10: since after the newest message returns an empty list', async () => {
    const { items } = (await (await (await routes()).list('?since=2026-12-05T00:00:00Z')).json()) as { items: EmailSummary[] };
    expect(items).toEqual([]);
  });

  it('FR-10: since and top combine', async () => {
    const { items } = (await (await (await routes()).list('?since=2026-11-01T00:00:00Z&top=2')).json()) as {
      items: EmailSummary[];
    };
    expect(items.map((e) => e.id)).toEqual(['AAMkAGI2TG97AAA=', 'AAMkAGI2TG94AAA=']);
  });

  it.each(['yesterday', '2026-12-02', '2026-12-02T06:30:00+01:00', ''])(
    'FR-10: rejects since=%j with 400 BAD_REQUEST',
    async (since) => {
      const res = await (await routes()).list(`?since=${encodeURIComponent(since)}`);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: { code: 'BAD_REQUEST', message: 'Invalid top or since' } });
    },
  );

  it('FR-4: ignores unknown query parameters', async () => {
    expect((await (await routes()).list('?foo=bar')).status).toBe(200);
  });

  it('FR-4: throttled upstream -> 429 THROTTLED with Retry-After', async () => {
    const res = await (await routes('throttle')).list();
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('1');
    expect(await res.json()).toEqual({ error: { code: 'THROTTLED', message: 'Too many requests, try again shortly' } });
  });

  it('FR-4: unauthorized upstream -> 502 UNAUTHORIZED', async () => {
    const res = await (await routes('unauthorized')).list();
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: { code: 'UNAUTHORIZED', message: "Couldn't connect to the mailbox" } });
  });

  it('FR-4: upstream server error -> 502 UPSTREAM_ERROR', async () => {
    const res = await (await routes('server')).list();
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: { code: 'UPSTREAM_ERROR', message: 'Mailbox service unavailable' } });
  });

  it('FR-4: a bad top is rejected before the provider is called', async () => {
    const res = await (await routes('server')).list('?top=0');
    expect(res.status).toBe(400);
  });

  it('NFR-3: responds in under 200 ms with the mock provider', async () => {
    const r = await routes();
    const start = performance.now();
    await r.list();
    expect(performance.now() - start).toBeLessThan(200);
  });
});

describe('GET /api/emails/[id] (FR-5)', () => {
  it('FR-5: returns 200 with { item } including the body', async () => {
    const res = await (await routes()).get('AAMkAGI2TG93AAA=');
    expect(res.status).toBe(200);
    const { item } = (await res.json()) as { item: Email };
    expect(item).toEqual({
      id: 'AAMkAGI2TG93AAA=',
      fromAddress: 'priya.sharma@contoso.com',
      fromName: 'Priya Sharma',
      subject: 'Invoice #4821 for November',
      body: '<p>Hi,</p><p>Please find the invoice for November attached.</p>',
      bodyType: 'html',
      receivedAt: '2026-12-01T09:15:00Z',
    });
  });

  it('FR-5: returns the raw HTML body; sanitizing happens when rendering (FR-6)', async () => {
    const { item } = (await (await (await routes()).get('AAMkAGI2TG97AAA=')).json()) as { item: Email };
    expect(item.bodyType).toBe('html');
    expect(item.body).toContain('<script>');
  });

  it('FR-5: unknown id -> 404 NOT_FOUND', async () => {
    const res = await (await routes()).get('unknown-id');
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: 'NOT_FOUND', message: 'Message not found' } });
  });

  it('FR-5: upstream server error -> 502 UPSTREAM_ERROR', async () => {
    const res = await (await routes('server')).get('AAMkAGI2TG93AAA=');
    expect(res.status).toBe(502);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('UPSTREAM_ERROR');
  });

  it('FR-5: unauthorized upstream -> 502 UNAUTHORIZED', async () => {
    const res = await (await routes('unauthorized')).get('AAMkAGI2TG93AAA=');
    expect(res.status).toBe(502);
  });

  it('FR-5: throttled upstream -> 429 THROTTLED', async () => {
    const res = await (await routes('throttle')).get('AAMkAGI2TG93AAA=');
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('1');
  });
});
