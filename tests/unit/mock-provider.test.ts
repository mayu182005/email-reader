import { afterEach, describe, expect, it, vi } from 'vitest';
import { ZodError } from 'zod';
import fixture from '../../mocks/graph/messages.json';
import { GraphHttpError } from '@/lib/mail/errors';
import type { GraphMessage } from '@/lib/mail/graph-types';
import {
  MOCK_RETRY_AFTER_SECONDS,
  MOCK_START_TIME,
  MockMailProvider,
  arrivalCount,
} from '@/lib/mail/providers/mock-provider';
import templates from '../../mocks/graph/new-mail-templates.json';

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
  new MockMailProvider({ failure: 'none', latencyMs: 0, newMailEverySeconds: 0, ...opts });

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

describe('MockMailProvider: since (change 001, FR-10)', () => {
  it('FR-10: includes a message received exactly at since (inclusive)', async () => {
    const items = await provider().listMessages({ since: '2026-12-03T14:02:00Z' });
    expect(items.map((e) => e.id)).toEqual(['AAMkAGI2TG97AAA=', 'AAMkAGI2TG94AAA=']);
  });

  it('FR-10: compares times, not strings (milliseconds and no milliseconds)', async () => {
    const value = [
      { id: 'a', subject: 'a', receivedDateTime: '2026-12-01T09:15:00Z' },
      { id: 'b', subject: 'b', receivedDateTime: '2026-12-01T09:15:00.500Z' },
    ];
    const items = await provider({ fixture: { value } }).listMessages({ since: '2026-12-01T09:15:00.000Z' });
    expect(items.map((e) => e.id)).toEqual(['b', 'a']);
  });

  it('AC-11: asking twice with the newest time as since returns only that same message', async () => {
    const p = provider();
    const [newest] = await p.listMessages({ top: 1 });
    expect(await p.listMessages({ since: newest!.receivedAt })).toEqual([newest]);
    expect(await p.listMessages({ since: newest!.receivedAt })).toEqual([newest]);
  });

  it('FR-10: rejects an invalid since', async () => {
    await expect(provider().listMessages({ since: 'yesterday' })).rejects.toBeInstanceOf(RangeError);
  });
});

describe('MockMailProvider: simulated arrivals (change 001, FR-16)', () => {
  const start = Date.parse('2026-12-07T10:00:00Z');
  const at = (seconds: number) => () => start + seconds * 1000;
  const arriving = (seconds: number, every = 20) =>
    provider({ newMailEverySeconds: every, startTime: start, now: at(seconds) });

  it('FR-16: counts one arrival every N seconds after start', () => {
    expect(arrivalCount(start, start + 19_999, 20)).toBe(0);
    expect(arrivalCount(start, start + 20_000, 20)).toBe(1);
    expect(arrivalCount(start, start + 65_000, 20)).toBe(3);
    expect(arrivalCount(start, start - 1, 20)).toBe(0);
  });

  it('FR-16: 0 turns arrivals off', async () => {
    expect(arrivalCount(start, start + 1e9, 0)).toBe(0);
    expect(await arriving(600, 0).listMessages()).toHaveLength(6);
  });

  it('FR-16: no arrivals before the first interval has passed', async () => {
    expect(await arriving(19).listMessages()).toHaveLength(6);
  });

  it('FR-16: arrivals appear at the top, newest first, with ids mock-new-<i> and times start + i x N', async () => {
    const items = await arriving(65).listMessages();
    expect(items).toHaveLength(9);
    expect(items.slice(0, 3).map((e) => [e.id, e.receivedAt])).toEqual([
      ['mock-new-3', '2026-12-07T10:01:00.000Z'],
      ['mock-new-2', '2026-12-07T10:00:40.000Z'],
      ['mock-new-1', '2026-12-07T10:00:20.000Z'],
    ]);
  });

  it('FR-16: arrivals rotate through the template pool', async () => {
    const items = await arriving(100).listMessages(); // 5 arrivals, 4 templates
    const subject = (id: string) => items.find((e) => e.id === id)?.subject;
    expect(subject('mock-new-1')).toBe(templates.value[0]!.subject);
    expect(subject('mock-new-2')).toBe(templates.value[1]!.subject);
    expect(subject('mock-new-5')).toBe(templates.value[0]!.subject);
    expect(items.find((e) => e.id === 'mock-new-3')?.fromName).toBe('orders@shop.fabrikam.com'); // FR-7 fallback
  });

  it('FR-16: separate provider instances see the same arrivals (no stored state)', async () => {
    expect(await arriving(65).listMessages()).toEqual(await arriving(65).listMessages());
  });

  it('FR-16: getMessage opens an arrival that has arrived', async () => {
    const email = await arriving(65).getMessage('mock-new-2');
    expect(email).toMatchObject({
      id: 'mock-new-2',
      subject: templates.value[1]!.subject,
      bodyType: 'html',
      receivedAt: '2026-12-07T10:00:40.000Z',
    });
  });

  it.each(['mock-new-4', 'mock-new-0', 'mock-new-01', 'mock-new-x'])(
    'FR-16: getMessage returns null for %s (not arrived yet or not a valid arrival id)',
    async (id) => {
      expect(await arriving(65).getMessage(id)).toBeNull();
    },
  );

  it('FR-10: since returns only new arrivals after the newest seen message', async () => {
    const items = await arriving(65).listMessages({ since: '2026-12-07T10:00:40.000Z' });
    expect(items.map((e) => e.id)).toEqual(['mock-new-3', 'mock-new-2']);
  });

  it('FR-9: top still caps results at 50 when many arrivals have built up', async () => {
    const items = await arriving(20 * 1000).listMessages({ top: 50 }); // 1000 arrivals
    expect(items).toHaveLength(50);
    expect(items[0]?.id).toBe('mock-new-1000');
    expect(items[49]?.id).toBe('mock-new-951');
  });

  it('FR-16: simulated failures still apply when arrivals are on', async () => {
    await expect(provider({ newMailEverySeconds: 20, startTime: start, now: at(65), failure: 'server' }).listMessages())
      .rejects.toBeInstanceOf(GraphHttpError);
  });

  it('FR-16: the start time is shared process-wide (route and page bundles agree)', () => {
    const key = Symbol.for('email-reader.mockStartTime');
    expect((globalThis as Record<symbol, unknown>)[key]).toBe(MOCK_START_TIME);
  });
});
