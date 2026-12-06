// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HIGHLIGHT_MS, MAX_LIST, NETWORK_ERROR_MESSAGE, useEmailPolling } from '@/hooks/useEmailPolling';
import type { EmailSummary } from '@/lib/mail/types';

// ---- helpers ---------------------------------------------------------------------------------

const email = (id: string, receivedAt: string): EmailSummary => ({
  id,
  fromAddress: `${id}@contoso.com`,
  fromName: id,
  subject: `Subject ${id}`,
  preview: '',
  receivedAt,
});

const initial = [email('b', '2026-12-04T11:20:00Z'), email('a', '2026-12-03T14:02:00Z')];

type FakeResponse = { ok: boolean; status: number; headers: Headers; json: () => Promise<unknown> };
const ok = (items: EmailSummary[]): FakeResponse => ({
  ok: true,
  status: 200,
  headers: new Headers(),
  json: async () => ({ items }),
});
const fail = (status: number, message: string, retryAfter?: number): FakeResponse => ({
  ok: false,
  status,
  headers: new Headers(retryAfter === undefined ? {} : { 'Retry-After': String(retryAfter) }),
  json: async () => ({ error: { code: 'X', message } }),
});

const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<FakeResponse>>();

let hidden = false;
const setHidden = (value: boolean) => {
  hidden = value;
  document.dispatchEvent(new Event('visibilitychange'));
};

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

const urlOf = (call: number) => new URL(fetchMock.mock.calls[call]![0], 'http://localhost');

function setup(interval = 10, maxBackoff = 300, start = initial) {
  return renderHook(({ i, m }) => useEmailPolling(start, i, m), { initialProps: { i: interval, m: maxBackoff } });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-07T10:00:00Z'));
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(ok([initial[0]!])); // `since` is inclusive: the newest known message comes back
  hidden = false;
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// ---- tests -----------------------------------------------------------------------------------

describe('useEmailPolling: interval and request (FR-10)', () => {
  it('FR-10: first poll happens after one interval, not before', async () => {
    setup(10);
    await advance(9_999);
    expect(fetchMock).not.toHaveBeenCalled();
    await advance(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('FR-10: asks for top=50 since the newest receivedAt, without caching', async () => {
    setup(10);
    await advance(10_000);
    const url = urlOf(0);
    expect(url.pathname).toBe('/api/emails');
    expect(url.searchParams.get('top')).toBe('50');
    expect(url.searchParams.get('since')).toBe('2026-12-04T11:20:00Z');
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ cache: 'no-store' });
  });

  it('FR-10: sends no since when the list is empty', async () => {
    setup(10, 300, []);
    await advance(10_000);
    expect(urlOf(0).searchParams.has('since')).toBe(false);
  });

  it('FR-10: keeps polling every interval after each success', async () => {
    setup(10);
    await advance(30_000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('FR-10: changing the interval restarts the schedule with the new value', async () => {
    const { rerender } = setup(30);
    await advance(10_000);
    rerender({ i: 60, m: 300 });
    await advance(59_999);
    expect(fetchMock).not.toHaveBeenCalled();
    await advance(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('FR-15: records when the mailbox was last checked', async () => {
    const { result } = setup(10);
    expect(result.current.lastChecked).toBeNull();
    await advance(10_000);
    expect(result.current.lastChecked?.toISOString()).toBe('2026-12-07T10:00:10.000Z');
  });

  it('FR-15: refreshNow polls at once, and the next poll is one interval after it', async () => {
    const { result } = setup(30);
    await advance(5_000);
    act(() => result.current.refreshNow());
    await advance(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await advance(29_999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('FR-10: stops polling and aborts on unmount', async () => {
    const { unmount } = setup(10);
    await advance(10_000);
    unmount();
    await advance(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((fetchMock.mock.calls[0]![1]?.signal as AbortSignal).aborted).toBe(true);
  });
});

describe('useEmailPolling: merging new mail (FR-12, AC-11)', () => {
  it('FR-12: merges new mail at the top, newest first, without duplicates', async () => {
    fetchMock.mockResolvedValueOnce(
      ok([email('d', '2026-12-06T09:00:00Z'), email('c', '2026-12-05T09:00:00Z'), initial[0]!]),
    );
    const { result } = setup(10);
    await advance(10_000);
    expect(result.current.emails.map((e) => e.id)).toEqual(['d', 'c', 'b', 'a']);
  });

  it('FR-12: sorts by time even when the API returns new mail out of order', async () => {
    fetchMock.mockResolvedValueOnce(ok([email('c', '2026-12-05T09:00:00Z'), email('d', '2026-12-06T09:00:00.500Z')]));
    const { result } = setup(10);
    await advance(10_000);
    expect(result.current.emails.map((e) => e.id)).toEqual(['d', 'c', 'b', 'a']);
  });

  it('FR-12: the next poll asks since the newest merged message', async () => {
    fetchMock.mockResolvedValueOnce(ok([email('c', '2026-12-05T09:00:00Z')]));
    setup(10);
    await advance(20_000);
    expect(urlOf(1).searchParams.get('since')).toBe('2026-12-05T09:00:00Z');
  });

  it('FR-12: highlights new ids, then clears them after 10 s', async () => {
    fetchMock.mockResolvedValueOnce(ok([email('c', '2026-12-05T09:00:00Z')]));
    const { result } = setup(60);
    await advance(60_000);
    expect([...result.current.newIds]).toEqual(['c']);
    await advance(HIGHLIGHT_MS - 1);
    expect(result.current.newIds.size).toBe(1);
    await advance(1);
    expect(result.current.newIds.size).toBe(0);
  });

  it('FR-12: a new arrival keeps earlier ones highlighted and restarts the 10 s', async () => {
    fetchMock
      .mockResolvedValueOnce(ok([email('c', '2026-12-05T09:00:00Z')]))
      .mockResolvedValueOnce(ok([email('d', '2026-12-06T09:00:00Z')]));
    const { result } = setup(5);
    await advance(5_000); // c arrives
    await advance(5_000); // d arrives 5 s later
    expect([...result.current.newIds].sort()).toEqual(['c', 'd']);
    await advance(9_999);
    expect(result.current.newIds.size).toBe(2);
    await advance(1);
    expect(result.current.newIds.size).toBe(0);
  });

  it('FR-12: the highlight still clears after 10 s when the interval changes meanwhile', async () => {
    fetchMock.mockResolvedValueOnce(ok([email('c', '2026-12-05T09:00:00Z')]));
    const { result, rerender } = setup(5);
    await advance(5_000);
    expect(result.current.newIds.size).toBe(1);
    rerender({ i: 300, m: 300 }); // user picks a slower interval while the row is highlighted
    await advance(HIGHLIGHT_MS);
    expect(result.current.newIds.size).toBe(0);
  });

  it('FR-12: clears the highlight timer on unmount', async () => {
    fetchMock.mockResolvedValueOnce(ok([email('c', '2026-12-05T09:00:00Z')]));
    const { unmount } = setup(5);
    await advance(5_000);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('FR-12: keeps at most 200 emails', async () => {
    const many = Array.from({ length: 210 }, (_, i) =>
      email(`n${i}`, new Date(Date.UTC(2026, 11, 5, 0, i)).toISOString()),
    );
    fetchMock.mockResolvedValueOnce(ok(many));
    const { result } = setup(10);
    await advance(10_000);
    expect(result.current.emails).toHaveLength(MAX_LIST);
    expect(result.current.emails[0]?.id).toBe('n209');
  });

  it('AC-11: polling twice with no new mail adds no rows', async () => {
    const { result } = setup(10);
    const before = result.current.emails;
    await advance(20_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.current.emails).toBe(before);
    expect(result.current.emails.map((e) => e.id)).toEqual(['b', 'a']);
    expect(result.current.newIds.size).toBe(0);
  });
});

describe('useEmailPolling: no overlap and hidden tab (FR-13, AC-9)', () => {
  it('FR-13: never starts a poll while one is still running', async () => {
    let resolve: (r: FakeResponse) => void = () => {};
    fetchMock.mockReturnValueOnce(new Promise((r) => (resolve = r)));
    const { result } = setup(5);
    await advance(5_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    act(() => result.current.refreshNow());
    await advance(60_000); // slow request: many intervals pass
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => resolve(ok([])));
    await advance(5_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('AC-9: no requests while the tab is hidden for 2 minutes; one at once when shown', async () => {
    setup(10);
    setHidden(true);
    await advance(120_000);
    expect(fetchMock).not.toHaveBeenCalled();
    setHidden(false);
    await advance(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await advance(9_999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('FR-13: hiding the tab after polls started pauses polling', async () => {
    setup(10);
    await advance(10_000);
    setHidden(true);
    await advance(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('FR-13: refreshNow does nothing while the tab is hidden', async () => {
    const { result } = setup(10);
    setHidden(true);
    act(() => result.current.refreshNow());
    await advance(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('useEmailPolling: failures and backoff (FR-14, AC-10)', () => {
  it('FR-14: the wait doubles on each failure, up to the maximum, and resets after a success', async () => {
    fetchMock
      .mockResolvedValueOnce(fail(500, 'Mailbox service unavailable')) // at 10 s
      .mockResolvedValueOnce(fail(500, 'Mailbox service unavailable')) // +20 s
      .mockResolvedValueOnce(fail(500, 'Mailbox service unavailable')) // +40 s
      .mockResolvedValueOnce(fail(500, 'Mailbox service unavailable')) // +60 s (80 capped to 60)
      .mockResolvedValueOnce(ok([])); //                                    +60 s, success
    setup(10, 60);
    const callsAt = async (ms: number, expected: number) => {
      await advance(ms - 1);
      expect(fetchMock).toHaveBeenCalledTimes(expected - 1);
      await advance(1);
      expect(fetchMock).toHaveBeenCalledTimes(expected);
    };
    await callsAt(10_000, 1);
    await callsAt(20_000, 2);
    await callsAt(40_000, 3);
    await callsAt(60_000, 4);
    await callsAt(60_000, 5); // success
    await callsAt(10_000, 6); // back to the normal interval
  });

  it('AC-10: after 429 with Retry-After: 60, the next poll is no sooner than 60 s later', async () => {
    fetchMock.mockResolvedValueOnce(fail(429, 'Too many requests, try again shortly', 60));
    setup(5);
    await advance(5_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await advance(59_999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('FR-14: uses the backoff when it is longer than Retry-After', async () => {
    fetchMock.mockResolvedValueOnce(fail(429, 'Too many requests, try again shortly', 1));
    setup(30);
    await advance(30_000);
    await advance(59_999); // backoff 60 s > Retry-After 1 s
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('FR-14: shows the API error message, keeps the list, and clears the error after a success', async () => {
    fetchMock.mockResolvedValueOnce(fail(429, 'Too many requests, try again shortly', 1)).mockResolvedValueOnce(ok([]));
    const { result } = setup(10);
    await advance(10_000);
    expect(result.current.error).toBe('Too many requests, try again shortly');
    expect(result.current.emails.map((e) => e.id)).toEqual(['b', 'a']);
    await advance(20_000);
    expect(result.current.error).toBeNull();
  });

  it('FR-14: a network failure shows the section 7 message', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const { result } = setup(10);
    await advance(10_000);
    expect(result.current.error).toBe(NETWORK_ERROR_MESSAGE);
  });

  it('FR-14: an error response without a JSON body shows the section 7 message', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 502, headers: new Headers(), json: async () => { throw new SyntaxError('bad'); } });
    const { result } = setup(10);
    await advance(10_000);
    expect(result.current.error).toBe('Mailbox service unavailable');
  });
});
