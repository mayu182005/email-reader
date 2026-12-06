// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InboxDashboard, formatCheckedAgo } from '@/components/InboxDashboard';
import {
  POLL_INTERVAL_STORAGE_KEY,
  intervalOptions,
  readStoredInterval,
  storeInterval,
} from '@/components/PollIntervalSelect';
import type { EmailSummary } from '@/lib/mail/types';

// ---- helpers ---------------------------------------------------------------------------------

const email = (id: string, receivedAt: string, subject = `Subject ${id}`): EmailSummary => ({
  id,
  fromAddress: `${id}@contoso.com`,
  fromName: `Sender ${id}`,
  subject,
  preview: '',
  receivedAt,
});
const initial = [email('b', '2026-12-04T11:20:00Z'), email('a', '2026-12-03T14:02:00Z')];

type FakeResponse = { ok: boolean; status: number; headers: Headers; json: () => Promise<unknown> };
const ok = (items: EmailSummary[]): FakeResponse => ({ ok: true, status: 200, headers: new Headers(), json: async () => ({ items }) });
const fail = (status: number, message: string): FakeResponse => ({
  ok: false,
  status,
  headers: new Headers(),
  json: async () => ({ error: { code: 'X', message } }),
});
const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<FakeResponse>>();

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

const renderDashboard = (defaultIntervalSeconds = 30) =>
  render(<InboxDashboard initialEmails={initial} defaultIntervalSeconds={defaultIntervalSeconds} maxBackoffSeconds={300} />);

const rows = () => screen.getAllByTestId('email-row');
const select = () => screen.getByLabelText('Check every') as HTMLSelectElement;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-07T10:00:00Z'));
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(ok([initial[0]!]));
  window.localStorage.clear();
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// ---- interval options (FR-11) ----------------------------------------------------------------

describe('interval options (FR-11)', () => {
  it('FR-11: offers 10, 30, 60 and 300 s when the default is one of them', () => {
    expect(intervalOptions(30)).toEqual([
      { seconds: 10, label: '10 s' },
      { seconds: 30, label: '30 s' },
      { seconds: 60, label: '1 min' },
      { seconds: 300, label: '5 min' },
    ]);
  });

  it('FR-11: adds "Default (N s)" in order when the server default is not a fixed choice', () => {
    expect(intervalOptions(45).map((o) => o.label)).toEqual(['10 s', '30 s', 'Default (45 s)', '1 min', '5 min']);
    expect(intervalOptions(5).map((o) => o.label)[0]).toBe('Default (5 s)');
  });

  it('FR-11: uses a stored interval that is one of the options', () => {
    window.localStorage.setItem(POLL_INTERVAL_STORAGE_KEY, '60');
    expect(readStoredInterval(intervalOptions(30))).toBe(60);
  });

  it.each(['45', '3', '0', '-10', 'abc', ''])('FR-11: ignores a stored value of %j that is not an option', (raw) => {
    window.localStorage.setItem(POLL_INTERVAL_STORAGE_KEY, raw);
    expect(readStoredInterval(intervalOptions(30))).toBeNull();
  });

  it('FR-11: never allows below 5 s, even if 3 s were an option', () => {
    window.localStorage.setItem(POLL_INTERVAL_STORAGE_KEY, '3');
    expect(readStoredInterval([{ seconds: 3, label: '3 s' }])).toBeNull();
  });

  it('FR-11: storage that throws is ignored, for reading and saving', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    expect(readStoredInterval(intervalOptions(30))).toBeNull();
    expect(() => storeInterval(60)).not.toThrow();
  });
});

describe('formatCheckedAgo (FR-15)', () => {
  const t = new Date('2026-12-07T10:00:00Z');
  const after = (s: number) => new Date(t.getTime() + s * 1000);
  it.each([
    [0, 'just now'],
    [4, 'just now'],
    [5, '5 s ago'],
    [59, '59 s ago'],
    [60, '1m ago'],
    [7200, '2h ago'],
  ])('FR-15: %i s after the check shows "%s"', (s, text) => {
    expect(formatCheckedAgo(t, after(s))).toBe(text);
  });
});

// ---- dashboard -------------------------------------------------------------------------------

describe('InboxDashboard (US-5 to US-7)', () => {
  it('US-5: shows the first list from the server, with no badge or error', () => {
    renderDashboard();
    expect(rows().map((r) => r.textContent)).toEqual([
      expect.stringContaining('Subject b'),
      expect.stringContaining('Subject a'),
    ]);
    expect(screen.queryByTestId('new-badge')).toBeNull();
    expect(screen.queryByTestId('poll-error')).toBeNull();
  });

  it('US-5: new mail appears at the top, highlighted, with an "N new" badge, without a reload', async () => {
    fetchMock.mockResolvedValueOnce(ok([email('c', '2026-12-05T09:00:00Z', 'Fresh mail'), initial[0]!]));
    renderDashboard(30);
    await advance(30_000);
    expect(rows()[0]?.textContent).toContain('Fresh mail');
    expect(rows()[0]?.getAttribute('data-new')).toBe('true');
    expect(rows()[1]?.hasAttribute('data-new')).toBe(false);
    expect(screen.getByTestId('new-badge').textContent).toBe('1 new');
    expect(within(rows()[0]!).getByText('New:')).toBeTruthy(); // screen readers hear it
  });

  it('FR-12: the badge and highlight go away after 10 s', async () => {
    fetchMock.mockResolvedValueOnce(ok([email('c', '2026-12-05T09:00:00Z'), email('d', '2026-12-05T10:00:00Z')]));
    renderDashboard(60);
    await advance(60_000);
    expect(screen.getByTestId('new-badge').textContent).toBe('2 new');
    await advance(10_000);
    expect(screen.queryByTestId('new-badge')).toBeNull();
    expect(rows().some((r) => r.hasAttribute('data-new'))).toBe(false);
  });

  it('US-7: shows when the mailbox was last checked, counting from page load, refreshed every 5 s', async () => {
    renderDashboard(300);
    expect(screen.getByTestId('last-checked').textContent).toBe('Last checked just now');
    await advance(5_000);
    expect(screen.getByTestId('last-checked').textContent).toBe('Last checked 5 s ago');
    await advance(10_000);
    expect(screen.getByTestId('last-checked').textContent).toBe('Last checked 15 s ago');
  });

  it('US-7: "Refresh now" checks at once and resets "Last checked"', async () => {
    renderDashboard(300);
    await advance(20_000);
    expect(screen.getByTestId('last-checked').textContent).toBe('Last checked 20 s ago');
    fireEvent.click(screen.getByRole('button', { name: 'Refresh now' }));
    await advance(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('last-checked').textContent).toBe('Last checked just now');
  });

  it('US-6: the dropdown starts at the server default', () => {
    renderDashboard(30);
    expect(select().value).toBe('30');
  });

  it('FR-11: shows "Default (N s)" for a server default outside the fixed choices', () => {
    renderDashboard(45);
    expect(select().value).toBe('45');
    expect(within(select()).getByRole('option', { name: 'Default (45 s)' })).toBeTruthy();
  });

  it('FR-11: choosing an interval changes how often the mailbox is checked and is remembered', async () => {
    renderDashboard(300);
    fireEvent.change(select(), { target: { value: '10' } });
    expect(window.localStorage.getItem(POLL_INTERVAL_STORAGE_KEY)).toBe('10');
    await advance(10_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await advance(10_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('FR-11: uses the interval remembered in the browser', async () => {
    window.localStorage.setItem(POLL_INTERVAL_STORAGE_KEY, '10');
    renderDashboard(300);
    await advance(0);
    expect(select().value).toBe('10');
    await advance(10_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('FR-11: ignores a remembered value that is not an option', async () => {
    window.localStorage.setItem(POLL_INTERVAL_STORAGE_KEY, '7');
    renderDashboard(30);
    await advance(0);
    expect(select().value).toBe('30');
  });

  it('FR-14: a failed check shows the API message above the list, which stays; it clears after a success', async () => {
    fetchMock.mockResolvedValueOnce(fail(429, 'Too many requests, try again shortly')).mockResolvedValueOnce(ok([]));
    renderDashboard(10);
    await advance(10_000);
    expect(screen.getByTestId('poll-error').textContent).toBe('Too many requests, try again shortly');
    expect(rows()).toHaveLength(2);
    await advance(20_000); // backoff 2 x 10 s
    expect(screen.queryByTestId('poll-error')).toBeNull();
  });
});
