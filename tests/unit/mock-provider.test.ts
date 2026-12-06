import { afterEach, describe, expect, it, vi } from 'vitest';
import { ZodError } from 'zod';
import fixture from '../../mocks/graph/messages.json';
import { GraphHttpError } from '@/lib/mail/errors';
import type { GraphMessage } from '@/lib/mail/graph-types';
import { MOCK_RETRY_AFTER_SECONDS, MockMailProvider } from '@/lib/mail/providers/mock-provider';

/** A Graph collection of `n` messages, received one minute apart, oldest first. */
function collection(n: number): { value: GraphMessage[] } {
  return {
    value: Array.from({ length: n }, (_, i) => ({
      id: `msg-${String(i).padStart(3, '0')}`,
      subject: `Message ${i}`,
      from: { emailAddress: { name: `Sender ${i}`, address: `sender${i}@contoso.com` } },
      body: { contentType: 'text', content: `Body ${i}` },
      bodyPreview: `Body ${i}`,
      receivedDateTime: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString(),
    })),
  };
}

const provider = (opts: ConstructorParameters<typeof MockMailProvider>[0] = {}) =>
  new MockMailProvider({ failure: 'none', latencyMs: 0, ...opts });

afterEach(() => {
  vi.useRealTimers();
});

describe('MockMailProvider: listing (FR-2, FR-9)', () => {
  it('FR-2: lists the Graph fixture as domain summaries, newest first', async () => {
    const items = await provider().listMessages();
    expect(items).toHaveLength(fixture.value.length);
    expect(items.map((e) => e.receivedAt)).toEqual(
      [...fixture.value.map((m) => m.receivedDateTime)].sort().reverse(),
    );
    expect(items[0]).toEqual({
      id: 'AAMkAGI2TG97AAA=',
      fromAddress: 'helpdesk@fabrikam.com',
      fromName: 'IT Helpdesk',
      subject: 'Action required: verify your account',
      preview: 'Please verify your account by clicking the link below.',
      receivedAt: '2026-12-04T11:20:00Z',
    });
    expect(items[0]).not.toHaveProperty('body');
  });

  it('FR-2: applies the mapper fallbacks to fixture records', async () => {
    const items = await provider().listMessages();
    expect(items.find((e) => e.id === 'AAMkAGI2TG95AAA=')?.subject).toBe('(no subject)');
    expect(items.find((e) => e.id === 'AAMkAGI2TG96AAA=')?.fromName).toBe('no-reply@reports.fabrikam.com');
  });

  it('FR-9: returns 25 messages by default', async () => {
    const items = await provider({ fixture: collection(60) }).listMessages();
    expect(items).toHaveLength(25);
    expect(items[0]?.id).toBe('msg-059');
  });

  it('FR-9: honours top', async () => {
    const items = await provider({ fixture: collection(60) }).listMessages({ top: 3 });
    expect(items.map((e) => e.id)).toEqual(['msg-059', 'msg-058', 'msg-057']);
  });

  it('FR-9: never returns more than 50', async () => {
    expect(await provider({ fixture: collection(60) }).listMessages({ top: 50 })).toHaveLength(50);
    expect(await provider({ fixture: collection(60) }).listMessages({ top: 500 })).toHaveLength(50);
  });

  it('FR-9: sorts by time, not by string, when timestamps have different precision', async () => {
    const value = [
      { id: 'a', subject: 'a', receivedDateTime: '2026-12-01T09:15:00Z' },
      { id: 'b', subject: 'b', receivedDateTime: '2026-12-01T09:15:00.500Z' },
    ];
    expect((await provider({ fixture: { value } }).listMessages()).map((e) => e.id)).toEqual(['b', 'a']);
  });

  it('NFR-4: orders messages with the same timestamp the same way every time', async () => {
    const t = '2026-12-01T09:15:00Z';
    const value = [
      { id: 'z', subject: 'z', receivedDateTime: t },
      { id: 'a', subject: 'a', receivedDateTime: t },
    ];
    expect((await provider({ fixture: { value } }).listMessages()).map((e) => e.id)).toEqual(['a', 'z']);
  });

  it('FR-2: does not change the fixture between calls', async () => {
    const p = provider();
    const first = await p.listMessages({ top: 2 });
    expect(await p.listMessages({ top: 2 })).toEqual(first);
    expect(fixture.value[0]?.id).toBe('AAMkAGI2TG93AAA=');
  });

  it('FR-2: skips and logs an invalid fixture record', async () => {
    const logger = vi.fn();
    const value = [...collection(2).value, { id: 'broken', subject: 'x', receivedDateTime: 'not a date' }];
    const items = await provider({ fixture: { value }, logger }).listMessages();
    expect(items.map((e) => e.id)).toEqual(['msg-001', 'msg-000']);
    expect(logger).toHaveBeenCalledWith('Skipping invalid Graph message', expect.objectContaining({ id: 'broken' }));
  });

  it('FR-2: rejects with a ZodError when the fixture is not a Graph collection', async () => {
    await expect(provider({ fixture: { items: [] } }).listMessages()).rejects.toBeInstanceOf(ZodError);
    await expect(provider({ fixture: { items: [] } }).getMessage('x')).rejects.toBeInstanceOf(ZodError);
  });
});

describe('MockMailProvider: get one message (FR-2)', () => {
  it('FR-2: returns the full email, with body, for a known id', async () => {
    expect(await provider().getMessage('AAMkAGI2TG94AAA=')).toEqual({
      id: 'AAMkAGI2TG94AAA=',
      fromAddress: 'tom.becker@fabrikam.com',
      fromName: 'Tom Becker',
      subject: 'Lunch on Friday?',
      body: 'Hey,\n\nAre you free for lunch on Friday?\nThe new place on 5th opens at noon.\n\n- Tom',
      bodyType: 'text',
      receivedAt: '2026-12-03T14:02:00Z',
    });
  });

  it('FR-2: returns null for an unknown id', async () => {
    expect(await provider().getMessage('unknown-id')).toBeNull();
  });
});

describe('MockMailProvider: failure simulation (MOCK_GRAPH_FAILURE)', () => {
  it.each([
    ['throttle', 429, 'TooManyRequests', MOCK_RETRY_AFTER_SECONDS],
    ['unauthorized', 401, 'InvalidAuthenticationToken', undefined],
    ['server', 500, 'generalException', undefined],
  ] as const)('FR-8: MOCK_GRAPH_FAILURE=%s rejects with Graph %i %s', async (failure, status, code, retryAfter) => {
    for (const call of [(p: MockMailProvider) => p.listMessages(), (p: MockMailProvider) => p.getMessage('AAMkAGI2TG93AAA=')]) {
      const err = await call(provider({ failure })).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(GraphHttpError);
      const g = err as GraphHttpError;
      expect(g.status).toBe(status);
      expect(g.body).toEqual({ error: { code, message: expect.any(String) } });
      expect(g.retryAfterSeconds).toBe(retryAfter);
    }
  });

  it('FR-8: MOCK_GRAPH_FAILURE=none returns data', async () => {
    await expect(provider({ failure: 'none' }).listMessages()).resolves.toHaveLength(6);
  });
});

describe('MockMailProvider: latency (MOCK_GRAPH_LATENCY_MS)', () => {
  it('FR-8: waits MOCK_GRAPH_LATENCY_MS before answering', async () => {
    vi.useFakeTimers();
    let done = false;
    const pending = provider({ latencyMs: 300 }).listMessages().then(() => (done = true));
    await vi.advanceTimersByTimeAsync(299);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await pending;
    expect(done).toBe(true);
  });

  it('FR-8: applies latency before a simulated failure', async () => {
    vi.useFakeTimers();
    let settled = false;
    const pending = provider({ latencyMs: 100, failure: 'server' }).getMessage('x').catch(() => (settled = true));
    await vi.advanceTimersByTimeAsync(99);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await pending;
    expect(settled).toBe(true);
  });

  it('NFR-3: lists the fixture in well under 200 ms with no latency', async () => {
    const start = performance.now();
    await provider().listMessages();
    expect(performance.now() - start).toBeLessThan(200);
  });
});

describe('MockMailProvider: defaults from config (FR-8)', () => {
  it('FR-8: reads failure and latency from config when not given', async () => {
    // config defaults (no env set in tests): MOCK_GRAPH_FAILURE=none, MOCK_GRAPH_LATENCY_MS=0
    await expect(new MockMailProvider().listMessages()).resolves.toHaveLength(6);
  });
});
