// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GraphHttpError } from '@/lib/mail/errors';
import type { EmailSummary, MailProvider } from '@/lib/mail/types';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const provider: MailProvider = { listMessages: vi.fn(), getMessage: vi.fn() };
vi.mock('@/lib/mail/provider-factory', () => ({ getMailProvider: () => provider }));

const { default: InboxPage } = await import('@/app/inbox/page');

const summary = (i: number): EmailSummary => ({
  id: `id-${i}`,
  fromAddress: `s${i}@contoso.com`,
  fromName: `Sender ${i}`,
  subject: `Subject ${i}`,
  preview: `Preview ${i}`,
  receivedAt: `2026-12-0${i}T09:00:00Z`,
});

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('/inbox page (US-1, US-2)', () => {
  it('US-1: lists emails from the MailProvider, asking for 25 (FR-1, FR-9)', async () => {
    vi.mocked(provider.listMessages).mockResolvedValue([summary(3), summary(2), summary(1)]);
    render(await InboxPage());
    expect(provider.listMessages).toHaveBeenCalledWith({ top: 25 });
    expect(screen.getByRole('heading', { name: 'Inbox' })).toBeTruthy();
    expect(screen.getAllByTestId('email-row').map((r) => r.textContent)).toEqual([
      expect.stringContaining('Subject 3'),
      expect.stringContaining('Subject 2'),
      expect.stringContaining('Subject 1'),
    ]);
  });

  it('US-1: shows the empty state when the mailbox is empty', async () => {
    vi.mocked(provider.listMessages).mockResolvedValue([]);
    render(await InboxPage());
    expect(screen.getByText('Your inbox is empty')).toBeTruthy();
  });

  it.each([
    [new GraphHttpError(429, { error: { code: 'TooManyRequests', message: 'x' } }, 1), 'Too many requests, try again shortly'],
    [new GraphHttpError(401, { error: { code: 'InvalidAuthenticationToken', message: 'x' } }), "Couldn't connect to the mailbox"],
    [new GraphHttpError(500, { error: { code: 'generalException', message: 'x' } }), 'Mailbox service unavailable'],
    [new TypeError('fetch failed'), 'Mailbox service unavailable'],
  ])('US-1: shows an error banner with Retry when listing fails (%s)', async (err, message) => {
    vi.mocked(provider.listMessages).mockRejectedValue(err);
    render(await InboxPage());
    expect(screen.getByRole('alert').textContent).toContain(message);
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(screen.queryByTestId('email-row')).toBeNull();
    expect(console.error).toHaveBeenCalled();
  });

  it('US-1: does not show Graph error details to the user', async () => {
    vi.mocked(provider.listMessages).mockRejectedValue(
      new GraphHttpError(401, { error: { code: 'InvalidAuthenticationToken', message: 'secret detail' } }),
    );
    render(await InboxPage());
    expect(document.body.textContent).not.toContain('secret detail');
    expect(document.body.textContent).not.toContain('InvalidAuthenticationToken');
  });
});

describe('/inbox loading state', () => {
  it('US-1: shows a skeleton while loading', async () => {
    const { default: InboxLoading } = await import('@/app/inbox/loading');
    render(<InboxLoading />);
    expect(screen.getByTestId('inbox-skeleton')).toBeTruthy();
    expect(screen.getByText('Loading inbox…')).toBeTruthy();
  });
});
